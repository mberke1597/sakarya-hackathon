# Video Frame Service

Windows uyumlu, CPU üzerinde çalışan MediaPipe Face Landmarker + OpenCV FastAPI servisi. Varsayılan adres `http://localhost:8001`; API arayüzü `/docs`. Model ilk kurulumda Google MediaPipe model deposundan indirilir; videolar ve çıkarılan JPEG dosyaları yalnızca `outputs/` altında tutulur.

## Başlatma

Python 3.11 x64 kurulu olmalı. `start.bat` sanal ortamı, paketleri ve modeli ilk kullanımda hazırlar, sonra servisi başlatır. PowerShell eşdeğeri: `cd video_frame_service; py -3.11 -m venv .venv; .venv\Scripts\python.exe -m pip install -r requirements.txt; .venv\Scripts\python.exe scripts\download_model.py; .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8001`.

## Ayarlar

`.env`: `PORT`, `MESH_API_URL`, `CORS_ORIGINS`, `INVERT_YAW`. Açı yönü tersse `INVERT_YAW=true` yapıp servisi yeniden başlatın. Çalışma süresi videoya/CPU’ya ve MediaPipe model açılış maliyetine bağlıdır; 2–4 saniye hedef donanıma bağlı bir hedeftir.

## API ve gizlilik

Sözleşme: `../video_spec.md`. `POST /extract-frames` kareleri ve `preview_grid.jpg` üretir. `/video-to-reconstruct` fotoğrafları mesh API’ye yollar; ham video mesh API’ye iletilmez. Yüklenen geçici video işlem sonrasında silinir. Çıktıları temizlemek için `python scripts/cleanup_outputs.py`.

## Test

`.venv\Scripts\python.exe -m pytest -q` komutu API sözleşmesinin yerel testlerini çalıştırır. Gerçek video seçimi için ` .venv\Scripts\python.exe scripts\test_local_video.py C:\path\video.mp4`.

## Bileşenler ve lisanslar

| Bileşen | Kullanım | Lisans |
|---|---|---|
| MediaPipe Face Landmarker | Yüz, dönüş matrisi, blendshape | Apache-2.0 |
| OpenCV (headless) | Video, renk dönüşümü, netlik, JPEG | Apache-2.0 |
| FastAPI / Starlette | HTTP API | MIT |
| NumPy | Görüntü verisi | BSD-3-Clause |
| HTTPX | Mesh API istemcisi | BSD-3-Clause |

Servis CPU delegate’i açıkça seçer; CUDA/VRAM kullanmaz. `CAP_PROP_ORIENTATION_AUTO` telefon yönünü otomatik düzeltmeyi etkinleştirir; OpenCV backend’i rotation metadata sunuyorsa açı ayrıca uygulanır.
