"""Command-line client for the backend (behaves like the frontend). Uses `requests`.

Example (WSL, env p3dmm; or any Python with requests):
    python client_test.py --dir ~/photos/person1 \
        --front 3.jpeg --left_45 2.jpeg --right_45 4.jpeg --left_profile 1.jpeg --right_profile 5.jpeg \
        [--video clip.mp4] [--out ./person1_out] [--base http://localhost:8000]

- File arguments are relative to --dir (or absolute). front, left_45 and right_45 are required unless only --video is given (video-only mode).
- Waits for GET /health ready:true (unless --no-wait), POSTs /reconstruct, polls /jobs/{id} every 1.5 s
  printing each stage change with elapsed seconds, downloads model.glb / regions.json / meta.json to --out
  and prints the total upload -> ready seconds.
- Exit code: 0 completed, 1 failed, 2 HTTP error on upload.
"""
import argparse, json, mimetypes, os, sys, time

import requests

FIELDS = ("front", "left_45", "right_45", "left_profile", "right_profile", "video", "bottom")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default=".", help="folder the file names are relative to")
    for f in FIELDS:
        ap.add_argument(f"--{f}", help=f"file for the '{f}' field")
    ap.add_argument("--out", help="output folder (default: <dir>_api)")
    ap.add_argument("--base", default="http://localhost:8000", help="backend base URL")
    ap.add_argument("--poll", type=float, default=1.5, help="poll interval seconds")
    ap.add_argument("--no-wait", action="store_true", help="do not wait for /health ready")
    a = ap.parse_args()

    missing = [f for f in ("front", "left_45", "right_45") if not getattr(a, f)]
    if missing and not (a.video and not any(getattr(a, f) for f in FIELDS if f != "video")):
        ap.error("required: " + ", ".join("--" + m for m in missing))
    base = a.base.rstrip("/")
    out = a.out or os.path.abspath(a.dir).rstrip("/\\") + "_api"

    if not a.no_wait:
        t_wait, last = time.time(), None
        while True:
            try:
                h = requests.get(f"{base}/health", timeout=10).json()
            except requests.RequestException as e:
                h = {"ready": False, "phase": f"unreachable ({e.__class__.__name__})"}
            if h.get("ready"):
                break
            if h.get("phase") == "error":
                sys.exit(f"server error: {h.get('error')}")
            if h.get("phase") != last:
                print(f"[health] {time.time() - t_wait:6.1f}s  waiting: {h.get('phase')}", flush=True)
                last = h.get("phase")
            time.sleep(5)
        print(f"[health] ready (load {h.get('load_seconds')}s, warm-up {h.get('warmup_seconds')}s, "
              f"layouts {h.get('warm_layouts')})", flush=True)

    files, handles = [], []
    for f in FIELDS:
        name = getattr(a, f)
        if not name:
            continue
        p = name if os.path.isabs(name) else os.path.join(a.dir, name)
        fh = open(p, "rb")
        handles.append(fh)
        ctype = mimetypes.guess_type(p)[0] or ("video/mp4" if f == "video" else "image/jpeg")
        files.append((f, (os.path.basename(p), fh, ctype)))
        print(f"  {f:14s} {p}  ({os.path.getsize(p) / 1e6:.1f} MB)")

    t0 = time.time()                                   # upload start = the jury's clock start
    r = requests.post(f"{base}/reconstruct", files=files, timeout=300)
    for fh in handles:
        fh.close()
    if r.status_code != 200:
        print(f"UPLOAD FAILED {r.status_code}: {r.text}")
        sys.exit(2)
    jid = r.json()["job_id"]
    print(f"{time.time() - t0:7.1f}s  uploaded, job {jid}", flush=True)

    last = None
    while True:
        s = requests.get(f"{base}/jobs/{jid}", timeout=30).json()
        key = (s.get("status"), s.get("stage"))
        if key != last:
            print(f"{time.time() - t0:7.1f}s  {s.get('status'):10s} {s.get('stage') or ''}", flush=True)
            last = key
        if s.get("status") in ("completed", "failed"):
            break
        time.sleep(a.poll)

    for w in s.get("warnings", []):
        print("  warning:", w)
    if s["status"] == "failed":
        print("  error:", s.get("error"))
        print(f"FAILED after {time.time() - t0:.1f}s")
        sys.exit(1)

    os.makedirs(out, exist_ok=True)
    for k, u in s["files"].items():
        data = requests.get(base + u, timeout=120).content
        with open(os.path.join(out, os.path.basename(u)), "wb") as fh:
            fh.write(data)
    total = time.time() - t0
    with open(os.path.join(out, "meta.json"), encoding="utf-8") as fh:
        meta = json.load(fh)
    print(f"files in {out}")
    print("backend processing_seconds:", meta.get("processing_seconds"), " stage_seconds:", meta.get("stage_seconds"))
    print(f"TOTAL upload -> files downloaded: {total:.1f} s")


if __name__ == "__main__":
    main()
