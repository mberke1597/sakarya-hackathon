#!/bin/bash
# Start the backend in WSL (from Windows):
#   wsl -d Ubuntu -- bash /mnt/c/<path-to-repo>/backend/run_server.sh
# Ready when the log prints "[server] READY" (or GET http://localhost:8000/health -> "ready": true).
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ ! -f ~/miniforge3/etc/profile.d/conda.sh ]; then echo "conda not found at ~/miniforge3: run  bash $HERE/setup_wsl.sh  first (see SETUP.md)"; exit 1; fi
source ~/miniforge3/etc/profile.d/conda.sh
conda activate p3dmm || { echo "conda env p3dmm missing: run  bash $HERE/setup_wsl.sh  (or unpack_env.sh)"; exit 1; }
mkdir -p ~/tmp
export TMPDIR=~/tmp WANDB_MODE=disabled TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1
if [ ! -f "$HERE/assets/flame_nose_assets.npz" ]; then
  echo "assets/flame_nose_assets.npz missing -> building it from your FLAME download"; python "$HERE/build_assets.py" || exit 1
fi
cd ~/pixel3dmm/scripts
exec uvicorn --app-dir "$HERE" server:app --host 0.0.0.0 --port 8000 --workers 1
