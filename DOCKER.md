# Run Nose Studio with Docker (recommended)

Docker packs the whole backend (CUDA 11.8, Python 3.9, torch 2.7.1, PyTorch3D, nvdiffrast, Pixel3DMM at
pinned commits, numpy 1.23.0) into one image, so there is no conda, WSL setup or version hunting.
You only bring two things the image is not allowed to contain: **your own FLAME files** (license) and a GPU.

| Service | URL | What |
|---|---|---|
| `frontend` | http://localhost:5173 | React app (nginx). `/api/*` is proxied to the backend |
| `backend`  | http://localhost:8000 | FastAPI + Pixel3DMM (GPU). `GET /health` |

## 1. Docker Desktop + GPU (once)
1. Update the **NVIDIA Windows driver** (normal GeForce/Studio driver).
2. Install **Docker Desktop**; in Settings > General keep **"Use the WSL 2 based engine"** on.
   Give WSL enough memory: `%USERPROFILE%\.wslconfig` with `[wsl2]`, `memory=11GB`, `swap=8GB`, then `wsl --shutdown`.
3. Check that containers see the GPU:
   ```
   docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi
   ```
   It must print your GPU. If not, see Troubleshooting.

Needs about 30 GB free disk (image about 20 GB, weights 3.7 GB, caches).

## 2. FLAME (license, once per person)
FLAME is licensed per person, so it is not in git or in the image. Register (free) at
https://flame.is.tue.mpg.de, verify the e-mail and accept the license. **Do this early**, approval can take a while.
Then pick one:

- **a) Zips by hand:** download `FLAME2020.zip` and `FLAME2023.zip` from the site (optionally `FLAME_masks.zip`)
  and put them into a folder `flame/` next to `docker-compose.yml`. No need to unzip; the container does it.
  Unzipped files work too (any sub-folder layout): `generic_model.pkl`, `flame2023.pkl`, `flame2023_no_jaw.pkl`.
- **b) Let the container download them** with your login (asked in the terminal, password hidden, never stored or logged):
  ```
  docker compose run --rm backend fetch-flame
  ```
  (builds the image first if needed). The zips land in `./flame/`.

`flame/` is git-ignored. Never commit it, never share it, never bake it into an image.
(`head_template.obj`, `landmark_embedding.npy` and `FLAME_masks.pkl` come from the public MICA repo if your
download does not include them.)

## 3. Start
From the repo root:
```
docker compose up --build
```
- First build: about 40-60 min (PyTorch3D compiles from source). Faster: build only for your GPU by creating a
  file `.env` next to `docker-compose.yml` with the line `TORCH_CUDA_ARCH_LIST=8.6`
  (RTX 20xx = 7.5, 30xx = 8.6, 40xx = 8.9). Add `MAX_JOBS=2` there if the build runs out of RAM.
- First start downloads the Pixel3DMM weights (3.7 GB, Google Drive) into the Docker volume `p3dmm_weights`,
  and some small models into `p3dmm_cache`. Only once; resumable (just run `docker compose up` again if it stops).
- Later starts: `docker compose up` (add `-d` to run in the background, `docker compose logs -f backend` for the log).

## 4. Open
- On this PC: http://localhost:5173
- Phone on the same Wi-Fi: http://<pc-ip>:5173 (find the IP with `ipconfig`, "IPv4 Address").
  Windows may ask to allow Docker through the firewall: allow it for private networks.
- Different ports: put `FRONTEND_PORT=8080` / `BACKEND_PORT=8001` into the `.env` file next to `docker-compose.yml`.

## 5. Wait for ready
The backend loads all models and runs a warm-up job: about 2-5 min (the first start is slower: nvdiffrast and
`torch.compile` compile their kernels; they are cached in the `p3dmm_cache` volume).
Ready when http://localhost:8000/health (or http://localhost:5173/api/health) shows `"ready": true`
and `docker compose ps` shows the backend as `healthy`. The log prints `[server] READY`.

## Useful commands
| Command | What |
|---|---|
| `docker compose run --rm backend check` | shows FLAME / weights / imports / GPU status |
| `docker compose logs -f backend` | server log (one line per job) |
| `docker compose down` | stop (volumes with weights and caches stay) |
| `curl -X DELETE http://localhost:8000/jobs` | end of the event: delete all uploaded photos and outputs |
| `docker volume rm p3dmm_data` | delete all job data (after `down`) |
| `docker volume rm p3dmm_weights p3dmm_cache` | free disk (weights will be downloaded again) |
| `WARM_LAYOUTS=`, `MAX_FIT_VIEWS=7`, `VIDEO_MODE`, `JOB_TIMEOUT_S` in `.env` | backend settings, see `backend/README_API.md` |

## Troubleshooting
| Problem | Fix |
|---|---|
| `could not select device driver "nvidia"` / `no GPU visible` | Update the NVIDIA Windows driver, update Docker Desktop, make sure the WSL 2 engine is on, `wsl --shutdown`, restart Docker Desktop. The `nvidia-smi` test in step 1 must work. Linux hosts need the NVIDIA Container Toolkit. |
| Backend exits with "FLAME model files are missing" | Step 2: put the zips/files into `./flame` (next to `docker-compose.yml`) or run `docker compose run --rm backend fetch-flame`. |
| `fetch-flame` says download failed | Wrong e-mail/password, or the license was not accepted on the FLAME website (log in there once). |
| Weights download fails (`gdown`) | Google Drive rate limit: wait about an hour and run `docker compose up` again (it resumes). |
| CUDA `no kernel image is available` | Your GPU arch is not in the build: put `TORCH_CUDA_ARCH_LIST=<your value>` into `.env` and run `docker compose build backend` (values: https://developer.nvidia.com/cuda-gpus). |
| Build killed / out of memory | `MAX_JOBS=2` in `.env`, then `docker compose build backend`; give WSL more memory in `.wslconfig`. |
| `port is already allocated` | Something uses 8000/5173 (for example the native `run_server.sh`). Stop it or use `BACKEND_PORT` / `FRONTEND_PORT`. |
| CUDA out of memory | The GPU needs about 4.5 GB free; close other GPU apps (games, other servers). |
| Phone cannot connect | Same Wi-Fi, use the PC's IPv4 address, allow Docker Desktop in the Windows firewall (private network). |
| Upload fails with 413 | nginx accepts up to 110 MB per request (`frontend/nginx.conf`); the backend limits are 25 MB per photo, 100 MB per video. |

## Without Docker
Native WSL setup: [backend/SETUP.md](backend/SETUP.md).
