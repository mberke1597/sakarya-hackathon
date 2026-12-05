"""Render a textured GLB (model.glb) from the 6 standard views with nvdiffrast -> one PNG.
Usage: python render_glb.py model.glb out.png"""
import sys, numpy as np, torch, trimesh, nvdiffrast.torch as dr
from PIL import Image

def look(az, el, dist=0.6):
    a, e = np.radians(az), np.radians(el)
    eye = np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)]) * dist
    f = -eye / np.linalg.norm(eye); up = np.array([0, 1, 0.]) if abs(el) < 80 else np.array([0, 0, -1.])
    r = np.cross(f, up); r /= np.linalg.norm(r); u = np.cross(r, f)
    M = np.eye(4); M[0, :3], M[1, :3], M[2, :3] = r, u, -f; M[:3, 3] = -M[:3, :3] @ eye
    return M

VIEWS = {"front": (0, 0), "right_45": (-45, 0), "left_45": (45, 0), "right_profile": (-90, 0),
         "left_profile": (90, 0), "bottom": (0, -60)}   # +X = subject's left -> subject's right side is az<0

def render(glb, size=384, views=VIEWS, ctx=None):
    m = trimesh.load(glb, force="mesh", process=False)
    v = np.asarray(m.vertices, np.float32); c = v[:, :].mean(0); c[1] += 0.0
    f = torch.from_numpy(np.asarray(m.faces, np.int32)).cuda()
    uv = torch.from_numpy(np.asarray(m.visual.uv, np.float32)).cuda()
    tex = np.asarray(m.visual.material.baseColorTexture.convert("RGB"), np.float32) / 255
    tex = torch.from_numpy(np.ascontiguousarray(tex[::-1])).cuda()[None]
    ctx = ctx or dr.RasterizeCudaContext()
    n = 0.05; fov = np.radians(18); P = np.zeros((4, 4)); P[0, 0] = P[1, 1] = 1 / np.tan(fov / 2)
    P[2, 2] = -(10 + n) / (10 - n); P[2, 3] = -2 * 10 * n / (10 - n); P[3, 2] = -1
    out = []
    for name, (az, el) in views.items():
        MVP = P @ look(az, el)
        vh = np.c_[v - c, np.ones(len(v))] @ MVP.T
        pos = torch.from_numpy(vh.astype(np.float32)).cuda()[None]
        rast, _ = dr.rasterize(ctx, pos, f, (size, size))
        t, _ = dr.interpolate(uv[None], rast, f)
        col = dr.texture(tex, t, filter_mode="linear")
        col = torch.where(rast[..., 3:] > 0, col, torch.ones_like(col))
        out.append((col[0].flip(0).cpu().numpy() * 255).astype(np.uint8))
    return np.concatenate(out, 1)

if __name__ == "__main__":
    Image.fromarray(render(sys.argv[1])).save(sys.argv[2]); print("wrote", sys.argv[2])
