"""Overlay the fitted FLAME mesh on each cropped input photo (P3 sanity check).

Usage: python overlay.py <tracking_dir> <preprocessed_dir> <out_dir>
Projects mesh/0000X.ply with checkpoint/0000X.frame cameras onto cropped/0000X.jpg.
"""
import sys, os, glob
import numpy as np, torch, trimesh, cv2
from pixel3dmm.utils.utils_3d import rotation_6d_to_matrix


def camera_from_ckpt(ckpt, img_size):
    """Return (world->cam 4x4 in OpenCV convention, K 3x3) for an image of img_size px."""
    head_R = rotation_6d_to_matrix(torch.from_numpy(ckpt["flame"]["R"])).numpy()[0]
    head_t = np.squeeze(ckpt["flame"]["t"])
    flame2world = np.eye(4); flame2world[:3, :3] = head_R; flame2world[:3, 3] = head_t
    w2c_gl = np.eye(4)
    w2c_gl[:3, :3] = ckpt["camera"]["R_base_0"][0]
    w2c_gl[:3, 3] = ckpt["camera"]["t_base_0"][0]
    gl2cv = np.diag([1, -1, -1, 1])           # OpenGL cam (y up, -z fwd) -> OpenCV (y down, +z fwd)
    flame2cam = gl2cv @ w2c_gl @ flame2world
    s = img_size / 256.0
    fl = ckpt["camera"]["fl"][0, 0] * 256
    pp = ckpt["camera"]["pp"][0] * (256 / 2 + 0.5) + 256 / 2 + 0.5
    K = np.array([[fl * s, 0, pp[0] * s], [0, fl * s, pp[1] * s], [0, 0, 1]])
    return flame2cam, K


def project(verts, flame2cam, K):
    vc = verts @ flame2cam[:3, :3].T + flame2cam[:3, 3]
    uv = vc @ K.T
    return uv[:, :2] / uv[:, 2:3], vc[:, 2]


def render_overlay(img, verts, faces, flame2cam, K):
    uv, z = project(verts, flame2cam, K)
    out = img.copy()
    # shaded, back-to-front painter's algorithm (good enough for a sanity check)
    vc = verts @ flame2cam[:3, :3].T + flame2cam[:3, 3]
    n = np.cross(vc[faces[:, 1]] - vc[faces[:, 0]], vc[faces[:, 2]] - vc[faces[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    facing = n[:, 2] < 0                        # facing the camera (OpenCV: camera looks +z)
    shade = np.clip(-n[:, 2], 0, 1)
    layer = np.zeros_like(img)
    order = np.argsort(-z[faces].mean(1))
    for fi in order:
        if not facing[fi]:
            continue
        c = int(60 + 195 * shade[fi])
        cv2.fillConvexPoly(layer, np.round(uv[faces[fi]]).astype(np.int32), (c, c, c))
    mask = layer.sum(-1) > 0
    out[mask] = (0.5 * img[mask] + 0.5 * layer[mask]).astype(np.uint8)
    return out


def main(tracking_dir, pre_dir, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    meshes = sorted(p for p in glob.glob(f"{tracking_dir}/mesh/*.ply") if "canonical" not in p)
    tiles = []
    for mp in meshes:
        idx = os.path.basename(mp)[:-4]
        ckpt = torch.load(f"{tracking_dir}/checkpoint/{idx}.frame", map_location="cpu", weights_only=False)
        img = cv2.imread(f"{pre_dir}/cropped/{idx}.jpg")
        m = trimesh.load(mp, process=False)
        flame2cam, K = camera_from_ckpt(ckpt, img.shape[0])
        ov = render_overlay(img, np.asarray(m.vertices), np.asarray(m.faces), flame2cam, K)
        cv2.imwrite(f"{out_dir}/overlay_{idx}.jpg", ov)
        tiles.append(np.concatenate([img, ov], axis=0))
    cv2.imwrite(f"{out_dir}/overlay_all.jpg", np.concatenate(tiles, axis=1))
    print("wrote", out_dir)


if __name__ == "__main__":
    main(*sys.argv[1:4])
