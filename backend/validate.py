"""P1 — photo validation + view labelling (CPU, MediaPipe Face Landmarker 0.10.15).

API
---
    from validate import validate, largest_face_bbox
    res = validate({"front": p0, "right_45": p1, "left_45": p2,           # required
                    "right_profile": p3, "left_profile": p4})              # optional
    res = {
      "ok": bool,                    # False -> job must fail with res["error"]
      "error": str | None,           # Turkish, user-facing
      "warnings": [str],             # Turkish, user-facing, non-blocking
      "ordered_paths": [...],        # canonical order: left_profile?, left_45, front, right_45, right_profile?
      "ordered_names": [...],        # labels matching ordered_paths (after any auto-correction)
      "per_image": {name: metrics},  # face_found, n_faces, bbox, face_w_px, face_frac, blur, brightness, yaw, pitch, roll
      "seconds": float,
    }
    largest_face_bbox(img_rgb_uint8) -> (x0, y0, x1, y1) | None   # pixels, largest face in image

Yaw sign convention (measured on test_person1, see report)
-----------------------------------------------------------
yaw = atan2(R[0,2], R[2,2]) of MediaPipe's facial transformation matrix, in degrees.
    yaw > 0  <=>  the nose points toward the IMAGE RIGHT  (we see more of the subject's right cheek)
    yaw < 0  <=>  the nose points toward the IMAGE LEFT
We follow the competition report's view icons (Sec. 6.1): "Sağ çapraz (+45°)" / "Sağ profil (+90°)"
show the nose pointing to the image right  ->  right_45 / right_profile expect yaw > 0,
left_45 / left_profile expect yaw < 0.
MediaPipe under-estimates large yaw (45° photos read ~38-50°) and usually finds NO face on true
profiles, so profile photos are never blocking.

Blocking (ok=False): a required view (front, right_45, left_45) missing, unreadable, no face found,
or face narrower than MIN_FACE_PX. Everything else is a warning.
"""
import os
import time

import numpy as np
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_tasks
from mediapipe.tasks.python import vision
from PIL import Image, ImageOps

MODEL_PATH = os.environ.get("FACE_LANDMARKER_TASK",
                            os.path.expanduser("~/pixel3dmm_assets/face_landmarker.task"))

REQUIRED = ("front", "right_45", "left_45")
OPTIONAL = ("right_profile", "left_profile")
ORDER = ("left_profile", "left_45", "front", "right_45", "right_profile")
LABEL_TR = {"front": "ön", "right_45": "sağ çapraz", "left_45": "sol çapraz",
            "right_profile": "sağ profil", "left_profile": "sol profil"}

# ---- thresholds (calibrated on test_person1 phone photos + Pixel3DMM studio examples) ----------
MAX_SIDE = 1280          # images are downscaled to this before analysis (speed)
MIN_FACE_PX = 80         # face width (px, original image) below this on a required view -> blocking
SMALL_FACE_PX = 150      # below this -> warning
BLUR_WARN = 40.0         # variance of Laplacian on the face crop resized to 256 px wide
DARK_WARN = 60.0         # mean luma (0-255) of the face crop
BRIGHT_WARN = 215.0
FRONT_MAX_YAW = 20.0     # |yaw| above this on the front photo -> warning
OBLIQUE_MIN_YAW = 18.0   # |yaw| for a 45° photo expected in [18, 70]
OBLIQUE_MAX_YAW = 70.0
PROFILE_MIN_YAW = 30.0   # a profile photo whose detected |yaw| is below this is probably not a profile
PITCH_WARN = 25.0        # head tilted up/down
ROLL_WARN = 20.0         # head tilted sideways

_landmarker = None


def _get_landmarker():
    global _landmarker
    if _landmarker is None:
        opts = vision.FaceLandmarkerOptions(
            base_options=mp_tasks.BaseOptions(model_asset_path=MODEL_PATH),
            num_faces=4,
            output_facial_transformation_matrixes=True,
            output_face_blendshapes=False,
            running_mode=vision.RunningMode.IMAGE,
        )
        _landmarker = vision.FaceLandmarker.create_from_options(opts)
    return _landmarker


def load_rgb(path):
    """Read any phone image, apply EXIF rotation, return RGB uint8 array."""
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    return np.asarray(im)


def _detect(img):
    """Run the landmarker on a (possibly downscaled) copy. Returns (result, scale) where
    landmark pixel coords in the ORIGINAL image = normalised * original size."""
    h, w = img.shape[:2]
    s = min(1.0, MAX_SIDE / max(h, w))
    small = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA) if s < 1 else img
    res = _get_landmarker().detect(mp.Image(image_format=mp.ImageFormat.SRGB,
                                            data=np.ascontiguousarray(small)))
    return res


def _faces(img, res):
    """List of (bbox_px, face_index) for every detected face, original-image pixels."""
    h, w = img.shape[:2]
    out = []
    for i, lms in enumerate(res.face_landmarks or []):
        xs = np.array([p.x for p in lms]) * w
        ys = np.array([p.y for p in lms]) * h
        out.append(((max(0, xs.min()), max(0, ys.min()), min(w, xs.max()), min(h, ys.max())), i))
    return out


def largest_face_bbox(img):
    """(x0, y0, x1, y1) in pixels of the largest face in an RGB uint8 image, or None."""
    faces = _faces(img, _detect(img))
    if not faces:
        return None
    bbox, _ = max(faces, key=lambda f: (f[0][2] - f[0][0]) * (f[0][3] - f[0][1]))
    return tuple(float(v) for v in bbox)


def _euler(M):
    R = np.asarray(M)[:3, :3]
    yaw = np.degrees(np.arctan2(R[0, 2], R[2, 2]))
    pitch = np.degrees(np.arcsin(np.clip(-R[1, 2], -1, 1)))
    roll = np.degrees(np.arctan2(R[1, 0], R[1, 1]))
    return float(yaw), float(pitch), float(roll)


def analyse(img):
    """Metrics for one RGB image (largest face only)."""
    h, w = img.shape[:2]
    res = _detect(img)
    faces = _faces(img, res)
    m = {"face_found": bool(faces), "n_faces": len(faces), "image_wh": [w, h]}
    if not faces:
        return m
    (x0, y0, x1, y1), idx = max(faces, key=lambda f: (f[0][2] - f[0][0]) * (f[0][3] - f[0][1]))
    fw, fh = x1 - x0, y1 - y0
    m.update(bbox=[round(x0), round(y0), round(x1), round(y1)], face_w_px=round(fw),
             face_frac=round(fw / w, 3))
    crop = img[int(y0):int(y1), int(x0):int(x1)]
    if crop.size:
        g = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
        g = cv2.resize(g, (256, max(1, int(256 * g.shape[0] / max(1, g.shape[1])))), interpolation=cv2.INTER_AREA)
        m["blur"] = round(float(cv2.Laplacian(g, cv2.CV_64F).var()), 1)
        m["brightness"] = round(float(g.mean()), 1)
    if res.facial_transformation_matrixes:
        yaw, pitch, roll = _euler(res.facial_transformation_matrixes[idx])
        m.update(yaw=round(yaw, 1), pitch=round(pitch, 1), roll=round(roll, 1))
    return m


def _quality_warnings(name, m, warnings):
    lbl = LABEL_TR[name]
    if m.get("n_faces", 0) > 1:
        warnings.append(f"{lbl.capitalize()} fotoğrafında birden fazla kişi var; en büyük yüz kullanıldı.")
    if "face_w_px" in m and m["face_w_px"] < SMALL_FACE_PX:
        warnings.append(f"{lbl.capitalize()} fotoğrafında yüz küçük. Daha yakından çekmek sonucu iyileştirir.")
    if m.get("blur") is not None and m["blur"] < BLUR_WARN:
        warnings.append(f"{lbl.capitalize()} fotoğrafı bulanık görünüyor. Telefonu sabit tutarak tekrar çekmek sonucu iyileştirir.")
    if m.get("brightness") is not None:
        if m["brightness"] < DARK_WARN:
            warnings.append(f"{lbl.capitalize()} fotoğrafı karanlık. Daha aydınlık bir ortamda çekmek sonucu iyileştirir.")
        elif m["brightness"] > BRIGHT_WARN:
            warnings.append(f"{lbl.capitalize()} fotoğrafı fazla parlak. Doğrudan ışıktan kaçının.")
    if m.get("pitch") is not None and abs(m["pitch"]) > PITCH_WARN:
        warnings.append(f"{lbl.capitalize()} fotoğrafında baş yukarı veya aşağı eğik. Başınızı düz tutun.")
    if m.get("roll") is not None and abs(m["roll"]) > ROLL_WARN:
        warnings.append(f"{lbl.capitalize()} fotoğrafında baş yana yatık. Başınızı dik tutun.")


def validate(uploads):
    t0 = time.time()
    warnings, per = [], {}
    paths = {k: v for k, v in uploads.items() if v and k in REQUIRED + OPTIONAL}

    # ---- required present & readable --------------------------------------------------------
    for k in REQUIRED:
        if k not in paths:
            return _fail(f"{LABEL_TR[k].capitalize()} fotoğrafı eksik. Lütfen yükleyin.", warnings, per, t0)
    imgs = {}
    for k, p in paths.items():
        try:
            imgs[k] = load_rgb(p)
        except Exception:
            if k in REQUIRED:
                return _fail(f"{LABEL_TR[k].capitalize()} fotoğrafı açılamadı. Lütfen JPG veya PNG yükleyin.", warnings, per, t0)
            warnings.append(f"{LABEL_TR[k].capitalize()} fotoğrafı açılamadı ve kullanılmayacak.")
    for k, img in imgs.items():
        per[k] = analyse(img)

    # ---- blocking face checks on required views ---------------------------------------------
    for k in REQUIRED:
        m = per[k]
        if not m["face_found"]:
            return _fail(f"{LABEL_TR[k].capitalize()} fotoğrafında yüz bulunamadı. Yüzün net göründüğü bir fotoğraf yükleyin.", warnings, per, t0)
        if m["face_w_px"] < MIN_FACE_PX:
            return _fail(f"{LABEL_TR[k].capitalize()} fotoğrafında yüz çok küçük. Yüz kadrajın büyük bölümünü kaplamalı.", warnings, per, t0)

    # ---- view labelling: swap obliques / profiles if the user mixed up left and right -------
    names = {k: k for k in imgs}  # label -> image key
    yr, yl = per["right_45"].get("yaw"), per["left_45"].get("yaw")
    if yr is not None and yl is not None and yr < 0 < yl:
        names["right_45"], names["left_45"] = "left_45", "right_45"
        warnings.append("Sağ ve sol çapraz fotoğraflar yer değiştirmiş görünüyordu; otomatik olarak düzeltildi.")
    if "right_profile" in imgs and "left_profile" in imgs:
        pr, pl = per["right_profile"].get("yaw"), per["left_profile"].get("yaw")
        if pr is not None and pl is not None and pr < 0 < pl:
            names["right_profile"], names["left_profile"] = "left_profile", "right_profile"
            warnings.append("Sağ ve sol profil fotoğraflar yer değiştirmiş görünüyordu; otomatik olarak düzeltildi.")

    # ---- pose sanity (after correction) -------------------------------------------------------
    yf = per["front"].get("yaw")
    if yf is not None and abs(yf) > FRONT_MAX_YAW:
        warnings.append("Ön fotoğrafta baş tam karşıya bakmıyor. Kameraya düz bakarak çekmek sonucu iyileştirir.")
    for lbl in ("right_45", "left_45"):
        y = per[names[lbl]].get("yaw")
        if y is None:
            continue
        sign_ok = (y > 0) if lbl == "right_45" else (y < 0)
        if not sign_ok:
            warnings.append(f"{LABEL_TR[lbl].capitalize()} fotoğrafında baş beklenen yöne dönük görünmüyor.")
        elif abs(y) < OBLIQUE_MIN_YAW:
            warnings.append(f"{LABEL_TR[lbl].capitalize()} fotoğrafında baş yeterince dönük değil (yaklaşık 45° olmalı).")
        elif abs(y) > OBLIQUE_MAX_YAW:
            warnings.append(f"{LABEL_TR[lbl].capitalize()} fotoğrafında baş fazla dönük (yaklaşık 45° olmalı).")
    # Profiles: MediaPipe usually finds NO face on a true 90° profile, so a detection miss is the
    # expected case and gets no warning. Only warn when a face IS found and the pose is clearly wrong.
    for lbl in OPTIONAL:
        if lbl not in names:
            continue
        y = per[names[lbl]].get("yaw")
        if y is None:
            continue
        if abs(y) < PROFILE_MIN_YAW:
            warnings.append(f"{LABEL_TR[lbl].capitalize()} fotoğrafında baş yeterince yana dönük değil (tam yandan çekilmeli).")
        elif (y > 0) != (lbl == "right_profile"):
            warnings.append(f"{LABEL_TR[lbl].capitalize()} fotoğrafında baş ters yöne dönük görünüyor. Sağ ve sol profili kontrol edin.")

    # ---- per-image quality warnings ------------------------------------------------------------
    for lbl in ORDER:
        if lbl in names:
            _quality_warnings(lbl, per[names[lbl]], warnings)

    ordered_names = [lbl for lbl in ORDER if lbl in names]
    ordered_paths = [paths[names[lbl]] for lbl in ordered_names]
    return {"ok": True, "error": None, "warnings": warnings, "ordered_paths": ordered_paths,
            "ordered_names": ordered_names, "per_image": per, "seconds": round(time.time() - t0, 2)}


BOTTOM_PITCH_SIGN = -1.0   # camera BELOW the face -> MediaPipe pitch believed negative (unverified: warnings only)
BOTTOM_PITCH_RANGE = (15.0, 75.0)


def check_bottom(path):
    """Optional from-below photo (texture only). Never blocking: {"face_found", "pitch", "warnings"}."""
    out = {"face_found": False, "pitch": None, "warnings": []}
    try:
        m = analyse(load_rgb(path))
    except Exception:
        out["warnings"].append("Alttan fotoğraf açılamadı ve kullanılmayacak.")
        return out
    out["face_found"] = bool(m.get("face_found"))
    if not out["face_found"]:
        out["warnings"].append("Alttan fotoğrafta yüz algılanamadı; çok dik açı olabilir. "
                               "Telefonu biraz daha öne alıp (30–45°) tekrar çekin.")
        return out
    p = m.get("pitch")
    out["pitch"] = p
    if p is not None and not (BOTTOM_PITCH_RANGE[0] <= BOTTOM_PITCH_SIGN * p <= BOTTOM_PITCH_RANGE[1]):
        out["warnings"].append("Alttan fotoğraf burun altını göstermiyor gibi görünüyor. "
                               "Telefonu çenenin altına tutup yukarı doğru çekin.")
    return out


def _fail(msg, warnings, per, t0):
    return {"ok": False, "error": msg, "warnings": warnings, "ordered_paths": [], "ordered_names": [],
            "per_image": per, "seconds": round(time.time() - t0, 2)}


if __name__ == "__main__":
    import sys, json
    d = sys.argv[1]
    files = sorted(os.path.join(d, f) for f in os.listdir(d))
    up = dict(zip(["left_profile", "left_45", "front", "right_45", "right_profile"], files))
    print(json.dumps(validate(up), ensure_ascii=False, indent=1))
