from pathlib import Path
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/"models"/"face_landmarker.task"
URL="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
DEST.parent.mkdir(parents=True,exist_ok=True)
if not DEST.exists():
    with urlopen(URL,timeout=60) as response, DEST.open("wb") as out:
        while chunk:=response.read(1024*1024): out.write(chunk)
print(DEST)
