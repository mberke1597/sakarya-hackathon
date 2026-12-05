"""P1 (part): normalise uploaded photos so every job has identical tensor shapes.

- EXIF rotation applied (phone photos)
- letterboxed to a fixed square SIZE x SIZE (keeps aspect, pads with edge colour)
- saved as 00000.jpg, 00001.jpg, ... in the given order
Fixed shapes matter: torch.compile / cuDNN re-tune on every new shape, which cost ~40 s.
"""
import os, glob, shutil
from PIL import Image, ImageOps

SIZE = 1024
N_VIEWS = 5


def letterbox(im, size=SIZE):
    im = ImageOps.exif_transpose(im).convert("RGB")
    im.thumbnail((size, size), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), im.getpixel((0, 0)))
    canvas.paste(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas


def prepare(paths, out_dir, size=SIZE):
    """paths: ordered list of image files. Writes out_dir/00000.jpg ..."""
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)
    for i, p in enumerate(paths):
        letterbox(Image.open(p), size).save(f"{out_dir}/{i:05d}.jpg", quality=95)
    return out_dir


def warmup_set(out_dir, n=N_VIEWS, size=SIZE):
    """Build a warm-up job with the same layout as a real one, from the repo example images."""
    src = sorted(glob.glob(os.path.expanduser("~/pixel3dmm/media/example_multi_images/*.jpg")))
    paths = [src[i % len(src)] for i in range(n)]
    return prepare(paths, out_dir, size)
