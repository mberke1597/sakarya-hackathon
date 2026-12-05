# Backend setup (Windows + WSL2 Ubuntu + NVIDIA GPU)

Easiest: use Docker, see [../DOCKER.md](../DOCKER.md); native WSL setup below.

The backend turns 3-5 phone photos (+ optional video) into a textured FLAME head (`model.glb`),
nose-tool regions (`regions.json`) and measurements (`meta.json`). API contract: `../docs/spec.md`.

## 0. Do this first: FLAME account (approval can take time)
The FLAME head model is licensed per person and is NOT in git or in any archive. Everyone needs their own free account:
register at https://flame.is.tue.mpg.de, verify the e-mail and accept the license. **Register early**, approval can take a while.
Our scripts ask for your login interactively (password hidden, never stored, logged or written to a file),
or you can download `FLAME2020.zip` and `FLAME2023.zip` yourself and pass `--flame-zips <dir>`.

## 1. Windows prerequisites
1. Update the **NVIDIA Windows driver** (the normal GeForce/Studio driver; do not install a Linux driver).
2. Install WSL2 + Ubuntu (PowerShell as admin): `wsl --install -d Ubuntu`, reboot, create your Linux user.
3. Create `%USERPROFILE%\.wslconfig`:
   ```
   [wsl2]
   memory=11GB
   swap=8GB
   ```
   then run `wsl --shutdown` in PowerShell and open Ubuntu again.
4. In Ubuntu, `nvidia-smi` must print your GPU. At least 40 GB free disk.
5. Node.js 18+ on Windows (for the frontend).

All commands in sections 2-4 run **inside Ubuntu** (type `wsl -d Ubuntu`). The repo can stay on the Windows disk,
e.g. `/mnt/c/Users/<you>/.../sakarya-hackathon`; the heavy files go to your Linux home.

## 2a. Option A, fast (about 15 min): archive from a teammate
The teammate who has a working setup runs `bash backend/pack_env.sh` (makes `~/p3dmm_bundle.tar`, about 9 GB, without FLAME)
and gives you the file by USB / LAN (from Windows it is visible at `\\wsl$\Ubuntu\home\<user>\`).
Copy it into your WSL home, then:
```
cd /mnt/c/Users/<you>/<...>/sakarya-hackathon/backend
bash unpack_env.sh ~/p3dmm_bundle.tar          # asks for your FLAME e-mail + password (hidden)
# no login wanted? download the zips in a browser, then:
# bash unpack_env.sh ~/p3dmm_bundle.tar --flame-zips /mnt/c/Users/<you>/Downloads
```
It installs Miniforge if missing, unpacks env `p3dmm` and `~/pixel3dmm`, writes the config, builds
`assets/flame_nose_assets.npz` and runs a CPU self-test.

## 2b. Option B, from scratch (about 45-60 min, mostly compiling PyTorch3D)
```
cd /mnt/c/Users/<you>/<...>/sakarya-hackathon/backend
bash setup_wsl.sh                       # or: bash setup_wsl.sh --flame-zips /mnt/c/Users/<you>/Downloads
```
Idempotent: if it stops (network, Google Drive rate limit), just run it again; finished steps are skipped.
`bash setup_wsl.sh --check` reports which steps are done, `--dry-run` prints actions without doing them
(`--dry-run --fresh` shows the full plan as on a new machine). It pins exact versions
(Python 3.9, CUDA 11.8 nvcc and gcc 11 in the env, torch 2.7.1+cu118, PyTorch3D and nvdiffrast at fixed commits,
numpy 1.23.0) from `environment.yml`, `requirements.txt` and `patches/`.
It needs `sudo` once for `apt install unzip` if that is missing.

## 3. Start the backend
```
wsl -d Ubuntu -- bash /mnt/c/Users/<you>/<...>/sakarya-hackathon/backend/run_server.sh
```
Startup about 2 min (models load, then a warm-up job). Ready when `http://localhost:8000/health` shows `"ready": true`
(the log prints `[server] READY`). The very first run compiles the nvdiffrast CUDA plugin (1-2 min). Details: `README_API.md`.

## 4. Start the frontend (Windows terminal)
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 (it reaches the backend through the Vite `/api` proxy).

## Troubleshooting
| Problem | Fix |
|---|---|
| `conda not found` / `conda: command not found` | `source ~/miniforge3/etc/profile.d/conda.sh`. If `~/miniforge3` does not exist, run option A or B first. |
| `FLAME not found` / missing `generic_model.pkl`, `flame2023.pkl` | The FLAME step did not finish. Re-run `unpack_env.sh` / `setup_wsl.sh` (it only does the missing parts) with your FLAME login or `--flame-zips`. Files must be in `~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020/` and `FLAME2023/`. Check: `bash setup_wsl.sh --check`. |
| `numpy 2` errors, `chumpy`/`bool`/`inspect.getargspec` errors | numpy must be exactly 1.23.0: `conda activate p3dmm; pip install "numpy==1.23.0"`. Never run `pip install -U` on other packages without the pin. |
| CUDA "no kernel image" / wrong arch | `export TORCH_CUDA_ARCH_LIST=<your GPU, e.g. 8.6>` (list: https://developer.nvidia.com/cuda-gpus) and rerun the script; PyTorch3D needs a rebuild: `pip uninstall pytorch3d` then `setup_wsl.sh`. Also `conda env config vars set -n p3dmm TORCH_CUDA_ARCH_LIST=8.6`. |
| `No space left on device` in `/tmp` | `/tmp` in WSL is small. Use `export TMPDIR=~/tmp; mkdir -p ~/tmp` (the scripts and `run_server.sh` already do). |
| Killed / out of memory / WSL freezes | Set `memory=11GB`, `swap=8GB` in `%USERPROFILE%\.wslconfig`, `wsl --shutdown`, retry. Close other GPU/RAM-heavy apps. Lower `MAX_JOBS=2` when compiling. |
| `nvidia-smi` fails in WSL | Update the NVIDIA Windows driver, `wsl --shutdown`, reopen Ubuntu. |
| Google Drive download quota (`gdown` fails) | Wait about an hour, re-run, or use Option A. |
| Port 8000 busy | A server is already running (`curl localhost:8000/health`). |

## Files
| File | Purpose |
|---|---|
| `setup_wsl.sh` | build everything from scratch (idempotent; `--check`, `--dry-run`, `--fresh`, `--flame-zips`, `--skip-flame`) |
| `pack_env.sh` / `unpack_env.sh` | make / restore the fast archive (conda-pack of `p3dmm` + `~/pixel3dmm` + weights, no FLAME) |
| `lib_setup.sh` | shared step functions (sourced) |
| `environment.yml`, `requirements.txt`, `patches/` | pinned conda layer, pinned pip layer, tracker.py `P3DMM_COMPILE` patch |
| `run_server.sh` | start the API server |

## What runs where
| Part | Location | In git? |
|---|---|---|
| This code (FastAPI server, pipeline glue, export, nose tools) | `backend/` | yes |
| Pixel3DMM (preprocessing nets + FLAME tracker) | `~/pixel3dmm` in WSL | no |
| FLAME model files | `~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/` | no (license) |
| `assets/flame_nose_assets.npz` | built by `build_assets.py` from your FLAME files | no (license) |

## Measured (RTX laptop GPU, 6 GB)
5 photos (or 3 photos + video): about 46-51 s from upload to downloadable model.

## Privacy
Photos/videos are personal data: they stay on this machine, are never committed (see `.gitignore`), and
`DELETE /jobs` wipes all job data at the end of the event.
