"""Smoke test the AI part on one person's photo folder (warm-up uses a DIFFERENT person, same layout).
Usage (WSL, p3dmm env, cwd ~/pixel3dmm/scripts):
  python smoke_person.py <photos_dir> <name> <out_dir> [global_iters]
"""
import sys, os, time, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, trimesh
t0 = time.time()
from warm_pipeline import WarmPipeline, _clear
import inputs
photos, name, out = sys.argv[1], sys.argv[2], sys.argv[3]
overrides = {"global_iters": int(sys.argv[4])} if len(sys.argv) > 4 else {}
os.makedirs(out, exist_ok=True)
tmp = os.path.expanduser("~/tmp/jobs")
p = WarmPipeline(save_preview_video=False)
t_load = time.time() - t0

t1 = time.time()
wdir = inputs.warmup_set(f"{tmp}/_warmup")
_clear("_warmup"); p.run(wdir, "_warmup", **overrides); _clear("_warmup")
t_warm = time.time() - t1

t2 = time.time()
jdir = inputs.prepare(sorted(glob.glob(f"{photos}/*")), f"{tmp}/{name}")
t_prep = time.time() - t2
_clear(name)
r = p.run(jdir, name, **overrides)
times = {"prep": round(t_prep, 1), **{k: round(v, 1) for k, v in r["times"].items()}}
times["total"] = round(times["total"] + t_prep, 1)
print(f"LOAD {t_load:.1f}s  WARMUP {t_warm:.1f}s  overrides={overrides}")
print("WARM RUN:", times)

import overlay
overlay.main(r["tracking_dir"], r["preprocessed_dir"], f"{out}/overlay")

import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
from PIL import Image
m = trimesh.load(f"{r['tracking_dir']}/mesh/canonical.ply", process=False)
m.export(f"{out}/canonical.glb"); m.export(f"{out}/canonical.ply")
def draw(ax, az, el=0, title=""):
    a, e = np.deg2rad(az), np.deg2rad(el)
    Ry = np.array([[np.cos(a),0,np.sin(a)],[0,1,0],[-np.sin(a),0,np.cos(a)]])
    Rx = np.array([[1,0,0],[0,np.cos(e),-np.sin(e)],[0,np.sin(e),np.cos(e)]])
    R = Rx @ Ry; v = m.vertices @ R.T; n = m.face_normals @ R.T; f = m.faces; k = n[:, 2] > 0
    L = np.array([.3,.3,.9]); L /= np.linalg.norm(L); sh = np.clip(n[k] @ L, .1, 1); o = np.argsort(v[f[k]].mean(1)[:, 2])
    ax.add_collection(PolyCollection(v[f[k]][o][:, :, :2], facecolors=plt.cm.gray(sh[o]), edgecolors="none"))
    ax.set_xlim(v[:,0].min(), v[:,0].max()); ax.set_ylim(v[:,1].min(), v[:,1].max()); ax.set_aspect("equal"); ax.axis("off"); ax.set_title(title)
crops = sorted(glob.glob(f"{r['preprocessed_dir']}/cropped/*"))
N = max(5, len(crops))
fig = plt.figure(figsize=(3.2 * N, 7))
for i, c in enumerate(crops):
    ax = fig.add_subplot(2, N, i + 1); ax.imshow(Image.open(c)); ax.axis("off"); ax.set_title(os.path.basename(c))
for j, (az, el, t) in enumerate([(-90, 0, "left profile"), (-45, 0, "left 45"), (0, 0, "front"), (45, 0, "right 45"), (90, 0, "right profile")]):
    draw(fig.add_subplot(2, N, N + j + 1), az, el, t)
plt.tight_layout(); plt.savefig(f"{out}/renders.png", dpi=70)
fig2, ax2 = plt.subplots(figsize=(4, 4)); draw(ax2, 0, -70, "bottom"); plt.savefig(f"{out}/render_bottom.png", dpi=70)
print("OUT", out)
