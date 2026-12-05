#!/usr/bin/env bash
# Shared functions for setup_wsl.sh and unpack_env.sh (sourced, never run directly).
# Conventions: every step has a "done" check (idempotent) and a "do" function; all side effects go through
# run()/envrun() so that --dry-run only prints them and --check only reports.
# shellcheck shell=bash disable=SC2034

# ------------------------------------------------------------------ configuration (override via environment)
BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONDA_ROOT="${CONDA_ROOT:-$HOME/miniforge3}"
ENV_NAME="${ENV_NAME:-p3dmm}"
ENV_PREFIX="$CONDA_ROOT/envs/$ENV_NAME"
P3DMM_HOME="${P3DMM_HOME:-$HOME/pixel3dmm}"
DATA_DIR="${DATA_DIR:-$HOME/p3dmm_data}"
TMP_DIR="${TMP_DIR:-$HOME/tmp}"                       # /tmp is a small tmpfs in WSL: never build there
CONFIG_ENV="$HOME/.config/pixel3dmm/.env"
PRE="$P3DMM_HOME/src/pixel3dmm/preprocessing"
FLAME_DIR="$PRE/MICA/data"

P3DMM_URL="https://github.com/SimonGiebenhain/pixel3dmm.git";   P3DMM_SHA="fcd1fa973c7715b02a8948dfc679dff53cf85924"
MICA_URL="https://github.com/Zielon/MICA.git";                  MICA_SHA="af22e7a5810d474bc28a1433db533723d6bd2b07"
PIPNET_URL="https://github.com/jhb86253817/PIPNet.git";         PIPNET_SHA="b9eab58816437403a34aa5bc3adeafe5081fd36b"
FACER_URL="https://github.com/FacePerceiver/facer.git";         FACER_SHA="ddd35c76ff840174b8a5403ad1c1255e37b8782b"
PT3D_SHA="75ebeeaea0908c5527e7b1e305fbc7681382db47"             # pytorch3d (built from source)
NVDR_SHA="253ac4fcea7de5f396371124af597e6cc957bfae"             # nvdiffrast
TORCH_INDEX="https://download.pytorch.org/whl/cu118"
TORCH_PKGS=("torch==2.7.1+cu118" "torchvision==0.22.1+cu118")
MINIFORGE_URL="https://github.com/conda-forge/miniforge/releases/latest/download/Miniforge3-Linux-x86_64.sh"

GD_UV="1SDV_8_qWTe__rX_8e4Fi-BE3aES0YzJY";     UV_CKPT="$P3DMM_HOME/pretrained_weights/uv.ckpt";      UV_MIN=2000000000
GD_NORMALS="1KYYlpN-KGrYMVcAOT22NkVQC0UAfycMD"; NORMALS_CKPT="$P3DMM_HOME/pretrained_weights/normals.ckpt"; NORMALS_MIN=1300000000
GD_PIPNET="1nVkaSbxy3NeqblwMTGvLg4nF49cI_99C"
PIPNET_CKPT="$PRE/PIPNet/snapshots/WFLW/pip_32_16_60_r18_l2_l1_10_1_nb10/epoch59.pth"

FLAME_FILES=("$FLAME_DIR/FLAME2020/generic_model.pkl" "$FLAME_DIR/FLAME2023/flame2023.pkl" "$FLAME_DIR/FLAME2023/flame2023_no_jaw.pkl"
             "$FLAME_DIR/FLAME2020/head_template.obj" "$FLAME_DIR/FLAME2020/landmark_embedding.npy" "$FLAME_DIR/FLAME2020/FLAME_masks/FLAME_masks.pkl")

# ------------------------------------------------------------------ flags / logging
HELP=0; DRY_RUN=0; CHECK=0; FORCE=0; FRESH=0; FLAME_ZIPS=""; SKIP_FLAME=0; REST=()
MISSING=0

if [ -t 1 ]; then C_G=$'\e[32m'; C_Y=$'\e[33m'; C_R=$'\e[31m'; C_B=$'\e[1m'; C_0=$'\e[0m'; else C_G=""; C_Y=""; C_R=""; C_B=""; C_0=""; fi
say()  { printf '%s\n' "$*"; }
head1(){ printf '\n%s==> %s%s\n' "$C_B" "$*" "$C_0"; }
ok()   { printf '%s[OK]%s %s\n' "$C_G" "$C_0" "$*"; }
warn() { printf '%s[!!]%s %s\n' "$C_Y" "$C_0" "$*" >&2; }
die()  { printf '%s[HATA/ERROR]%s %s\n' "$C_R" "$C_0" "$*" >&2; exit 1; }

# print a command (always) and execute it unless --dry-run / --check
run() {
  printf '  $ %s\n' "$*"
  if [ "$DRY_RUN" = 1 ] || [ "$CHECK" = 1 ]; then return 0; fi
  "$@"
}

usage_common() {
  cat <<'EOF'
Common options:
  --dry-run            print every action, execute nothing (needs no GPU, changes nothing)
  --fresh              with --dry-run: show every action as if on a brand-new machine (ignore the done-checks)
  --check              only report which steps are done / missing (exit 1 if something is missing)
  --flame-zips DIR     use already-downloaded FLAME2020.zip and FLAME2023.zip from DIR (no login needed)
  --skip-flame         do not do the FLAME step (you must put the FLAME files in place yourself)
  --force              continue even if preflight checks (disk / RAM) fail
  -h, --help
Environment overrides: CONDA_ROOT, ENV_NAME, P3DMM_HOME, DATA_DIR, TMP_DIR, TORCH_CUDA_ARCH_LIST, MAX_JOBS
EOF
}

parse_common_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) DRY_RUN=1 ;;
      --check) CHECK=1 ;;
      --force) FORCE=1 ;;
      --fresh) FRESH=1 ;;
      --skip-flame) SKIP_FLAME=1 ;;
      --flame-zips) [ $# -ge 2 ] || die "--flame-zips needs a directory"; FLAME_ZIPS="$2"; shift ;;
      --flame-zips=*) FLAME_ZIPS="${1#*=}" ;;
      -h|--help) HELP=1 ;;
      *) REST+=("$1") ;;
    esac
    shift
  done
}

# run one step:  step "title" done_fn do_fn
step() {
  local title="$1" chk="$2" fn="$3"
  head1 "$title"
  if [ "$FRESH" = 1 ] && [ "$DRY_RUN" = 1 ]; then :; elif "$chk"; then ok "already done / zaten tamam -> skipped"; return 0; fi
  if [ "$CHECK" = 1 ]; then warn "MISSING / eksik: $title"; MISSING=$((MISSING+1)); return 0; fi
  "$fn"
}

# run inside the conda env without activating it (PATH has the env's nvcc/gcc/python first)
envrun() {
  printf '  $ [env %s] %s
' "$ENV_NAME" "$*"
  if [ "$DRY_RUN" = 1 ] || [ "$CHECK" = 1 ]; then return 0; fi
  env "PATH=$ENV_PREFIX/bin:$PATH" "CUDA_HOME=$ENV_PREFIX" "TORCH_CUDA_ARCH_LIST=$(arch_list)"       "MAX_JOBS=${MAX_JOBS:-4}" "TMPDIR=$TMP_DIR" "PIP_DISABLE_PIP_VERSION_CHECK=1" "$@"
}
envpy() { env "PATH=$ENV_PREFIX/bin:$PATH" "$ENV_PREFIX/bin/python" "$@"; }   # read-only checks

# ------------------------------------------------------------------ preflight
arch_list() {
  if [ -n "${TORCH_CUDA_ARCH_LIST:-}" ]; then printf '%s' "$TORCH_CUDA_ARCH_LIST"; return; fi
  local a
  a="$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | tr -d ' \r' | sort -u | paste -sd';' -)" || true
  [ -n "$a" ] || { [ "$DRY_RUN" = 1 ] || [ "$CHECK" = 1 ] && { printf '8.9'; return; }; die "Cannot detect GPU compute capability. Run: export TORCH_CUDA_ARCH_LIST=8.9 (your GPU's value, see https://developer.nvidia.com/cuda-gpus)"; }
  printf '%s' "$a"
}

preflight() {   # $1 = minimum free GB
  local need_gb="${1:-25}"
  head1 "Preflight / Onkontrol"
  grep -qi microsoft /proc/version 2>/dev/null && ok "running inside WSL" || warn "this does not look like WSL (continuing)"
  if nvidia-smi >/dev/null 2>&1; then
    ok "GPU: $(nvidia-smi --query-gpu=name,compute_cap,driver_version --format=csv,noheader | head -1)"
    say "   TORCH_CUDA_ARCH_LIST = $(arch_list)"
  else
    die "nvidia-smi does not work inside WSL. Install/update the NVIDIA Windows driver (not a Linux driver) and run 'wsl --shutdown' in PowerShell. / NVIDIA surucusunu Windows'ta guncelleyin."
  fi
  local free_gb ram_mb
  mkdir -p "$HOME" && free_gb=$(( $(df -Pk "$HOME" | awk 'NR==2{print $4}') / 1048576 ))
  if [ "$free_gb" -ge "$need_gb" ]; then ok "free disk: ${free_gb} GB (need $need_gb)"
  elif [ "$FORCE" = 1 ]; then warn "free disk ${free_gb} GB < $need_gb GB (--force)"
  else die "only ${free_gb} GB free on $HOME, need >= $need_gb GB. / Yeterli disk yok."; fi
  ram_mb=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
  if [ "$ram_mb" -ge 9500 ]; then ok "RAM visible to WSL: ${ram_mb} MB"
  elif [ "$ram_mb" -ge 6500 ] || [ "$FORCE" = 1 ]; then warn "RAM ${ram_mb} MB is low; the pipeline wants >= 10 GB. Edit %USERPROFILE%\\.wslconfig: memory=11GB swap=8GB, then 'wsl --shutdown'."
  else die "WSL only has ${ram_mb} MB RAM. Set memory=11GB in %USERPROFILE%\\.wslconfig and run 'wsl --shutdown'. / WSL'e en az 10 GB RAM verin."; fi
  local miss=()
  for c in git wget curl unzip tar; do command -v "$c" >/dev/null 2>&1 || miss+=("$c"); done
  if [ ${#miss[@]} -gt 0 ]; then
    warn "missing system tools: ${miss[*]}"
    run sudo apt-get update
    run sudo apt-get install -y git wget curl unzip tar ca-certificates
  fi
  run mkdir -p "$TMP_DIR"
}

# ------------------------------------------------------------------ done-checks
conda_ok()   { [ -x "$CONDA_ROOT/bin/conda" ]; }
env_ok()     { [ -x "$ENV_PREFIX/bin/python" ] && [ -x "$ENV_PREFIX/bin/nvcc" ] && [ -x "$ENV_PREFIX/bin/ffmpeg" ] && [ -x "$ENV_PREFIX/bin/gcc" ]; }
env_vars_expected() {
  printf '%s\n' "TORCH_CUDA_ARCH_LIST=$(arch_list)" "CUDA_HOME=$ENV_PREFIX" "MAX_JOBS=${MAX_JOBS:-4}" \
    "PYTHONPATH=$PRE/PIPNet/FaceBoxesV2" "TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1"
}
envvars_ok() {
  [ -x "$CONDA_ROOT/bin/conda" ] && [ -d "$ENV_PREFIX" ] || return 1
  local cur; cur="$("$CONDA_ROOT/bin/conda" env config vars list -n "$ENV_NAME" 2>/dev/null | sed 's/ = /=/')" || return 1
  local l; while IFS= read -r l; do grep -qxF "$l" <<<"$cur" || return 1; done < <(env_vars_expected)
}
torch_ok()   { [ -x "$ENV_PREFIX/bin/python" ] && envpy -c "import torch,torchvision,sys; sys.exit(0 if torch.__version__=='2.7.1+cu118' and torchvision.__version__=='0.22.1+cu118' else 1)" 2>/dev/null; }
reqs_ok() {
  [ -x "$ENV_PREFIX/bin/python" ] || return 1
  envpy - "$BACKEND_DIR/requirements.txt" <<'PY' 2>/dev/null
import sys, re
from importlib import metadata
bad = []
for line in open(sys.argv[1]):
    line = line.split("#")[0].strip()
    m = re.match(r"^([A-Za-z0-9_.\-]+)==(\S+)$", line)
    if not m: continue
    try:
        v = metadata.version(m.group(1))
    except metadata.PackageNotFoundError:
        bad.append(m.group(1)); continue
    if v != m.group(2): bad.append(f"{m.group(1)} {v}!={m.group(2)}")
if bad: print("mismatch:", ", ".join(bad[:8]), file=sys.stderr); sys.exit(1)
PY
}
pt3d_ok()    { [ -x "$ENV_PREFIX/bin/python" ] && envpy -c "import torch, pytorch3d, pytorch3d._C" 2>/dev/null; }
nvdr_ok()    { [ -x "$ENV_PREFIX/bin/python" ] && envpy -c "import nvdiffrast.torch" 2>/dev/null; }
git_at()     { [ -d "$1/.git" ] && [ "$(git -C "$1" rev-parse HEAD 2>/dev/null)" = "$2" ]; }
repos_ok()   { git_at "$P3DMM_HOME" "$P3DMM_SHA" && git_at "$PRE/MICA" "$MICA_SHA" && git_at "$PRE/PIPNet" "$PIPNET_SHA" && git_at "$PRE/facer" "$FACER_SHA"; }
patch_ok()   { grep -q 'P3DMM_COMPILE' "$P3DMM_HOME/src/pixel3dmm/tracking/tracker.py" 2>/dev/null; }
facer_ok()   { cmp -s "$PRE/replacement_code/farl.py" "$PRE/facer/facer/face_parsing/farl.py" && cmp -s "$PRE/replacement_code/facer_transform.py" "$PRE/facer/facer/transform.py"; }
editable_ok(){ [ -x "$ENV_PREFIX/bin/python" ] && envpy -c "import pixel3dmm, facer" 2>/dev/null; }
pipnet_ok()  { compgen -G "$PRE/PIPNet/FaceBoxesV2/utils/nms/cpu_nms*.so" >/dev/null; }
size_ge()    { [ -f "$1" ] && [ "$(stat -c %s "$1")" -ge "$2" ]; }
weights_ok() { size_ge "$UV_CKPT" "$UV_MIN" && size_ge "$NORMALS_CKPT" "$NORMALS_MIN" && size_ge "$PIPNET_CKPT" 40000000; }
flame_ok()   { local f; for f in "${FLAME_FILES[@]}"; do [ -s "$f" ] || return 1; done; }
config_ok()  {
  [ -f "$CONFIG_ENV" ] || return 1
  grep -qxF "PIXEL3DMM_CODE_BASE=\"$P3DMM_HOME/\"" "$CONFIG_ENV" && grep -qxF "PIXEL3DMM_PREPROCESSED_DATA=\"$DATA_DIR/preprocessed/\"" "$CONFIG_ENV" \
    && grep -qxF "PIXEL3DMM_TRACKING_OUTPUT=\"$DATA_DIR/tracking/\"" "$CONFIG_ENV"
}
assets_ok()  { [ -s "$BACKEND_DIR/assets/flame_nose_assets.npz" ]; }

# ------------------------------------------------------------------ do-functions
do_miniforge() {
  local inst="$TMP_DIR/miniforge_installer.sh"
  run mkdir -p "$TMP_DIR"
  run curl -fL --retry 3 -o "$inst" "$MINIFORGE_URL"
  run bash "$inst" -b -p "$CONDA_ROOT"
  run rm -f "$inst"
}

do_env() {
  run "$CONDA_ROOT/bin/conda" env create -y -n "$ENV_NAME" -f "$BACKEND_DIR/environment.yml"
}

do_envvars() {
  local kv; local args=()
  while IFS= read -r kv; do args+=("$kv"); done < <(env_vars_expected)
  run "$CONDA_ROOT/bin/conda" env config vars set -n "$ENV_NAME" "${args[@]}"
}

do_torch()  { envrun python -m pip install "${TORCH_PKGS[@]}" --index-url "$TORCH_INDEX"; }
do_reqs()   { envrun python -m pip install -r "$BACKEND_DIR/requirements.txt"; }
do_pt3d()   {
  envrun python -m pip install wheel
  say "  (pytorch3d is compiled from source: 15-30 min, uses up to 4 parallel jobs / kaynaktan derleniyor, sabirli olun)"
  envrun env FORCE_CUDA=1 python -m pip install --no-build-isolation "git+https://github.com/facebookresearch/pytorch3d.git@$PT3D_SHA"
}
do_nvdr()   { envrun python -m pip install --no-build-isolation "git+https://github.com/NVlabs/nvdiffrast.git@$NVDR_SHA"; }

clone_pin() {   # url sha dir
  local url="$1" sha="$2" dir="$3"
  if [ -d "$dir/.git" ]; then
    run git -C "$dir" fetch --quiet origin
  elif [ -e "$dir" ] && [ -n "$(ls -A "$dir" 2>/dev/null)" ]; then
    die "$dir exists but is not a git checkout; move it away and re-run."
  else
    run git clone "$url" "$dir"
  fi
  run git -C "$dir" -c advice.detachedHead=false checkout --quiet "$sha"
}
do_repos() {
  clone_pin "$P3DMM_URL" "$P3DMM_SHA" "$P3DMM_HOME"
  clone_pin "$MICA_URL" "$MICA_SHA" "$PRE/MICA"
  clone_pin "$PIPNET_URL" "$PIPNET_SHA" "$PRE/PIPNet"
  clone_pin "$FACER_URL" "$FACER_SHA" "$PRE/facer"
}
do_patch() {
  if git -C "$P3DMM_HOME" apply --check "$BACKEND_DIR/patches/pixel3dmm_tracker_compile.patch" 2>/dev/null || [ "$DRY_RUN" = 1 ]; then
    run git -C "$P3DMM_HOME" apply "$BACKEND_DIR/patches/pixel3dmm_tracker_compile.patch"
  else die "tracker.py patch does not apply cleanly (is pixel3dmm at $P3DMM_SHA?)"; fi
}
do_facer() {
  run cp "$PRE/replacement_code/farl.py" "$PRE/facer/facer/face_parsing/farl.py"
  run cp "$PRE/replacement_code/facer_transform.py" "$PRE/facer/facer/transform.py"
}
do_editable() {
  envrun python -m pip install --no-deps --no-build-isolation -e "$PRE/facer"
  envrun python -m pip install --no-deps --no-build-isolation -e "$P3DMM_HOME"
}
do_pipnet() { envrun bash -c "cd '$PRE/PIPNet/FaceBoxesV2/utils' && bash make.sh"; }

gdl() {   # id outfile   (gdown --continue resumes; partial downloads never carry the final name)
  run mkdir -p "$(dirname "$2")"
  envrun gdown --continue --id "$1" -O "$2" || die "gdown failed for $2. Google Drive may be rate-limiting: wait ~1 h or download https://drive.google.com/uc?id=$1 in a browser and save it as $2"
}
do_weights() {
  size_ge "$UV_CKPT" "$UV_MIN" || gdl "$GD_UV" "$UV_CKPT"
  size_ge "$NORMALS_CKPT" "$NORMALS_MIN" || gdl "$GD_NORMALS" "$NORMALS_CKPT"
  size_ge "$PIPNET_CKPT" 40000000 || gdl "$GD_PIPNET" "$PIPNET_CKPT"
}

# ---- FLAME (license: every person uses their OWN account; nothing is stored, logged or put into a URL/file) ----
urle() { local LANG=C i x s="$1"; for (( i = 0; i < ${#s}; i++ )); do x="${s:i:1}"; [[ "$x" == [a-zA-Z0-9.~-] ]] && printf '%s' "$x" || printf '%%%02X' "'$x"; done; }

flame_zip_in_dir() { find "$1" -maxdepth 2 -iname "$2" 2>/dev/null | head -1; }

flame_unzip_to() {   # zip destdir
  run mkdir -p "$2"
  run unzip -oq "$1" -d "$2"
}

# POST credentials via stdin (printf is a shell builtin: nothing appears in `ps`, files or logs)
FLAME_USER=""; FLAME_PASS=""; FLAME_WORK=""
flame_login_prompt() {
  [ -t 0 ] || die "No terminal for the FLAME login. Re-run interactively, or use --flame-zips <dir> with FLAME2020.zip and FLAME2023.zip."
  say "FLAME model files need YOUR OWN free account: register at https://flame.is.tue.mpg.de (verify the e-mail, accept the license)."
  say "FLAME icin kendi hesabiniz gerekir; kayit: https://flame.is.tue.mpg.de"
  read -r -p "FLAME username (e-mail): " FLAME_USER
  read -r -s -p "FLAME password (hidden / gizli): " FLAME_PASS; echo
  [ -n "$FLAME_USER" ] && [ -n "$FLAME_PASS" ] || die "empty username or password"
}
flame_download() {   # sfile outzip
  local u p; u="$(urle "$FLAME_USER")"; p="$(urle "$FLAME_PASS")"
  printf 'username=%s&password=%s' "$u" "$p" | curl -sS -L --fail --retry 2 --data @- \
    "https://download.is.tue.mpg.de/download.php?domain=flame&sfile=$1&resume=1" -o "$2" || return 1
  unzip -tqq "$2" >/dev/null 2>&1   # a wrong login returns an HTML page, not a zip
}
flame_get_zip() {   # sfile destfile -> uses --flame-zips dir, else downloads (prompting once)
  local sfile="$1" dest="$2" f=""
  if [ -n "$FLAME_ZIPS" ]; then
    f="$(flame_zip_in_dir "$FLAME_ZIPS" "$sfile")"
    [ -n "$f" ] || return 2
    cp "$f" "$dest"; return 0
  fi
  local tries=0
  while :; do
    [ -n "$FLAME_USER" ] || flame_login_prompt
    if flame_download "$sfile" "$dest"; then return 0; fi
    tries=$((tries+1)); rm -f "$dest"; FLAME_USER=""; FLAME_PASS=""
    [ "$tries" -lt 3 ] || die "FLAME download failed 3 times (wrong username/password, license not accepted, or no internet)."
    warn "login failed / giris basarisiz - try again"
  done
}

do_flame() {
  if [ "$SKIP_FLAME" = 1 ]; then warn "--skip-flame: put the FLAME files in $FLAME_DIR yourself (see SETUP.md)"; return 0; fi
  if [ -n "$FLAME_ZIPS" ] && [ ! -d "$FLAME_ZIPS" ]; then die "--flame-zips: $FLAME_ZIPS is not a directory"; fi
  if [ "$DRY_RUN" = 1 ]; then
    say "  (dry-run) would $( [ -n "$FLAME_ZIPS" ] && echo "unzip FLAME2020.zip / FLAME2023.zip from $FLAME_ZIPS" || echo "ask for your FLAME username + password (hidden) and download FLAME2020.zip + FLAME2023.zip" )"
    say "  (dry-run) unzip -> $FLAME_DIR/FLAME2020 and $FLAME_DIR/FLAME2023; head_template.obj, landmark_embedding.npy and FLAME_masks come from the MICA clone"
    return 0
  fi
  local w; w="$(mktemp -d "$TMP_DIR/flame.XXXXXX")"; FLAME_WORK="$w"; trap 'rm -rf "${FLAME_WORK:-}"' EXIT
  # head_template.obj / landmark_embedding.npy / FLAME_masks are tracked in the MICA repo; restore them if the dir was pruned
  [ -s "$FLAME_DIR/FLAME2020/head_template.obj" ] || git -C "$PRE/MICA" checkout -- data/FLAME2020 2>/dev/null || true
  if [ ! -s "$FLAME_DIR/FLAME2020/generic_model.pkl" ]; then
    flame_get_zip FLAME2020.zip "$w/FLAME2020.zip" || die "FLAME2020.zip not found in $FLAME_ZIPS"
    flame_unzip_to "$w/FLAME2020.zip" "$FLAME_DIR/FLAME2020"
  fi
  if [ ! -s "$FLAME_DIR/FLAME2023/flame2023.pkl" ] || [ ! -s "$FLAME_DIR/FLAME2023/flame2023_no_jaw.pkl" ]; then
    flame_get_zip FLAME2023.zip "$w/FLAME2023.zip" || die "FLAME2023.zip not found in $FLAME_ZIPS"
    flame_unzip_to "$w/FLAME2023.zip" "$FLAME_DIR/FLAME2023"
  fi
  if [ ! -s "$FLAME_DIR/FLAME2020/FLAME_masks/FLAME_masks.pkl" ]; then   # normally shipped by the MICA repo
    flame_get_zip FLAME_masks.zip "$w/FLAME_masks.zip" && { mkdir -p "$FLAME_DIR/FLAME2020/FLAME_masks"; unzip -ojq "$w/FLAME_masks.zip" -d "$FLAME_DIR/FLAME2020/FLAME_masks"; }
  fi
  FLAME_USER=""; FLAME_PASS=""; rm -rf "$w"
  # some zips nest files in a sub folder: locate and move up
  local f base
  for f in "$FLAME_DIR/FLAME2020/generic_model.pkl" "$FLAME_DIR/FLAME2023/flame2023.pkl" "$FLAME_DIR/FLAME2023/flame2023_no_jaw.pkl"; do
    if [ ! -s "$f" ]; then
      base="$(find "$(dirname "$f")" -name "$(basename "$f")" | head -1)"
      [ -n "$base" ] && mv "$base" "$f"
    fi
  done
  flame_ok || die "FLAME files still incomplete in $FLAME_DIR (need: ${FLAME_FILES[*]##*/})"
}

do_config() {
  run mkdir -p "$(dirname "$CONFIG_ENV")" "$DATA_DIR/preprocessed" "$DATA_DIR/tracking" "$TMP_DIR"
  if [ "$DRY_RUN" = 1 ]; then say "  (dry-run) would write $CONFIG_ENV"; return 0; fi
  cat > "$CONFIG_ENV" <<EOF
PIXEL3DMM_CODE_BASE="$P3DMM_HOME/"
PIXEL3DMM_PREPROCESSED_DATA="$DATA_DIR/preprocessed/"
PIXEL3DMM_TRACKING_OUTPUT="$DATA_DIR/tracking/"
EOF
}

do_assets() { envrun python "$BACKEND_DIR/build_assets.py"; }

# ------------------------------------------------------------------ self test (CPU only, read-only)
selftest() {
  head1 "Self-test (imports + FLAME load on CPU)"
  if [ "$DRY_RUN" = 1 ]; then say "  (dry-run) skipped"; return 0; fi
  [ -x "$ENV_PREFIX/bin/python" ] || { warn "env missing: self-test not possible"; return 1; }
  ( cd "$HOME" && env "PATH=$ENV_PREFIX/bin:$PATH" "TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1" "WANDB_MODE=disabled" \
      "PYTHONPATH=$PRE/PIPNet/FaceBoxesV2" "CUDA_VISIBLE_DEVICES=" "P3DMM_FLAME=$FLAME_DIR" "P3DMM_CFG=$CONFIG_ENV" \
      "$ENV_PREFIX/bin/python" - <<'PY' ) || { warn "self-test FAILED, see above and the Troubleshooting section of SETUP.md"; return 1; }
import os, sys, pickle, warnings
warnings.filterwarnings("ignore")
import numpy as np
assert np.__version__ == "1.23.0", f"numpy {np.__version__} (must be 1.23.0; numpy 2 breaks chumpy)"
import torch, torchvision, cv2, mediapipe, fastapi, chumpy, trimesh, scipy, omegaconf, timm
import pytorch3d, pytorch3d._C
import nvdiffrast.torch
import facer
from pixel3dmm import env_paths
print("  imports OK: torch", torch.__version__, "| pytorch3d", pytorch3d.__version__, "| numpy", np.__version__)
d = os.environ["P3DMM_FLAME"]
for rel in ("FLAME2020/generic_model.pkl", "FLAME2023/flame2023.pkl", "FLAME2023/flame2023_no_jaw.pkl"):
    with open(f"{d}/{rel}", "rb") as f:
        m = pickle.load(f, encoding="latin1")
    v = np.asarray(m["v_template"]); assert v.shape == (5023, 3), (rel, v.shape)
masks = pickle.load(open(f"{d}/FLAME2020/FLAME_masks/FLAME_masks.pkl", "rb"), encoding="latin1")
assert "nose" in masks
lm = np.load(f"{d}/FLAME2020/landmark_embedding.npy", allow_pickle=True, encoding="latin1")
assert os.path.exists(env_paths.head_template), env_paths.head_template
print("  FLAME OK: 5023 vertices in all 3 models, masks:", len(masks), "| code base:", env_paths.CODE_BASE)
PY
  ok "self-test passed"
}

report_missing() {
  if [ "$CHECK" = 1 ]; then
    head1 "Summary"
    if [ "$MISSING" -eq 0 ]; then ok "every step is done"; else warn "$MISSING step(s) missing"; return 1; fi
  fi
}
