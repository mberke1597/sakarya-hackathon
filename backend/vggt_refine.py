"""VGGT-based refinement of a Pixel3DMM FLAME fit (standalone PROTOTYPE, not wired into the server).

Idea (a simplified, FLAME-topology version of VGGTFace, AAAI'26):
  1. VGGT-1B predicts a depth map + confidence for every input crop (all views in one forward pass).
  2. Every FLAME vertex that is visible in view i is projected with OUR fitted camera; the VGGT depth at
     that pixel gives a 3D point on the same camera ray. VGGT depth is up to scale/shift, so each view's
     VGGT camera-space points are similarity-aligned (robust Umeyama) to the FLAME camera-space vertices on
     the face WITHOUT the nose; the nose is then free to disagree.
  3. Per-vertex offsets d (5023x3) minimise
         sum_ij w_ij (ray_ij . d_j - b_ij)^2  +  lam_lap |L d|^2  +  lam_0 |d|^2      (only region verts move)
     with b_ij the signed ray-depth residual (VGGT minus FLAME). One sparse linear solve, < 0.5 s.
  4. canonical + d (and every posed mesh + d) -> SAME 5023 vertices / order, so regions.json stays valid.

CLI (WSL, env p3dmm or vggt; VGGT repo at ~/vggt is imported via sys.path, nothing is pip-installed):
    python vggt_refine.py TRACKING_DIR PREPROCESSED_DIR OUT_DIR [--views 0,1,2,3,4] [--pred preds.npz]
       -> OUT_DIR/canonical_refined.ply, OUT_DIR/vggt_pred.npz, OUT_DIR/refine_stats.json

Python:
    from vggt_refine import VGGTRunner, refine
    runner = VGGTRunner()                    # load once (~2.3 GB VRAM in bf16; or keep_on_cpu=True)
    res = refine(tracking_dir, pre_dir, runner=runner)
    res["canonical"]  # (5023,3) refined, metres
"""
import os
import sys
import glob
import json
import time
import argparse

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
VGGT_REPO = os.path.expanduser(os.environ.get("VGGT_REPO", "~/vggt"))
VGGT_WEIGHTS = os.path.expanduser(os.environ.get("VGGT_WEIGHTS", "~/vggt_weights/model.pt"))
ASSETS = os.path.join(HERE, "assets", "flame_nose_assets.npz")
VGGT_SIZE = 518

# face-parsing labels (facer celebm) that belong to the face silhouette
FACE_LABELS = (2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13)


# ============================================================================ VGGT
class VGGTRunner:
    """VGGT-1B with the aggregator in bf16 and fp32 camera/depth heads (point + track heads dropped)."""

    def __init__(self, weights=VGGT_WEIGHTS, dtype="bf16", keep_on_cpu=False, point_head=False):
        import torch
        if VGGT_REPO not in sys.path:
            sys.path.insert(0, VGGT_REPO)
        from vggt.models.vggt import VGGT
        self.torch = torch
        self.dt = torch.bfloat16 if dtype == "bf16" else torch.float16
        t0 = time.time()
        sd = self._slim_state_dict(weights, point_head)
        _lin = torch.linspace                                # DINOv2 init calls linspace(...).item(): keep it on CPU
        torch.linspace = lambda *a, **k: _lin(*a, **{**k, "device": "cpu"})
        try:
            with torch.device("meta"):                       # no 5 GB fp32 init on the CPU (WSL has ~10 GB RAM)
                m = VGGT(enable_track=False, enable_point=point_head)
        finally:
            torch.linspace = _lin
        m.load_state_dict(sd, strict=True, assign=True)
        del sd
        from vggt.models.aggregator import _RESNET_MEAN, _RESNET_STD
        for name, value in (("_resnet_mean", _RESNET_MEAN), ("_resnet_std", _RESNET_STD)):
            m.aggregator.register_buffer(name, torch.tensor(value).view(1, 1, 3, 1, 1), persistent=False)
        bad = [n for n, t in list(m.named_parameters()) + list(m.named_buffers()) if t.is_meta]
        assert not bad, f"uninitialised tensors: {bad[:5]}"
        m.eval()
        m.aggregator.to(self.dt)
        agg = m.aggregator.forward
        dt = self.dt

        def agg_fwd(images):
            out, ps = agg(images.to(dt))
            return [o.float() if o is not None else None for o in out], ps
        m.aggregator.forward = agg_fwd
        if keep_on_cpu:
            for p in m.parameters():
                p.data = p.data.pin_memory()
        else:
            m.cuda()
        self.model = m
        self.on_gpu = not keep_on_cpu
        self.load_s = time.time() - t0

    def _slim_state_dict(self, weights, point_head):
        """model.pt (5 GB fp32, all heads) -> cached <name>_slim_<dtype>[_pt].pt: track head dropped, point head
        dropped unless asked, aggregator in bf16/fp16 (~2.3 GB). First call writes the cache, later calls mmap it."""
        torch = self.torch
        tag = "bf16" if self.dt == torch.bfloat16 else "fp16"
        slim = weights[:-3] + f"_slim_{tag}{'_pt' if point_head else ''}.pt"
        if os.path.exists(slim):
            return torch.load(slim, map_location="cpu", mmap=True, weights_only=True)
        sd = torch.load(weights, map_location="cpu", mmap=True, weights_only=True)
        sd = {k: (v.to(self.dt) if k.startswith("aggregator.") and v.is_floating_point() else v.clone())
              for k, v in sd.items() if not k.startswith("track_head") and (point_head or not k.startswith("point_head"))}
        torch.save(sd, slim + ".tmp")
        os.replace(slim + ".tmp", slim)
        return sd

    def __call__(self, images_uint8):
        """images_uint8: list of HxWx3 uint8 (square crops). Returns dict of numpy arrays at 518x518."""
        torch = self.torch
        from vggt.utils.pose_enc import pose_encoding_to_extri_intri
        t0 = time.time()
        moved = False
        if not self.on_gpu:
            self.model.cuda(non_blocking=True); moved = True
        import cv2
        x = np.stack([cv2.resize(im, (VGGT_SIZE, VGGT_SIZE), interpolation=cv2.INTER_CUBIC) for im in images_uint8])
        x = torch.from_numpy(x).cuda().permute(0, 3, 1, 2).float().div_(255).clamp_(0, 1)
        with torch.no_grad(), torch.autocast("cuda", dtype=self.dt):
            pred = self.model(x)
        extr, intr = pose_encoding_to_extri_intri(pred["pose_enc"], (VGGT_SIZE, VGGT_SIZE))
        out = dict(extrinsic=extr[0].float().cpu().numpy(), intrinsic=intr[0].float().cpu().numpy(),
                   depth=pred["depth"][0, ..., 0].float().cpu().numpy(),
                   depth_conf=pred["depth_conf"][0].float().cpu().numpy())
        if "world_points" in pred:
            out["world_points"] = pred["world_points"][0].float().cpu().numpy()
            out["world_points_conf"] = pred["world_points_conf"][0].float().cpu().numpy()
        del pred, x
        if moved:
            self.model.cpu()
        torch.cuda.empty_cache()
        out["time_s"] = time.time() - t0
        return out


# ============================================================================ tracking I/O
def _read_ply(path):
    import trimesh
    m = trimesh.load(path, process=False)
    return np.asarray(m.vertices, np.float64), np.asarray(m.faces, np.int64)


def _write_ply(path, v, f):
    import trimesh
    trimesh.Trimesh(v, f, process=False).export(path)


def _rot6d_to_matrix(d6):
    """numpy port of pytorch3d.transforms.rotation_6d_to_matrix (rows b1, b2, b3) -> no pytorch3d needed."""
    a1, a2 = d6[..., :3], d6[..., 3:]
    b1 = a1 / np.linalg.norm(a1, axis=-1, keepdims=True)
    b2 = a2 - (b1 * a2).sum(-1, keepdims=True) * b1
    b2 = b2 / np.linalg.norm(b2, axis=-1, keepdims=True)
    return np.stack([b1, b2, np.cross(b1, b2)], -2)


def camera_from_ckpt(ckpt, img_size):
    """world(FLAME object)->cam 4x4 (OpenCV) and K for an img_size crop (same as overlay.camera_from_ckpt)."""
    head_R = _rot6d_to_matrix(np.asarray(ckpt["flame"]["R"], np.float64))[0]
    head_t = np.squeeze(ckpt["flame"]["t"])
    f2w = np.eye(4); f2w[:3, :3] = head_R; f2w[:3, 3] = head_t
    w2c = np.eye(4); w2c[:3, :3] = ckpt["camera"]["R_base_0"][0]; w2c[:3, 3] = ckpt["camera"]["t_base_0"][0]
    f2c = np.diag([1, -1, -1, 1]) @ w2c @ f2w
    s = img_size / 256.0
    fl = ckpt["camera"]["fl"][0, 0] * 256
    pp = ckpt["camera"]["pp"][0] * (256 / 2 + 0.5) + 256 / 2 + 0.5
    K = np.array([[fl * s, 0, pp[0] * s], [0, fl * s, pp[1] * s], [0, 0, 1]])
    return f2c, K


def load_tracking(tracking_dir, pre_dir, views=None):
    import torch
    from PIL import Image
    canon, faces = _read_ply(f"{tracking_dir}/mesh/canonical.ply")
    out = []
    for mp in sorted(p for p in glob.glob(f"{tracking_dir}/mesh/*.ply") if "canonical" not in p):
        idx = os.path.basename(mp)[:-4]
        if views is not None and int(idx) not in views:
            continue
        ck = torch.load(f"{tracking_dir}/checkpoint/{idx}.frame", map_location="cpu", weights_only=False)
        img = np.asarray(Image.open(f"{pre_dir}/cropped/{idx}.jpg").convert("RGB"))
        seg = np.asarray(Image.open(f"{pre_dir}/seg_og/{idx}.png"))
        if seg.ndim == 3:
            seg = seg[..., 0]
        f2c, K = camera_from_ckpt(ck, img.shape[0])
        out.append(dict(idx=idx, posed=_read_ply(mp)[0], f2c=f2c, K=K, img=img, seg=seg))
    return canon, faces, out


# ============================================================================ geometry helpers
def rasterize_depth(vc, faces, K, H, W):
    """Tiny CPU z-buffer (camera-space verts vc, OpenCV). Returns HxW depth (inf = empty)."""
    uv = vc @ K.T
    uv = uv[:, :2] / uv[:, 2:3]
    z = vc[:, 2]
    zb = np.full((H, W), np.inf)
    tri = uv[faces]                                      # F,3,2
    n = np.cross(vc[faces[:, 1]] - vc[faces[:, 0]], vc[faces[:, 2]] - vc[faces[:, 0]])
    front = (n * vc[faces].mean(1)).sum(1) < 0
    lo = np.floor(tri.min(1)).astype(int); hi = np.ceil(tri.max(1)).astype(int)
    for fi in np.nonzero(front)[0]:
        x0, y0 = max(lo[fi, 0], 0), max(lo[fi, 1], 0)
        x1, y1 = min(hi[fi, 0], W - 1), min(hi[fi, 1], H - 1)
        if x1 < x0 or y1 < y0:
            continue
        a, b, c = tri[fi]
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l2 = 1 - l0 - l1
        inside = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        if not inside.any():
            continue
        zz = l0 * z[faces[fi, 0]] + l1 * z[faces[fi, 1]] + l2 * z[faces[fi, 2]]
        sub = zb[y0:y1 + 1, x0:x1 + 1]
        upd = inside & (zz < sub)
        sub[upd] = zz[upd]
    return zb


_BARY = {}


def _bary(n):
    if n not in _BARY:
        b = [(i / n, j / n, 1 - (i + j) / n) for i in range(n + 1) for j in range(n + 1 - i)]
        _BARY[n] = np.array(b)
    return _BARY[n]


def splat_depth(vc, faces, K, H, W, grid=192, sub=6, erode=False):
    """Fast (~20 ms) approximate z-buffer for VISIBILITY only: (sub+1)(sub+2)/2 barycentric samples per triangle
    splatted (min depth) on a grid x grid raster. Returns a function uv(pixels at HxW) -> front depth."""
    import cv2
    tri = vc.astype(np.float32)[faces]                     # F,3(corner),3(xyz)
    pts = (_bary(sub).astype(np.float32) @ tri).reshape(-1, 3)
    uv = pts @ K.T
    uv = uv[:, :2] / uv[:, 2:3]
    gx = np.clip((uv[:, 0] * grid / W).astype(int), 0, grid - 1)
    gy = np.clip((uv[:, 1] * grid / H).astype(int), 0, grid - 1)
    zb = np.full(grid * grid, np.inf, np.float32)
    np.minimum.at(zb, gy * grid + gx, pts[:, 2].astype(np.float32))
    zb = zb.reshape(grid, grid)
    if erode:
        zb = cv2.erode(zb, np.ones((3, 3), np.uint8))

    def lookup(q):
        x = np.clip((q[:, 0] * grid / W).astype(int), 0, grid - 1)
        y = np.clip((q[:, 1] * grid / H).astype(int), 0, grid - 1)
        return zb[y, x]
    return lookup


def vertex_normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def bilinear(img, uv):
    H, W = img.shape[:2]
    x = np.clip(uv[:, 0] - 0.5, 0, W - 1.001); y = np.clip(uv[:, 1] - 0.5, 0, H - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = x - x0; fy = y - y0
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy)
            + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)


def umeyama(A, B, w):
    """B ~ s R A + t (weighted)."""
    w = w / w.sum()
    ma = (w[:, None] * A).sum(0); mb = (w[:, None] * B).sum(0)
    Ac = A - ma; Bc = B - mb
    C = (w[:, None] * Bc).T @ Ac
    U, S, Vt = np.linalg.svd(C)
    D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U @ Vt))
    R = U @ D @ Vt
    var = (w * (Ac ** 2).sum(1)).sum()
    s = np.trace(np.diag(S) @ D) / var
    return s, R, mb - s * R @ ma


def robust_umeyama(A, B, w, iters=6, c=0.003):
    """IRLS with Cauchy weights (c in metres)."""
    ww = w.copy()
    for _ in range(iters):
        s, R, t = umeyama(A, B, ww)
        r = np.linalg.norm((s * A @ R.T + t) - B, axis=1)
        ww = w / (1 + (r / c) ** 2)
    return s, R, t, r


def uniform_laplacian(nv, faces):
    import scipy.sparse as sp
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv)).tocsr()
    A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel()
    return sp.diags(np.ones(nv)) - sp.diags(1 / np.maximum(deg, 1)) @ A, A


def grow(mask, adj, rings):
    m = mask.copy()
    for _ in range(rings):
        m = m | (adj @ m.astype(float) > 0)
    return m


# ============================================================================ main algorithm
EXACT_RASTER = False       # True: exact (slow, ~0.5 s/view) CPU z-buffer for visibility; False: splat (~5 ms)


def _project_view(v, verts, faces, S, vis_from=None):
    """Project verts (FLAME object frame) of one view at resolution S: cam pts, pixels, visibility, cos.
    vis_from: reuse a visibility mask (offsets are a few mm -> occlusion does not change; saves the z-buffer)."""
    H = v["img"].shape[0]
    Ks = v["K"].copy(); Ks[:2] *= S / H
    vc = verts @ v["f2c"][:3, :3].T + v["f2c"][:3, 3]
    uv = vc @ Ks.T; uv = uv[:, :2] / uv[:, 2:3]
    n = vertex_normals(vc, faces)
    ray = vc / np.linalg.norm(vc, axis=1, keepdims=True)
    cos = -(n * ray).sum(1)
    inb = (uv[:, 0] > 2) & (uv[:, 0] < S - 3) & (uv[:, 1] > 2) & (uv[:, 1] < S - 3)
    if vis_from is not None:
        return vc, uv, vis_from & inb & (cos > 0.05), cos, ray
    zs = np.full(len(vc), -np.inf)
    if EXACT_RASTER:
        zb = rasterize_depth(vc, faces, Ks, S, S)
        zs[inb] = bilinear(np.where(np.isfinite(zb), zb, 1e3), uv[inb])
    else:
        zs[inb] = splat_depth(vc, faces, Ks, S, S)(uv[inb])
    vis = inb & (cos > 0.05) & (vc[:, 2] < zs + 0.003)
    return vc, uv, vis, cos, ray


def _vggt_cam_points(pred, i, uv):
    D = bilinear(pred["depth"][i], uv)
    Kv = pred["intrinsic"][i]
    return np.stack([(uv[:, 0] - Kv[0, 2]) / Kv[0, 0], (uv[:, 1] - Kv[1, 2]) / Kv[1, 1], np.ones(len(uv))], 1) * D[:, None]


def _discontinuity(depth, k=5):
    """Local depth range (max-min over k x k) -> large at silhouettes / occlusion boundaries."""
    import cv2
    ker = np.ones((k, k), np.uint8)
    return cv2.dilate(depth, ker) - cv2.erode(depth, ker)


def correspondences(views, faces, pred, align_mask, robust_c=0.003):
    """Per view: robust similarity VGGT-cam -> FLAME-cam fitted on align_mask verts (face w/o nose)."""
    S = pred["depth"].shape[1]
    res = []
    for i, v in enumerate(views):
        vc, uv, vis, cos, ray = _project_view(v, v["posed"], faces, S)
        Q = _vggt_cam_points(pred, i, uv)
        conf = bilinear(pred["depth_conf"][i], uv)
        disc = bilinear(_discontinuity(pred["depth"][i]), uv) / max(np.median(pred["depth"][i]), 1e-6)
        sel = vis & align_mask & (cos > 0.3) & (disc < 0.03)
        w = np.clip(cos, 0, 1) ** 2 * np.log1p(conf)
        s, R, t, _ = robust_umeyama(Q[sel], vc[sel], w[sel], c=robust_c)
        Qa = s * Q @ R.T + t
        r_all = np.linalg.norm(Qa - vc, axis=1)
        res.append(dict(vis=vis, vc=vc, Q=Qa, ray=ray, cos=cos, conf=conf, w=w, uv=uv, sim=(s, R, t),
                        align_rms_mm=float(np.sqrt(np.average(r_all[sel] ** 2, weights=w[sel])) * 1000),
                        align_med_mm=float(np.median(r_all[sel]) * 1000), n_align=int(sel.sum())))
    return res


def _constraints(V, C, pred, faces, offsets, movable, min_cos, gate_m, disc_max):
    """Scalar ray-depth constraints for the CURRENT mesh (posed + offsets): rows (vertex, ray_obj, b, w)."""
    S = pred["depth"].shape[1]
    J, RY, B, W = [], [], [], []
    for i, (v, c) in enumerate(zip(V, C)):
        vc, uv, vis, cos, ray = _project_view(v, v["posed"] + offsets, faces, S, vis_from=c["vis"])
        s, R, t = c["sim"]
        Q = s * _vggt_cam_points(pred, i, uv) @ R.T + t
        conf = bilinear(pred["depth_conf"][i], uv)
        disc = bilinear(_discontinuity(pred["depth"][i]), uv) * s
        b = ((Q - vc) * ray).sum(1)                       # + = VGGT surface farther along the ray than the mesh
        ok = vis & movable & (cos > min_cos) & (np.abs(b) < gate_m) & (disc < disc_max) & np.isfinite(b)
        j = np.nonzero(ok)[0]
        J.append(j); RY.append(ray[j] @ v["f2c"][:3, :3]); B.append(b[j] + (ray[j] @ v["f2c"][:3, :3] * offsets[j]).sum(1))
        W.append((np.clip(cos, 0, 1) ** 2 * np.log1p(conf))[j])
    return np.concatenate(J), np.concatenate(RY), np.concatenate(B), np.concatenate(W)


def refine(tracking_dir, pre_dir, runner=None, pred=None, views=None, region="nose", rings=4,
           lam_lap=30.0, lam_0=0.02, max_offset_mm=4.0, min_cos=0.25, robust_mm=1.5, gate_mm=8.0,
           disc_mm=6.0, outer=3, verbose=True, loaded=None):
    """Returns dict(canonical, posed{idx: verts}, offsets, stats, pred, ...). Same vertex count/order as input.
    loaded=(canonical, faces, views) skips reading tracking_dir/pre_dir (views as returned by load_tracking)."""
    import scipy.sparse as sp
    import scipy.sparse.linalg as spla
    t0 = time.time()
    A = dict(np.load(ASSETS))
    canon, faces, V = loaded if loaded is not None else load_tracking(tracking_dir, pre_dir, views)
    t_load = time.time() - t0
    nv = len(canon)
    if pred is None:
        pred = runner([v["img"] for v in V])
    t_vggt = time.time() - t0 - t_load
    L, adj = uniform_laplacian(nv, faces)

    nose = np.zeros(nv, bool); nose[A["nose"]] = True
    face = np.zeros(nv, bool); face[A["face"]] = True
    lips = np.zeros(nv, bool); lips[A["lips"]] = True
    align_mask = face & ~grow(nose, adj, 2) & ~grow(lips, adj, 1)
    C = correspondences(V, faces, pred, align_mask)
    movable = (grow(nose, adj, rings) & (face | nose)) if region == "nose" else (face | nose)

    # offsets along the canonical vertex normal only: d_j = a_j * n_j (tangential sliding does not change shape
    # and is badly constrained by 3-5 rays) -> one unknown per movable vertex, scalar Laplacian on a.
    nrm = vertex_normals(canon, faces)
    mv = np.nonzero(movable)[0]
    col = -np.ones(nv, int); col[mv] = np.arange(len(mv))
    n = len(mv)
    Lm = L[mv][:, mv].tocsr()                                # fixed neighbours have a = 0
    LtL = (Lm.T @ Lm).tocsr()
    off = np.zeros((nv, 3))
    cap = max_offset_mm / 1000
    a = np.zeros(n)
    for outer_it in range(outer):                          # re-project the updated mesh, re-sample VGGT depth
        j, ray, b, w = _constraints(V, C, pred, faces, off, movable, min_cos, gate_mm / 1000, disc_mm / 1000)
        coef = (ray * nrm[j]).sum(1)
        Jd = sp.csr_matrix((coef, (np.arange(len(j)), col[j])), shape=(len(j), n))
        wr = w.copy()
        for it in range(4):                                # IRLS (Cauchy) against bad depth samples
            M = Jd.T @ sp.diags(wr) @ Jd + lam_lap * LtL + lam_0 * sp.identity(n)
            a = spla.spsolve(M.tocsc(), Jd.T @ (wr * b))
            r = Jd @ a - b
            wr = w / (1 + (r / (robust_mm / 1000)) ** 2)
        a = np.clip(a, -cap, cap)
        off = np.zeros((nv, 3)); off[mv] = a[:, None] * nrm[mv]

    stats = dict(views=[v["idx"] for v in V], t_load_s=t_load, t_vggt_s=t_vggt, t_solve_s=time.time() - t0 - t_load - t_vggt,
                 n_constraints=int(len(j)), n_movable=int(n))
    per_view = []
    for v, c in zip(V, C):
        sel = c["vis"] & nose & (c["cos"] > min_cos)
        bb = ((c["Q"] - c["vc"]) * c["ray"]).sum(1)
        bb = np.where(np.abs(bb) < gate_mm / 1000, bb, np.nan)
        per_view.append(dict(idx=v["idx"], scale=float(c["sim"][0]), align_rms_mm=c["align_rms_mm"],
                             align_med_mm=c["align_med_mm"], n_align=c["n_align"], nose_n=int(sel.sum()),
                             nose_ray_resid_mean_mm=float(np.nanmean(bb[sel]) * 1000) if sel.any() else None,
                             nose_ray_resid_medabs_mm=float(np.nanmedian(np.abs(bb[sel])) * 1000) if sel.any() else None))
    stats["per_view"] = per_view
    stats["offset_nose_mean_mm"] = float(np.linalg.norm(off[nose], axis=1).mean() * 1000)
    stats["offset_nose_normal_mean_mm"] = float((off[nose] * nrm[nose]).sum(1).mean() * 1000)
    stats["offset_nose_max_mm"] = float(np.linalg.norm(off[nose], axis=1).max() * 1000)
    stats["offset_tip_mm"] = (off[3564] * 1000).round(3).tolist()
    if verbose:
        print(json.dumps(stats, indent=1))
    posed = {v["idx"]: v["posed"] + off for v in V}
    return dict(canonical=canon + off, faces=faces, offsets=off, posed=posed, stats=stats, pred=pred, corr=C, views=V)


def save_refined(res, out_dir, tracking_dir=None):
    os.makedirs(out_dir, exist_ok=True)
    _write_ply(f"{out_dir}/canonical_refined.ply", res["canonical"], res["faces"])
    with open(f"{out_dir}/refine_stats.json", "w") as f:
        json.dump(res["stats"], f, indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("tracking_dir"); ap.add_argument("pre_dir"); ap.add_argument("out_dir")
    ap.add_argument("--views", default=None, help="comma list of view indices, e.g. 1,2,3")
    ap.add_argument("--pred", default=None, help="reuse a saved vggt_pred.npz (skips VGGT)")
    ap.add_argument("--region", default="nose", choices=["nose", "face"])
    ap.add_argument("--lam_lap", type=float, default=30.0)
    a = ap.parse_args()
    views = [int(x) for x in a.views.split(",")] if a.views else None
    os.makedirs(a.out_dir, exist_ok=True)
    pred = dict(np.load(a.pred)) if a.pred else None
    runner = None
    if pred is None:
        import torch
        runner = VGGTRunner()
        print(f"[vggt] load {runner.load_s:.1f}s VRAM {torch.cuda.memory_allocated() / 2**30:.2f} GiB")
        torch.cuda.reset_peak_memory_stats()
    res = refine(a.tracking_dir, a.pre_dir, runner=runner, pred=pred, views=views, region=a.region, lam_lap=a.lam_lap)
    if runner is not None:
        import torch
        print(f"[vggt] inference {res['pred']['time_s']:.2f}s peak {torch.cuda.max_memory_allocated() / 2**30:.2f} GiB")
        np.savez_compressed(f"{a.out_dir}/vggt_pred.npz", **{k: v for k, v in res["pred"].items() if k != "time_s"})
    save_refined(res, a.out_dir)
