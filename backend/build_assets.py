"""Build assets/flame_nose_assets.npz from YOUR OWN FLAME download (FLAME files may not be redistributed,
so this file is generated locally and is git-ignored).

Needs (from https://flame.is.tue.mpg.de, license required):
  FLAME2020/FLAME_masks/FLAME_masks.pkl   -> vertex-index masks (nose, face, lips, ...)
  FLAME2020/head_template.obj             -> template mesh, used for the left/right mirror table

Usage (WSL, env p3dmm):
  python build_assets.py [FLAME2020_dir]
  default dir: ~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020
"""
import os, sys, pickle
import numpy as np
import trimesh
from scipy.spatial import cKDTree

d = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser(
    "~/pixel3dmm/src/pixel3dmm/preprocessing/MICA/data/FLAME2020")
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "flame_nose_assets.npz")

masks = pickle.load(open(f"{d}/FLAME_masks/FLAME_masks.pkl", "rb"), encoding="latin1")
v = trimesh.load(f"{d}/head_template.obj", process=False).vertices
assert len(v) == 5023, len(v)
# mirror[i] = vertex closest to vertex i reflected across the template's midline plane (x = mean x of the midline)
mid_x = np.median(v[np.abs(v[:, 0] - np.median(v[:, 0])) < 1e-3, 0]) if np.any(np.abs(v[:, 0]) < 1e-3) else 0.0
refl = v.copy(); refl[:, 0] = 2 * mid_x - refl[:, 0]
mirror = cKDTree(v).query(refl)[1].astype(np.int32)

arrays = {k: np.asarray(m, dtype=np.int32) for k, m in masks.items()}
arrays["mirror"] = mirror
os.makedirs(os.path.dirname(out), exist_ok=True)

if os.path.exists(out) and "--check" in sys.argv:
    z = np.load(out)
    for k in z.files:
        same = np.array_equal(z[k], arrays.get(k))
        print(f"{k:18s} {'same' if same else 'DIFFERENT'}"
              + ("" if same or k != "mirror" else f" ({(z[k] != arrays[k]).sum()} entries differ)"))
    sys.exit(0)
np.savez(out, **arrays)
print("wrote", out, {k: a.shape for k, a in arrays.items()})
