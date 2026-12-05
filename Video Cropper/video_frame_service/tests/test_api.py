import asyncio
import httpx
import app.main as main
from app.main import app
import pytest
import cv2
import numpy as np

def request(method, url, **kwargs):
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as client:
            return await client.request(method,url,**kwargs)
    return asyncio.run(run())

def test_health():
    response=request("GET","/health")
    assert response.status_code==200
    assert response.json()["device"]=="cpu"

def test_rejects_bad_video_extension():
    response=request("POST","/extract-frames",files={"video":("bad.txt",b"x","text/plain")})
    assert response.status_code==415
    assert "detail" in response.json()

def test_missing_video_field():
    response=request("POST","/extract-frames",data={})
    assert response.status_code==422

def test_video_bridge_posts_only_photo_views(monkeypatch):
    async def fake_extract(video, views):
        main.settings.output_dir.mkdir(parents=True,exist_ok=True)
        return {"extraction_id":"ext-test","frames":[],"missing_views":[],"preview_grid":"/extractions/ext-test/preview_grid.jpg","warnings":[]}
    async def fake_mesh(url, files, timeout):
        assert set(files)=={"front","right_45","left_45"}
        assert all(item[0].endswith(".jpg") for item in files.values())
        return {"job_id":"job-test","status":"queued"}
    monkeypatch.setattr(main,"_run_extract",fake_extract)
    monkeypatch.setattr(main,"submit_reconstruction",fake_mesh)
    files={"video":("clip.mp4",b"video","video/mp4")}
    _,encoded=cv2.imencode(".png",np.zeros((16,16,3),dtype=np.uint8))
    for view in ("front","right_45","left_45"):
        files[view]=(f"{view}.png",encoded.tobytes(),"image/png")
    response=request("POST","/video-to-reconstruct",files=files)
    assert response.status_code==200
    assert response.json()["job_id"]=="job-test"
