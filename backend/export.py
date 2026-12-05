"""P5 texture + P6 export (spec v0.2 §4–6).

    from export import Exporter
    ex = Exporter()                                   # loads the FLAME UV template once
    files = ex.export(tracking_dir, preprocessed_dir, out_dir, meta_extra={...})
      -> {"model": out/model.glb, "regions": out/regions.json, "meta": out/meta.json, "times": {...}}

Mesh   : tracking_dir/mesh/canonical.ply (FLAME 5023 verts, metres, +Y up, +Z forward = face direction).
UVs    : ~/pixel3dmm/assets/head_template.obj (5118 vt). Vertices are split at UV seams; glb_index_map[i]
         = FLAME vertex of GLB vertex i. The GLB is read back and the order verified.
Texture: every input view is projected onto the UV map (nvdiffrast, GPU). Per-texel weight =
         visibility (depth test) x cos(view angle)^4 x view prior (the front photo dominates the face).
         Texels no photo sees are inpainted.
"""
import os, io, json, time, glob

import numpy as np
import torch
import trimesh
import cv2
from PIL import Image

import overlay

ASSETS = os.path.expanduser("~/pixel3dmm/assets")
TEX_SIZE = 1024


def _load_uv_template(path=f"{ASSETS}/head_template.obj"):
    vt, fv, ft = [], [], []
    for line in open(path):
        if line.startswith("vt "):
            vt.append([float(x) for x in line.split()[1:3]])
        elif line.startswith("f "):
            a = [c.split("/") for c in line.split()[1:4]]
            fv.append([int(c[0]) - 1 for c in a]); ft.append([int(c[1]) - 1 for c in a])
    return np.array(vt, np.float32), np.array(fv, np.int64), np.array(ft, np.int64)


def _vertex_normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


class Exporter:
    def __init__(self):
        import nvdiffrast.torch as dr
        self.dr = dr
        self.glctx = dr.RasterizeCudaContext()
        vt, fv, ft = _load_uv_template()
        # split at seams: one GLB vertex per unique (flame vertex, uv) pair
        pairs = np.stack([fv.reshape(-1), ft.reshape(-1)], 1)
        uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
        self.glb_map = uniq[:, 0]                      # GLB vertex -> FLAME vertex
        self.glb_uv = vt[uniq[:, 1]]                   # (N,2), OBJ convention (v up)
        self.glb_faces = inv.reshape(-1, 3).astype(np.int32)
        self.flame_faces = fv
        try:
            import regions
            self.regions = regions
        except Exception as e:                         # regions.py still in progress -> empty tools
            print("[Exporter] regions.py not usable:", e)
            self.regions = None

    # ------------------------------------------------------------------ P5 texture
    def _views(self, tracking_dir, pre_dir):
        """Yield (posed verts, flame2cam, K, image RGB float) per input view, at the best resolution available."""
        crop_box = None
        f = f"{pre_dir}/crop_ymin_ymax_xmin_xmax.npy"
        if os.path.exists(f):
            crop_box = np.load(f)
        for mp in sorted(p for p in glob.glob(f"{tracking_dir}/mesh/*.ply") if "canonical" not in p):
            idx = os.path.basename(mp)[:-4]
            ckpt = torch.load(f"{tracking_dir}/checkpoint/{idx}.frame", map_location="cpu", weights_only=False)
            crop = np.asarray(Image.open(f"{pre_dir}/cropped/{idx}.jpg").convert("RGB"))
            flame2cam, K = overlay.camera_from_ckpt(ckpt, crop.shape[0])
            img = crop
            rgbs = sorted(glob.glob(f"{pre_dir}/rgb/{idx}.*"))
            if crop_box is not None and rgbs:
                # map crop pixels -> full-res photo pixels for a sharper texture
                b = np.asarray(crop_box).reshape(-1, 4)[int(idx) if np.asarray(crop_box).ndim > 1 else 0]
                y0, y1, x0, x1 = [float(x) for x in b]
                sx, sy = (x1 - x0) / crop.shape[1], (y1 - y0) / crop.shape[0]
                if abs(sx - sy) < 0.05 * max(sx, sy) and sx > 1.0:
                    full = np.asarray(Image.open(rgbs[0]).convert("RGB"))
                    A = np.array([[sx, 0, x0], [0, sy, y0], [0, 0, 1]])
                    K, img = A @ K, full
            verts = np.asarray(trimesh.load(mp, process=False).vertices)
            yield idx, verts, flame2cam, K, img

    def bake_texture(self, tracking_dir, pre_dir, size=TEX_SIZE, view_prior=None):
        dr, dev = self.dr, "cuda"
        gm = torch.from_numpy(self.glb_map).to(dev)
        tri = torch.from_numpy(self.glb_faces).to(dev)
        uv = torch.from_numpy(self.glb_uv).to(dev)
        uv_clip = torch.cat([uv * 2 - 1, torch.zeros_like(uv[:, :1]), torch.ones_like(uv[:, :1])], 1)[None]
        rast_uv, _ = dr.rasterize(self.glctx, uv_clip.contiguous(), tri, (size, size))
        covered = rast_uv[0, ..., 3] > 0
        acc = torch.zeros(size, size, 3, device=dev)
        wsum = torch.zeros(size, size, device=dev)
        views = list(self._views(tracking_dir, pre_dir))
        n = len(views)
        for i, (idx, verts, flame2cam, K, img) in enumerate(views):
            H, W = img.shape[:2]
            vc = verts @ flame2cam[:3, :3].T + flame2cam[:3, 3]             # OpenCV camera coords
            nc = _vertex_normals(vc, self.flame_faces)
            vc_t = torch.from_numpy(vc).float().to(dev)[gm]
            nc_t = torch.from_numpy(nc).float().to(dev)[gm]
            Kt = torch.from_numpy(K).float().to(dev)
            p = vc_t @ Kt.T
            px = p[:, :2] / p[:, 2:3]
            z = vc_t[:, 2:3]
            zmin, zmax = z.min() - 0.01, z.max() + 0.01
            clip = torch.cat([px[:, :1] / W * 2 - 1, px[:, 1:2] / H * 2 - 1,
                              (z - zmin) / (zmax - zmin) * 2 - 1, torch.ones_like(z)], 1)[None].contiguous()
            rast_v, _ = dr.rasterize(self.glctx, clip, tri, (H, W))
            depth, _ = dr.interpolate(z[None].contiguous(), rast_v, tri)
            depth = torch.where(rast_v[..., 3:] > 0, depth, torch.full_like(depth, 1e3))[0, ..., 0]   # (H,W)
            # texel attributes
            attr = torch.cat([vc_t, nc_t, px], 1)[None].contiguous()
            t_attr, _ = dr.interpolate(attr, rast_uv, tri)
            t_attr = t_attr[0]
            tpos, tn, tpx = t_attr[..., :3], t_attr[..., 3:6], t_attr[..., 6:8]
            gx = tpx[..., 0] / W * 2 - 1
            gy = tpx[..., 1] / H * 2 - 1
            grid = torch.stack([gx, gy], -1)[None]
            im = torch.from_numpy(np.ascontiguousarray(img)).float().to(dev).permute(2, 0, 1)[None] / 255
            col = torch.nn.functional.grid_sample(im, grid, mode="bilinear", align_corners=False)[0].permute(1, 2, 0)
            dz = torch.nn.functional.grid_sample(depth[None, None], grid, mode="nearest", align_corners=False)[0, 0]
            viewdir = -tpos / (tpos.norm(dim=-1, keepdim=True) + 1e-9)
            tn = tn / (tn.norm(dim=-1, keepdim=True) + 1e-9)
            cosang = (tn * viewdir).sum(-1).clamp(min=0)
            inside = (gx.abs() < 0.98) & (gy.abs() < 0.98)
            visible = (tpos[..., 2] - dz).abs() < 0.004
            prior = 1.0 if view_prior is None else view_prior[i]
            w = cosang ** 4 * inside * visible * covered * prior
            w = torch.where(cosang > 0.25, w, torch.zeros_like(w))
            acc += col * w[..., None]
            wsum += w
        tex = (acc / wsum.clamp(min=1e-6)[..., None]).clamp(0, 1)
        tex = (tex.cpu().numpy() * 255).astype(np.uint8)
        holes = (wsum < 1e-3).cpu().numpy()
        if holes.any():
            seen = ~holes
            mean = tex[seen].reshape(-1, 3).mean(0) if seen.any() else np.array([200, 160, 140])
            tex[holes] = mean.astype(np.uint8)
            small = cv2.resize(tex, (256, 256), interpolation=cv2.INTER_AREA)
            hs = cv2.resize(holes.astype(np.uint8), (256, 256), interpolation=cv2.INTER_NEAREST)
            small = cv2.inpaint(small, hs, 5, cv2.INPAINT_TELEA)
            big = cv2.resize(small, (size, size), interpolation=cv2.INTER_LINEAR)
            tex[holes] = big[holes]
        # rasterised row 0 = uv v=0 (bottom of the image in glTF/OBJ terms) -> flip to image rows
        return np.ascontiguousarray(tex[::-1]), float(1 - holes.mean()), n

    # ------------------------------------------------------------------ P6 export
    def export(self, tracking_dir, pre_dir, out_dir, meta_extra=None, view_names=None):
        os.makedirs(out_dir, exist_ok=True)
        T = {}
        t = time.time()
        prior = None
        if view_names:
            prior = [{"front": 1.5, "right_45": 1.0, "left_45": 1.0}.get(v, 0.6) for v in view_names]
        tex, coverage, n_views = self.bake_texture(tracking_dir, pre_dir, view_prior=prior)
        T["p5_texture"] = time.time() - t

        t = time.time()
        canon = np.asarray(trimesh.load(f"{tracking_dir}/mesh/canonical.ply", process=False).vertices, np.float64)
        v_glb = canon[self.glb_map]
        mat = trimesh.visual.material.PBRMaterial(baseColorTexture=Image.fromarray(tex), metallicFactor=0.0,
                                                  roughnessFactor=0.8, name="skin")
        vis = trimesh.visual.TextureVisuals(uv=self.glb_uv, material=mat)
        mesh = trimesh.Trimesh(v_glb, self.glb_faces, visual=vis, process=False, validate=False)
        mesh.vertex_normals  # computed -> exported as NORMAL
        scene = trimesh.Scene()
        scene.add_geometry(mesh, geom_name="head", node_name="head")
        glb = f"{out_dir}/model.glb"
        with open(glb, "wb") as fh:
            fh.write(scene.export(file_type="glb"))
        # read back and verify the vertex order (spec §4)
        back = trimesh.load(glb, process=False, force="mesh")
        if back.vertices.shape != v_glb.shape or np.abs(back.vertices - v_glb).max() > 1e-6:
            raise RuntimeError("GLB vertex order changed on export")

        if self.regions is not None:
            reg = self.regions.remap_to_glb(self.regions.build_regions(canon, self.flame_faces), self.glb_map)
            try:
                reg_meas = self.regions.measurements(canon)
            except Exception:
                reg_meas = None
        else:
            reg = {"schema_version": "0.3", "units": "m", "axes": {"up": "+Y", "forward": "+Z", "right": "-X"}, "tools": []}
            reg_meas = None
        with open(f"{out_dir}/regions.json", "w") as fh:
            json.dump(reg, fh)
        T["p6_export"] = time.time() - t

        meta = {"schema_version": "0.3", "scale_to_mm": 1000, "n_vertices_glb": int(len(v_glb)),
                "n_vertices_flame": int(len(canon)), "texture_coverage": round(coverage, 3), "n_views": n_views}
        if reg_meas is not None:
            meta["measurements"] = reg_meas
        meta.update(meta_extra or {})
        meta.setdefault("stage_seconds", {}).update({k: round(v, 2) for k, v in T.items()})
        with open(f"{out_dir}/meta.json", "w") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=1)
        return {"model": glb, "regions": f"{out_dir}/regions.json", "meta": f"{out_dir}/meta.json", "times": T,
                "texture": tex}


if __name__ == "__main__":
    import sys
    ex = Exporter()
    t = time.time()
    r = ex.export(sys.argv[1], sys.argv[2], sys.argv[3])
    Image.fromarray(r["texture"]).save(f"{sys.argv[3]}/texture.png")
    print("export", {k: round(v, 2) for k, v in r["times"].items()}, "total", round(time.time() - t, 2))
