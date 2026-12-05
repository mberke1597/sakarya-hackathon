#!/usr/bin/env bash
# FAST path: restore the archive made by pack_env.sh on a new WSL2 Ubuntu machine (about 10-15 min),
# then do the FLAME step (your own account or --flame-zips), write config, build assets, run the self-test.
# Usage (inside WSL Ubuntu):  bash backend/unpack_env.sh /path/to/p3dmm_bundle.tar [--flame-zips DIR] [--dry-run|--check]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_setup.sh
source "$HERE/lib_setup.sh"
parse_common_args "$@"
[ "$HELP" = 1 ] && { echo "Usage: bash unpack_env.sh BUNDLE.tar [options]"; usage_common; exit 0; }
[ "$(id -u)" -ne 0 ] || die "do not run as root; use your normal WSL user."
BUNDLE="${REST[0]:-}"
[ ${#REST[@]} -le 1 ] || die "unknown argument: ${REST[*]:1}"
if [ -z "$BUNDLE" ] && [ "$CHECK" = 0 ]; then die "give the bundle path: bash unpack_env.sh /path/to/p3dmm_bundle.tar"; fi
if [ -n "$BUNDLE" ] && [ "$DRY_RUN" = 0 ] && [ "$CHECK" = 0 ]; then
  [ -f "$BUNDLE" ] || die "bundle not found: $BUNDLE"
  tar -tf "$BUNDLE" p3dmm_env.tar.gz >/dev/null 2>&1 || die "$BUNDLE is not a p3dmm bundle (p3dmm_env.tar.gz missing)"
  if [ -f "$BUNDLE.sha256" ]; then ( cd "$(dirname "$BUNDLE")" && sha256sum -c "$(basename "$BUNDLE").sha256" ) || die "checksum mismatch: copy the file again"; fi
fi
[ "$DRY_RUN" = 1 ] && say "DRY RUN: nothing will be changed."

unpack_env_done() { env_ok && torch_ok && { [ ! -e "$ENV_PREFIX/bin/conda-unpack" ] || [ -e "$ENV_PREFIX/.p3dmm_unpacked" ]; }; }
do_unpack_env() {
  [ "$DRY_RUN" = 0 ] && [ -e "$ENV_PREFIX" ] && [ "$FORCE" = 0 ] && [ -n "$(ls -A "$ENV_PREFIX" 2>/dev/null)" ] && die "$ENV_PREFIX exists but is incomplete; remove it (conda env remove -n $ENV_NAME) and re-run."
  run mkdir -p "$ENV_PREFIX"
  say "  extracting env (about 13 GB on disk)..."
  if [ "$DRY_RUN" = 1 ]; then say "  \$ tar -xOf $BUNDLE p3dmm_env.tar.gz | tar -xzf - -C $ENV_PREFIX"; else tar -xOf "$BUNDLE" p3dmm_env.tar.gz | tar -xzf - -C "$ENV_PREFIX"; fi
  run "$ENV_PREFIX/bin/python" "$ENV_PREFIX/bin/conda-unpack"
  run touch "$ENV_PREFIX/.p3dmm_unpacked"
}
do_unpack_code() {
  if [ -e "$P3DMM_HOME" ] && [ -n "$(ls -A "$P3DMM_HOME" 2>/dev/null)" ] && [ "$FORCE" = 0 ]; then die "$P3DMM_HOME already exists; move it away or use --force"; fi
  local name; name="$(basename "$P3DMM_HOME")"
  if [ "$DRY_RUN" = 1 ]; then say "  \$ tar -xf $BUNDLE -C $(dirname "$P3DMM_HOME") $name  (then rename to $P3DMM_HOME if needed)"; return 0; fi
  tar -xf "$BUNDLE" -C "$(dirname "$P3DMM_HOME")" --wildcards 'pixel3dmm' 'pixel3dmm/*'
  [ -d "$P3DMM_HOME" ] || mv "$(dirname "$P3DMM_HOME")/pixel3dmm" "$P3DMM_HOME"
  # restore head_template.obj, landmark_embedding.npy, FLAME_masks (tracked in MICA's git, excluded from the bundle)
  git -C "$PRE/MICA" checkout -- data/FLAME2020 2>/dev/null || warn "could not restore MICA/data/FLAME2020 from git (the FLAME step will try again)"
}
code_unpacked() { [ -f "$UV_CKPT" ] && [ -d "$PRE/PIPNet/.git" ]; }

preflight 30
step "1/7 Miniforge (conda) at $CONDA_ROOT"            conda_ok        do_miniforge
step "2/7 unpack conda env '$ENV_NAME' from the bundle"  unpack_env_done do_unpack_env
step "3/7 unpack ~/pixel3dmm (code + weights)"          code_unpacked   do_unpack_code
step "4/7 conda env variables (arch=$(arch_list), paths)" envvars_ok     do_envvars
step "5/7 pip install -e facer, pixel3dmm (new paths)"  editable_ok     do_editable
step "6/7 FLAME model files (your own FLAME account or --flame-zips)" flame_ok do_flame
step "config  ~/.config/pixel3dmm/.env + data dirs"     config_ok       do_config
step "assets  backend/assets/flame_nose_assets.npz"     assets_ok       do_assets
report_missing || exit 1
selftest
if [ "$DRY_RUN" = 0 ] && [ "$CHECK" = 0 ]; then
  echo; ok "OK, start with run_server.sh:   bash $HERE/run_server.sh"
  say "(the first run compiles the nvdiffrast CUDA plugin once, 1-2 min; later starts are fast)"
fi
