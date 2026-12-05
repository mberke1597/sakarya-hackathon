"""Optional from-below photo (texture only, never part of the fit).

    view, info = make_view(views, photo_path, glctx, faces, detect, ref)

Camera without the tracker: MediaPipe landmarks of the fitted views' full photos are lifted onto each view's
posed mesh (nvdiffrast ray-cast at the landmark pixel) -> 3D points in the mesh frame; the same landmarks on the
bottom photo + solvePnPRansac give its camera. The returned dict has the shape Exporter._views produces
(idx="bottom", verts of the reference view, crop = 1024 letterbox, K, flame2cam OpenCV convention, A, ...).
Returns (None, info) when the photo cannot be aligned safely; info always says why. Never raises.

Env: BOTTOM_REQUIRE_BELOW=0 skips the "camera is below / in front of the head" check (self-consistency tests).
"""
import os, time

import numpy as np
import cv2
import torch
from PIL import Image, ImageOps

import inputs

REQUIRE_BELOW = os.environ.get("BOTTOM_REQUIRE_BELOW", "1") == "1"
MIN_ELEV_DEG = 12.0          # camera must be at least this far below the head centre
MIN_COS = 0.4                # landmark on a surface facing the camera
MIN_POINTS = 40
MIN_INLIER_FRAC = 0.6
MAX_ERR_FRAC = 0.025         # median reprojection error / landmark bbox diagonal
FOCAL_GRID = (0.7, 0.85, 1.0, 1.2, 1.4)
FOCAL_BIAS = 0.85            # f0 wins unless a grid focal lowers the median error by >15%
DS = 1024                    # ray-cast resolution (as in Exporter.bake_texture)


def _normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def _landmarks(detect, img):
    """(468, 2) pixel coords of the largest face, or None."""
    res = detect(img)
    faces = res.face_landmarks or []
    if not faces:
        return None
    h, w = img.shape[:2]
    best = max(faces, key=lambda l: np.ptp([p.x for p in l]) * np.ptp([p.y for p in l]))
    return np.array([[p.x * w, p.y * h] for p in best[:468]], np.float64)


def _lift(V, lm_full, glctx, faces, dr, dev="cuda"):
    """3D mesh-frame point + cos(normal, view dir) under every landmark of one fitted view. (468,3), (468,)"""
    A = V["A"]
    S = V["crop"].shape[0]
    c = (lm_full - A[:, 2]) / np.array([A[0, 0], A[1, 1]])           # crop pixels
    vc = V["verts"] @ V["flame2cam"][:3, :3].T + V["flame2cam"][:3, 3]
    nc = _normals(vc, faces)
    vt = torch.from_numpy(vc).float().to(dev)
    p = vt @ torch.from_numpy(V["K"]).float().to(dev).T
    px, z = p[:, :2] / p[:, 2:3], vt[:, 2:3]
    zmin, zmax = z.min() - 0.01, z.max() + 0.01
    clip = torch.cat([px[:, :1] / S * 2 - 1, px[:, 1:2] / S * 2 - 1, (z - zmin) / (zmax - zmin) * 2 - 1,
                      torch.ones_like(z)], 1)[None].contiguous()
    tri = torch.from_numpy(faces.astype(np.int32)).to(dev)
    rast, _ = dr.rasterize(glctx, clip, tri, (DS, DS))
    attr = torch.cat([torch.from_numpy(V["verts"]).float().to(dev), vt, torch.from_numpy(nc).float().to(dev)], 1)[None]
    img = dr.interpolate(attr.contiguous(), rast, tri)[0][0].cpu().numpy()      # (DS,DS,9)
    cov = (rast[0, ..., 3] > 0).cpu().numpy()
    ix = np.floor(c[:, 0] / S * DS).astype(int)
    iy = np.floor(c[:, 1] / S * DS).astype(int)
    ok = (ix >= 0) & (ix < DS) & (iy >= 0) & (iy < DS)
    ix, iy = np.clip(ix, 0, DS - 1), np.clip(iy, 0, DS - 1)
    ok &= cov[iy, ix]
    a = img[iy, ix]
    pos, n = a[:, 3:6], a[:, 6:9]
    cosang = -(n * pos).sum(1) / (np.linalg.norm(n, axis=1) * np.linalg.norm(pos, axis=1) + 1e-9)
    return a[:, :3], np.where(ok, cosang, -1.0)


def _pnp(obj, pts, f, cx, cy, thr):
    K = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])
    ok, rv, tv, inl = cv2.solvePnPRansac(obj, pts, K, None, iterationsCount=400, reprojectionError=thr,
                                         confidence=0.995, flags=cv2.SOLVEPNP_EPNP)
    if not ok or inl is None or len(inl) < 8:
        return None
    inl = inl[:, 0]
    rv, tv = cv2.solvePnPRefineLM(obj[inl], pts[inl], K, None, rv, tv)
    pr = cv2.projectPoints(obj, rv, tv, K, None)[0][:, 0]
    err = np.linalg.norm(pr - pts, axis=1)
    inl = np.flatnonzero(err < thr)
    return dict(K=K, rv=rv, tv=tv, err=err, inl=inl, med=float(np.median(err)), f=f)


def make_view(views, photo_path, glctx, faces, detect, ref, require_below=None):
    t0 = time.time()
    info = {"used": False, "reason": ""}
    require_below = REQUIRE_BELOW if require_below is None else require_below

    def fail(reason):
        info.update(used=False, reason=reason, seconds=round(time.time() - t0, 2))
        return None, info

    try:
        import nvdiffrast.torch as dr
        faces = np.asarray(faces)
        # ---- 3D landmark positions from the fitted views
        acc, wsum = np.zeros((468, 3)), np.zeros(468)
        for V in views:
            if V.get("full") is None or V.get("A") is None:
                continue
            lm = _landmarks(detect, V["full"])
            if lm is None:
                continue
            P, cs = _lift(V, lm, glctx, faces, dr)
            m = cs > MIN_COS
            acc[m] += P[m] * cs[m, None]
            wsum[m] += cs[m]
        have = wsum > 0
        if have.sum() < MIN_POINTS:
            return fail("too few 3D landmarks from the fitted views")
        obj3d = acc[have] / wsum[have, None]

        # ---- bottom photo
        im = ImageOps.exif_transpose(Image.open(photo_path)).convert("RGB")
        full = np.asarray(im)
        lm_b = _landmarks(detect, full)
        if lm_b is None:
            return fail("no face on the bottom photo")
        lb_info = {}
        crop = np.asarray(inputs.letterbox(im, inputs.SIZE, lb_info))
        s = lb_info["w"] / lb_info["rw"]                                   # letterbox px -> photo px
        lbp = lm_b / s + np.array([lb_info["ox"], lb_info["oy"]])         # landmarks in letterbox px
        pts = lbp[have]
        diag = float(np.linalg.norm(np.ptp(pts, axis=0)))
        thr = max(2.0, 0.015 * diag)
        cx = cy = inputs.SIZE / 2.0
        rv_ = views[ref]
        if rv_.get("A") is not None and rv_.get("full") is not None:
            f0 = rv_["K"][0, 0] * rv_["A"][0, 0] * (full.shape[1] / rv_["full"].shape[1]) / s
        else:
            f0 = 1.2 * inputs.SIZE
        # focal and depth are coupled: trust the front camera's focal (same phone) unless another scale is clearly better
        best = None
        for g in FOCAL_GRID:
            r = _pnp(obj3d, pts, f0 * g, cx, cy, thr)
            if r is None:
                continue
            r["scale"] = g
            r["score"] = r["med"] * (FOCAL_BIAS if g == 1.0 else 1.0)
            if best is None or r["score"] < best["score"]:
                best = r
        if best is None:
            return fail("PnP failed")
        frac = len(best["inl"]) / len(obj3d)
        R = cv2.Rodrigues(best["rv"])[0]
        t = best["tv"].reshape(3)
        C = -R.T @ t
        hc = obj3d.mean(0)
        d = (C - hc) / np.linalg.norm(C - hc)
        elev = float(np.degrees(np.arcsin(np.clip(d[1], -1, 1))))
        info.update(inliers=int(len(best["inl"])), reproj_px=round(best["med"], 2),
                    focal_scale=round(best["scale"], 2), elevation_deg=round(elev, 1),
                    inlier_frac=round(frac, 2), n_points=int(len(obj3d)))
        if frac < MIN_INLIER_FRAC:
            return fail("too few inliers")
        if best["med"] > MAX_ERR_FRAC * diag:
            return fail("reprojection error too high")
        if t[2] <= 0:
            return fail("camera behind the head")
        if require_below and not (d[1] < -np.sin(np.radians(MIN_ELEV_DEG)) and d[2] > 0):
            return fail("camera not below")
        flame2cam = np.eye(4)
        flame2cam[:3, :3], flame2cam[:3, 3] = R, t
        A = np.array([[s, 0, -lb_info["ox"] * s], [0, s, -lb_info["oy"] * s]])
        info.update(used=True, reason="ok", seconds=round(time.time() - t0, 2))
        view = dict(idx="bottom", verts=views[ref]["verts"], flame2cam=flame2cam, K=best["K"], crop=crop, seg=None,
                    full=full, A=A)
        return view, info
    except Exception as e:                      # never fail a job because of the bottom photo
        return fail(f"error: {e!r}")
