"""P4 geometry refinement after the FLAME fit: hair volume.

FLAME is a bald head: the fit (landmarks, normals, face-mask silhouette) puts the skull 1-3 cm inside the
person's hair, so the head outline (top, back) does not look like the person. HairVolume fits a smooth,
outward-only displacement along the vertex normal for the scalp/back-of-head vertices so that the rendered
silhouette matches the face-parsing "head" mask (face + hair + ears) in every input view.

- Only vertices outside face / ears / eyeballs / neck move; the weight fades to 0 within FADE_M of those
  regions, so the face, the nose (regions.json tools) and the vertex order are untouched.
- Displacement d = w * DMAX * sigmoid(S^k theta): smooth (k graph-smoothing passes), >= 0, <= DMAX.
- Differentiable silhouettes: nvdiffrast rasterize + antialias, all views in one batch at RES px.
~0.5-1 s on a laptop GPU.

    hv = HairVolume(glctx, flame_faces)        # once
    d, info = hv.fit(views)                    # views: dicts with verts, flame2cam, K, seg (see export._views)
    verts_new = verts + d[:, None] * vertex_normals(verts)
"""
import os
import pickle
import time

import numpy as np
import torch
import cv2

MASKS = os.path.expanduser("~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020/FLAME_masks/FLAME_masks.pkl")
HEAD_LABELS = [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17]   # face, ears, brows, eyes, nose, mouth, lips, hair, earring
DMAX = 0.035          # m, max hair thickness
FADE_M = 0.012        # m, ramp from the face/ear/neck border to full freedom
RES = 256             # silhouette resolution (crop is 512)
ITERS = 70
SMOOTH_K = 16
BORDER = 0.03         # fraction of the crop along each border ignored by the silhouette loss


def vertex_normals_t(v, f):
    """v (B,N,3), f (F,3) long -> unit vertex normals (B,N,3)."""
    fn = torch.cross(v[:, f[:, 1]] - v[:, f[:, 0]], v[:, f[:, 2]] - v[:, f[:, 0]], dim=-1)
    n = torch.zeros_like(v)
    for k in range(3):
        n.index_add_(1, f[:, k], fn)
    return n / (n.norm(dim=-1, keepdim=True) + 1e-12)


class HairVolume:
    def __init__(self, glctx, faces, masks_path=MASKS):
        import nvdiffrast.torch as dr
        self.dr, self.glctx, self.dev = dr, glctx, "cuda"
        self.faces_np = np.asarray(faces, np.int64)
        self.f = torch.from_numpy(self.faces_np).to(self.dev)
        self.f32 = self.f.int()
        with open(masks_path, "rb") as fh:
            m = pickle.load(fh, encoding="latin1")
        nv = int(self.faces_np.max()) + 1
        fixed = np.zeros(nv, bool)
        for k in ("face", "left_ear", "right_ear", "left_eyeball", "right_eyeball", "neck", "boundary",
                  "eye_region", "nose", "lips", "forehead"):
            fixed[np.asarray(m[k])] = True
        self.fixed = fixed
        # row-normalised adjacency (incl. self) for smoothing
        e = np.concatenate([self.faces_np[:, [0, 1]], self.faces_np[:, [1, 2]], self.faces_np[:, [2, 0]]])
        e = np.concatenate([e, e[:, ::-1], np.stack([np.arange(nv)] * 2, 1)])
        e = np.unique(e, axis=0)
        deg = np.bincount(e[:, 0], minlength=nv).astype(np.float32)
        val = 1.0 / deg[e[:, 0]]
        self.S = torch.sparse_coo_tensor(torch.from_numpy(e.T.copy()), torch.from_numpy(val), (nv, nv)).coalesce().to(self.dev)
        self.nv = nv

    def _weights(self, verts):
        """0 on fixed regions, smooth ramp to 1 at FADE_M distance (euclidean, on this person's mesh)."""
        from scipy.spatial import cKDTree
        dist = cKDTree(verts[self.fixed]).query(verts[~self.fixed])[0]
        w = np.zeros(self.nv, np.float32)
        x = np.clip(dist / FADE_M, 0, 1)
        w[~self.fixed] = x * x * (3 - 2 * x)
        return w

    def fit(self, views, ref_verts=None, iters=ITERS, res=RES):
        t0 = time.time()
        dr, dev = self.dr, self.dev
        F_ = torch.nn.functional
        views = [v for v in views if v.get("seg") is not None]
        if not views:
            return np.zeros(self.nv, np.float32), {"skipped": "no segmentation"}
        w = torch.from_numpy(self._weights(ref_verts if ref_verts is not None else views[0]["verts"])).to(dev)
        vc, Ks, tg, zr = [], [], [], []
        for V in views:
            S = V["crop"].shape[0]
            v = V["verts"] @ V["flame2cam"][:3, :3].T + V["flame2cam"][:3, 3]
            vc.append(torch.from_numpy(v).float())
            Kn = np.array(V["K"], np.float64)
            Kn[:2] /= S                                                     # normalised intrinsics (image = [0,1])
            Ks.append(torch.from_numpy(Kn).float())
            t = np.isin(V["seg"], HEAD_LABELS).astype(np.float32)
            tg.append(torch.from_numpy(cv2.resize(t, (res, res), interpolation=cv2.INTER_AREA)))
            zr.append((float(v[:, 2].min()) - 0.06, float(v[:, 2].max()) + 0.06))
        vc = torch.stack(vc).to(dev)                                        # (B,N,3)
        Ks = torch.stack(Ks).to(dev)
        tg = torch.stack(tg).to(dev)[..., None]                             # (B,res,res,1)
        # the crop often cuts the top of the hair: a band along the image border is "unknown", not "head"
        b = max(2, int(BORDER * res))
        lw = torch.zeros(res, res, device=dev)
        lw[b:-b, b:-b] = 1
        lw = lw[None, ..., None]
        zr = torch.tensor(zr, device=dev)
        nc = vertex_normals_t(vc, self.f)
        theta = torch.full((self.nv,), -5.0, device=dev, requires_grad=True)
        opt = torch.optim.Adam([theta], lr=0.25)

        def disp():
            s = theta[:, None]
            for _ in range(SMOOTH_K):
                s = torch.sparse.mm(self.S, s)
            return w * DMAX * torch.sigmoid(s[:, 0])

        def render(d):
            p = vc + d[None, :, None] * nc
            q = p @ Ks.transpose(1, 2)
            xy = q[..., :2] / q[..., 2:3]
            z = (p[..., 2:3] - zr[:, None, :1]) / (zr[:, None, 1:] - zr[:, None, :1]) * 2 - 1
            clip = torch.cat([xy * 2 - 1, z, torch.ones_like(z)], -1).contiguous()
            rast, _ = dr.rasterize(self.glctx, clip, self.f32, (res, res))
            sil = (rast[..., 3:] > 0).float()
            return dr.antialias(sil, rast, clip, self.f32)

        with torch.no_grad():
            loss0 = float((((render(torch.zeros(self.nv, device=dev)) - tg) ** 2) * lw).mean())
        for it in range(iters):
            opt.zero_grad()
            d = disp()
            sil = render(d)
            loss = (((sil - tg) ** 2) * lw).mean() + 1e-4 * (d / 0.01).pow(2).mean()
            loss.backward()
            opt.step()
        with torch.no_grad():
            d = disp()
            loss1 = float((((render(d) - tg) ** 2) * lw).mean())
        d = d.detach().cpu().numpy()
        info = {"sil_err_before": round(loss0, 5), "sil_err_after": round(loss1, 5),
                "max_mm": round(float(d.max() * 1000), 1), "mean_mm_moved": round(float(d[d > 1e-4].mean() * 1000), 1)
                if (d > 1e-4).any() else 0.0, "seconds": round(time.time() - t0, 2)}
        return d, info
