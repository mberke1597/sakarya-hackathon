"""Video bonus (F13): pick a few extra views from a short head-turn phone video.

The 3-5 photos cover yaw ~0, +-45, (+-90). A 5-10 s video (head turning left <-> right) is used
to fill the yaw gaps (typically ~+-20 and ~+-60..70) with the sharpest, most upright frames.
The chosen frames are appended to the photo list as extra views for the Pixel3DMM multi-image
FLAME fit (inputs.prepare(photo_paths + res["paths"], job_dir)).

API
---
    from video_frames import extract_views
    res = extract_views(video_path, out_dir, k=2, existing_yaws=[-90, -40, 0, 44, 90])
    res = {
      "paths":   [jpg, ...],     # <= k files, sorted by yaw (left -> right); [] if nothing usable
      "yaws":    [float, ...],   # MediaPipe yaw of each chosen frame (validate.py convention)
      "seconds": float,          # wall time of the whole call
      "info":    {...},          # n_frames, fps, rotation, n_sampled, n_faces, n_usable, yaw_range, picked details
    }

Yaw convention: identical to validate.analyse (yaw > 0 <=> nose points to the IMAGE right), so
pass the photo yaws from validate.validate(...)["per_image"][name]["yaw"]. Profiles usually have no
MediaPipe face; pass +-90 for them (sign of the matching 45-degree photo) so the video is not used to
duplicate them.

Speed: frames are decoded with cv2 (sequential grab, retrieve only sampled frames), downscaled to
1024 px (the size inputs.prepare letterboxes to anyway), pose is estimated by validate.analyse on a
512 px copy, sharpness (variance of Laplacian on the 256-px-wide face crop, same definition as
validate's "blur") on the 1024 px frame.

Rotation: phone videos store portrait orientation as metadata. We disable OpenCV's auto-rotation
and apply CAP_PROP_ORIENTATION_META ourselves so the behaviour does not depend on the build; if no
face is found at all, 90/180/270 are tried on a few frames as a fallback.

Caveat: a front-camera (selfie) video may be mirrored by the phone. Mirroring cannot be detected
from a single person reliably; it would flip the face's left/right asymmetry. Back-camera or
"mirror front camera = off" videos are safe.
"""
import os
import sys
import math
import time

import numpy as np
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V  # noqa: E402  (analyse(): yaw/pitch/roll/bbox/blur, shared MediaPipe landmarker)

STORE_SIDE = 1024        # frames kept at this max side (== inputs.SIZE, so no information is lost)
DETECT_SIDE = 512        # pose estimation on this max side (speed)
MAX_SAMPLES = 150
MIN_STEP = 3
MAX_PITCH = 20.0
MAX_ROLL = 25.0
MAX_ABS_YAW = 80.0
MIN_SEP = 8.0            # skip frames within this many degrees of an existing / chosen view
GAIN_CAP = 35.0          # yaw distance beyond this gives no extra score
W_SHARP = 0.35           # weight of (rank-normalised) sharpness vs. yaw-gap gain (gain in [0, 1])

_ROT = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}


def _resize_max(img, side):
    h, w = img.shape[:2]
    s = side / max(h, w)
    if s >= 1:
        return img
    return cv2.resize(img, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA)


def _sharpness(img_rgb, bbox):
    x0, y0, x1, y1 = [int(round(v)) for v in bbox]
    crop = img_rgb[max(0, y0):max(1, y1), max(0, x0):max(1, x1)]
    if crop.size == 0:
        return 0.0
    g = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    g = cv2.resize(g, (256, max(1, int(256 * g.shape[0] / max(1, g.shape[1])))), interpolation=cv2.INTER_AREA)
    return float(cv2.Laplacian(g, cv2.CV_64F).var())


def _measure(frame_rgb):
    """Pose on a DETECT_SIDE copy, sharpness on the stored frame. Returns dict or None (no face)."""
    small = _resize_max(frame_rgb, DETECT_SIDE)
    m = V.analyse(small)
    if not m.get("face_found") or m.get("yaw") is None:
        return None
    s = frame_rgb.shape[1] / small.shape[1]
    bbox = [v * s for v in m["bbox"]]
    return dict(yaw=m["yaw"], pitch=m["pitch"], roll=m["roll"], face_w=bbox[2] - bbox[0],
                sharp=_sharpness(frame_rgb, bbox))


def _decode(video_path):
    """Sequentially decode, keep every `step`-th frame (RGB, <= STORE_SIDE). Returns frames, info."""
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise IOError(f"cannot open video {video_path}")
    manual = cap.set(cv2.CAP_PROP_ORIENTATION_AUTO, 0)   # we rotate ourselves (deterministic)
    rot = int(round(cap.get(cv2.CAP_PROP_ORIENTATION_META) or 0)) % 360
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 30.0
    step = max(MIN_STEP, math.ceil(n / MAX_SAMPLES)) if n > 0 else MIN_STEP
    frames, idx, i = [], [], 0
    while len(frames) < MAX_SAMPLES:
        if not cap.grab():
            break
        if i % step == 0:
            ok, bgr = cap.retrieve()
            if ok and bgr is not None:
                if manual and rot in _ROT:
                    bgr = cv2.rotate(bgr, _ROT[rot])
                frames.append(cv2.cvtColor(_resize_max(bgr, STORE_SIDE), cv2.COLOR_BGR2RGB))
                idx.append(i)
        i += 1
    cap.release()
    return frames, idx, dict(n_frames=n or i, fps=round(fps, 2), rotation=rot, manual_rotation=bool(manual),
                             step=step, n_sampled=len(frames))


def _select(cands, k, existing):
    covered = [float(y) for y in (existing or []) if y is not None]
    pool = [c for c in cands if abs(c["pitch"]) < MAX_PITCH and abs(c["roll"]) < MAX_ROLL and abs(c["yaw"]) <= MAX_ABS_YAW]
    if not pool:   # be lenient rather than return nothing
        pool = [c for c in cands if abs(c["pitch"]) < MAX_PITCH + 10 and abs(c["yaw"]) <= MAX_ABS_YAW]
    if not pool:
        return []
    fw_med = float(np.median([c["face_w"] for c in pool]))
    pool = [c for c in pool if c["face_w"] >= 0.6 * fw_med]           # subject walked away / partial face
    sh_med = float(np.median([c["sharp"] for c in pool]))
    pool = [c for c in pool if c["sharp"] >= 0.5 * sh_med]             # motion-blurred frames
    order = np.argsort([c["sharp"] for c in pool])
    for r, j in enumerate(order):
        pool[j]["sharp_rank"] = r / max(1, len(pool) - 1)
    chosen = []
    for _ in range(k):
        best, best_s = None, -1e9
        for c in pool:
            if any(c is q for q in chosen):
                continue
            d = min([abs(c["yaw"] - y) for y in covered] or [GAIN_CAP])
            if d < MIN_SEP:
                continue
            s = min(d, GAIN_CAP) / GAIN_CAP + W_SHARP * c["sharp_rank"] - 0.01 * abs(c["pitch"]) - 0.005 * abs(c["roll"])
            if s > best_s:
                best, best_s = c, s
        if best is None:
            break
        best["score"] = round(best_s, 3)
        chosen.append(best)
        covered.append(best["yaw"])
    return sorted(chosen, key=lambda c: c["yaw"])


def extract_views(video_path, out_dir, k=4, existing_yaws=None):
    """Pick <= k frames of `video_path` that fill yaw gaps not covered by `existing_yaws`; write JPEGs."""
    t0 = time.time()
    os.makedirs(out_dir, exist_ok=True)
    frames, idx, info = _decode(video_path)
    t_dec = time.time() - t0

    cands = []
    for f, i in zip(frames, idx):
        m = _measure(f)
        if m is not None:
            m["i"], m["frame"] = i, f
            cands.append(m)
    sideways = cands and float(np.median([abs(c["roll"]) for c in cands])) > 45
    if (not cands or sideways) and frames:   # orientation metadata missing/wrong: try the other rotations
        probe = frames[:: max(1, len(frames) // 6)][:6]
        best_code, best_n = None, 0
        for code in (cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE, cv2.ROTATE_180):
            ms = [_measure(cv2.rotate(f, code)) for f in probe]
            n_up = sum(1 for m in ms if m is not None and abs(m["roll"]) < 30)
            if n_up > best_n:
                best_code, best_n = code, n_up
        if best_code is not None:
            info["fallback_rotation"] = {cv2.ROTATE_90_CLOCKWISE: 90, cv2.ROTATE_90_COUNTERCLOCKWISE: 270,
                                         cv2.ROTATE_180: 180}[best_code]
            cands = []
            for f, i in zip(frames, idx):
                fr = cv2.rotate(f, best_code)
                m = _measure(fr)
                if m is not None:
                    m["i"], m["frame"] = i, fr
                    cands.append(m)
    t_pose = time.time() - t0 - t_dec

    chosen = _select(cands, k, existing_yaws) if k > 0 else []
    paths = []
    for n, c in enumerate(chosen):
        p = os.path.join(out_dir, f"video_{n:02d}.jpg")
        cv2.imwrite(p, cv2.cvtColor(c["frame"], cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 95])
        paths.append(p)
    yaws = [c["yaw"] for c in cands]
    info.update(n_faces=len(cands), yaw_range=[min(yaws), max(yaws)] if yaws else None,
                picked=[{kk: (round(c[kk], 1) if isinstance(c[kk], float) else c[kk])
                         for kk in ("i", "yaw", "pitch", "roll", "sharp", "score")} for c in chosen],
                t_decode=round(t_dec, 2), t_pose=round(t_pose, 2))
    return {"paths": paths, "yaws": [c["yaw"] for c in chosen], "seconds": round(time.time() - t0, 2), "info": info}


# ---------------------------------------------------------------------------------------------
# Legacy API (kept for callers written against the first draft of this module)
# ---------------------------------------------------------------------------------------------
def estimate_pose(rgb):
    """dict(yaw, pitch, roll, sharp, face_w, bbox) of the largest face, or None (validate.analyse based)."""
    small = _resize_max(rgb, DETECT_SIDE)
    m = V.analyse(small)
    if not m.get("face_found") or m.get("yaw") is None:
        return None
    s = rgb.shape[1] / small.shape[1]
    bbox = [v * s for v in m["bbox"]]
    return dict(yaw=m["yaw"], pitch=m["pitch"], roll=m["roll"], sharp=_sharpness(rgb, bbox),
                face_w=bbox[2] - bbox[0], bbox=tuple(int(v) for v in bbox))


def extract_frames(video_path, out_dir, k=2, exclude_yaws=None, **_):
    """Old signature -> list of paths."""
    return extract_views(video_path, out_dir, k=k, existing_yaws=exclude_yaws)["paths"]


if __name__ == "__main__":
    import json
    import glob
    vid, out = sys.argv[1], sys.argv[2]
    k = int(sys.argv[3]) if len(sys.argv) > 3 else 4
    ex = [float(v) for v in sys.argv[4].split(",")] if len(sys.argv) > 4 else None
    r = extract_views(vid, out, k=k, existing_yaws=ex)
    print(json.dumps(r, indent=1))
