import math
import uuid
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

VIEWS = {
    "front": ( -15, 15, 0), "right_45": (25, 60, 45), "left_45": (-60, -25, -45),
    "right_profile": (65, 100, 85), "left_profile": (-100, -65, -85),
}

@dataclass
class Candidate:
    frame: np.ndarray
    yaw: float
    pitch: float
    roll: float
    blur: float
    neutral: float
    box: tuple[int, int, int, int]

def _angles(matrix: np.ndarray) -> tuple[float, float, float]:
    m = np.asarray(matrix, dtype=np.float64).reshape(4, 4)[:3, :3]
    # Decompose the rotation matrix as yaw-pitch-roll (XYZ convention).
    sy = math.sqrt(m[0, 0] ** 2 + m[1, 0] ** 2)
    singular = sy < 1e-6
    if not singular:
        x = math.atan2(m[2, 1], m[2, 2]); y = math.atan2(-m[2, 0], sy); z = math.atan2(m[1, 0], m[0, 0])
    else:
        x = math.atan2(-m[1, 2], m[1, 1]); y = math.atan2(-m[2, 0], sy); z = 0
    return tuple(float(math.degrees(v)) for v in (y, x, z))

def _blend_scores(result) -> tuple[float, float]:
    cats = result.face_blendshapes[0] if result.face_blendshapes else []
    values = {c.category_name: float(c.score) for c in cats}
    eye_open = np.mean([1-values.get("eyeBlinkLeft", 0), 1-values.get("eyeBlinkRight", 0)])
    mouth_closed = 1-max(values.get("jawOpen", 0), values.get("mouthOpen", 0))
    return float(eye_open), float(mouth_closed)

def _save_jpeg(path: Path, image: np.ndarray) -> None:
    for quality in (92, 88, 82, 76):
        ok, data = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if not ok: raise RuntimeError("JPEG karesi oluşturulamadı.")
        if data.nbytes < 2 * 1024 * 1024 or quality == 76:
            path.write_bytes(data.tobytes()); return

def _padded_crop(frame: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    h, w = frame.shape[:2]; x, y, bw, bh = box
    # Scale the face box to ~2x, with additional room below for upper neck.
    side = int(max(bw, bh) * 2.05)
    cx, cy = x + bw / 2, y + bh * 0.53
    x1, y1 = int(cx-side/2), int(cy-side/2); x2, y2 = x1+side, y1+side
    canvas = np.zeros((side, side, 3), dtype=np.uint8)
    sx1, sy1, sx2, sy2 = max(0,x1), max(0,y1), min(w,x2), min(h,y2)
    if sx2 <= sx1 or sy2 <= sy1: raise ValueError("Yüz çevresinde kullanılabilir görüntü alanı yok.")
    canvas[sy1-y1:sy2-y1, sx1-x1:sx2-x1] = frame[sy1:sy2, sx1:sx2]
    return cv2.resize(canvas, (1024, 1024), interpolation=cv2.INTER_AREA if side > 1024 else cv2.INTER_CUBIC)

def extract_video(video_path: Path, output_root: Path, landmarker, invert_yaw: bool = False, target_views: list[str] | None = None) -> dict:
    cap = cv2.VideoCapture(str(video_path), cv2.CAP_ANY)
    if not cap.isOpened(): raise ValueError("Video açılamadı; MP4, MOV veya WebM dosyasını kontrol edin.")
    try:
        cap.set(cv2.CAP_PROP_ORIENTATION_AUTO, 1)
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = count / fps if count else 0
        step = max(1, round(fps / 5))
        indices = list(range(0, count, step)) if count else list(range(0, 300, step))
        if len(indices) > 60: indices = np.linspace(0, max(0,count-1), 60, dtype=int).tolist()
        candidates: list[Candidate] = []
        for idx in indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx)); ok, frame = cap.read()
            if not ok: continue
            h,w=frame.shape[:2]
            import mediapipe as mp
            rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
            result=landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=rgb))
            if not result.face_landmarks: continue
            pts=result.face_landmarks[0]
            xs=[p.x*w for p in pts]; ys=[p.y*h for p in pts]
            x1,y1=max(0,int(min(xs))),max(0,int(min(ys))); x2,y2=min(w,int(max(xs))),min(h,int(max(ys)))
            if y2-y1 < .15*h: continue
            face=frame[y1:y2,x1:x2]
            blur=float(cv2.Laplacian(cv2.cvtColor(face,cv2.COLOR_BGR2GRAY),cv2.CV_64F).var())
            if blur < 18: continue
            mats=getattr(result,"facial_transformation_matrixes",None)
            if mats is None or len(mats)==0: continue
            yaw,pitch,roll=_angles(mats[0])
            if invert_yaw: yaw=-yaw
            if abs(pitch)>22: continue
            eye,mouth=_blend_scores(result)
            candidates.append(Candidate(frame,yaw,pitch,roll,blur,(eye+mouth)/2,(x1,y1,x2-x1,y2-y1)))
    finally:
        cap.release()
    if not candidates: raise LookupError("Videoda yeterince net ve uygun büyüklükte yüz karesi bulunamadı.")
    wanted=target_views or list(VIEWS)
    unknown=set(wanted)-set(VIEWS)
    if unknown: raise ValueError(f"Bilinmeyen açı anahtarı: {', '.join(sorted(unknown))}")
    extraction_id="ext-"+uuid.uuid4().hex[:12]; folder=output_root/extraction_id; folder.mkdir(parents=True,exist_ok=False)
    chosen=[]
    for view in wanted:
        lo,hi,target=VIEWS[view]
        eligible=[c for c in candidates if lo<=c.yaw<=hi]
        if not eligible: continue
        max_blur=max(c.blur for c in eligible)
        best=max(eligible,key=lambda c: .55*min(c.blur/max(max_blur,1),1)+.35*(1-abs(c.yaw-target)/max(abs(hi-lo),1))+.10*c.neutral)
        crop=_padded_crop(best.frame,best.box); _save_jpeg(folder/f"{view}.jpg",crop)
        chosen.append({"view":view,"yaw_deg":round(best.yaw,1),"pitch_deg":round(best.pitch,1),"blur_score":round(best.blur,1),"width":1024,"height":1024,"url":f"/extractions/{extraction_id}/{view}.jpg"})
    tiles=[]
    for item in chosen:
        im=cv2.imread(str(folder/f"{item['view']}.jpg")); im=cv2.resize(im,(320,320));
        cv2.rectangle(im,(0,0),(320,35),(0,0,0),-1); cv2.putText(im,f"{item['view']} yaw {item['yaw_deg']} blur {item['blur_score']}",(7,24),cv2.FONT_HERSHEY_SIMPLEX,.48,(255,255,255),1,cv2.LINE_AA); tiles.append(im)
    if tiles:
        _save_jpeg(folder/"preview_grid.jpg",cv2.hconcat(tiles))
    else:
        blank=np.full((240,640,3),245,dtype=np.uint8)
        cv2.putText(blank,"Istenen acilar videoda bulunamadi",(20,120),cv2.FONT_HERSHEY_SIMPLEX,.8,(40,40,40),2,cv2.LINE_AA)
        _save_jpeg(folder/"preview_grid.jpg",blank)
    return {"extraction_id":extraction_id,"frames":chosen,"missing_views":[v for v in wanted if v not in {f['view'] for f in chosen}],"preview_grid":f"/extractions/{extraction_id}/preview_grid.jpg","warnings":(["Bazı istenen açılar videoda bulunamadı."] if len(chosen)<len(wanted) else []),"duration_seconds":duration}
