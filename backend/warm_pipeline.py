"""Warm, single-process Pixel3DMM pipeline.

All models (PIPNet + FaceBoxes, facer detector/parser, Pixel3DMM normals + uv nets, FLAME/tracker stack)
are loaded ONCE in WarmPipeline.__init__. run(images_dir, name) then processes one person:
    crop+landmarks -> segmentation -> normals -> uv -> multi-image FLAME tracking
MICA is skipped (zero identity files are written, which ignore_mica=True ignores anyway).

Outputs are identical in layout to the original scripts:
    $PIXEL3DMM_PREPROCESSED_DATA/<name>/{rgb,cropped,seg_og,p3dmm/normals,p3dmm/uv_map,...}
    $PIXEL3DMM_TRACKING_OUTPUT/<name>_nV1_noPho_noMICA_uv2000.0_n2000.0/{mesh,checkpoint}

Run inside WSL env p3dmm:
    python warm_pipeline.py                          # benchmark (2 runs on the example images)

Usage:
    p = WarmPipeline()          # ~25-30 s, loads everything once
    p.warmup()                  # ~95 s, one throw-away run (do at server start, before the timed test)
    r = p.run("/path/to/photos", "person1")   # ~64 s warm
    r["tracking_dir"] + "/mesh/canonical.ply", r["times"]
"""
import os
import sys
import time
import shutil
import types

os.environ.setdefault("P3DMM_COMPILE", "1")          # read by tracker.py at import time; on = faster once warm
os.environ.setdefault("TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD", "1")
os.environ.setdefault("WANDB_MODE", "disabled")

import numpy as np
import torch
from PIL import Image
from omegaconf import OmegaConf

from pixel3dmm import env_paths

CODE = env_paths.CODE_BASE.rstrip("/")
sys.path.insert(0, f"{CODE}/scripts")
sys.path.append(f"{CODE}/src/pixel3dmm/preprocessing/PIPNet/FaceBoxesV2/")

# QUALITY=high (default) | fast. FIT_ITERS / FIT_GLOBAL_ITERS override the preset.
QUALITY = os.environ.get("QUALITY", "high").strip().lower()
_PRESET = {"fast": (300, 450), "high": (int(os.environ.get("HQ_ITERS", "1000")), int(os.environ.get("HQ_GLOBAL_ITERS", "3000")))}
FIT_ITERS = int(os.environ.get("FIT_ITERS", _PRESET.get(QUALITY, _PRESET["high"])[0]))
FIT_GLOBAL_ITERS = int(os.environ.get("FIT_GLOBAL_ITERS", _PRESET.get(QUALITY, _PRESET["high"])[1]))

TRACK_OVERRIDES = dict(
    iters=FIT_ITERS, global_iters=FIT_GLOBAL_ITERS, include_neck=False, w_exp=0.1, use_mouth_lmk=False,
    w_shape=0.01, w_shape_general=0.001, normal_super=2000.0, sil_super=1000.0,
    use_flame2023=True, ignore_mica=True, is_discontinuous=True,
)


class _Timer:
    def __init__(self):
        self.t = {}

    def __call__(self, key):
        timer = self

        class _Ctx:
            def __enter__(self):
                torch.cuda.synchronize()
                self.s = time.time()

            def __exit__(self, *a):
                torch.cuda.synchronize()
                timer.t[key] = time.time() - self.s
        return _Ctx()


class WarmPipeline:
    def __init__(self, save_preview_video: bool = False):
        t0 = time.time()
        self.save_preview_video = save_preview_video
        dev = torch.device("cuda:0")

        # ---- PIPNet + FaceBoxes (cropping / landmarks) --------------------------------------
        import pixel3dmm.preprocessing.pipnet_utils as pu
        import run_cropping
        self.run_cropping = run_cropping
        detector = pu.FaceBoxesDetector(
            "FaceBoxes", f"{CODE}/src/pixel3dmm/preprocessing/PIPNet/FaceBoxesV2/weights/FaceBoxesV2.pth", True, dev)
        import torchvision.models as tvm
        net = pu.Pip_resnet18(tvm.resnet18(weights=None), 10, num_lms=98, input_size=256, net_stride=32)
        # demo_image constructs these on every call -> hand back the cached ones instead
        pu.FaceBoxesDetector = lambda *a, **k: detector
        pu.Pip_resnet18 = lambda *a, **k: net
        pu.models = types.SimpleNamespace(resnet18=lambda *a, **k: None)
        _orig_load = torch.load
        _pipnet_sd = {}

        def _cached_load(f, *a, **k):              # cache PIPNet's epoch59.pth (only file demo_image loads)
            if isinstance(f, str) and f.endswith("epoch59.pth"):
                if f not in _pipnet_sd:
                    _pipnet_sd[f] = _orig_load(f, *a, **k)
                return _pipnet_sd[f]
            return _orig_load(f, *a, **k)
        pu.torch = types.SimpleNamespace(**{k: getattr(torch, k) for k in dir(torch) if not k.startswith("__")})
        pu.torch.load = _cached_load
        t_pip = time.time()

        # ---- facer (models are created at module import) -----------------------------------
        import run_facer_segmentation
        self.run_facer_segmentation = run_facer_segmentation
        # Keep only the LARGEST face per image: background people otherwise (a) crash upstream
        # code (IndexError in run_facer_segmentation) and (b) change batch shapes -> slow re-tuning.
        _orig_detector = run_facer_segmentation.face_detector

        def _largest_face_detector(images):
            faces = _orig_detector(images)
            if faces is None or "rects" not in faces or len(faces["rects"]) == 0:
                return faces
            r = faces["rects"]
            area = (r[:, 2] - r[:, 0]) * (r[:, 3] - r[:, 1])
            keep = []
            for img_id in faces["image_ids"].unique():
                idx = (faces["image_ids"] == img_id).nonzero().flatten()
                keep.append(idx[area[idx].argmax()])
            keep = torch.stack(keep)
            return {k: (v[keep] if torch.is_tensor(v) and v.shape[:1] == r.shape[:1] else v) for k, v in faces.items()}

        run_facer_segmentation.face_detector = _largest_face_detector
        t_facer = time.time()

        # ---- Pixel3DMM networks ------------------------------------------------------------
        from pixel3dmm.lightning.p3dmm_system import system as p3dmm_system
        self.nets = {}
        for ptype, ck in [("normals", env_paths.CKPT_N_PRED), ("uv_map", env_paths.CKPT_UV_PRED)]:
            self.nets[ptype] = p3dmm_system.load_from_checkpoint(ck, strict=False).cuda()
        t_nets = time.time()

        # ---- FLAME / tracker stack ---------------------------------------------------------
        import pixel3dmm.tracking.tracker as tracker_mod
        self.tracker_mod = tracker_mod
        if not save_preview_video:
            tracker_mod.mediapy = types.SimpleNamespace(write_video=lambda *a, **k: None)
        self.track_base = OmegaConf.load(f"{CODE}/configs/tracking.yaml")
        t_trk = time.time()

        self.load_times = dict(pipnet=t_pip - t0, facer=t_facer - t_pip, p3dmm_nets=t_nets - t_facer,
                               tracker_imports=t_trk - t_nets, total=t_trk - t0)
        print("[WarmPipeline] loaded:", {k: round(v, 1) for k, v in self.load_times.items()},
              f"VRAM {torch.cuda.memory_allocated() / 2**30:.2f} GiB")

    # ---------------------------------------------------------------------------------------
    def _network_inference(self, name, ptype):
        folder = f"{env_paths.PREPROCESSED_DATA}/{name}"
        out_dir = f"{folder}/p3dmm/{ptype}/"
        os.makedirs(out_dir, exist_ok=True)
        model = self.nets[ptype]
        for fn in sorted(os.listdir(f"{folder}/cropped")):
            img = np.array(Image.open(f"{folder}/cropped/{fn}").resize((512, 512))) / 255
            img = torch.from_numpy(img)[None, None].float().cuda()
            seg = np.array(Image.open(f"{folder}/seg_og/{fn[:-4]}.png").resize((512, 512), Image.NEAREST))
            if seg.ndim == 3:
                seg = seg[..., 0]
            mask = ((seg == 2) | ((seg > 3) & (seg < 14))) & ~(seg == 11)
            mask = torch.from_numpy(mask).long().cuda()[None, None]
            batch = {"tar_msk": mask, "tar_rgb": img}
            batch_m = {"tar_rgb": torch.flip(img, dims=[3]), "tar_msk": torch.flip(mask, dims=[3])}
            with torch.no_grad():
                out, _ = model.net(batch)
                out_m, _ = model.net(batch_m)
                flip = torch.flip(out_m[ptype], dims=[4])
                flip[:, :, 0, :, :] *= -1
                if ptype == "uv_map":
                    flip[:, :, 0, :, :] += 2 * 0.0075
                pred = (out[ptype] + flip) / 2
            o = pred[0, 0]
            if ptype == "uv_map":
                o = torch.clamp((o + 1) / 2, 0, 1)
            else:
                o = o / torch.norm(o, dim=0).unsqueeze(0)
                o = torch.clamp((o + 1) / 2, 0, 1)
                o = torch.stack([o[0], 1 - o[2], 1 - o[1]], dim=0)
            o = o.permute(1, 2, 0).float().cpu().numpy()
            if o.shape[-1] == 2:
                o = np.concatenate([o, np.zeros_like(o[..., :1])], axis=-1)
            Image.fromarray((o * 255).astype(np.uint8)).save(f"{out_dir}/{fn[:-4]}.png")

    def _write_dummy_mica(self, name):
        """Tracker.read_data requires mica/<frame>/identity.npy; ignore_mica=True zeroes it anyway."""
        folder = f"{env_paths.PREPROCESSED_DATA}/{name}"
        for fn in sorted(os.listdir(f"{folder}/cropped")):
            d = f"{folder}/mica/{fn[:-4]}"
            os.makedirs(d, exist_ok=True)
            np.save(f"{d}/identity.npy", np.zeros((1, 300), dtype=np.float32))

    def warmup(self, images_dir: str = os.path.expanduser("~/pixel3dmm/media/example_multi_images")):
        """One throw-away run so cuDNN autotune, facer and torch.compile are warm before the first real person."""
        _clear("_warmup")
        r = self.run(images_dir, "_warmup")
        _clear("_warmup")
        return r

    def run(self, images_dir: str, name: str, **track_overrides):
        """Process one person. images_dir: folder of photos. name: job id (used for output folders).
        Returns dict(times=..., tracking_dir=..., preprocessed_dir=...)."""
        images_dir = images_dir.rstrip("/")
        pre = f"{env_paths.PREPROCESSED_DATA}/{name}"
        T = _Timer()
        t_all = time.time()

        lb_json = images_dir + "_letterbox.json"           # written by inputs.prepare (original-photo mapping)
        with T("crop"):
            # run_cropping.main derives the job name from the folder name -> stage photos under <name>
            if os.path.basename(images_dir) != name:
                staged = f"{env_paths.PREPROCESSED_DATA}/_inputs/{name}"
                shutil.rmtree(staged, ignore_errors=True)
                shutil.copytree(images_dir, staged)
                images_dir = staged
            self.run_cropping.main(images_dir)
            if os.path.exists(lb_json):
                shutil.copy(lb_json, f"{pre}/letterbox.json")
        with T("seg"):
            _bench = torch.backends.cudnn.benchmark
            torch.backends.cudnn.benchmark = False   # tracker sets it True globally; re-tunes per shape
            try:
                self.run_facer_segmentation.main(name)
            finally:
                torch.backends.cudnn.benchmark = _bench
        with T("normals"):
            self._network_inference(name, "normals")
        with T("uv"):
            self._network_inference(name, "uv_map")
        self._write_dummy_mica(name)
        with T("track"):
            cfg = OmegaConf.merge(self.track_base, OmegaConf.create(dict(TRACK_OVERRIDES, video_name=name, **track_overrides)))
            tracker = self.tracker_mod.Tracker(cfg)
            tracker.run()
            out_dir = tracker.output_folder
            del tracker
            torch.cuda.empty_cache()
        T.t["total"] = time.time() - t_all
        print(f"[WarmPipeline] {name}:", {k: round(v, 1) for k, v in T.t.items()},
              f"peak VRAM {torch.cuda.max_memory_allocated() / 2**30:.2f} GiB")
        return dict(times=T.t, tracking_dir=out_dir, preprocessed_dir=pre)


def _clear(name):
    shutil.rmtree(f"{env_paths.PREPROCESSED_DATA}/{name}", ignore_errors=True)
    shutil.rmtree(f"{env_paths.PREPROCESSED_DATA}/_inputs/{name}", ignore_errors=True)
    for d in os.listdir(env_paths.TRACKING_OUTPUT):
        if d.startswith(name + "_nV"):
            shutil.rmtree(f"{env_paths.TRACKING_OUTPUT}/{d}", ignore_errors=True)


if __name__ == "__main__":
    src = os.path.expanduser("~/pixel3dmm/media/example_multi_images")
    p = WarmPipeline()
    results = []
    for name in ["bench1", "bench2"]:
        _clear(name)
        results.append(p.run(src, name))
    print("WARM (2nd run):", {k: round(v, 1) for k, v in results[1]["times"].items()})
    print("TRACKING_DIR", results[1]["tracking_dir"])
