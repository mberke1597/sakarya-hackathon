"""P5 texture + P6 export (spec v0.2 §4–6).

    from export import Exporter
    ex = Exporter()                                   # loads the FLAME UV template once
    files = ex.export(tracking_dir, preprocessed_dir, out_dir, meta_extra={...})
      -> {"model": out/model.glb, "regions": out/regions.json, "meta": out/meta.json, "times": {...}}

Mesh   : head_mesh(): the front view's fitted FLAME mesh (own eyelids/gaze/resting face) with the head pose
         removed, aligned onto tracking_dir/mesh/canonical.ply (5023 verts, metres, +Y up, +Z forward), plus the
         hair-volume displacement of refine.HairVolume (scalp/back of head only). EXPORT_EXPRESSION=0 /
         HAIR_VOLUME=0 fall back to the plain shape-only canonical mesh.
UVs    : ~/pixel3dmm/assets/head_template.obj (5118 vt). Vertices are split at UV seams; glb_index_map[i]
         = FLAME vertex of GLB vertex i. The GLB is read back and the order verified.
Texture: TEX_SIZE^2 JPEG. Every view is projected into UV space (nvdiffrast) and sampled from the ORIGINAL photo
         (inputs.py letterbox sidecar; fallback 512 crop). Weight = visibility x view angle x view prior x
         face-parsing mask (no clothes/background/lanyard). Views are gain-matched to the front view, then
         blended multi-band (fine detail from the best view, low frequencies mixed: no seams). Eyeballs come
         from the front view only. Unseen texels: the person's hair colour (scalp) / skin colour + push-pull.
"""
import os, io, json, time, glob

import numpy as np
import torch
import trimesh
import cv2
from PIL import Image, ImageOps

import overlay

ASSETS = os.path.expanduser("~/pixel3dmm/assets")
TEX_SIZE = 2048
EYEBALL_START = 3931            # FLAME: vertices 3931..5022 are the two eyeballs
# face-parsing labels (facer farl/celebm) whose pixels may colour the head: neck, face, ears, brows, eyes,
# nose, mouth, lips, hair, earrings. Excluded: background 0, cloth 3, eyeglasses 15, hat 16, necklace 18.
JPEG_QUALITY = 92
SEEN_FEATHER = 0.03           # total view weight at which a texel counts as fully seen (below: blend with fill)
FILL_PRIOR = 0.02             # weight of "base colour" in unseen texels (higher = residual fades faster)
HAIR_VOLUME = os.environ.get("HAIR_VOLUME", "1") == "1"               # see refine.HairVolume
NOSE_REFINE = os.environ.get("NOSE_REFINE", "0" if os.environ.get("QUALITY", "high").strip().lower() == "fast" else "1") == "1"            # see nose_refine.NoseRefine
EXPORT_EXPRESSION = os.environ.get("EXPORT_EXPRESSION", "1") == "1"   # see Exporter.head_mesh
EYE_FADE_M = 0.006            # feather of the front-only eye region
EYE_SIDE_SUPPRESS = 0.995     # how much the side views are suppressed inside the eye region
BOTTOM_PRIOR = 2.0            # view prior of the optional from-below photo (texture only, under-nose region)
BOTTOM_SUPPRESS = 0.8         # how much the other views are suppressed where the bottom photo is used
BOTTOM_MIN_COS = 0.35         # grazing angles of the bottom photo are not used
GOOD_LABELS = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17]


def _load_uv_template(path=f"{ASSETS}/head_template.obj"):
    vt, fv, ft = [], [], []
    for line in open(path):
        if line.startswith("vt "):
            vt.append([float(x) for x in line.split()[1:3]])
        elif line.startswith("f "):
            a = [c.split("/") for c in line.split()[1:4]]
            fv.append([int(c[0]) - 1 for c in a]); ft.append([int(c[1]) - 1 for c in a])
    return np.array(vt, np.float32), np.array(fv, np.int64), np.array(ft, np.int64)


def _kabsch(a, b, w):
    """Weighted rigid (R, t) minimising sum w |R a + t - b|^2."""
    w = w / w.sum()
    ca, cb = (a * w[:, None]).sum(0), (b * w[:, None]).sum(0)
    H = ((a - ca) * w[:, None]).T @ (b - cb)
    U, _, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, d]) @ U.T
    return R, cb - R @ ca


def _vertex_normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


class Exporter:
    def __init__(self):
        import nvdiffrast.torch as dr
        self.dr = dr
        self.glctx = dr.RasterizeCudaContext()
        vt, fv, ft = _load_uv_template()
        # split at seams: one GLB vertex per unique (flame vertex, uv) pair
        pairs = np.stack([fv.reshape(-1), ft.reshape(-1)], 1)
        uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
        self.glb_map = uniq[:, 0]                      # GLB vertex -> FLAME vertex
        self.glb_uv = vt[uniq[:, 1]]                   # (N,2), OBJ convention (v up)
        self.glb_faces = inv.reshape(-1, 3).astype(np.int32)
        self.flame_faces = fv
        self.eye_region = None
        try:                                           # FLAME eye regions: textured from the front view only
            import pickle
            with open(os.path.expanduser("~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020/FLAME_masks/"
                                         "FLAME_masks.pkl"), "rb") as fh:
                fm = pickle.load(fh, encoding="latin1")
            self.eye_region = np.unique(np.concatenate([np.asarray(fm["left_eye_region"]),
                                                        np.asarray(fm["right_eye_region"])]))
        except Exception as e:
            print("[Exporter] FLAME masks not available:", repr(e))
        try:
            import regions
            self.regions = regions
        except Exception as e:                         # regions.py still in progress -> empty tools
            print("[Exporter] regions.py not usable:", e)
            self.regions = None
        self.nose = None
        if NOSE_REFINE:
            try:
                import nose_refine
                self.nose = nose_refine.NoseRefine(self.glctx, self.flame_faces)
            except Exception as e:
                print("[Exporter] nose refinement not available:", repr(e))
        self.hair = None
        if HAIR_VOLUME:
            try:
                import refine
                self.hair = refine.HairVolume(self.glctx, self.flame_faces)
            except Exception as e:
                print("[Exporter] hair volume refinement not available:", repr(e))

    # ------------------------------------------------------------------ P5 texture
    def _views(self, tracking_dir, pre_dir):
        """Yield one dict per fitted view: posed verts, camera (flame2cam, K in 512-crop pixels), the crop,
        its face-parsing labels and, when the letterbox sidecar is there, the original photo + crop->photo
        affine (sharper: the 1024 letterbox and the 512 crop both throw resolution away)."""
        box = None
        if os.path.exists(f"{pre_dir}/crop_ymin_ymax_xmin_xmax.npy"):
            box = np.asarray(np.load(f"{pre_dir}/crop_ymin_ymax_xmin_xmax.npy"), np.float64).reshape(-1, 4)
        lb = None
        if os.path.exists(f"{pre_dir}/letterbox.json"):
            with open(f"{pre_dir}/letterbox.json") as fh:
                lb = json.load(fh)["images"]
        for mp in sorted(p for p in glob.glob(f"{tracking_dir}/mesh/*.ply") if "canonical" not in p):
            idx = os.path.basename(mp)[:-4]
            i = int(idx)
            ckpt = torch.load(f"{tracking_dir}/checkpoint/{idx}.frame", map_location="cpu", weights_only=False)
            crop = np.asarray(Image.open(f"{pre_dir}/cropped/{idx}.jpg").convert("RGB"))
            S = crop.shape[0]
            flame2cam, K = overlay.camera_from_ckpt(ckpt, S)
            seg = None
            sp = f"{pre_dir}/seg_og/{idx}.png"
            if os.path.exists(sp):
                seg = np.asarray(Image.open(sp))
                seg = seg[..., 0] if seg.ndim == 3 else seg
                if seg.shape[:2] != crop.shape[:2]:
                    seg = cv2.resize(seg, crop.shape[1::-1], interpolation=cv2.INTER_NEAREST)
            v = dict(idx=idx, verts=np.asarray(trimesh.load(mp, process=False).vertices), flame2cam=flame2cam,
                     K=K, crop=crop, seg=seg, full=None, A=None)
            if box is not None and lb is not None and i < len(lb):
                try:
                    y0, y1, x0, x1 = box[i if len(box) > 1 else 0]
                    e = lb[i]
                    s = e["w"] / e["rw"]                             # letterbox px -> photo px
                    # continuous pixel coords (edges): crop c -> letterbox x0 + c*(x1-x0)/S -> photo
                    A = np.array([[(x1 - x0) / S * s, 0, (x0 - e["ox"]) * s],
                                  [0, (y1 - y0) / S * s, (y0 - e["oy"]) * s]])
                    full = np.asarray(ImageOps.exif_transpose(Image.open(e["path"])).convert("RGB"))
                    if full.shape[1] == e["w"] and full.shape[0] == e["h"]:
                        v.update(full=full, A=A)
                except Exception as ex_:                            # fall back to the crop
                    print("[Exporter] original photo not used:", repr(ex_))
            yield v

    def _down_weights(self, verts):
        """Per FLAME vertex in [0,1]: smooth weight of the down-facing skin (columella, nostril sills, alar base,
        under-chin), 0 on eyes. Region the bottom photo may colour."""
        import scipy.sparse as sp
        f = self.flame_faces
        nv = int(f.max()) + 1
        v = np.asarray(verts, np.float64)
        ny = _vertex_normals(v, f)[:, 1]
        x = np.clip((-ny - 0.15) / 0.35, 0, 1)
        r = x * x * (3 - 2 * x)
        if self.eye_region is not None:
            r[self.eye_region] = 0
        r[EYEBALL_START:] = 0
        e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        adj = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv)).tocsr()
        adj = ((adj + adj.T) > 0).astype(np.float64) + sp.eye(nv)
        adj = sp.diags(1.0 / np.asarray(adj.sum(1)).ravel()) @ adj
        for _ in range(3):
            r = adj @ r
        if self.eye_region is not None:
            r[self.eye_region] = 0
        r[EYEBALL_START:] = 0
        return r.astype(np.float32)

    def _eye_weights(self, views):
        """Per FLAME vertex: 1 on the eyelid/eye regions and eyeballs, smoothstep fade to 0 within EYE_FADE_M."""
        nv = int(self.flame_faces.max()) + 1
        w = np.zeros(nv, np.float32)
        if self.eye_region is None or not views:
            return w
        from scipy.spatial import cKDTree
        v = np.asarray(views[0]["verts"])
        src = np.concatenate([self.eye_region, np.arange(EYEBALL_START, nv)])
        x = np.clip(1 - cKDTree(v[src]).query(v)[0] / EYE_FADE_M, 0, 1)
        return (x * x * (3 - 2 * x)).astype(np.float32)

    @staticmethod
    def _down(x):
        """binomial blur + /2 (N,C,H,W)"""
        k = torch.tensor([1., 4., 6., 4., 1.], device=x.device) / 16
        C = x.shape[1]
        x = torch.nn.functional.pad(x, (2, 2, 2, 2), mode="replicate")
        x = torch.nn.functional.conv2d(x, k.view(1, 1, 1, 5).repeat(C, 1, 1, 1), groups=C)
        x = torch.nn.functional.conv2d(x, k.view(1, 1, 5, 1).repeat(C, 1, 1, 1), groups=C)
        return x[..., ::2, ::2]

    @staticmethod
    def _up(x, hw):
        return torch.nn.functional.interpolate(x, size=hw, mode="bilinear", align_corners=False)

    def _push_pull(self, img, w):
        """Fill where w==0 by pyramid push-pull. img (N,C,H,W), w (N,1,H,W) in [0,1]."""
        imgs, ws = [img * w], [w]
        while imgs[-1].shape[-1] > 4:
            imgs.append(torch.nn.functional.avg_pool2d(imgs[-1], 2))
            ws.append(torch.nn.functional.avg_pool2d(ws[-1], 2))
        col = imgs[-1] / ws[-1].clamp(min=1e-8)
        for l in range(len(imgs) - 2, -1, -1):
            a = (ws[l] * 4).clamp(max=1) if l > 0 else ws[l].clamp(max=1)
            own = imgs[l] / ws[l].clamp(min=1e-8)
            col = own * a + self._up(col, imgs[l].shape[-2:]) * (1 - a)
        return col

    def bake_texture(self, tracking_dir, pre_dir, size=TEX_SIZE, view_prior=None, ref_view=None, views=None,
                     hairness=None, bottom_idx=None, canon=None):
        """Multi-view texture: per view colour + weight in UV space, per-view gain matched to the reference
        (front) view, multi-band (Laplacian pyramid) blend - fine detail from the single best view per texel,
        low frequencies mixed smoothly (no seams) - eyeballs from the reference view only (gaze differs per
        photo), clothes/background pixels (face parsing) never used, unseen texels push-pull filled."""
        dr, dev = self.dr, "cuda"
        F_ = torch.nn.functional
        gm = torch.from_numpy(self.glb_map).to(dev)
        tri = torch.from_numpy(self.glb_faces).to(dev)
        uv = torch.from_numpy(self.glb_uv).to(dev)
        uv_clip = torch.cat([uv * 2 - 1, torch.zeros_like(uv[:, :1]), torch.ones_like(uv[:, :1])], 1)[None]
        rast_uv, _ = dr.rasterize(self.glctx, uv_clip.contiguous(), tri, (size, size))
        covered = rast_uv[0, ..., 3] > 0
        tb = time.time()
        if views is None:
            views = list(self._views(tracking_dir, pre_dir))
        eye_v = (gm >= EYEBALL_START).float()[:, None]
        hv = torch.zeros_like(eye_v) if hairness is None else torch.from_numpy(np.asarray(hairness, np.float32)).to(dev)[gm][:, None]
        eyereg = torch.from_numpy(self._eye_weights(views)).to(dev)[gm][:, None]
        t_vattr = dr.interpolate(torch.cat([eye_v, hv, eyereg], 1)[None].contiguous(), rast_uv, tri)[0][0]
        t_eye, t_hair, t_eyereg = t_vattr[..., 0] > 0.5, t_vattr[..., 1], t_vattr[..., 2].clamp(0, 1)
        t_down = None
        if bottom_idx is not None:                      # under-nose / under-chin region the bottom photo may colour
            dw = self._down_weights(canon if canon is not None else views[bottom_idx]["verts"])
            dv = torch.from_numpy(dw).to(dev)[gm][:, None]
            t_down = dr.interpolate(dv[None].contiguous(), rast_uv, tri)[0][0][..., 0].clamp(0, 1)
        n = len(views)
        tl = {"load": time.time() - tb}
        if view_prior is None:
            view_prior = [1.0] * n
        if ref_view is None:
            ref_view = int(np.argmax(view_prior))
        cols, wts, skin, hairm, neckm = [], [], [], [], []
        for i, V in enumerate(views):
            S = V["crop"].shape[0]
            vc = V["verts"] @ V["flame2cam"][:3, :3].T + V["flame2cam"][:3, 3]          # OpenCV camera coords
            nc = _vertex_normals(vc, self.flame_faces)
            vc_t = torch.from_numpy(vc).float().to(dev)[gm]
            nc_t = torch.from_numpy(nc).float().to(dev)[gm]
            Kt = torch.from_numpy(V["K"]).float().to(dev)
            p = vc_t @ Kt.T
            px = p[:, :2] / p[:, 2:3]                                              # crop pixels
            z = vc_t[:, 2:3]
            zmin, zmax = z.min() - 0.01, z.max() + 0.01
            DS = 1024                                                              # depth-test resolution
            clip = torch.cat([px[:, :1] / S * 2 - 1, px[:, 1:2] / S * 2 - 1,
                              (z - zmin) / (zmax - zmin) * 2 - 1, torch.ones_like(z)], 1)[None].contiguous()
            rast_v, _ = dr.rasterize(self.glctx, clip, tri, (DS, DS))
            depth, _ = dr.interpolate(z[None].contiguous(), rast_v, tri)
            depth = torch.where(rast_v[..., 3:] > 0, depth, torch.full_like(depth, 1e3))[0, ..., 0]
            attr = torch.cat([vc_t, nc_t, px], 1)[None].contiguous()
            t_attr = dr.interpolate(attr, rast_uv, tri)[0][0]
            tpos, tn, tpx = t_attr[..., :3], t_attr[..., 3:6], t_attr[..., 6:8]
            grid = torch.stack([tpx[..., 0] / S * 2 - 1, tpx[..., 1] / S * 2 - 1], -1)[None]
            dz = F_.grid_sample(depth[None, None], grid, mode="bilinear", align_corners=False)[0, 0]
            visible = (tpos[..., 2] - dz) < 0.003
            # valid-pixel mask from face parsing (eroded so silhouette edges never pick up background)
            if V["seg"] is not None:
                seg = V["seg"]
                good = np.isin(seg, GOOD_LABELS).astype(np.uint8)
                good = cv2.erode(good, np.ones((5, 5), np.uint8))
                ms = np.stack([good.astype(np.float32)] + [(seg == k).astype(np.float32) for k in (2, 14, 1)])
                m = F_.grid_sample(torch.from_numpy(ms).to(dev)[None], grid, mode="bilinear", align_corners=False)[0]
                good_t, skin_t, hair_t, neck_t = (m[0] > 0.99).float(), m[1] > 0.99, m[2] > 0.99, m[3] > 0.5
            else:
                good_t = torch.ones_like(dz)
                skin_t = hair_t = neck_t = torch.zeros_like(visible)
            # colour: original photo if available, else the crop
            if V["full"] is not None:
                img, A = V["full"], torch.from_numpy(V["A"]).float().to(dev)
                H, W = img.shape[:2]
                fx = tpx[..., 0] * A[0, 0] + A[0, 2]
                fy = tpx[..., 1] * A[1, 1] + A[1, 2]
                g2 = torch.stack([fx / W * 2 - 1, fy / H * 2 - 1], -1)[None]
            else:
                img, g2 = V["crop"], grid
            inside = (g2[0, ..., 0].abs() < 0.995) & (g2[0, ..., 1].abs() < 0.995) & \
                     (grid[0, ..., 0].abs() < 0.995) & (grid[0, ..., 1].abs() < 0.995)
            im = torch.from_numpy(np.ascontiguousarray(img)).to(dev).permute(2, 0, 1)[None].float() / 255
            col = F_.grid_sample(im, g2, mode="bicubic", align_corners=False)[0].clamp(0, 1)   # (3,H,W)
            viewdir = -tpos / (tpos.norm(dim=-1, keepdim=True) + 1e-9)
            tn = tn / (tn.norm(dim=-1, keepdim=True) + 1e-9)
            cosang = (tn * viewdir).sum(-1).clamp(min=0)
            w = ((cosang - 0.2) / 0.8).clamp(min=0) ** 2 * view_prior[i] * good_t * inside * visible * covered
            if i != ref_view:
                # eyeballs + eyelids from the reference (front) view only: the other views have another gaze and
                # their eyelid/iris pixels land torn and dark on the shared eyelid geometry. Feathered so the
                # side views still fill the outer corners the front view sees badly.
                w = w * (~t_eye) * (1 - EYE_SIDE_SUPPRESS * t_eyereg)
            if bottom_idx is not None and i == bottom_idx:
                # no face parsing for this photo: restrict to the down-facing region, drop grazing angles
                w = w * t_down * (cosang > BOTTOM_MIN_COS)
                skin_t = torch.ones_like(visible)
            cols.append(col); wts.append(w); skin.append(skin_t & (w > 0))
            hairm.append(hair_t & (w > 0)); neckm.append(neck_t & (w > 0))
        torch.cuda.synchronize(); tl["project"] = time.time() - tb - tl["load"]
        C = torch.stack(cols)                                   # (n,3,H,W)
        Wt = torch.stack(wts)[:, None]                          # (n,1,H,W)
        if bottom_idx is not None:                              # bottom photo wins where it is used
            b_on = (Wt[bottom_idx] > 0).float()
            for j in range(n):
                if j != bottom_idx:
                    Wt[j] = Wt[j] * (1 - BOTTOM_SUPPRESS * t_down[None] * b_on)
        # ---- person's skin / hair colour (fill for unseen texels) + drop dark neck pixels (lanyard, shadow)
        def _median(masks):
            px = torch.cat([C[j][:, masks[j]] for j in range(n)], 1)
            return px.median(1).values if px.shape[1] > 500 else None
        skin_med = _median([skin[j] if j == ref_view else torch.zeros_like(skin[j]) for j in range(n)])
        if skin_med is None:
            skin_med = _median(skin)
        if skin_med is None:
            skin_med = torch.tensor([0.78, 0.6, 0.5], device=dev)
        hair_med = _median(hairm)
        if hair_med is None:
            hair_med = skin_med
        LUM = torch.tensor([0.299, 0.587, 0.114], device=dev)[:, None, None]
        lum_skin = float((skin_med[:, None, None] * LUM).sum())
        for j in range(n):
            dark = neckm[j] & ((C[j] * LUM).sum(0) < 0.6 * lum_skin)
            Wt[j, 0][dark] = 0
        # ---- gain matching: each view scaled per channel to agree with the views already matched (ref first)
        order = sorted(range(n), key=lambda j: (abs(j - ref_view), j))
        done_num = C[ref_view] * Wt[ref_view]
        done_w = Wt[ref_view].clone()
        gains = [[1.0, 1.0, 1.0] for _ in range(n)]
        lo = lambda x: F_.avg_pool2d(x[None], 8)[0]
        for j in order[1:]:
            ov = ((Wt[j] > 0.05) & (done_w > 0.05)).float()
            ov = ov * skin[j][None].float()
            if ov.sum() > 2000:
                ref_c = (done_num / done_w.clamp(min=1e-6))
                g = ((ref_c * ov).sum((1, 2)) / ((C[j] * ov).sum((1, 2)) + 1e-6)).clamp(0.75, 1.33)
                C[j] = (C[j] * g[:, None, None]).clamp(0, 1)
                gains[j] = [round(float(x), 3) for x in g]
            done_num = done_num + C[j] * Wt[j]
            done_w = done_w + Wt[j]
        # ---- per-view hole fill so the pyramids do not pull in black, then multi-band blend
        valid = (Wt > 0).float()
        C = self._push_pull(C, valid)
        sharp = Wt ** 4
        sharp = sharp / sharp.sum(0, keepdim=True).clamp(min=1e-12) * valid
        bands, Gc, Gw = [], C, sharp
        LEVELS = 6
        for l in range(LEVELS):
            if l < LEVELS - 1:
                Cn = self._down(Gc)
                Lc = Gc - self._up(Cn, Gc.shape[-2:])
            else:
                Lc = Gc
            bands.append((Gw * Lc).sum(0) / Gw.sum(0).clamp(min=1e-6))
            if l < LEVELS - 1:
                Gc, Gw = Cn, self._down(Gw)
        out = bands[-1]
        for l in range(LEVELS - 2, -1, -1):
            out = self._up(out[None], bands[l].shape[-2:])[0] + bands[l]
        seen = (Wt.sum(0) > 1e-4).float()                       # (1,H,W)
        # unseen texels: person's hair colour on the scalp / back of the head, skin colour elsewhere; the
        # residual to the seen colours is pushed into the holes and fades out with distance (weak 0-prior)
        base = (t_hair[None] * hair_med[:, None, None] + (1 - t_hair[None]) * skin_med[:, None, None])
        resid = self._push_pull(((out.clamp(0, 1) - base) * seen)[None], (seen + FILL_PRIOR * (1 - seen))[None])[0]
        # feathered transition: texels seen only at grazing angles (tiny total weight) fade into the fill, so the
        # seen/unseen border (under the chin, behind the ears) is a soft blend, not a jagged cut-out
        alpha = (Wt.sum(0) / SEEN_FEATHER).clamp(0, 1)
        alpha = F_.avg_pool2d(alpha[None], 5, 1, 2)[0] * seen
        out = alpha * out + (1 - alpha) * (base + resid)
        tex = (out.permute(1, 2, 0).clamp(0, 1) * 255 + 0.5).byte().cpu().numpy()
        tl["blend"] = time.time() - tb - tl["load"] - tl["project"]
        coverage = float((seen[0] * covered).sum() / covered.sum())
        self.last_bake_info = {"skin_rgb": [round(float(x), 3) for x in skin_med],
                               "hair_rgb": [round(float(x), 3) for x in hair_med], "gains": gains, "ref_view": ref_view, "full_res": [v["full"] is not None for v in views],
                               "seconds": {k: round(v, 3) for k, v in tl.items()}}
        # rasterised row 0 = uv v=0 (bottom of the image in glTF/OBJ terms) -> flip to image rows
        return np.ascontiguousarray(tex[::-1]), coverage, n

    # ------------------------------------------------------------------ export mesh
    def head_mesh(self, tracking_dir, ref_view=None):
        """Vertices (FLAME order, metres, +Y up, +Z forward) of the exported head.

        canonical.ply is shape-only: zero expression, eyelids and gaze, i.e. a generic wide-open stare. With
        EXPORT_EXPRESSION the reference (front) view's fitted mesh is used instead - the person's own eyelids,
        gaze and resting face exactly as photographed (the texture was baked on it) - with the head pose removed
        by a robust rigid fit onto canonical.ply (same frame/axes/scale)."""
        self.last_mesh_info = None
        canon = np.asarray(trimesh.load(f"{tracking_dir}/mesh/canonical.ply", process=False).vertices, np.float64)
        mp = f"{tracking_dir}/mesh/{ref_view:05d}.ply" if ref_view is not None else None
        if not EXPORT_EXPRESSION or mp is None or not os.path.exists(mp):
            return canon
        posed = np.asarray(trimesh.load(mp, process=False).vertices, np.float64)
        sel = np.arange(EYEBALL_START)                   # eyeballs rotate with gaze -> not used for the fit
        w = np.ones(len(sel))
        for _ in range(4):                               # IRLS: expression-moved vertices get down-weighted
            R, t = _kabsch(posed[sel], canon[sel], w)
            res = np.linalg.norm(posed[sel] @ R.T + t - canon[sel], axis=1)
            w = 1.0 / np.maximum(res, 5e-4)
        out = posed @ R.T + t
        self.last_mesh_info = {"expression_rms_mm": round(float(np.sqrt((res ** 2).mean()) * 1000), 2),
                               "expression_max_mm": round(float(res.max() * 1000), 2)}
        return out

    # ------------------------------------------------------------------ P6 export
    def export(self, tracking_dir, pre_dir, out_dir, meta_extra=None, view_names=None, bottom_path=None):
        os.makedirs(out_dir, exist_ok=True)
        T = {}
        t = time.time()
        prior = None
        if view_names:
            prior = [{"front": 1.5, "right_45": 1.0, "left_45": 1.0}.get(v, 0.6) for v in view_names]
        ref = view_names.index("front") if view_names and "front" in view_names else None
        views = list(self._views(tracking_dir, pre_dir))
        if ref is None and views:
            ref = int(np.argmax(prior)) if prior else len(views) // 2
        canon = self.head_mesh(tracking_dir, ref)
        hair = None
        if self.hair is not None:
            try:
                d, hair = self.hair.fit(views, ref_verts=canon)
                if d.max() > 0:
                    for V in views:
                        V["verts"] = V["verts"] + d[:, None] * _vertex_normals(V["verts"], self.flame_faces)
                    canon = canon + d[:, None] * _vertex_normals(canon, self.flame_faces)
            except Exception as e:                  # never fail a job because of the refinement
                print("[Exporter] hair volume skipped:", repr(e))
                hair = {"error": repr(e)}
        nose = None
        if self.nose is not None:
            try:
                dn, nose = self.nose.fit(views, pre_dir, ref_verts=canon)
                for V in views:
                    V["verts"] = V["verts"] + dn
                canon = canon + dn
            except Exception as e:                  # never fail a job because of the refinement
                print("[Exporter] nose refinement skipped:", repr(e))
                nose = {"error": repr(e)}
        bottom_idx, binfo = None, None
        if bottom_path:                             # optional from-below photo: texture only, never fails the job
            try:
                import bottom_view
                from validate import _detect
                bv, binfo = bottom_view.make_view(views, bottom_path, self.glctx, self.flame_faces, _detect, ref)
                if bv is not None:
                    views.append(bv)
                    bottom_idx = len(views) - 1
                    prior = list(prior if prior else [1.0] * (len(views) - 1)) + [BOTTOM_PRIOR]
            except Exception as e:
                print("[Exporter] bottom photo skipped:", repr(e))
                binfo = {"used": False, "reason": f"error: {e!r}"}
            print("[Exporter] bottom view:", binfo, flush=True)
        T["p4_refine"] = time.time() - t
        t = time.time()
        hairness = self.hair._weights(canon) if self.hair is not None else None
        tex, coverage, n_views = self.bake_texture(tracking_dir, pre_dir, view_prior=prior, ref_view=ref, views=views,
                                                   hairness=hairness, bottom_idx=bottom_idx, canon=canon)
        if bottom_idx is not None:
            n_views -= 1                          # n_views counts the fitted views only
        T["p5_texture"] = time.time() - t

        t = time.time()
        v_glb = canon[self.glb_map]
        img = Image.fromarray(tex)
        img.format = "JPEG"                       # trimesh keeps JPEG (PNG of a 2048 map: ~1.5 s, 3x the bytes)
        img.save = lambda f, format=None, **k: Image.Image.save(img, f, format="JPEG", quality=JPEG_QUALITY)
        mat = trimesh.visual.material.PBRMaterial(baseColorTexture=img, metallicFactor=0.0,
                                                  roughnessFactor=0.8, name="skin")
        vis = trimesh.visual.TextureVisuals(uv=self.glb_uv, material=mat)
        mesh = trimesh.Trimesh(v_glb, self.glb_faces, visual=vis, process=False, validate=False)
        mesh.vertex_normals  # computed -> exported as NORMAL
        scene = trimesh.Scene()
        scene.add_geometry(mesh, geom_name="head", node_name="head")
        glb = f"{out_dir}/model.glb"
        with open(glb, "wb") as fh:
            fh.write(scene.export(file_type="glb"))
        # read back and verify the vertex order (spec §4)
        back = trimesh.load(glb, process=False, force="mesh")
        if back.vertices.shape != v_glb.shape or np.abs(back.vertices - v_glb).max() > 1e-6:
            raise RuntimeError("GLB vertex order changed on export")

        if self.regions is not None:
            reg = self.regions.remap_to_glb(self.regions.build_regions(canon, self.flame_faces), self.glb_map)
            try:
                reg_meas = self.regions.measurements(canon)
            except Exception:
                reg_meas = None
        else:
            reg = {"schema_version": "0.3", "units": "m", "axes": {"up": "+Y", "forward": "+Z", "right": "-X"}, "tools": []}
            reg_meas = None
        with open(f"{out_dir}/regions.json", "w") as fh:
            json.dump(reg, fh)
        T["p6_export"] = time.time() - t

        meta = {"schema_version": "0.3", "scale_to_mm": 1000, "n_vertices_glb": int(len(v_glb)),
                "n_vertices_flame": int(len(canon)), "texture_coverage": round(coverage, 3), "n_views": n_views,
                "texture": {"size": TEX_SIZE, **{k: v for k, v in self.last_bake_info.items()}},
                "export_mesh": dict(self.last_mesh_info, source="front_expression") if self.last_mesh_info
                else {"source": "canonical"}, "hair_volume": hair, "nose_refine": nose}
        if binfo is not None:
            meta["bottom_view"] = binfo
        if reg_meas is not None:
            meta["measurements"] = reg_meas
        meta.update(meta_extra or {})
        meta.setdefault("stage_seconds", {}).update({k: round(v, 2) for k, v in T.items()})
        with open(f"{out_dir}/meta.json", "w") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=1)
        return {"model": glb, "regions": f"{out_dir}/regions.json", "meta": f"{out_dir}/meta.json", "times": T,
                "texture": tex}


if __name__ == "__main__":
    import sys
    ex = Exporter()
    t = time.time()
    r = ex.export(sys.argv[1], sys.argv[2], sys.argv[3])
    Image.fromarray(r["texture"]).save(f"{sys.argv[3]}/texture.png")
    print("export", {k: round(v, 2) for k, v in r["times"].items()}, "total", round(time.time() - t, 2))
