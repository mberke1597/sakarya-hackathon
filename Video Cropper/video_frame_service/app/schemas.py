from typing import Literal
from pydantic import BaseModel

ViewKey = Literal["front", "right_45", "left_45", "right_profile", "left_profile"]

class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "video_frame_service"
    device: str = "cpu"
    models_loaded: bool
    mesh_api_url: str

class FrameInfo(BaseModel):
    view: ViewKey
    yaw_deg: float
    pitch_deg: float
    blur_score: float
    width: int
    height: int
    url: str

class ExtractionResponse(BaseModel):
    extraction_id: str
    processing_seconds: float
    frames: list[FrameInfo]
    missing_views: list[ViewKey]
    preview_grid: str
    warnings: list[str]

class ReconstructResponse(BaseModel):
    job_id: str
    status: str
    extraction_id: str
    preview_grid: str
    views_sent: list[ViewKey]
    warnings: list[str]
