"""FastAPI backend — spec v0.3 (spec.md). Runs in WSL, env p3dmm.

Start (from WSL):
    cd ~/pixel3dmm/scripts && TMPDIR=~/tmp WANDB_MODE=disabled TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1 \
      uvicorn --app-dir <repo>/backend server:app --host 0.0.0.0 --port 8000
(or model/run_server.sh; how-to: model/README_API.md)

At startup a background thread loads all models ONCE (WarmPipeline + Exporter) and runs warm-up jobs
for every image-count layout in WARM_LAYOUTS (fixed shapes -> no re-tuning during the timed run).
GET /health shows {"ready": bool, ...}; POST /reconstruct is accepted before ready (job stays queued).

Endpoints (spec §2–3): POST /reconstruct, GET /jobs/{id}, GET /jobs/{id}/{model.glb|regions.json|meta.json}
Extra: GET /health, GET /jobs (list), DELETE /jobs (wipe all job data — privacy, end of event).

Environment (all optional):
    JOBS_DIR       job folder (uploads + outputs)              default ~/nose_jobs
    WARM_LAYOUTS   comma list of view counts to warm up        default "5"     ("" = no warm-up)
    VIDEO_MODE     replace_profiles | fill_missing             default replace_profiles (see _fit_inputs)
    QUALITY        high (default: fit 1000/3000 iters + nose refinement, ~3-3.5 min/job) | fast (300/450, no nose refine, ~1 min)
    MAX_FIT_VIEWS  max images sent into the fit                default 5 (7 views: 76 s fit vs 46 s for 5)
    JOB_TIMEOUT_S  a running job is failed after this          default 540 (9 min; competition gate 10 min)
    MAX_IMAGE_MB   per-photo upload limit                      default 25
    MAX_VIDEO_MB   video upload limit                          default 100
"""
import os, sys, time, uuid, json, queue, shutil, threading, traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD", "1")
os.environ.setdefault("WANDB_MODE", "disabled")

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

VERSION = "0.3"
JOBS_DIR = os.path.expanduser(os.environ.get("JOBS_DIR", "~/nose_jobs"))
QUALITY = os.environ.get("QUALITY", "high").strip().lower()      # high (default) | fast, see README_API.md
# Per-job override (form field "quality"): fit iterations; "fast" also skips the nose refinement.
QUALITY_ITERS = {"fast": (300, 450),
                 "high": (int(os.environ.get("HQ_ITERS", "1000")), int(os.environ.get("HQ_GLOBAL_ITERS", "3000")))}
WARM_LAYOUTS = [int(x) for x in os.environ.get("WARM_LAYOUTS", "5").replace(" ", "").split(",") if x]
VIDEO_MODE = os.environ.get("VIDEO_MODE", "replace_profiles").strip()
if VIDEO_MODE not in ("replace_profiles", "fill_missing"):
    print(f"[server] unknown VIDEO_MODE={VIDEO_MODE!r} -> replace_profiles", flush=True)
    VIDEO_MODE = "replace_profiles"
VIDEO_TARGET_YAW = 65.0       # wanted |yaw| of a video frame used in a profile slot
VIDEO_MIN_SIDE_YAW = 50.0     # a frame must be turned at least this far to take a profile slot
VIDEO_MIN_GAP = 10.0          # top-up frames must be at least this far (deg) from every image already in the fit
NOMINAL_YAW = {"left_profile": -90.0, "left_45": -45.0, "front": 0.0, "right_45": 45.0, "right_profile": 90.0}
MAX_FIT_VIEWS = int(os.environ.get("MAX_FIT_VIEWS", "5"))
JOB_TIMEOUT_S = float(os.environ.get("JOB_TIMEOUT_S", "0"))   # 0 = no automatic stop; the user cancels
MAX_IMAGE_MB = float(os.environ.get("MAX_IMAGE_MB", "25"))
MAX_VIDEO_MB = float(os.environ.get("MAX_VIDEO_MB", "100"))
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
HEIC_EXT = {".heic", ".heif"}
HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
VID_EXT = {".mp4", ".mov", ".webm", ".m4v", ".avi", ".3gp"}
FIELDS = ("front", "right_45", "left_45", "right_profile", "left_profile")
REQUIRED = ("front", "right_45", "left_45")
FIELD_TR = {"front": "Ön", "right_45": "Sağ çapraz", "left_45": "Sol çapraz",
            "right_profile": "Sağ profil", "left_profile": "Sol profil", "video": "Video", "bottom": "Alttan"}
FILES = {"model.glb": "model/gltf-binary", "regions.json": "application/json", "meta.json": "application/json"}
CHUNK = 1 << 20

app = FastAPI(title="Burun Simülasyonu backend", version=VERSION)
app.add_middleware(CORSMiddleware,
                   allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_origin_regex=r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):\d+",
                   allow_methods=["GET", "POST", "OPTIONS", "DELETE"], allow_headers=["*"])

JOBS = {}                      # job_id -> dict (public fields + private "_dir", "_uploads", "_timed_out", ...)
LOCK = threading.Lock()
Q = queue.Queue()
STATE = {"ready": False, "phase": "starting", "error": None, "load_seconds": None, "warmup_seconds": None}
CURRENT = {"job": None, "since": None}     # job the worker is running right now (also after a timeout)
ENGINE = {}


class JobAborted(Exception):
    """Raised inside _process when the job was failed by the timeout watchdog."""


def _fmt_limit(sec):
    return f"{sec / 60:g} dakika" if sec >= 60 else f"{sec:g} saniye"


TIMEOUT_MSG = ("İşlem {} içinde tamamlanamadı ve durduruldu. "
               "Lütfen fotoğrafları kontrol edip tekrar deneyin.")


# ----------------------------------------------------------------------------- engine
def _engine_init():
    try:
        t0 = time.time()
        STATE["phase"] = "loading_models"
        from warm_pipeline import WarmPipeline, _clear
        import inputs, export, validate
        validate._get_landmarker()
        p = WarmPipeline(save_preview_video=False)
        ex = export.Exporter()
        ENGINE.update(pipe=p, clear=_clear, inputs=inputs, exporter=ex, validate=validate)
        STATE["load_seconds"] = round(time.time() - t0, 1)
        t1 = time.time()
        for n in WARM_LAYOUTS:
            STATE["phase"] = f"warmup_{n}_views"
            name = f"_warmup{n}"
            wdir = inputs.warmup_set(os.path.expanduser(f"~/tmp/jobs/{name}"), n=n)
            _clear(name)
            r = p.run(wdir, name, iters=20, global_iters=20)      # warm-up: shapes matter, not iteration count
            ex.export(r["tracking_dir"], r["preprocessed_dir"], os.path.expanduser(f"~/tmp/jobs/{name}_out"))
            _clear(name)
        STATE["warmup_seconds"] = round(time.time() - t1, 1)
        STATE["phase"] = "ready"
        STATE["ready"] = True
        print(f"[server] READY load={STATE['load_seconds']}s warmup={STATE['warmup_seconds']}s "
              f"layouts={WARM_LAYOUTS}", flush=True)
    except Exception as e:
        STATE["phase"] = "error"
        STATE["error"] = repr(e)
        traceback.print_exc()


def _set(job_id, **kw):
    """Update a job. Raises JobAborted if the watchdog already failed it (stops at the next stage)."""
    with LOCK:
        job = JOBS.get(job_id)
        if job is None or job.get("_timed_out"):
            raise JobAborted()
        job.update(kw)


def _on_timeout(job_id):
    with LOCK:
        job = JOBS.get(job_id)
        if job is None or job["status"] not in ("queued", "processing"):
            return
        job.update(status="failed", stage=None, _timed_out=True, error=TIMEOUT_MSG.format(_fmt_limit(JOB_TIMEOUT_S)))
    print(f"[server] job {job_id} TIMEOUT after {JOB_TIMEOUT_S:g}s (stage still running, will be discarded)",
          flush=True)


def _fit_inputs(job_id, res, up, d, warnings):
    """Choose the images that go into the fit (never more than MAX_FIT_VIEWS), left -> right by yaw.

    No video: all valid photos (validate order).
    VIDEO_MODE=replace_profiles: left_45, front, right_45 + video frames for the two side slots (~±65°).
        A side with no usable video frame falls back to that side's profile photo (if uploaded).
    VIDEO_MODE=fill_missing: photos as uploaded; video frames only fill MISSING profile slots.
    Video failure / no usable frame -> photos only (+ warning).
    Returns (paths, names, info) with info = {"inputs_used": [...], "not_in_fit": [...]}.
    """
    photo = dict(zip(res["ordered_names"], res["ordered_paths"]))
    photo_only = (list(res["ordered_paths"])[:MAX_FIT_VIEWS], list(res["ordered_names"])[:MAX_FIT_VIEWS])

    def done(slots, used_video):
        slots = sorted(slots, key=lambda s_: s_[0])[:MAX_FIT_VIEWS]          # (yaw, name, path)
        names = [n for _, n, _ in slots]
        inputs_used = [n for n in names if not n.startswith("video")] + (["video"] if used_video else [])
        not_in_fit = [n for n in photo if n not in names]
        return [p for _, _, p in slots], names, {"inputs_used": inputs_used, "not_in_fit": not_in_fit}

    if "video" not in up:
        return (*photo_only, {"inputs_used": photo_only[1], "not_in_fit": [n for n in photo if n not in photo_only[1]]})

    sides = ("left_profile", "right_profile")
    if VIDEO_MODE == "fill_missing":
        want = [s_ for s_ in sides if s_ not in photo]
        existing = [0.0, 45.0, -45.0] + [NOMINAL_YAW[s_] for s_ in sides if s_ in photo]
    else:
        want = list(sides)
        existing = [0.0, 45.0, -45.0]
    if not want:
        print(f"[server] job {job_id}: VIDEO_MODE={VIDEO_MODE}, no profile slot to fill -> video not used", flush=True)
        return done([(NOMINAL_YAW[n], n, p) for n, p in photo.items()], False)
    try:
        import video_frames
        vr = video_frames.extract_views(up["video"], f"{d}/video_frames", k=len(want), existing_yaws=existing)
    except Exception:
        traceback.print_exc()
        warnings.append("Video işlenemedi; yalnızca fotoğraflar kullanıldı.")
        return done([(NOMINAL_YAW[n], n, p) for n, p in photo.items()], False)
    frames = list(zip(vr.get("yaws", []), vr.get("paths", [])))
    print(f"[server] job {job_id}: video frames yaw={[round(y, 1) for y, _ in frames]} "
          f"({vr.get('seconds')}s) mode={VIDEO_MODE} slots={want}", flush=True)
    if not frames:
        warnings.append("Videoda kullanılabilir kare bulunamadı; yalnızca fotoğraflar kullanıldı.")
        return done([(NOMINAL_YAW[n], n, p) for n, p in photo.items()], False)

    slots = [(NOMINAL_YAW[n], n, photo[n]) for n in ("left_45", "front", "right_45")]
    if VIDEO_MODE == "fill_missing":
        slots += [(NOMINAL_YAW[n], n, photo[n]) for n in sides if n in photo]
    used_video = False
    for side in want:
        sign = -1.0 if side.startswith("left") else 1.0
        cands = [(y, p) for y, p in frames if y * sign >= VIDEO_MIN_SIDE_YAW]
        if cands:
            y, p = min(cands, key=lambda c: abs(c[0] - sign * VIDEO_TARGET_YAW))
            frames.remove((y, p))
            slots.append((y, f"video_{y:+.0f}", p))
            used_video = True
        elif side in photo:                     # replace_profiles: no frame for this side -> profile photo
            slots.append((NOMINAL_YAW[side], side, photo[side]))
    # Top up: if fewer than MAX_FIT_VIEWS images, add the remaining video frames that add the most new
    # angle (≥ VIDEO_MIN_GAP from every slot). Keeps the warmed 5-image layout and always uses the video.
    while len(slots) < MAX_FIT_VIEWS and frames:
        gap = lambda y: min(abs(y - s_[0]) for s_ in slots)
        y, p = max(frames, key=lambda c: gap(c[0]))
        frames.remove((y, p))
        if gap(y) < VIDEO_MIN_GAP:
            break
        slots.append((y, f"video_{y:+.0f}", p))
        used_video = True
    if not used_video:
        warnings.append("Videoda yeterince yana dönük kare bulunamadı; yalnızca fotoğraflar kullanıldı.")
    if VIDEO_MODE == "replace_profiles":
        # TODO: profile photos not in the fit could still help the texture, but export.Exporter only
        # bakes from fitted views (needs their camera poses). Left out for now.
        pass
    return done(slots, used_video)


def _input_mode(up):
    has_photo = any(k in FIELDS for k in up)
    if "video" in up:
        return "photos+video" if has_photo else "video"
    return "photos"


def _video_only_inputs(job_id, up, d, warnings, V):
    """Video-only: pick front / left_45 / right_45 (+ wide-angle extras) from the video, validate them.

    Returns (error, paths, names, fit_info, view_names).
    """
    import video_frames
    try:
        vr = video_frames.extract_video_only(up["video"], f"{d}/video_frames")
    except Exception:
        traceback.print_exc()
        return ("Video işlenemedi. Lütfen farklı bir video deneyin (MP4 veya MOV, orijinal dosya).", None, None, None, None)
    print(f"[server] job {job_id}: video-only frames {[(n, y) for n, y, _ in vr['views']]} ({vr['seconds']}s) "
          f"yaw_range={vr['info'].get('yaw_range')}", flush=True)
    if not vr["ok"]:
        return vr["error"], None, None, None, None
    by_name = {n: p for n, _, p in vr["views"]}
    res = V.validate({"front": by_name["video_front"], "left_45": by_name["video_left_45"],
                      "right_45": by_name["video_right_45"]})
    for w in res["warnings"]:
        warnings.append(w.replace("fotoğrafında", "video karesinde").replace("fotoğrafı", "video karesi")
                        .replace("fotoğraflar", "kareler"))
    if not res["ok"]:
        msg = res["error"].replace("fotoğrafında", "video karesinde").replace("fotoğrafı", "video karesi")
        msg = msg.replace("bir fotoğraf yükleyin", "bir video yükleyin")
        return (msg + " Videoyu iyi ışıkta, yüzünüz net görünecek şekilde tekrar çekin.", None, None, None, None)
    views = vr["views"][:MAX_FIT_VIEWS]
    names = [n for n, _, _ in views]
    paths = [p for _, _, p in views]
    view_names = [n[len("video_"):] if n in ("video_front", "video_left_45", "video_right_45") else "video"
                  for n in names]
    return None, paths, names, {"inputs_used": ["video"], "not_in_fit": []}, view_names


def _process(job_id):
    job = JOBS[job_id]
    d = job["_dir"]
    up = job["_uploads"]
    t_job = time.time()
    st = {}
    warnings = []
    pipe, clear, inputs, ex, V = (ENGINE[k] for k in ("pipe", "clear", "inputs", "exporter", "validate"))
    name = f"job_{job_id}"

    # P1 -------------------------------------------------------------------------------------
    _set(job_id, status="processing", stage="p1_validate")
    t = time.time()
    input_mode = _input_mode(up)
    view_names = None
    if input_mode == "video":
        err, paths, names, fit_info, view_names = _video_only_inputs(job_id, up, d, warnings, V)
        if err:
            _set(job_id, status="failed", stage=None, error=err, warnings=warnings)
            print(f"[server] job {job_id} rejected in P1 (video): {err}", flush=True)
            return
    else:
        res = V.validate({k: v for k, v in up.items() if k in FIELDS or k == "bottom"})
        warnings += res["warnings"]
        if not res["ok"]:
            _set(job_id, status="failed", stage=None, error=res["error"], warnings=warnings)
            print(f"[server] job {job_id} rejected in P1: {res['error']}", flush=True)
            return
        paths, names, fit_info = _fit_inputs(job_id, res, up, d, warnings)
    bottom_path = None                           # optional from-below photo: texture only, never in the fit
    bottom_src = up.get("bottom") if input_mode == "video" else res.get("bottom_path")   # validate may re-pick it by angle
    if bottom_src:
        try:
            bw = V.check_bottom(bottom_src)
            warnings += bw["warnings"]
            bottom_path = bottom_src if bw["face_found"] else None
        except Exception:
            traceback.print_exc()
            warnings.append("Alttan fotoğraf denetlenemedi; modelde kullanılmadı.")
    img_dir = inputs.prepare(paths, f"{d}/images")
    st["p1_validate"] = time.time() - t
    _set(job_id, warnings=list(warnings))
    if len(paths) not in WARM_LAYOUTS:
        print(f"[server] job {job_id}: {len(paths)} views not in WARM_LAYOUTS {WARM_LAYOUTS} "
              f"-> first run of this layout will be slower", flush=True)

    # P2 + P3 (WarmPipeline; stage switches to p3 when the tracker starts) -----------------------
    _set(job_id, stage="p2_preprocess")
    clear(name)
    orig_dummy = pipe._write_dummy_mica

    def _dummy_and_stage(nm):
        _set(job_id, stage="p3_fit")
        return orig_dummy(nm)

    pipe._write_dummy_mica = _dummy_and_stage
    try:
        q = job.get("_quality")
        if q in QUALITY_ITERS:
            it, git = QUALITY_ITERS[q]
            r = pipe.run(img_dir, name, iters=it, global_iters=git)
        else:
            r = pipe.run(img_dir, name)
    finally:
        pipe._write_dummy_mica = orig_dummy
    tt = r["times"]
    st["p2_preprocess"] = sum(tt.get(k, 0) for k in ("crop", "seg", "normals", "uv"))
    st["p3_fit"] = tt.get("track", 0)

    # P4 (nose refinement: not separate yet — the fit already uses landmarks/normals/silhouette) --
    _set(job_id, stage="p4_nose")
    st["p4_nose"] = 0.0

    # P5 + P6 ---------------------------------------------------------------------------------
    _set(job_id, stage="p5_texture")
    out = f"{d}/out"
    if view_names is None:
        view_names = [n if not n.startswith("video") else "video" for n in names]
    meta_extra = {"input_mode": input_mode, "inputs_used": fit_info["inputs_used"], "fit_inputs": list(names), "video_mode": VIDEO_MODE,
                  "warnings": warnings, "stage_seconds": {k: round(v, 2) for k, v in st.items()}}
    if fit_info["not_in_fit"]:
        meta_extra["not_in_fit"] = fit_info["not_in_fit"]
    orig_bake = ex.bake_texture

    def _bake_and_stage(*a, **k):
        r_ = orig_bake(*a, **k)
        _set(job_id, stage="p6_export")
        return r_

    ex.bake_texture = _bake_and_stage
    orig_nose = ex.nose
    if job.get("_quality") == "fast":
        ex.nose = None                      # fast job: no nose refinement
    meta_extra["quality"] = job.get("_quality") or QUALITY
    try:
        files = ex.export(r["tracking_dir"], r["preprocessed_dir"], out, meta_extra=meta_extra, view_names=view_names,
                          bottom_path=bottom_path)
    finally:
        ex.bake_texture = orig_bake
        ex.nose = orig_nose
    # final meta: processing_seconds = queue pickup -> files written
    with open(files["meta"]) as fh:
        meta = json.load(fh)
    meta["processing_seconds"] = round(time.time() - t_job, 2)
    bv = meta.get("bottom_view")
    if bv is not None:
        if bv.get("used"):
            meta["inputs_used"] = list(meta.get("inputs_used", [])) + ["bottom"]
        else:
            warnings.append("Alttan fotoğraf hizalanamadı; modelde kullanılmadı.")
        meta["warnings"] = warnings
    with open(files["meta"], "w") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)
    base = f"/jobs/{job_id}"
    _set(job_id, status="completed", stage=None, warnings=warnings,
         files={"model": f"{base}/model.glb", "regions": f"{base}/regions.json", "meta": f"{base}/meta.json"},
         processing_seconds=meta["processing_seconds"])
    print(f"[server] job {job_id} done in {meta['processing_seconds']}s views={len(paths)}",
          meta.get("stage_seconds"), flush=True)


def _run_job(job_id):
    """Run one job with the timeout watchdog; never raises."""
    timer = threading.Timer(JOB_TIMEOUT_S, _on_timeout, (job_id,)) if JOB_TIMEOUT_S > 0 else None
    if timer:
        timer.daemon = True
    CURRENT.update(job=job_id, since=time.time())
    if timer:
        timer.start()
    try:
        _process(job_id)
    except JobAborted:
        job = JOBS.get(job_id)
        if job is not None:
            shutil.rmtree(f"{job['_dir']}/out", ignore_errors=True)
        print(f"[server] job {job_id} aborted (timeout or cancelled) ({time.time() - CURRENT['since']:.1f}s)", flush=True)
    except Exception as e:
        traceback.print_exc()
        msg = "GPU belleği yetmedi, lütfen tekrar deneyin." if "out of memory" in str(e).lower() \
            else "Model oluşturulurken beklenmeyen bir hata oluştu. Lütfen tekrar deneyin."
        with LOCK:
            job = JOBS.get(job_id)
            if job is not None and not job.get("_timed_out"):
                job.update(status="failed", stage=None, error=msg)
    finally:
        if timer:
            timer.cancel()
        try:                                       # intermediate crops/normals are personal data too
            if "clear" in ENGINE:
                ENGINE["clear"](f"job_{job_id}")
        except Exception:
            traceback.print_exc()
        CURRENT.update(job=None, since=None)


def _worker():
    while True:
        job_id = Q.get()
        try:
            if job_id not in JOBS:              # wiped while queued
                continue
            while not STATE["ready"] and STATE["phase"] != "error":
                time.sleep(0.5)
            if STATE["phase"] == "error":
                with LOCK:
                    if job_id in JOBS:
                        JOBS[job_id].update(status="failed", error="Sunucu modelleri yüklenemedi.")
                continue
            _run_job(job_id)
        finally:
            Q.task_done()


@app.on_event("startup")
def _startup():
    os.makedirs(JOBS_DIR, exist_ok=True)
    threading.Thread(target=_engine_init, daemon=True).start()
    threading.Thread(target=_worker, daemon=True).start()


# ----------------------------------------------------------------------------- upload helpers
def _is_heic(path, filename, content_type):
    if os.path.splitext(filename or "")[1].lower() in HEIC_EXT:
        return True
    if (content_type or "").lower() in ("image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"):
        return True
    with open(path, "rb") as fh:
        head = fh.read(12)
    return len(head) >= 12 and head[4:8] == b"ftyp" and head[8:12] in HEIC_BRANDS


def _reject(d, code, msg):
    shutil.rmtree(d, ignore_errors=True)
    raise HTTPException(code, msg)


def _save_upload(f, field, d):
    """Validate type/size of one upload and write it to d/uploads. Returns the path. Raises HTTPException."""
    is_video = field == "video"
    lbl = FIELD_TR[field]
    ext = os.path.splitext(f.filename)[1].lower()
    ctype = (f.content_type or "").lower()
    if not is_video and (ext in HEIC_EXT or ctype in ("image/heic", "image/heif")):
        _reject(d, 415, f"{lbl} fotoğrafı HEIC formatında. Lütfen JPG veya PNG olarak gönderin.")
    ok = ext in (VID_EXT if is_video else IMG_EXT) or (not ext and ctype.startswith("video/" if is_video else "image/"))
    if not ok:
        _reject(d, 415, f"{lbl} dosyasının türü desteklenmiyor ({f.filename}). "
                        + ("MP4, MOV veya WebM gönderin." if is_video else "JPG veya PNG gönderin."))
    ext = ext or (".mp4" if is_video else ".jpg")
    limit_mb = MAX_VIDEO_MB if is_video else MAX_IMAGE_MB
    limit = int(limit_mb * 1024 * 1024)
    path = f"{d}/uploads/{field}{ext}"
    n = 0
    with open(path, "wb") as fh:
        while True:
            chunk = f.file.read(CHUNK)
            if not chunk:
                break
            n += len(chunk)
            if n > limit:
                fh.close()
                _reject(d, 413, f"{lbl} dosyası çok büyük (en fazla {limit_mb:g} MB).")
            fh.write(chunk)
    if n == 0:
        _reject(d, 400, f"{lbl} dosyası boş. Lütfen tekrar seçin.")
    if not is_video:
        if _is_heic(path, f.filename, ctype):
            _reject(d, 415, f"{lbl} fotoğrafı HEIC formatında. Lütfen JPG veya PNG olarak gönderin.")
        try:
            from PIL import Image
            with Image.open(path) as im:
                im.verify()
        except Exception:
            _reject(d, 415, f"{lbl} fotoğrafı açılamadı. Lütfen JPG veya PNG gönderin.")
    return path


# ----------------------------------------------------------------------------- endpoints
def _public(job):
    out = {k: v for k, v in job.items() if not k.startswith("_") and v is not None}
    out.setdefault("warnings", [])
    return out


@app.get("/health")
def health():
    cur = CURRENT["job"]
    return {**STATE, "version": VERSION, "queued": Q.qsize(), "jobs": len(JOBS),
            "busy": cur is not None,
            "current_job_seconds": round(time.time() - CURRENT["since"], 1) if cur and CURRENT["since"] else None,
            "warm_layouts": WARM_LAYOUTS, "max_fit_views": MAX_FIT_VIEWS, "video_mode": VIDEO_MODE, "job_timeout_seconds": JOB_TIMEOUT_S,
            "max_image_mb": MAX_IMAGE_MB, "max_video_mb": MAX_VIDEO_MB}


@app.post("/reconstruct")
def reconstruct(front: UploadFile = File(None), right_45: UploadFile = File(None), left_45: UploadFile = File(None),
                right_profile: UploadFile = File(None), left_profile: UploadFile = File(None),
                video: UploadFile = File(None), bottom: UploadFile = File(None), quality: str = Form(None)):
    quality = (quality or "").strip().lower() or None
    if quality is not None and quality not in QUALITY_ITERS:
        raise HTTPException(422, "Geçersiz kalite: 'fast' ya da 'high' olmalı.")
    given = {"front": front, "right_45": right_45, "left_45": left_45,
             "right_profile": right_profile, "left_profile": left_profile, "video": video, "bottom": bottom}
    given = {k: f for k, f in given.items() if f is not None and getattr(f, "filename", None)}
    photos_given = [k for k in given if k not in ("video", "bottom")]
    video_only = "video" in given and not photos_given
    missing = [FIELD_TR[k] for k in REQUIRED if k not in given]
    if missing and not video_only:
        raise HTTPException(422, "Eksik fotoğraf: " + ", ".join(missing) + ". Ön, sağ çapraz ve sol çapraz zorunludur "
                                 "(ya da yalnızca tek bir baş çevirme videosu gönderin).")
    if not given:
        raise HTTPException(422, "Dosya gönderilmedi.")
    job_id = uuid.uuid4().hex[:12]
    d = f"{JOBS_DIR}/{job_id}"
    os.makedirs(f"{d}/uploads")
    uploads = {field: _save_upload(f, field, d) for field, f in given.items()}
    with LOCK:
        JOBS[job_id] = {"job_id": job_id, "status": "queued", "warnings": [], "created": time.time(),
                        "_dir": d, "_uploads": uploads, "_quality": quality}
    Q.put(job_id)
    print(f"[server] job {job_id} queued: {sorted(uploads)} mode={_input_mode(uploads)} quality={quality or QUALITY}", flush=True)
    return {"job_id": job_id, "status": "queued"}


@app.get("/jobs")
def list_jobs():
    with LOCK:
        return [_public(j) for j in JOBS.values()]


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    with LOCK:
        job = JOBS.get(job_id)
        if job is None:
            raise HTTPException(404, "İş bulunamadı.")
        pub = _public(job)
    created = pub.pop("created", None)
    if isinstance(created, (int, float)):
        pub["elapsed_seconds"] = round(time.time() - created, 1)
    return pub


@app.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    """The user stops a queued or running job. The running stage finishes, then the job is discarded."""
    with LOCK:
        job = JOBS.get(job_id)
        if job is None:
            raise HTTPException(404, "İş bulunamadı.")
        if job["status"] in ("queued", "processing"):
            job.update(status="failed", stage=None, _timed_out=True, error="İş kullanıcı tarafından iptal edildi.")
    print(f"[server] job {job_id} cancelled by user", flush=True)
    return {"job_id": job_id, "status": "failed", "cancelled": True}


@app.get("/jobs/{job_id}/{fname}")
def get_file(job_id: str, fname: str):
    job = JOBS.get(job_id)
    if job is None or fname not in FILES:
        raise HTTPException(404, "Dosya bulunamadı.")
    path = f"{job['_dir']}/out/{fname}"
    if job.get("status") != "completed" or not os.path.exists(path):
        raise HTTPException(404, "Dosya henüz hazır değil.")
    return FileResponse(path, media_type=FILES[fname], filename=fname)


@app.delete("/jobs")
def wipe_jobs():
    """Privacy: delete every job (photos, video, models, intermediate data)."""
    with LOCK:
        busy = CURRENT["job"] is not None or any(j["status"] in ("queued", "processing") for j in JOBS.values())
        if busy:
            raise HTTPException(409, "Devam eden bir iş var. İş bitince tekrar deneyin.")
        ids = list(JOBS)
        JOBS.clear()
    if "clear" in ENGINE:
        for jid in ids:
            try:
                ENGINE["clear"](f"job_{jid}")
            except Exception:
                traceback.print_exc()
    shutil.rmtree(JOBS_DIR, ignore_errors=True)
    os.makedirs(JOBS_DIR, exist_ok=True)
    print(f"[server] DELETE /jobs: {len(ids)} job(s) wiped", flush=True)
    return {"deleted": True, "count": len(ids)}
