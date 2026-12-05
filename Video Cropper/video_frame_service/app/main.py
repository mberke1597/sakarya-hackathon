import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import cv2
import httpx
import mediapipe as mp
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .config import settings
from .extractor import VIEWS, extract_video
from .mesh_client import submit_reconstruction

landmarker=None
@asynccontextmanager
async def lifespan(app: FastAPI):
    global landmarker
    if not settings.model_path.exists(): raise RuntimeError(f"MediaPipe modeli bulunamadı: {settings.model_path}. scripts/download_model.py çalıştırın.")
    options=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(settings.model_path),delegate=mp.tasks.BaseOptions.Delegate.CPU),running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,output_face_blendshapes=True,output_facial_transformation_matrixes=True)
    landmarker=mp.tasks.vision.FaceLandmarker.create_from_options(options)
    settings.output_dir.mkdir(parents=True,exist_ok=True)
    yield
    if landmarker: landmarker.close()

app=FastAPI(title="Video Frame Service",version="1.0.0",lifespan=lifespan)
app.add_middleware(CORSMiddleware,allow_origins=settings.allowed_origins,allow_methods=["GET","POST","OPTIONS"],allow_headers=["Content-Type"])

@app.exception_handler(HTTPException)
async def http_error(request, exc):
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=exc.status_code,content={"detail":str(exc.detail)})

@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=422,content={"detail":"İstek alanları eksik veya geçersiz; video dosyasını ve açı alanlarını kontrol edin."})

def _check_video(file: UploadFile, data: bytes):
    if len(data)>settings.max_video_bytes: raise HTTPException(413,"Video dosyası 100 MB sınırını aşıyor.")
    ext=Path(file.filename or "").suffix.lower()
    if ext not in {".mp4",".mov",".webm"}: raise HTTPException(415,"Video biçimi desteklenmiyor; MP4, MOV veya WebM kullanın.")
    if not data: raise HTTPException(422,"Video dosyası boş.")

async def _run_extract(video: UploadFile, target_views: list[str]):
    data=await video.read(settings.max_video_bytes+1); _check_video(video,data)
    tmp=settings.output_dir/("upload-"+uuid.uuid4().hex+(Path(video.filename or "video.mp4").suffix.lower()))
    try:
        tmp.write_bytes(data)
        return extract_video(tmp,settings.output_dir,landmarker,settings.invert_yaw,target_views)
    except LookupError as e: raise HTTPException(422,str(e)) from e
    except ValueError as e: raise HTTPException(422,str(e)) from e
    except Exception as e: raise HTTPException(422,f"Video işlenemedi: {e}") from e
    finally:
        try: tmp.unlink(missing_ok=True)
        except PermissionError: pass

@app.get("/health")
async def health(): return {"status":"ok","service":"video_frame_service","device":"cpu","models_loaded":landmarker is not None,"mesh_api_url":settings.mesh_api_url}

@app.post("/extract-frames")
async def extract_frames(video: UploadFile=File(...),target_views: str=Form(",".join(VIEWS))):
    started=time.perf_counter(); views=[v.strip() for v in target_views.split(",") if v.strip()]
    result=await _run_extract(video,views)
    result["processing_seconds"]=round(time.perf_counter()-started,3); result.pop("duration_seconds",None)
    return result

@app.get("/extractions/{extraction_id}/{filename}")
async def get_extraction(extraction_id: str,filename: str):
    if not extraction_id.startswith("ext-") or Path(filename).name!=filename or filename not in {"preview_grid.jpg",*(f"{v}.jpg" for v in VIEWS)}: raise HTTPException(404,"Dosya bulunamadı.")
    path=(settings.output_dir/extraction_id/filename).resolve()
    try: path.relative_to(settings.output_dir.resolve())
    except ValueError: raise HTTPException(404,"Dosya bulunamadı.")
    if not path.is_file(): raise HTTPException(404,"Dosya bulunamadı.")
    return FileResponse(path,media_type="image/jpeg")

@app.post("/video-to-reconstruct")
async def video_to_reconstruct(video: UploadFile=File(...),front: UploadFile|None=File(None),right_45: UploadFile|None=File(None),left_45: UploadFile|None=File(None),right_profile: UploadFile|None=File(None),left_profile: UploadFile|None=File(None)):
    supplied={"front":front,"right_45":right_45,"left_45":left_45,"right_profile":right_profile,"left_profile":left_profile}
    missing=[v for v,f in supplied.items() if f is None]
    result=await _run_extract(video,missing or ["front"])
    frame_map={f["view"]:f for f in result["frames"]}; payload={}
    for view,file in supplied.items():
        if file is not None:
            raw=await file.read(settings.max_image_bytes+1)
            if len(raw)>settings.max_image_bytes: raise HTTPException(413,f"{view} fotoğrafı 15 MB sınırını aşıyor.")
            if Path(file.filename or "").suffix.lower() not in {".jpg",".jpeg",".png",".webp"}: raise HTTPException(415,f"{view} fotoğraf biçimi desteklenmiyor.")
            image=cv2.imdecode(np.frombuffer(raw,dtype=np.uint8),cv2.IMREAD_COLOR)
            if image is None: raise HTTPException(422,f"{view} fotoğrafı okunamadı.")
            ok,jpeg=cv2.imencode(".jpg",image,[cv2.IMWRITE_JPEG_QUALITY,92])
            if not ok: raise HTTPException(422,f"{view} fotoğrafı JPEG biçimine çevrilemedi.")
            payload[view]=(f"{view}.jpg",jpeg.tobytes(),"image/jpeg")
        elif view in frame_map:
            p=settings.output_dir/result["extraction_id"]/f"{view}.jpg"
            payload[view]=(f"{view}.jpg",p.read_bytes(),"image/jpeg")
    required={"front","right_45","left_45"}
    absent=required-payload.keys()
    if absent: raise HTTPException(422,"Gerekli açılar bulunamadı: "+", ".join(sorted(absent))+". Fotoğraf yükleyin veya videoyu bu açıları gösterecek şekilde çekin.")
    try: mesh=await submit_reconstruction(settings.mesh_api_url,payload,settings.mesh_timeout_seconds)
    except httpx.ConnectError as e: raise HTTPException(502,"3D Mesh servisine bağlanılamadı. localhost:8000 servisinin çalıştığını kontrol edin.") from e
    except Exception as e: raise HTTPException(502,f"3D Mesh servisi isteği tamamlayamadı: {e}") from e
    return {"job_id":mesh["job_id"],"status":mesh["status"],"extraction_id":result["extraction_id"],"preview_grid":result["preview_grid"],"views_sent":list(payload),"warnings":result["warnings"]}
