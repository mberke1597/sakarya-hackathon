#!/usr/bin/env bash
# One-shot, idempotent backend setup for a fresh WSL2 Ubuntu + NVIDIA GPU machine (about 45-60 min).
# Run INSIDE WSL Ubuntu:   bash backend/setup_wsl.sh            (add --flame-zips <dir> if you already have the FLAME zips)
# Safe to re-run: finished steps are skipped.   --check = report only,   --dry-run = print actions only.
# Kurulum: WSL Ubuntu icinde calistirin; tekrar calistirmak guvenli, biten adimlar atlanir.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_setup.sh
source "$HERE/lib_setup.sh"

parse_common_args "$@"
if [ "$HELP" = 1 ] || [ ${#REST[@]} -gt 0 ]; then
  echo "Usage: bash setup_wsl.sh [options]"; usage_common; [ "$HELP" = 1 ] && exit 0 || die "unknown argument: ${REST[*]}"
fi
[ "$(id -u)" -ne 0 ] || die "do not run as root (sudo); run as your normal WSL user."
[ "$DRY_RUN" = 1 ] && say "DRY RUN: nothing will be changed."
[ "$CHECK" = 1 ] && say "CHECK: only reporting."
case "$BACKEND_DIR" in /mnt/*) say "note: repo is on the Windows disk ($BACKEND_DIR); that is fine, the heavy files go to \$HOME." ;; esac

preflight 25
step "1/12 Miniforge (conda) at $CONDA_ROOT"                         conda_ok      do_miniforge
step "2/12 conda env '$ENV_NAME' (python 3.9, CUDA 11.8 nvcc, gcc 11, ffmpeg)"  env_ok  do_env
step "3/12 pixel3dmm + sub-repos (pinned commits)"                    repos_ok      do_repos
step "4/12 conda env variables (arch=$(arch_list), CUDA_HOME, PYTHONPATH, ...)"  envvars_ok do_envvars
step "5/12 torch 2.7.1+cu118 / torchvision 0.22.1+cu118"             torch_ok      do_torch
step "6/12 pip requirements (numpy 1.23.0 pinned)"                    reqs_ok       do_reqs
step "7/12 pytorch3d (build from source, 15-30 min)"                  pt3d_ok       do_pt3d
step "8/12 nvdiffrast"                                                nvdr_ok       do_nvdr
step "9/12 patch tracker.py (COMPILE switch via P3DMM_COMPILE)" patch_ok do_patch
step "9b/12 facer replacement files"                                  facer_ok      do_facer
step "9c/12 pip install -e facer, pixel3dmm"                          editable_ok   do_editable
step "10/12 PIPNet FaceBoxesV2 nms build"                             pipnet_ok     do_pipnet
step "11/12 weights (uv.ckpt 2.2 GB, normals.ckpt 1.5 GB, PIPNet) via gdown" weights_ok do_weights
step "12/12 FLAME model files (your own FLAME account or --flame-zips)" flame_ok     do_flame
step "config  ~/.config/pixel3dmm/.env + data dirs"                   config_ok     do_config
step "assets  backend/assets/flame_nose_assets.npz"                   assets_ok     do_assets
report_missing || exit 1
selftest
if [ "$DRY_RUN" = 0 ] && [ "$CHECK" = 0 ]; then
  echo; ok "OK, start with run_server.sh:   bash $HERE/run_server.sh"
fi
