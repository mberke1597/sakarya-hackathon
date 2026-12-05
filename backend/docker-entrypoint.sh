#!/usr/bin/env bash
# Backend container entrypoint.
#   serve        (default) check FLAME, download missing weights, build FLAME assets, start the API on :8000
#   fetch-flame  interactive: download FLAME2020/FLAME2023/FLAME_masks with YOUR OWN FLAME login into /flame
#   prepare      everything of "serve" except starting the server (FLAME check, weights, assets)
#   check        report what is present / missing, start nothing
#   <other>      run it as a command (e.g. bash)
set -euo pipefail

P3DMM=/root/pixel3dmm
PRE=$P3DMM/src/pixel3dmm/preprocessing
FLAME_RT=$PRE/MICA/data                 # where pixel3dmm looks for FLAME (env_paths.FLAME_ASSETS)
FLAME_SRC=/flame                        # host folder ./flame (bind mount)
PUBLIC_FLAME=/opt/mica_flame_public/FLAME2020   # public helper files shipped in the MICA git repo
W=/weights
BACKEND=/app/backend

say()  { printf '[entrypoint] %s\n' "$*"; }
die()  { printf '[entrypoint] ERROR: %s\n' "$*" >&2; exit 1; }

# ------------------------------------------------------------------ FLAME
flame_instructions() {
  cat >&2 <<'EOF'

==================================================================================================
 FLAME model files are missing.  /  FLAME model dosyalari eksik.

 FLAME is licensed per person, so it is NOT in the image or in git. Each person needs their own
 free account: register at https://flame.is.tue.mpg.de (verify the e-mail, accept the license).

 Then EITHER
   a) download FLAME2020.zip and FLAME2023.zip (and optionally FLAME_masks.zip) from the site and
      put them into the folder ./flame next to docker-compose.yml (no need to unzip), OR
   b) let the container download them with your login (asked interactively, never stored):
        docker compose run --rm backend fetch-flame

 Needed in the end: generic_model.pkl (FLAME2020), flame2023.pkl and flame2023_no_jaw.pkl (FLAME2023).
 Then start again:  docker compose up
==================================================================================================
EOF
}

# find a file by name anywhere under /flame (first match, case-insensitive)
find_in_flame() { find "$FLAME_SRC" -maxdepth 5 -type f -iname "$1" 2>/dev/null | head -1; }

unpack_flame_zips() {
  [ -d "$FLAME_SRC" ] || return 0
  local z name dest
  while IFS= read -r z; do
    [ -n "$z" ] || continue
    name="$(basename "$z")"; name="${name%.*}"            # FLAME2020 / FLAME2023 / FLAME_masks
    dest="$FLAME_SRC/_unpacked/$name"
    if [ -f "$dest/.done" ] && [ "$dest/.done" -nt "$z" ]; then continue; fi
    say "unpacking $(basename "$z") -> ./flame/_unpacked/$name"
    unzip -tqq "$z" >/dev/null 2>&1 || { say "WARNING: $(basename "$z") is not a valid zip (wrong login page or partial download?), skipped"; continue; }
    mkdir -p "$dest" && unzip -oq "$z" -d "$dest" && touch "$dest/.done"
  done < <(find "$FLAME_SRC" -maxdepth 2 -type f -iname 'FLAME*.zip' 2>/dev/null)
}

# link one FLAME file into the place pixel3dmm expects. $1 = name, $2 = target dir, $3 = fallback (optional)
link_flame() {
  local name="$1" dir="$2" fallback="${3:-}" src
  src="$(find_in_flame "$name")"
  [ -n "$src" ] || src="$fallback"
  [ -n "$src" ] && [ -s "$src" ] || return 1
  mkdir -p "$dir"; ln -sfn "$src" "$dir/$name"
}

setup_flame() {
  unpack_flame_zips
  local miss=()
  link_flame generic_model.pkl      "$FLAME_RT/FLAME2020"                              || miss+=(FLAME2020/generic_model.pkl)
  link_flame flame2023.pkl          "$FLAME_RT/FLAME2023"                              || miss+=(FLAME2023/flame2023.pkl)
  link_flame flame2023_no_jaw.pkl   "$FLAME_RT/FLAME2023"                              || miss+=(FLAME2023/flame2023_no_jaw.pkl)
  link_flame head_template.obj      "$FLAME_RT/FLAME2020"             "$PUBLIC_FLAME/head_template.obj"           || miss+=(FLAME2020/head_template.obj)
  link_flame landmark_embedding.npy "$FLAME_RT/FLAME2020"             "$PUBLIC_FLAME/landmark_embedding.npy"      || miss+=(FLAME2020/landmark_embedding.npy)
  link_flame FLAME_masks.pkl        "$FLAME_RT/FLAME2020/FLAME_masks" "$PUBLIC_FLAME/FLAME_masks/FLAME_masks.pkl" || miss+=(FLAME2020/FLAME_masks/FLAME_masks.pkl)
  if [ ${#miss[@]} -gt 0 ]; then
    say "missing FLAME files: ${miss[*]}"
    return 1
  fi
  say "FLAME OK (generic_model.pkl, flame2023.pkl, flame2023_no_jaw.pkl from ./flame)"
}

# ------------------------------------------------------------------ fetch-flame (interactive, own login)
urle() { local LANG=C i x s="$1"; for (( i = 0; i < ${#s}; i++ )); do x="${s:i:1}"; [[ "$x" == [a-zA-Z0-9.~-] ]] && printf '%s' "$x" || printf '%%%02X' "'$x"; done; }

fetch_flame() {
  [ -t 0 ] || die "fetch-flame needs a terminal: run  docker compose run --rm backend fetch-flame  (not 'up')"
  [ -d "$FLAME_SRC" ] || die "/flame is not mounted (docker-compose.yml mounts ./flame there)"
  set +x
  echo "FLAME model files need YOUR OWN free account: https://flame.is.tue.mpg.de (verify the e-mail, accept the license)."
  echo "Your login is only sent to download.is.tue.mpg.de; it is not stored, logged or written to a file."
  local user pass sfile out tmp
  read -r -p "FLAME username (e-mail): " user
  read -r -s -p "FLAME password (hidden): " pass; echo
  [ -n "$user" ] && [ -n "$pass" ] || die "empty username or password"
  for sfile in FLAME2020.zip FLAME2023.zip FLAME_masks.zip; do
    out="$FLAME_SRC/$sfile"
    if [ -s "$out" ] && unzip -tqq "$out" >/dev/null 2>&1; then echo "  $sfile already present, skipped"; continue; fi
    tmp="$out.part"
    echo "  downloading $sfile ..."
    # credentials go through stdin (printf is a builtin: not visible in ps / logs)
    if printf 'username=%s&password=%s' "$(urle "$user")" "$(urle "$pass")" \
        | curl -sS -L --fail --retry 2 --data @- -o "$tmp" \
          "https://download.is.tue.mpg.de/download.php?domain=flame&sfile=$sfile&resume=1" \
       && unzip -tqq "$tmp" >/dev/null 2>&1; then
      mv "$tmp" "$out"; echo "  OK $sfile ($(du -h "$out" | cut -f1))"
    else
      rm -f "$tmp"
      if [ "$sfile" = FLAME_masks.zip ]; then echo "  (FLAME_masks.zip failed; not required, the public MICA copy is used)"; continue; fi
      user=""; pass=""
      die "download of $sfile failed: wrong username/password, license not accepted on the website, or no internet"
    fi
  done
  user=""; pass=""
  setup_flame || die "FLAME still incomplete after download"
  echo "Done. Start the app with:  docker compose up"
}

# ------------------------------------------------------------------ weights (volume, downloaded once, resumable)
size_ge() { [ -f "$1" ] && [ "$(stat -c %s "$1")" -ge "$2" ]; }
gdl() {   # id outfile min_bytes
  local id="$1" out="$2" min="$3"
  size_ge "$out" "$min" && return 0
  mkdir -p "$(dirname "$out")"
  say "downloading $(basename "$out") from Google Drive (resumable; rerun if it stops) ..."
  local i
  for i in 1 2 3; do
    gdown --continue -O "$out" "https://drive.google.com/uc?id=$id" && size_ge "$out" "$min" && return 0
    say "attempt $i failed, retrying in 20 s"; sleep 20
  done
  die "could not download $(basename "$out"). Google Drive may be rate-limiting: wait ~1 h and run 'docker compose up' again,
       or download https://drive.google.com/uc?id=$id in a browser and copy it into the volume:
         docker compose cp <file> backend:$out"
}
setup_weights() {
  mkdir -p "$W/pretrained_weights" "$W/pipnet_snapshots"
  gdl 1SDV_8_qWTe__rX_8e4Fi-BE3aES0YzJY "$W/pretrained_weights/uv.ckpt"      2000000000
  gdl 1KYYlpN-KGrYMVcAOT22NkVQC0UAfycMD "$W/pretrained_weights/normals.ckpt" 1300000000
  gdl 1nVkaSbxy3NeqblwMTGvLg4nF49cI_99C "$W/pipnet_snapshots/WFLW/pip_32_16_60_r18_l2_l1_10_1_nb10/epoch59.pth" 40000000
  if ! size_ge "$W/face_landmarker.task" 3000000; then
    say "downloading MediaPipe face_landmarker.task (public, 3.7 MB)"
    curl -fsSL -o "$W/face_landmarker.task" https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task       || die "could not download face_landmarker.task (no internet?)"
  fi
  say "weights OK"
}

# ------------------------------------------------------------------ assets (derived from FLAME, built locally)
setup_assets() {
  if [ ! -s "$BACKEND/assets/flame_nose_assets.npz" ]; then
    say "building assets/flame_nose_assets.npz from FLAME"
    python "$BACKEND/build_assets.py" "$FLAME_RT/FLAME2020"
  fi
}

prepare() {
  mkdir -p /data/preprocessed /data/tracking /data/jobs /data/tmp /root/tmp
  setup_flame || { flame_instructions; exit 2; }
  setup_weights
  setup_assets
}

check() {
  local rc=0
  setup_flame || rc=1
  for f in "$W/pretrained_weights/uv.ckpt" "$W/pretrained_weights/normals.ckpt" \
           "$W/pipnet_snapshots/WFLW/pip_32_16_60_r18_l2_l1_10_1_nb10/epoch59.pth"; do
    if [ -s "$f" ]; then say "OK      $f ($(du -h "$f" | cut -f1))"; else say "MISSING $f"; rc=1; fi
  done
  python -c "import torch, numpy, pytorch3d._C, nvdiffrast.torch, facer, pixel3dmm; print('[entrypoint] imports OK: torch', torch.__version__, 'cuda', torch.cuda.is_available(), 'numpy', numpy.__version__)" || rc=1
  nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader 2>/dev/null || say "no GPU visible (needs --gpus all / gpus: all in compose)"
  exit $rc
}

cmd="${1:-serve}"
case "$cmd" in
  serve)
    prepare
    nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader 2>/dev/null \
      || die "no GPU visible in the container. Docker Desktop needs the WSL2 backend + NVIDIA driver; test with: docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi"
    say "starting API on 0.0.0.0:8000 (ready after the warm-up, ~2-5 min; GET /health -> \"ready\": true)"
    cd "$P3DMM/scripts"
    exec uvicorn --app-dir "$BACKEND" server:app --host 0.0.0.0 --port 8000 --workers 1
    ;;
  prepare)     prepare; say "prepared (FLAME, weights, assets)";;
  check)       check;;
  fetch-flame) fetch_flame;;
  *)           exec "$@";;
esac
