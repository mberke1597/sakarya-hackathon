from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[1]

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", env_file_encoding="utf-8", extra="ignore")
    port: int = 8001
    mesh_api_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:5173"
    invert_yaw: bool = False
    max_video_bytes: int = 100 * 1024 * 1024
    max_image_bytes: int = 15 * 1024 * 1024
    output_dir: Path = ROOT / "outputs"
    model_path: Path = ROOT / "models" / "face_landmarker.task"
    mesh_timeout_seconds: float = 45

    @property
    def allowed_origins(self) -> list[str]:
        return [x.strip() for x in self.cors_origins.split(",") if x.strip()]

settings = Settings()
