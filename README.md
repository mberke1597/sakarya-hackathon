<div align="center">

# Nose Studio

**3–5 telefon fotoğrafından (ve isteğe bağlı kısa videodan) dokulu, kişiye özgü bir 3D kafa üretir; burnu 12 araçla milimetre/derece hassasiyetinde düzenletir; öncesi ve sonrasını yan yana karşılaştırır.**

![Python 3.9](https://img.shields.io/badge/Python-3.9-3776AB?logo=python&logoColor=white)
![PyTorch 2.7.1](https://img.shields.io/badge/PyTorch-2.7.1%20%2B%20CUDA%2011.8-EE4C2C?logo=pytorch&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white)
![React 19](https://img.shields.io/badge/React-19%20%2B%20Vite%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)
![three.js](https://img.shields.io/badge/three.js-React%20Three%20Fiber-000000?logo=threedotjs&logoColor=white)
![Lisans uyarısı](https://img.shields.io/badge/Pixel3DMM%20%2F%20MICA%20%2F%20FLAME-ticari%20kullan%C4%B1m%20yok-b60205)

Marmara Bölgesi Yapay Zekâ Hackathonu · Fotoğraftan 3D Burun Simülasyonu · Sakarya Üniversitesi

<!-- Ekran görüntüsü yer tutucusu (yüz içeren görsel eklemeyin; KVKK bölümüne bakın):
![Nose Studio arayüzü](docs/img/placeholder.png)
-->

</div>

> **Kısaca:** Bu proje bir **simülasyon aracıdır**; cerrahi sonuç vaadi değildir. Fotoğraflar yalnızca yerel makinede işlenir. Pixel3DMM, MICA ve FLAME **ticari kullanıma kapalıdır**; ayrıntı için [Modeller ve lisanslar](#modeller-ve-lisanslar).

## İçindekiler

[Ne yapar](#ne-yapar) · [Hızlı başlangıç](#hızlı-başlangıç) · [Ayrıntılı kurulum](#ayrıntılı-kurulum) · [Mimari](#mimari) · [Modeller ve lisanslar](#modeller-ve-lisanslar) · [Donanım ve performans](#donanım-ve-performans) · [API özeti](#api-özeti) · [Gizlilik ve uyarı](#gizlilik-kvkk-ve-uyarı) · [Takım ve kaynaklar](#takım-ve-kaynaklar)

## Ne yapar

Akış dört adımdır:

| 1. Yükle | 2. İşleniyor | 3. Düzenle | 4. Karşılaştır |
|---|---|---|---|
| Ön, ±45° ve isteğe bağlı ±90° fotoğraflar, alttan fotoğraf, kısa video. Eksik ya da uygunsuz fotoğrafta anlaşılır uyarı | Doğrulama, otomatik açı etiketleme, 3D fit, doku. Aşama aşama ilerleme ve geçen süre | 12 burun aracı kaydırıcıyla; her araçta kamera ilgili görünüme geçer. Geri al / sıfırla | Yan yana ve perde (kaydırmalı) karşılaştırma, ölçümler, fark ısı haritası, dışa aktarma |

Yarışma raporundaki gereksinimlerin (F1–F19) tamamı karşılanır:

| Alan | Özellik | Rapor kodu |
|---|---|---|
| Girdi | Üç zorunlu fotoğraf, doğrulama uyarıları, çoklu dosya seçme/sürükleme | F1, F2 |
| Girdi | Fotoğraf + kısa video ya da yalnız video; videodan otomatik açı seçimi | F13 |
| Girdi | İsteğe bağlı alttan (burun altı) fotoğraf; yalnız dokuya girer, fit'e girmez | Ek |
| 3D kafa | Kişiye özgü FLAME fit, burun bölgesi ince ayarı, fotoğraflardan çok bantlı doku | F3, F4 |
| Görüntüleme | Döndürme/yakınlaştırma, 6 standart görünüm (ön, ±45°, ±90°, alt), araç seçince referans kamera | F5, F7, F10 |
| Araçlar | 6 temel + 6 ek burun aracı (mm / derece), geri al ve sıfırla | F6, F11, F14 |
| Karşılaştırma | Yan yana, perde, senkron kamera | F8, F9 |
| Ölçüm | Alın–burun açısı, burun–dudak açısı, uç çıkıklığı, burun uzunluğu | F15 |
| Fark haritası | Öncesi/sonrası farkın mm cinsinden renkli ısı haritası | F16 |
| Pafta | 6 görünümün öncesi/sonrası tek sayfa PNG/PDF | F17 |
| Dışa aktarma | GLB (dokulu) + değişiklik JSON'u | F12 |
| Arayüz | İşlem süresi göstergesi; 390 px'e kadar mobil uyumlu | F18, F19 |

## Hızlı başlangıç

Gerekenler: NVIDIA GPU (en az 6 GB), Docker Desktop (WSL 2 motoru) ve kendi [FLAME hesabınız](https://flame.is.tue.mpg.de). FLAME dosyaları kişiye özel lisanslıdır; depoda ve imajda yoktur.

```bash
docker compose run --rm backend fetch-flame   # FLAME'i kendi hesabınızla indirir (./flame, git'e girmez)
docker compose up --build                     # ilk kurulum 40–60 dk (PyTorch3D derlenir)
# hazır: http://localhost:8000/health -> "ready": true, sonra arayüz http://localhost:5173
```

Zip'leri elle indirdiyseniz ilk komutu atlayıp dosyaları `./flame/` içine koyun. GPU mimarinizi `.env` içinde `TORCH_CUDA_ARCH_LIST=8.9` (RTX 40xx) gibi vererek derlemeyi kısaltabilirsiniz.

## Ayrıntılı kurulum

Kurulum adımları tekrar edilmez; ilgili belgelerde güncel tutulur.

| Yol | Ne zaman | Belge |
|---|---|---|
| Docker | Önerilen. CUDA 11.8, Python 3.9, torch 2.7.1, PyTorch3D, nvdiffrast ve Pixel3DMM sabit sürümlerle imajda gelir | [DOCKER.md](DOCKER.md) |
| WSL2 (yerel) | Docker istemiyorsanız. `setup_wsl.sh` sıfırdan kurar (45–60 dk), `unpack_env.sh` hazır arşivden kurar (~15 dk) | [backend/SETUP.md](backend/SETUP.md) |

Yerel çalıştırma özeti:

```bash
# WSL (Ubuntu) içinde: backend
bash backend/setup_wsl.sh          # ya da: bash backend/unpack_env.sh ~/p3dmm_bundle.tar
bash backend/run_server.sh         # hazır: "[server] READY"
# Windows terminalinde: frontend
cd frontend && npm install && npm run dev   # http://localhost:5173
```

GPU olmadan arayüzü denemek için [frontend/README.md](frontend/README.md) içindeki mock backend kullanılabilir (gerçek model üretmez).

Çalışma zamanı ayarları (ortam değişkenleri; tüm liste [backend/README_API.md](backend/README_API.md) içinde):

| Değişken | Etki |
|---|---|
| `QUALITY=high` (varsayılan) / `fast` | `high`: fit 1000/3000 iterasyon + burun rafinesi. `fast`: 300/450, rafine yok |
| `NOSE_REFINE`, `FIT_ITERS`, `FIT_GLOBAL_ITERS` | Kalite ön ayarını tek tek geçersiz kılar |
| `VIDEO_MODE` | `replace_profiles` (varsayılan) ya da `fill_missing` |
| `MAX_FIT_VIEWS`, `JOB_TIMEOUT_S`, `WARM_LAYOUTS` | Fit'e giren görüntü sayısı, iş zaman aşımı, açılışta ısıtılan düzenler |

## Mimari

```mermaid
flowchart LR
    A["3-5 fotoğraf<br/>+ ops. alt fotoğraf<br/>+ ops. video"] --> B["Doğrulama ve otomatik açı<br/>MediaPipe Face Landmarker"]
    B --> C["Kırpma ve ön işleme<br/>PIPNet, facer"]
    C --> D["Pixel3DMM + FLAME fit<br/>(GPU)"]
    D --> E["Burun rafinesi"]
    E --> F["Doku bake<br/>nvdiffrast, çok bantlı"]
    F --> G["model.glb<br/>regions.json<br/>meta.json"]
    G --> H["React + React Three Fiber<br/>12 araç, ölçüm"]
    H --> I["Karşılaştırma<br/>yan yana, perde, ısı haritası"]
    I --> J["Dışa aktarma<br/>GLB, JSON, PNG/PDF pafta"]
```

- Backend, modelleri açılışta GPU'ya bir kez yükler ve ısınma işi çalıştırır (yaklaşık 2–5 dk); iş başına yalnızca fit ve doku maliyeti kalır.
- FLAME sabit topolojili olduğundan burun bölgeleri bir kez tanımlanır (`regions.json`); araçlar bu köşe gruplarını ağırlıklı deforme eder. Deformasyon tarayıcıda çalışır (`frontend/src/features/nose-editor/deformCore.ts`), kaydırıcıdaki değer modelde gerçekten o kadar mm/derecedir.
- MICA yalnızca şablon dosyaları için kullanılır; kimlik dalı çalışma zamanında kapalıdır (`ignore_mica=True`, `backend/warm_pipeline.py`).
- Alttan fotoğraf PnP ile kameraya oturtulur ve yalnızca dokuya katkı verir.
- Harici bir 3D üretim veya rekonstrüksiyon API'si kullanılmaz; her şey yerelde, açık modellerle çalışır.

Depo yapısı:

```text
.
├── backend/          FastAPI sunucusu, pipeline (validate, warm_pipeline, nose_refine, export, regions),
│                     kurulum betikleri (setup_wsl.sh, unpack_env.sh), environment.yml, requirements.txt
├── frontend/         React 19 + Vite + TypeScript; features/ altında upload, reconstruction,
│                     nose-editor, viewer, compare, export
├── docs/spec.md      Frontend–backend arayüz sözleşmesi (v0.3.2)
├── tools/            Mock backend (GPU'suz arayüz denemesi)
├── DOCKER.md         Docker ile kurulum
└── docker-compose.yml
```

## Modeller ve lisanslar

Yalnızca hazır, önceden eğitilmiş açık modeller kullanılır; model eğitimi yapılmamıştır. Ücretli ya da kapalı 3D üretim API'si yoktur.

**Ticari kullanıma izin vermeyen bileşenler "Ticari kullanım" sütununda `HAYIR` olarak işaretlidir.** Bu proje yarışma ve araştırma amaçlıdır; ticari ürüne dönüştürülemez.

| Bileşen | Kullanım | Lisans | Ticari kullanım | Doğrulama |
|---|---|---|---|---|
| [Pixel3DMM](https://github.com/SimonGiebenhain/pixel3dmm) (Giebenhain vd., 2025, [arXiv:2505.00615](https://arxiv.org/abs/2505.00615)) | FLAME fit (normal/UV tahmini, tracker) | CC BY-NC 4.0 | **HAYIR** | `LICENSE` dosyasından okundu. Önceden eğitilmiş ağırlıkların ayrı bir lisansı kontrol edilmedi; aynı koşullar varsayılmalıdır |
| [FLAME](https://flame.is.tue.mpg.de) (FLAME 2020 + FLAME 2023, kişi başına indirilir) | Parametrik kafa şablonu | MPI özel araştırma lisansı | **HAYIR** | Sitenin lisans koşulları. Kopyası depoda/imajda dağıtılmaz |
| [MICA](https://github.com/Zielon/MICA) | Yalnızca şablon dosyaları (`head_template.obj`, `landmark_embedding.npy`, `FLAME_masks.pkl`); kimlik dalı kapalı | MPI, ticari olmayan bilimsel araştırma | **HAYIR** | `LICENSE` dosyasından okundu |
| [nvdiffrast](https://github.com/NVlabs/nvdiffrast) 0.4.0 | Doku bake, rasterizasyon | NVIDIA Source Code License (1-Way Commercial) | **HAYIR** (yalnızca NVIDIA ticari kullanabilir; bizim için ticari olmayan) | Kurulu paketin lisans dosyasından okundu |
| [PyTorch3D](https://github.com/facebookresearch/pytorch3d) 0.7.8 | Rasterizasyon, mesh işlemleri | BSD | Evet | Kurulu paketin lisans dosyasından okundu |
| [PIPNet](https://github.com/jhb86253817/PIPNet) | Yüz landmark'ları (ön işleme) | MIT | Evet | `LICENSE` dosyasından okundu |
| [facer](https://github.com/FacePerceiver/facer) | Yüz algılama ve yüz ayrıştırma | MIT (kod) | Evet (kod) | Kod lisansı `LICENSE` dosyasından okundu. İndirilen ağırlıkların (FaRL tabanlı) lisansı ayrıca kontrol edilmedi |
| [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) 0.10.15 | Fotoğraf doğrulama, poz/açı tahmini | Apache-2.0 | Evet | Kurulu paket meta verisinden okundu |
| [PyTorch](https://pytorch.org) 2.7.1 | Çıkarım | BSD-3-Clause | Evet | Kurulu paket meta verisinden okundu |
| [FastAPI](https://fastapi.tiangolo.com) 0.128 | API sunucusu | MIT | Evet | Kurulu paket meta verisinden okundu |
| React 19, Vite, react-router | Arayüz | MIT | Evet | `node_modules` içindeki `package.json` |
| three.js, React Three Fiber, drei | 3D görüntüleme | MIT | Evet | `node_modules` içindeki `package.json` |
| TypeScript | Arayüz derleme | Apache-2.0 | Evet | `node_modules` içindeki `package.json` |

Notlar:

- **FLAME.** Yarışma raporu "FLAME 2023 Open"ı (CC BY-4.0) önerir. Pixel3DMM yığını `generic_model.pkl` (FLAME 2020) ve `flame2023.pkl` dosyalarını bekler; bunlar MPI sitesinden kişi başına, ticari olmayan lisansla indirilir. Bu yüzden FLAME'i ticari izinli saymıyoruz. Her ekip üyesi kendi hesabıyla indirir; dosyalar `.gitignore` ve Docker imajı dışındadır.
- **Doku.** Ten dokusu yalnızca kişinin kendi fotoğraflarından üretilir; FLAME'in hazır doku verisi (CC BY-NC-SA) kullanılmaz.
- **VGGT.** `backend/vggt_refine.py` bir prototiptir, sunucuya bağlı değildir ve çıktıya katkısı yoktur.
- Diğer Python bağımlılıkları (`backend/requirements.txt`) kendi lisanslarına tabidir; ticari kullanım düşünülürse ayrıca taranmalıdır. Bu taramayı yapmadık.

## Donanım ve performans

| | |
|---|---|
| GPU | NVIDIA GeForce RTX 4050 Laptop, 6 GB VRAM |
| Ortam | Windows 11 + WSL2 Ubuntu, CUDA 11.8, torch 2.7.1+cu118 |
| Tepe VRAM | yaklaşık 3,9 GB (Docker için en az 4,5 GB boş VRAM önerilir) |
| Disk | yerel kurulum için en az 40 GB, Docker için yaklaşık 30 GB |
| Bellek | WSL için `memory=11GB`, `swap=8GB` |

| Mod | Ayar | Süre (5 fotoğraf, yükleme sonrası) |
|---|---|---|
| Hızlı | `QUALITY=fast` (fit 300/450, burun rafinesi yok) | 51,4 s |
| Yüksek kalite (varsayılan) | fit 1000/3000 + burun rafinesi | yaklaşık 171 s |

Hız bonusu hedefi (1 dakika altı) `QUALITY=fast` ile karşılanır. Varsayılan yüksek kalite de rapordaki kişi başı 10 dakika sınırının çok altındadır.

## API özeti

| Yöntem | Yol | Açıklama |
|---|---|---|
| `GET` | `/health` | `ready`, `phase`, `busy`, `queued` |
| `POST` | `/reconstruct` | Çok parçalı yükleme: fotoğraflar (`front`, `left_45`, `right_45`, ops. `left_profile`, `right_profile`, `bottom`), ve/veya `video` |
| `GET` | `/jobs/{id}` | `queued`, `processing` (+ `stage`), `completed`, `failed` |
| `GET` | `/jobs/{id}/model.glb` · `regions.json` · `meta.json` | Çıktılar |
| `DELETE` | `/jobs` | Tüm iş verisini siler |

Tam sözleşme: [docs/spec.md](docs/spec.md). Çalıştırma ve komut satırı istemcisi: [backend/README_API.md](backend/README_API.md).

## Gizlilik, KVKK ve uyarı

- Yüz fotoğrafları kişisel veridir. Fotoğraflar ve videolar yalnızca bu makinede işlenir; hiçbir dış servise gönderilmez, internete yüklenmez.
- Etkinlik sonunda `curl -X DELETE http://localhost:8000/jobs` ile tüm fotoğraflar, ara veriler ve çıktılar silinir. Docker'da ayrıca `docker volume rm p3dmm_data`.
- Depoda yüz verisi yoktur: `.gitignore` fotoğraf, video, `*.glb`, `*.npz`, `*.pkl`, `test_person*/`, `flame/` ve ağırlıkları dışarıda tutar. Gönüllülerin verilerinden üretilen modeller portföyde gösterilmez.
- Gerçek hasta verisi kullanılmaz.
- **Uyarı:** Nose Studio bir görselleştirme ve simülasyon aracıdır. Tıbbi tanı, cerrahi sonuç garantisi ya da iyileşme tahmini sunmaz; üretilen model bir fotoğraf tabanlı yaklaşıktır.

## Takım ve kaynaklar


Takım: **Team Spider**

Yarışma: Marmara Bölgesi Yapay Zekâ Hackathonu, Pro Sicht ile "Fotoğraftan 3D Burun Simülasyonu" (5–6 Aralık 2026).

Kaynaklar:

- Giebenhain vd., *Pixel3DMM: Versatile Screen-Space Priors for Single-Image 3D Face Reconstruction*, 2025. [arXiv:2505.00615](https://arxiv.org/abs/2505.00615)
- Li vd., *Learning a Model of Facial Shape and Expression from 4D Scans (FLAME)*, SIGGRAPH Asia 2017. [flame.is.tue.mpg.de](https://flame.is.tue.mpg.de)
- Zielonka vd., *Towards Metrical Reconstruction of Human Faces (MICA)*, ECCV 2022.
- Jin vd., *Pixel-in-Pixel Net (PIPNet)*, IJCV 2021.
- Laine vd., *Modular Primitives for High-Performance Differentiable Rendering (nvdiffrast)*, SIGGRAPH Asia 2020.
- Ravi vd., *Accelerating 3D Deep Learning with PyTorch3D*, 2020.
