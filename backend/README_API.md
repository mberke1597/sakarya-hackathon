# Backend API: how to run

The full contract is in `../docs/spec.md`. This page covers the practical steps.

## 1. Start the server (about 4.5 min before it is ready)

From Windows (PowerShell or cmd):

```
wsl -d Ubuntu -- bash <repo>/backend/run_server.sh
```

This loads all models onto the GPU once, then runs a warm-up job for each layout in `WARM_LAYOUTS`.
**Start it well before the jury test.** Leave the window open: it is the server log.

Optional environment variables (set them before `run_server.sh`, e.g. `WARM_LAYOUTS=5 bash run_server.sh`):

| Variable | Default | Meaning |
|---|---|---|
| `WARM_LAYOUTS` | `5` | Image counts to warm up (comma list; `""` = none) |
| `MAX_FIT_VIEWS` | `5` | Max images sent into the fit (7 views: 76 s fit vs 46 s for 5) |
| `VIDEO_MODE` | `replace_profiles` | With a video: `replace_profiles` = left_45 + front + right_45 + video frames at ~±65° (a side without a frame ≥50° falls back to its profile photo); `fill_missing` = video only fills missing profile slots. No video: all photos |
| `JOB_TIMEOUT_S` | `480` | A running job is failed after this many seconds |
| `MAX_IMAGE_MB` / `MAX_VIDEO_MB` | `25` / `100` | Upload limits (413 above) |
| `JOBS_DIR` | `~/nose_jobs` | Uploads and outputs (WSL disk) |

## Quality preset (QUALITY env var)

`QUALITY=high` (default): FLAME fit 1000 / 3000 iterations (per-view / global) plus nose refinement; about 3-3.5 min per job on a 6 GB laptop GPU. `QUALITY=fast`: 300 / 450 iterations, no nose refinement, about 1 min. Override with `FIT_ITERS`, `FIT_GLOBAL_ITERS`, `NOSE_REFINE=0|1`. The 5-view layout is warmed up at startup in both modes. `JOB_TIMEOUT_S` defaults to 540 s.

## 2. Wait for ready

```
curl http://localhost:8000/health
```

Wait for `"ready": true` (`phase` goes `loading_models` → `warmup_5_views` → `ready`).
The log prints `[server] READY load=…s warmup=…s`. If `phase` is `error`, read the log.

## 3. Test with the CLI client

From WSL (env `p3dmm`, which has `requests`):

```
python <repo>/backend/client_test.py \
  --dir <folder with photos> \
  --left_profile 1.jpeg --left_45 2.jpeg --front 3.jpeg --right_45 4.jpeg --right_profile 5.jpeg \
  --out /tmp/person1_api
```

It waits for `/health`, uploads, prints each stage with elapsed seconds, downloads
`model.glb`, `regions.json`, `meta.json` and prints `TOTAL upload -> files downloaded: N s`.
Add `--video clip.mp4` to send a video, `--base http://<ip>:8000` for another machine.

The server prints one line per job: `[server] job <id> done in 63.5s views=5 {stage seconds}`, plus
`video frames yaw=[...] mode=...` when a video is used. `meta.json` has `input_mode` (`photos`/`video`/`photos+video`), `fit_inputs`, `inputs_used`, `video_mode`.
Video-only: `python client_test.py --dir <dir> --video clip.mp4` (no photos); fit_inputs are `video_left_45`, `video_front`, `video_right_45`, `video_<yaw>`.

## 4. Endpoints

| Method | Path | Notes |
|---|---|---|
| `GET` | `/health` | `ready`, `phase`, `busy`, `queued`, settings |
| `POST` | `/reconstruct` | multipart. Three input modes (auto-detected): photos (`front`, `left_45`, `right_45` required; `left_profile`, `right_profile` optional; `bottom` = optional from-below photo, texture only, never in the fit, see `meta.json > bottom_view`, `inputs_used` may contain `"bottom"`), video only (just `video`; the server picks front / ±45 / up to 2 wide-angle frames from it), photos + video. 400 empty, 413 too big, 415 HEIC/unsupported, 422 missing. Video-only with too little head turn -> job fails with a Turkish message |
| `GET` | `/jobs/{id}` | `status` queued / processing (+ `stage`) / completed (+ `files`) / failed (+ `error`); `warnings` |
| `GET` | `/jobs/{id}/model.glb` \| `regions.json` \| `meta.json` | 404 until completed |
| `GET` | `/jobs` | all jobs (debug) |
| `DELETE` | `/jobs` | wipes all jobs, photos and intermediate data. 409 while a job runs |

## 5. End of the event: delete personal data

```
curl -X DELETE http://localhost:8000/jobs
```

Expect `{"deleted": true, "count": N}`. Then stop the server (Ctrl+C in its window).
Also delete any local copies made for testing (e.g. `client_test.py --out` folders, `test_person*_api/`).
