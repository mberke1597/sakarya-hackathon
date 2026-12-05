#!/usr/bin/env bash
# Pack the WORKING env + ~/pixel3dmm into ONE archive that a teammate can copy by USB/LAN (about 10 GB).
# FLAME model files are NOT included (license): the receiver does the FLAME step with their own account/zips.
# Usage:  bash pack_env.sh [--out DIR] [--dry-run]          result: DIR/p3dmm_bundle.tar  (default DIR=$HOME)
# conda-pack is installed into the conda BASE env (never into p3dmm).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_setup.sh
source "$HERE/lib_setup.sh"
OUT="$HOME"; ARGS=()
while [ $# -gt 0 ]; do case "$1" in --out) OUT="$2"; shift ;; --out=*) OUT="${1#*=}" ;; *) ARGS+=("$1") ;; esac; shift; done
parse_common_args "${ARGS[@]+"${ARGS[@]}"}"
[ "$HELP" = 1 ] && { echo "Usage: bash pack_env.sh [--out DIR] [--dry-run]"; exit 0; }
[ ${#REST[@]} -eq 0 ] || die "unknown argument: ${REST[*]}"
BUNDLE="$OUT/p3dmm_bundle.tar"

[ -x "$ENV_PREFIX/bin/python" ] || die "env $ENV_NAME not found at $ENV_PREFIX"
[ -d "$P3DMM_HOME/.git" ] || die "$P3DMM_HOME not found"
[ -s "$UV_CKPT" ] || die "weights missing in $P3DMM_HOME/pretrained_weights (nothing useful to pack)"

# FLAME2020/2023 dirs are excluded as a whole; head_template.obj / landmark_embedding.npy / FLAME_masks are restored
# from the MICA git checkout on the receiving side. MICA's unused 480 MB pretrained/mica.tar is skipped too.
EXCLUDES=(--exclude="pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020" --exclude="pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2023"
          --exclude="pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/pretrained" --exclude="__pycache__" --exclude="*.orig")

head1 "Size estimate"
env_mb=$(du -sm "$ENV_PREFIX" | cut -f1)
p3_mb=$(du -sm "$P3DMM_HOME" --exclude=FLAME2020 --exclude=FLAME2023 --exclude=pretrained --exclude=__pycache__ 2>/dev/null | cut -f1)
est_env_mb=$(( env_mb * 45 / 100 ))   # gzip ratio of a conda env with CUDA libs, measured ~0.4-0.5
say "  env on disk: ${env_mb} MB  -> conda-pack .tar.gz about ${est_env_mb} MB"
say "  pixel3dmm (code + weights, no FLAME): ${p3_mb} MB (weights are already compressed)"
say "  final bundle about $(( (est_env_mb + p3_mb) / 1024 )) GB;  peak disk use during packing about $(( (2*est_env_mb + p3_mb) / 1024 )) GB (output dir: $OUT)"
dfdir="$OUT"; [ -d "$dfdir" ] || dfdir="$(dirname "$OUT")"
free_mb=$(( $(df -Pk "$dfdir" | awk 'NR==2{print $4}') / 1024 ))
say "  free in output dir: ${free_mb} MB"
[ "$DRY_RUN" = 1 ] || [ "$free_mb" -gt $(( 2*est_env_mb + p3_mb )) ] || [ "$FORCE" = 1 ] || die "not enough free space in $OUT"

head1 "conda-pack (into base env)"
if "$CONDA_ROOT/bin/conda" list -n base 2>/dev/null | grep -q '^conda-pack '; then ok "conda-pack already in base"
else run "$CONDA_ROOT/bin/conda" install -y -n base -c conda-forge conda-pack; fi

head1 "Pack env $ENV_NAME  ->  $OUT/p3dmm_env.tar.gz"
run mkdir -p "$OUT"
# --ignore-editable-packages: pixel3dmm/facer are re-installed with pip -e by unpack_env.sh
# --ignore-missing-files: pip overwrote a few conda-managed files, harmless
run "$CONDA_ROOT/bin/conda-pack" -p "$ENV_PREFIX" -o "$OUT/p3dmm_env.tar.gz" --force \
    --ignore-editable-packages --ignore-missing-files --compress-level 4 -j 4

head1 "Pack ~/pixel3dmm (code, sub-repos, weights, PIPNet snapshot; no FLAME)  ->  $BUNDLE"
run rm -f "$BUNDLE"
run tar -cf "$BUNDLE" "${EXCLUDES[@]}" -C "$(dirname "$P3DMM_HOME")" "$(basename "$P3DMM_HOME")"
# the env archive keeps its own name inside the bundle; pixel3dmm directory name inside is the basename of P3DMM_HOME
if [ "$DRY_RUN" = 0 ]; then
  printf 'p3dmm bundle\nbuilt: %s\nhome-dir-name: %s\nenv: p3dmm_env.tar.gz\nflame: NOT included\n' "$(date -Is)" "$(basename "$P3DMM_HOME")" > "$OUT/MANIFEST.txt"
fi
run tar -rf "$BUNDLE" -C "$OUT" p3dmm_env.tar.gz MANIFEST.txt
run rm -f "$OUT/p3dmm_env.tar.gz" "$OUT/MANIFEST.txt"
head1 "Done"
[ "$DRY_RUN" = 1 ] && say "(dry-run: nothing was written)" || { ls -lh "$BUNDLE"; sha256sum "$BUNDLE" | tee "$BUNDLE.sha256"; }
say "Copy $BUNDLE to the teammate's WSL home (USB / LAN, e.g. from Windows: \\\\wsl\$\\Ubuntu\\home\\<user>\\) and run:  bash backend/unpack_env.sh <path>/p3dmm_bundle.tar"
