"""P4 nose refinement: per-vertex offsets on the FLAME nose so the nose is the person's own, not the
FLAME shape-space average.

After the FLAME fit every view's mesh is (FLAME shape + that view's expression) in the same head-pose-free frame
as canonical.ply, and the tracking checkpoint gives that view's camera. NoseRefine solves for ONE displacement
field d (N,3) shared by all views:

    loss = W_SIL  * silhouette   (rendered head outline vs face-parsing head mask, window around the nose:
                                  profile / near-profile views give the dorsum, tip and columella line)
         + W_NRM  * normals      (rendered normals vs Pixel3DMM predicted normals on the parsed nose pixels:
                                  alae, tip lobule and side walls, also in the front / 45 degree views)
         + W_LAP  * |L d|^2      (uniform Laplacian of the offset: the mesh's own detail is kept, only smooth
                                  deformations; L d = 0 for a translation)
         + W_MAG  * |d|^2

d = w * u with w = 1 on the FLAME nose mask and a smoothstep fade to 0 within FADE_M of it; lips, eyes,
eyeballs are fixed (w = 0). Vertex order never changes. All views are rendered in one nvdiffrast batch.
~0.5-1 s on a laptop GPU.

    nr = NoseRefine(glctx, flame_faces)                     # once
    d, info = nr.fit(views, pre_dir)                        # views: export._views dicts (verts, flame2cam, K, seg)
    verts_new = verts + d
"""
import os
import pickle
import time

import numpy as np
import torch
from PIL import Image

MASKS = os.path.expanduser("~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020/FLAME_masks/FLAME_masks.pkl")
HEAD_LABELS = [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17]   # face, ears, brows, eyes, nose, mouth, lips, hair, earring
NORMAL_LABELS = [2, 10]                                        # face skin + nose
EYEBALL_START = 3931
FADE_M = 0.010
RES = 512
ITERS = int(os.environ.get("NOSE_ITERS", "80"))
LR = 4e-4             # m per Adam step
W_SIL = float(os.environ.get("NOSE_W_SIL", "1.0"))
W_NRM = float(os.environ.get("NOSE_W_NRM", "0.5"))
W_LAP = float(os.environ.get("NOSE_W_LAP", "4e4"))
W_MAG = 2e2
DMAX = 0.006          # m, hard clamp of the offset magnitude


def vertex_normals_t(v, f):
    fn = torch.cross(v[:, f[:, 1]] - v[:, f[:, 0]], v[:, f[:, 2]] - v[:, f[:, 0]], dim=-1)
    n = torch.zeros_like(v)
    for k in range(3):
        n.index_add_(1, f[:, k], fn)
    return n / (n.norm(dim=-1, keepdim=True) + 1e-12)


class NoseRefine:
    def __init__(self, glctx, faces, masks_path=MASKS):
        import nvdiffrast.torch as dr
        self.dr, self.glctx, self.dev = dr, glctx, "cuda"
        self.faces_np = np.asarray(faces, np.int64)
        self.f = torch.from_numpy(self.faces_np).to(self.dev)
        self.f32 = self.f.int().contiguous()
        nv = int(self.faces_np.max()) + 1
        self.nv = nv
        with open(masks_path, "rb") as fh:
            m = pickle.load(fh, encoding="latin1")
        self.nose = np.asarray(m["nose"])
        fixed = np.zeros(nv, bool)
        for k in ("lips", "left_eyeball", "right_eyeball", "left_eye_region", "right_eye_region"):
            fixed[np.asarray(m[k])] = True
        fixed[EYEBALL_START:] = True
        fixed[self.nose] = False
        self.fixed = fixed
        e = np.concatenate([self.faces_np[:, [0, 1]], self.faces_np[:, [1, 2]], self.faces_np[:, [2, 0]]])
        e = np.unique(np.concatenate([e, e[:, ::-1]]), axis=0)
        deg = np.bincount(e[:, 0], minlength=nv).astype(np.float32)
        self.edges = e
        self.deg = deg

    def _weights(self, verts):
        from scipy.spatial import cKDTree
        dist = cKDTree(verts[self.nose]).query(verts)[0]
        x = np.clip(1 - dist / FADE_M, 0, 1)
        w = (x * x * (3 - 2 * x)).astype(np.float32)
        w[self.fixed] = 0
        return w

    def fit(self, views, pre_dir, ref_verts=None, iters=ITERS, res=RES):
        t0 = time.time()
        dr, dev = self.dr, self.dev
        F_ = torch.nn.functional
        views = [v for v in views if v.get("seg") is not None]
        if not views:
            return np.zeros((self.nv, 3), np.float32), {"skipped": "no segmentation"}
        w_np = self._weights(ref_verts if ref_verts is not None else views[0]["verts"])
        act = np.nonzero(w_np > 0)[0]
        act_t = torch.from_numpy(act).to(dev)
        w_act = torch.from_numpy(w_np[act]).to(dev)[:, None]
        # Laplacian rows of the active vertices and their 1-ring (offset is 0 outside act)
        rows = np.unique(np.concatenate([act, self.edges[np.isin(self.edges[:, 0], act), 1]]))
        e = self.edges[np.isin(self.edges[:, 0], rows)]
        ri = {r: i for i, r in enumerate(rows)}
        L_idx = np.stack([np.array([ri[a] for a in e[:, 0]]), e[:, 1]])
        L_val = -1.0 / self.deg[e[:, 0]]
        L_idx = np.concatenate([L_idx, np.stack([np.arange(len(rows)), rows])], 1)
        L_val = np.concatenate([L_val, np.ones(len(rows))])
        L = torch.sparse_coo_tensor(torch.from_numpy(L_idx), torch.from_numpy(L_val.astype(np.float32)),
                                    (len(rows), self.nv)).coalesce().to(dev)

        vb, Ks, tg_sil, tg_n, m_n, win, zr = [], [], [], [], [], [], []
        nose_w = torch.from_numpy((w_np > 0.5).astype(np.float32)).to(dev)
        for V in views:
            S = V["crop"].shape[0]
            vb.append(torch.from_numpy(np.asarray(V["verts"], np.float32)))
            cam = np.asarray(V["flame2cam"], np.float64)
            Kn = np.array(V["K"], np.float64)
            Kn[:2] /= S
            P = np.eye(4)
            P[:3, :3], P[:3, 3] = Kn @ cam[:3, :3], Kn @ cam[:3, 3]
            Ks.append(torch.from_numpy(P[:3]).float())
            vc = V["verts"] @ cam[:3, :3].T + cam[:3, 3]
            zr.append((float(vc[:, 2].min()) - 0.05, float(vc[:, 2].max()) + 0.05))
            seg = np.asarray(V["seg"])
            if seg.shape[0] != res:
                seg = np.asarray(Image.fromarray(seg).resize((res, res), Image.NEAREST))
            tg_sil.append(torch.from_numpy(np.isin(seg, HEAD_LABELS).astype(np.float32)))
            npath = f"{pre_dir}/p3dmm/normals/{V['idx']}.png"
            if os.path.exists(npath):
                N = (np.asarray(Image.open(npath).convert("RGB").resize((res, res), Image.BILINEAR),
                                np.float32) / 255 - 0.5) * 2
                N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9
                mk = np.isin(seg, NORMAL_LABELS).astype(np.float32)
            else:
                N, mk = np.zeros((res, res, 3), np.float32), np.zeros((res, res), np.float32)
            tg_n.append(torch.from_numpy(N))
            m_n.append(torch.from_numpy(mk))
            # loss window: projected nose bbox, expanded
            q = vc[self.nose] @ Kn.T
            xy = q[:, :2] / q[:, 2:3] * res
            x0, y0 = xy.min(0)
            x1, y1 = xy.max(0)
            mx, my = 0.35 * (x1 - x0) + 4, 0.25 * (y1 - y0) + 4
            wm = torch.zeros(res, res)
            wm[max(0, int(y0 - my)):min(res, int(y1 + my)), max(0, int(x0 - mx)):min(res, int(x1 + mx))] = 1
            win.append(wm)
        vb = torch.stack(vb).to(dev)
        Ks = torch.stack(Ks).to(dev)
        zr = torch.tensor(zr, device=dev)
        tg_sil = torch.stack(tg_sil).to(dev)[..., None]
        tg_n = torch.stack(tg_n).to(dev)
        m_n = torch.stack(m_n).to(dev)[..., None]
        win = torch.stack(win).to(dev)[..., None]
        B = vb.shape[0]
        u = torch.zeros(len(act), 3, device=dev, requires_grad=True)
        opt = torch.optim.Adam([u], lr=LR)

        def offsets():
            d = torch.zeros(self.nv, 3, device=dev)
            return d.index_copy(0, act_t, w_act * u)

        def render(d):
            p = vb + d[None]
            q = p @ Ks[:, :, :3].transpose(1, 2) + Ks[:, None, :, 3]
            xy = q[..., :2] / q[..., 2:3]
            z = (q[..., 2:3] - zr[:, None, :1]) / (zr[:, None, 1:] - zr[:, None, :1]) * 2 - 1
            clip = torch.cat([xy * 2 - 1, z, torch.ones_like(z)], -1).contiguous()
            rast, _ = dr.rasterize(self.glctx, clip, self.f32, (res, res))
            n = vertex_normals_t(p, self.f)
            attr = torch.cat([n, nose_w[None, :, None].expand(B, -1, 1)], -1).contiguous()
            a, _ = dr.interpolate(attr, rast, self.f32)
            sil = dr.antialias((rast[..., 3:] > 0).float(), rast, clip, self.f32)
            return sil, a[..., :3], a[..., 3:4] * (rast[..., 3:] > 0).float()

        def losses(d):
            sil, nr, nm = render(d)
            l_sil = (((sil - tg_sil) ** 2) * win).sum() / win.sum()
            nr = nr / (nr.norm(dim=-1, keepdim=True) + 1e-9)
            mm = nm * m_n * win
            l_nrm = ((1 - (nr * tg_n).sum(-1, keepdim=True)) * mm).sum() / mm.sum().clamp(min=1)
            return l_sil, l_nrm

        with torch.no_grad():
            s0, n0 = losses(torch.zeros(self.nv, 3, device=dev))
        for it in range(iters):
            opt.zero_grad()
            d = offsets()
            l_sil, l_nrm = losses(d)
            Ld = torch.sparse.mm(L, d)
            loss = W_SIL * l_sil + W_NRM * l_nrm + W_LAP * Ld.pow(2).sum(-1).mean() + W_MAG * d.pow(2).sum(-1).mean()
            loss.backward()
            opt.step()
            with torch.no_grad():                        # clamp |w u| <= DMAX
                nrm = (w_act * u).norm(dim=-1, keepdim=True)
                u.mul_(torch.clamp(DMAX / (nrm + 1e-12), max=1.0))
        with torch.no_grad():
            d = offsets()
            s1, n1 = losses(d)
        d = d.detach().cpu().numpy()
        mag = np.linalg.norm(d, axis=1)
        info = {"sil_err_before": round(float(s0), 5), "sil_err_after": round(float(s1), 5),
                "normal_err_before": round(float(n0), 5), "normal_err_after": round(float(n1), 5),
                "max_mm": round(float(mag.max() * 1000), 2), "mean_mm_nose": round(float(mag[self.nose].mean() * 1000), 2),
                "iters": iters, "seconds": round(time.time() - t0, 2)}
        return d.astype(np.float32), info
