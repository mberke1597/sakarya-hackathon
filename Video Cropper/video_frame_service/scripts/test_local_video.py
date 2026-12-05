import argparse
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import mediapipe as mp
from app.config import settings
from app.extractor import extract_video

parser=argparse.ArgumentParser(); parser.add_argument("video",type=Path); args=parser.parse_args()
opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(settings.model_path),delegate=mp.tasks.BaseOptions.Delegate.CPU),running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,output_face_blendshapes=True,output_facial_transformation_matrixes=True)
with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as model:
    result=extract_video(args.video,settings.output_dir,model,settings.invert_yaw)
print("Preview:",settings.output_dir/result["extraction_id"]/"preview_grid.jpg")
print(result)
