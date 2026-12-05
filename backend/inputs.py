"""P1 (part): normalise uploaded photos so every job has identical tensor shapes.

- EXIF rotation applied (phone photos)
- letterboxed to a fixed square SIZE x SIZE (keeps aspect, pads with edge colour)
- saved as 00000.jpg, 00001.jpg, ... in the given order
Fixed shapes matter: torch.compile / cuDNN re-tune on every new shape, which cost ~40 s.
"""
import os, glob, json, shutil
from PIL import Image, ImageOps

SIZE = 1024
N_VIEWS = 5


def letterbox(im, size=SIZE, info=None):
    im = ImageOps.exif_transpose(im).convert("RGB")
    w, h = im.size
    im.thumbnail((size, size), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), im.getpixel((0, 0)))
    ox, oy = (size - im.width) // 2, (size - im.height) // 2
    canvas.paste(im, (ox, oy))
    if info is not None:
        info.update(w=w, h=h, rw=im.width, rh=im.height, ox=ox, oy=oy)
    return canvas


def sidecar_path(out_dir):
    """Where prepare() records how each letterboxed image maps back to its original photo."""
    return out_dir.rstrip("/") + "_letterbox.json"


def prepare(paths, out_dir, size=SIZE):
    """paths: ordered list of image files. Writes out_dir/00000.jpg ... and sidecar_path(out_dir)
    (original path, size and letterbox offset per image: export.py samples the texture from the
    full-resolution photo)."""
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)
    images = []
    for i, p in enumerate(paths):
        info = {"path": os.path.abspath(p)}
        letterbox(Image.open(p), size, info).save(f"{out_dir}/{i:05d}.jpg", quality=95)
        images.append(info)
    with open(sidecar_path(out_dir), "w") as fh:
        json.dump({"size": size, "images": images}, fh)
    return out_dir


def warmup_set(out_dir, n=N_VIEWS, size=SIZE):
    """Build a warm-up job with the same layout as a real one, from the repo example images."""
    src = sorted(glob.glob(os.path.expanduser("~/pixel3dmm/media/example_multi_images/*.jpg")))
    paths = [src[i % len(src)] for i in range(n)]
    return prepare(paths, out_dir, size)
