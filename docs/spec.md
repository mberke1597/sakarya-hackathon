# Frontend ↔ Backend Arayüz Sözleşmesi (v0.3.2)

Bu belge, desktop web frontend'in backend'den beklediği API'yi ve dosya formatlarını tanımlar. **Durum: v0.3.2** (v0.3.2: isteğe bağlı `bottom` alanı, yalnızca doku; v0.3.1 frontend durumunu işler; v0.3 gerçek uçtan uca testten, 63,8 sn, sonra güncellenmişti; v0.3.1 frontend durumunu işler). **Bu repodaki tek sözleşme belgesi budur (`docs/spec.md`); kökte `spec.md` yoktur.** Yedekler: `spec_v0.1.md`, `spec_v0.2.md`. Değişiklik olursa frontend tarafında `src/types/api.ts` ve `src/types/model.ts` güncellenir. Kesinleşen sürümü bu belgeye işleyin.

Frontend; reconstruction, preprocessing veya burun iyileştirme algoritması çalıştırmaz. Yalnızca aşağıdaki çıktıları tüketir.

## Değişiklik Günlüğü (v0.3.1 → v0.3.2)

- Yeni isteğe bağlı multipart alanı `bottom` (alttan, burun altı fotoğrafı): **yalnızca dokuya** katkı verir, fitting'e girmez (`fit_inputs`'ta yer almaz, 5 görüntü sınırı değişmez). Kamera, yüz noktalarından otomatik kestirilir; kestirilemezse iş yine tamamlanır, `warnings`'e not düşülür. `meta.json > inputs_used` "bottom" içerebilir, `meta.json > bottom_view` ayrıntı verir (§6).

## Değişiklik Günlüğü (v0.3 → v0.3.1)

Backend sözleşmesi değişmedi; değişenler frontend ve repo düzeni:

- **Tek spec:** kökteki eski `spec.md` (v0.2) kaldırıldı. Sözleşme yalnızca `docs/spec.md`.
- **Tek backend:** backend `backend/` içindeki FastAPI/WSL sunucusudur. Ayrı video kare servisi (port 8001, `/extract-frames`, `/video-to-reconstruct`; "Video Cropper") **kaldırıldı**. Video kare seçimi backend'de (`video_frames.py`, `VIDEO_MODE`) yapılır; frontend videoyu yalnızca `POST /reconstruct` içinde `video` alanıyla gönderir (§2).
- **Frontend bağlantısı:** tarayıcı backend'e doğrudan değil, Vite proxy'si üzerinden gider: `/api/*` → `http://localhost:8000` (önek backend'e iletilmeden silinir, CORS gerekmez). Ortam değişkeni `VITE_API_URL` (varsayılan `/api`); eski `VITE_API_BASE_URL` kullanılmaz. Proxy hedefi `API_TARGET` ile değişir. Sonuç dosyası URL'leri (`/jobs/...`) frontend'de `/api` önekiyle çözülür.
- **Mock backend:** GPU yokken `node tools/mock-backend/server.mjs` (port 8001) + `API_TARGET=http://localhost:8001 npm run dev`. Frontend içi mock servis kaldırıldı; tek mock bu sunucudur.
- **Video yükleme arayüzü:** yükleme ekranında ayrı "Video" kartı (önizleme, süre uyarısı 4 sn altı/15 sn üstü, çekim ipuçları "5–10 sn, baş soldan sağa yavaşça döner", "Bonus puan" etiketi). Video fotoğrafların yerine geçmez; 3 zorunlu fotoğraf yine gerekir.
- **Arayüz yenilendi:** koyu tema, teal vurgu; adım göstergesi (Fotoğraflar, Model, Düzenleme); fotoğraf kartlarında poz çizimi; 6 aşamalı (`p1`–`p6`) ilerleme çizgisi ve geçen süre; model ekranında araç çubuğu (Geri al, Sıfırla, Öncesi [basılı tut], GLB indir, Yeni oturum), ikonlu kamera görünümleri, araçlar **Profil** / **Genişlik** / **Gelişmiş** gruplarında. Yazı tipi yerel (Instrument Sans, `public/fonts`), harici CDN yok. İş mantığı ve sözleşme etkilenmedi.
- **Yükleme ön kontrolü:** görsel ≤ 25 MB (backend sınırıyla aynı), video ≤ 100 MB, HEIC/HEIF tarayıcıda reddedilir (açıklayıcı mesaj).
- **Sunucu durumu:** "Modeli oluştur" düğmesi `GET /health` `ready: true` olana kadar pasiftir; nedeni ekranda yazılır.

## Değişiklik Günlüğü (v0.2 → v0.3)

- **Eksenler kesinleşti:** **+X = kişinin solu**, +Y yukarı, +Z ileri (yüzün baktığı yön), birim metre (§4).
- **§5 regions.json:**
  - Yeni işlem **`displace`** (vertex başına `offsets`). `tip_lateral_shift` bunu kullanır.
  - **6 ek araç** artık her zaman dosyada (`basic: false`). Aralık, birim ve kamera §5 tablosunda.
  - Yeni üst düzey anahtarlar: `anchors`, `measurement_lines`, `vertex_order`, `midline_x`. Araçlarda yeni alanlar: `basic`, `control_anchor`.
- **§6 meta.json:** `measurements` bloğu (mm/derece) ve `n_views`, `texture_coverage` gibi bilgi alanları.
- **§3.1 `GET /health` (yeni):** frontend `ready: true` gelene kadar "Model hazırlanıyor…" gösterir. Sunucunun açılışı **~4,5 dk** sürer.
- **§3.2 `DELETE /jobs` (yeni):** etkinlik sonunda tüm kişisel veriyi siler.
- **§2 yükleme kuralları:** fotoğraf başına en fazla 25 MB (`413`), boş dosya `400`, **HEIC `415`** (tarayıcıda JPEG'e çevrilmeli), eksik zorunlu alan `422`. Tüm `detail` değerleri Türkçe düz metin.
- **§3 zaman aşımı:** 8 dakikayı geçen iş `failed` olur.
- **En fazla 5 görüntü + `VIDEO_MODE`:** fitting'e en fazla 5 görüntü girer. Video varsa varsayılan `replace_profiles` modunda ~±65° video kareleri profil fotoğraflarının yerini alır; `fill_missing` modunda yalnızca eksik profilleri doldurur (§2). `meta.json`'a `fit_inputs`, `video_mode`, `not_in_fit` eklendi.
- **P1 uyarıları:** doğru çekilmiş profil fotoğrafları için artık uyarı verilmez (MediaPipe tam profilde yüz bulamıyor, bu normal).

## Değişiklik Günlüğü (v0.1 → v0.2)

- **§0 Mimari:** gerçek backend yazıldı. FastAPI WSL içinde çalışıyor, `WarmPipeline` modelleri başlangıçta bir kez yüklüyor, MICA kaldırıldı, işler tek kuyruktan sırayla işleniyor. Aşama kimlikleri ve istek akış diyagramı eklendi.
- **§4 GLB:** ayrı göz küresi mesh'i yok. Gözler FLAME'in 5023 vertex'inin içinde. Tek mesh: `head`.
- **§5 regions.json:**
  - Örnek araçların yerine raporun (Bölüm 6) **6 zorunlu aracı** geldi.
  - Genişlik araçları için `%` yerine **`widen` (mm)** işlemi eklendi.
  - `operation` artık zorunlu. `axis` ve opsiyonel `secondary_camera_preset` alanları eklendi.
  - `tip_lateral_shift` opsiyonel ek araçlara taşındı ("Eğrilik düzeltme").
- **§6 meta.json:** `stage_seconds` anahtarları aşama kimlikleriyle eşlendi.
- **§8:** açık sorular tablosu **kararlar** tablosuna dönüştürüldü.
- **§10 (yeni):** frontend için yapılacaklar listesi.

## 0. Mimari Bağlamı

**Backend:**
- **Sunucu:** FastAPI, **WSL (Ubuntu) içinde**, `localhost:8000`. WSL bu portu Windows'a yönlendirir, Windows'taki tarayıcı doğrudan erişir.
- **Modeller:** Sunucu başlarken `WarmPipeline` tüm modelleri **bir kez** GPU'ya yükler ve bellekte tutar: PIPNet (+ FaceBoxes), facer (yüz tespiti + segmentasyon), Pixel3DMM normal ve UV ağları, FLAME 2023. **MICA kullanılmıyor.**
- **Kuyruk:** Tek GPU olduğu için **tek worker'lı iş kuyruğu** var. Aynı anda tek iş işlenir; Kişi 1–3 sırayla işlenir. Kuyrukta bekleyen iş `queued` durumundadır.
- **Açılış süresi:** model yükleme + ısınma işleri (warm-up) **~4,5 dakika** sürer. **Sunucu jüri testinden önce başlatılmalıdır.** Hazır olduğunu `GET /health` → `ready: true` gösterir (§3.1). Hazır olmadan gelen iş kabul edilir ama `queued` bekler.
- **Görüntü sayısı:** fitting'e **en fazla 5 görüntü** girer (7 görüntü 76 sn, 5 görüntü 46 sn sürüyor). Derlenmiş GPU kodu görüntü sayısına bağlı olduğu için sunucu başlangıçta yalnızca **5 görüntülük** düzen için ısınır (`WARM_LAYOUTS`, varsayılan `5`). Hangi görüntülerin fitting'e gireceğini **`VIDEO_MODE`** belirler (§2). Toplam 5'ten az görüntüyle (ör. yalnızca 3 fotoğraf, video yok) gelen iş ilk seferde ~40 sn daha yavaş olabilir.

| Aşama (`stage`) | İçerik | Frontend'e etkisi |
|---|---|---|
| `p1_validate` | Görüntü alma ve kontrol (OpenCV + MediaPipe): EXIF düzeltme, yüz var mı, baş açısı, bulanıklık, görünüm etiketleme | Engelleyen hata: `failed` + `error`. Diğerleri: `warnings` |
| `p2_preprocess` | Kırpma + PIPNet landmark'ları, facer segmentasyonu, Pixel3DMM normal ve UV tahmini | Yok |
| `p3_fit` | Pixel3DMM çoklu görüntü FLAME 2023 fitting (iters 300 / global 1000), sabit **5023 vertex**, nötr baş | Vertex sayısı ve topoloji sabit |
| `p4_nose` | Burun iyileştirme (`FLAME_masks.pkl` burun bölgesi; landmark, profil silüeti ve normal kaybı) | Yok |
| `p5_texture` | Fotoğrafların FLAME UV haritasına izdüşümü ve harmanlanması | GLB'de gömülü texture |
| `p6_export` | trimesh ile export: dik, +Z'ye bakan, metre; `model.glb`, `regions.json`, `meta.json`, ölçümler | Frontend'in tükettiği dosyalar |

**İstek akışı:**

```
TARAYICI (localhost:5173)                      BACKEND (FastAPI / WSL, localhost:8000)
                                               başlangıç: WarmPipeline() → tüm modeller 1 kez yüklenir
1. POST /reconstruct (multipart) ───────────▶  fotoğrafları kaydet → job oluştur → kuyruğa ekle
                                  ◀──────────  {"job_id": "...", "status": "queued"}
2. GET /jobs/{id}  (~1,5 sn'de bir) ────────▶  tek worker: p1 → p2 → p3 → p4 → p5 → p6
                                  ◀──────────  {"status": "processing", "stage": "p3_fit"}
                                  ◀──────────  {"status": "completed", "files": {...}}
3. GET /jobs/{id}/model.glb | regions.json | meta.json  (doğrudan dosya)
4. Tüm düzenleme (slider, öncesi/sonrası, görünümler, export) TARAYICIDA yapılır.
   Backend bir daha çağrılmaz.
```

Frontend burun araçlarını `regions.json` içindeki falloff ağırlıklarıyla **taşıma / genişletme / döndürme / kaydırma (displace)** işlemi olarak vertex pozisyonlarına uygular ve normalleri yeniden hesaplar.

**Hız bonusu:** Jüri süreyi, fotoğrafların yüklendiği andan düzenlenebilir modelin ekranda göründüğü ana kadar ölçer (ekran kaydından). Frontend yükleme anından model görünene kadar geçen süreyi ekranda göstermelidir (F18). `meta.json > processing_seconds` yalnızca backend süresidir.

---

## 1. Genel Kurallar

| Konu | Beklenti |
|---|---|
| Base URL | Frontend `VITE_API_URL` kullanır (varsayılan `/api`, Vite proxy'si → `http://localhost:8000`). Doğrudan adres verilirse örn. `http://localhost:8000` |
| CORS | Frontend origin'i (`http://localhost:5173`, ayrıca yerel ağ IP'leri) için `GET`, `POST`, `DELETE`, `OPTIONS` ve tüm header'lara izin verilir |
| Kimlik doğrulama | Yok (yerel/ağ demo) |
| Hata yanıtı | HTTP 4xx/5xx + JSON `{ "detail": "insan okunur mesaj" }`. `detail` **her zaman Türkçe düz metindir** (eksik alan `422` dahil), doğrudan kullanıcıya gösterilebilir |
| Metin içerikleri | `warnings` ve `error` düz metindir; frontend HTML olarak render etmez |
| Gizlilik | Fotoğraf, video ve modeller kişisel veridir. Hepsi yalnızca yerel diskte (WSL) tutulur; herkese açık storage'a veya üçüncü taraf servise gönderilmez, etkinlik sonunda silinir |

---

## 2. `POST /reconstruct`

- Content-Type: `multipart/form-data` (boundary'yi tarayıcı ekler)

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `front` | image | Fotoğraf modlarında evet | Ön görünüm |
| `right_45` | image | Fotoğraf modlarında evet | Sağ çapraz (+45°) |
| `left_45` | image | Fotoğraf modlarında evet | Sol çapraz (−45°) |
| `right_profile` | image | Hayır | Sağ profil (+90°) |
| `left_profile` | image | Hayır | Sol profil (−90°) |
| `bottom` | image | Hayır | Alttan (burun altı): telefon çenenin altında, yukarı doğru çekim (~30–45°). **Yalnızca doku**; `fit_inputs`'a girmez |
| `video` | video | Video modlarında evet | Baş çevirme videosu (6–10 sn: önce ön, yavaşça bir yana profile kadar, sonra diğer yana). Fotoğraflarla birlikte kullanımı `VIDEO_MODE`'a bağlıdır (aşağıda) |

**Girdi modları (gönderilen alanlardan otomatik anlaşılır, `meta.json > input_mode`):**

| Mod | Gönderilen alanlar | Zorunlu |
|---|---|---|
| `photos` (Sadece fotoğraf) | fotoğraflar | `front`, `left_45`, `right_45` (profiller isteğe bağlı) |
| `video` (Sadece video) | yalnızca `video` | `video` (fotoğraf yok) |
| `photos+video` (Fotoğraf + video) | fotoğraflar + `video` | `front`, `left_45`, `right_45`, `video` |

**Sadece video modu:** sunucu videodan kendisi görüntü seçer: `front` (yaw ≈ 0°), `left_45` (≈ −45°), `right_45` (≈ +45°) ve her yanda en geniş açılı en çok 1 ek kare (hedef ±65–90°, en az ±50°; yoksa diğerlerinden ≥10° uzak en yararlı açı), yani fitting'e en çok 5 görüntü girer. Keskin, gözleri açık, başı az eğik kareler tercih edilir. Seçilen ön ve çapraz karelere fotoğraflardakiyle aynı yüz/kalite kontrolü uygulanır (uyarılarda "video karesi" denir). `VIDEO_MODE` bu modda kullanılmaz.
Videodan ön ya da ±45° görüntüler çıkarılamazsa iş `failed` olur ve `error`: "Videoda başın yeterince dönmediği için ön ve çapraz görüntüler çıkarılamadı. Lütfen başınızı yavaşça önce bir yana, sonra diğer yana, profile kadar çevirerek videoyu tekrar çekin." Videoda yüz yoksa: "Videoda yüz bulunamadı. …".

**Video ve fitting'e giren görüntüler (`VIDEO_MODE`, sunucu ayarı):** fitting'e **her zaman en fazla 5 görüntü** girer.

| `VIDEO_MODE` | Video varsa fitting'e girenler |
|---|---|
| `replace_profiles` (**varsayılan**) | `left_45`, `front`, `right_45` + her yan için ~±65° dönük bir video karesi. Bir yan için uygun kare (en az 50° dönük) yoksa o yanın profil fotoğrafı kullanılır (yüklendiyse). Fitting'e girmeyen profil fotoğrafları şimdilik kullanılmaz (`meta.json > not_in_fit`) |
| `fill_missing` | Fotoğraflar aynen kullanılır; video kareleri **yalnızca eksik profil** yerlerini doldurur. 5 fotoğraf varsa video kullanılmaz |

- **Video yoksa:** davranış aynı, tüm fotoğraflar (en fazla 5) kullanılır.
- **Videoda uygun kare yoksa** ya da video açılamazsa: yalnızca fotoğraflar kullanılır, `warnings`'e not düşülür.
- Hangi görüntülerin kullanıldığı `meta.json > fit_inputs`, `inputs_used`, `video_mode` alanlarında yazar (§6).

**Doğrulama:**
- **Frontend (yalnızca ön kontrol):** görseller JPG/PNG/WebP ≤ 15 MB, video MP4/MOV/WebM ≤ 100 MB. **HEIC (iPhone) tarayıcıda JPEG'e çevrilmelidir** (bkz. §10).
- **Backend, yükleme anında (iş oluşmadan):**
  - Fotoğraf modlarında zorunlu alan eksik → `422` (yalnızca `video` gönderildiyse eksik fotoğraf sayılmaz; hiç dosya yoksa `422` "Dosya gönderilmedi.").
  - Boş dosya → `400`.
  - Fotoğraf > **25 MB** → `413`. Video > **100 MB** → `413`.
  - **HEIC/HEIF** (uzantı, içerik tipi ya da dosya içeriğinden anlaşılır) → `415` "… HEIC formatında. Lütfen JPG veya PNG olarak gönderin." Sunucu HEIC açamaz.
  - Açılamayan ya da desteklenmeyen dosya (GIF, bozuk dosya vb.) → `415`.
- **Backend, P1'de (iş oluştuktan sonra):** yüz, baş açısı, bulanıklık, ışık kontrolü. Görünüm etiketleri baş açısından da kontrol edilir; yükleme alanı yanlışsa (ör. sağ/sol karışmış) uyarı verilir. Doğru çekilmiş profil fotoğraflarında yüz otomatik bulunamayabilir; bu normaldir ve **uyarı üretmez**.

**Yanıt `200`:**

```json
{ "job_id": "example-job-id", "status": "queued" }
```

**Hata:** `400` boş dosya, `413` dosya çok büyük, `415` HEIC / desteklenmeyen / açılamayan dosya, `422` eksik zorunlu alan. Hepsinde `detail` Türkçe düz metindir, kullanıcıya gösterilebilir:

```json
{ "detail": "Sağ çapraz fotoğrafı HEIC formatında. Lütfen JPG veya PNG olarak gönderin." }
```

---

## 3. `GET /jobs/{id}`

**Status değerleri:** `queued`, `processing`, `completed`, `failed`

- **Sorgulama:** Frontend yaklaşık 1,5 sn aralıkla sorgular, `completed` veya `failed` gelince durur.
- **`stage`:** `processing` iken backend **her zaman** `stage` alanını verir: `p1_validate`, `p2_preprocess`, `p3_fit`, `p4_nose`, `p5_texture`, `p6_export`. Frontend aşama adını gösterir.
- **Progress:** yüzde verilmez.

**Hatalar ve uyarılar:**
- **Engelleyen P1 hataları** (yüz bulunamadı, yüz çok küçük): `failed` + açıklayıcı `error`.
- **Engellemeyen P1 bulguları** (bulanıklık, karanlık, baş açısı, düşük çözünürlük, görünüm etiketi uyuşmazlığı, sağ/sol karışması): `warnings` içinde gelir, işlem devam eder.
- **Zaman aşımı:** işlenmeye başlayan iş **8 dakikayı** geçerse (yarışma sınırı 10 dk) `failed` olur: `"İşlem 8 dakika içinde tamamlanamadı ve durduruldu. Lütfen fotoğrafları kontrol edip tekrar deneyin."` Süre, işin kuyruktan alınmasından itibaren sayılır.
- **Diğer hatalar:** GPU belleği yetmezse veya beklenmeyen bir hata olursa `failed` + Türkçe `error`.

**Devam ederken:**

```json
{ "job_id": "example-job-id", "status": "processing", "stage": "p3_fit", "warnings": [] }
```

**Tamamlandı:**

```json
{
  "job_id": "example-job-id",
  "status": "completed",
  "files": {
    "model": "/jobs/example-job-id/model.glb",
    "regions": "/jobs/example-job-id/regions.json",
    "meta": "/jobs/example-job-id/meta.json"
  },
  "warnings": ["Sol profil fotoğrafı düşük çözünürlüklü."]
}
```

**Başarısız:**

```json
{ "job_id": "example-job-id", "status": "failed", "error": "Yüz algılanamadı: right_45", "warnings": [] }
```

- **Dosya URL'leri:** `files.*` değerleri **göreli** (`/...`) olarak verilir ve base URL'e eklenir.
- **İndirme:** Dosyalar bu URL'lerden doğrudan `GET` ile indirilir (CORS dahil).
- **Bilinmeyen job:** bilinmeyen veya silinmiş job için `404` döner.
- **Dosya henüz hazır değil:** `completed` olmadan dosya istenirse `404`.

---

## 3.1 `GET /health`

Sunucunun hazır olup olmadığını gösterir. Sunucu açılışı **~4,5 dakika** sürer (model yükleme + ısınma).

```json
{
  "ready": true,
  "phase": "ready",
  "error": null,
  "load_seconds": 41.3,
  "warmup_seconds": 228.0,
  "version": "0.3",
  "queued": 0,
  "jobs": 2,
  "busy": false,
  "current_job_seconds": null,
  "warm_layouts": [5, 7],
  "job_timeout_seconds": 480.0,
  "max_image_mb": 25.0,
  "max_video_mb": 100.0
}
```

| Alan | Açıklama |
|---|---|
| `ready` | `true` olunca işler hemen işlenir. **Frontend `ready: true` gelene kadar "Model hazırlanıyor…" gösterir** (ör. 5 sn'de bir sorgular). Yükleme yine de yapılabilir, iş `queued` bekler |
| `phase` | `starting`, `loading_models`, `warmup_5_views`, `warmup_7_views`, `ready`, `error` |
| `error` | `phase = "error"` ise teknik hata metni (kullanıcıya gösterilmez; "Sunucu başlatılamadı" yeterli) |
| `load_seconds`, `warmup_seconds` | Açılış süreleri (bilgi) |
| `queued`, `jobs` | Kuyrukta bekleyen iş sayısı, bellekteki toplam iş sayısı |
| `busy`, `current_job_seconds` | Şu an işlenen iş var mı, kaç saniyedir çalışıyor |
| `warm_layouts`, `job_timeout_seconds`, `max_image_mb`, `max_video_mb` | Sunucu ayarları (bilgi) |

---

## 3.2 `DELETE /jobs`

**Gizlilik:** tüm işleri siler: yüklenen fotoğraflar, video, ara veriler ve modeller. Etkinlik sonunda çağrılır.

- **Yanıt `200`:** `{ "deleted": true, "count": 5 }`
- **`409`:** işlenen veya kuyrukta bekleyen iş varsa silinmez ("Devam eden bir iş var. İş bitince tekrar deneyin.").
- Silinen işler için `GET /jobs/{id}` artık `404` döner.
- Frontend'de bir "Tüm verileri sil" düğmesi (yönetici/ayarlar ekranı) yeterlidir; zorunlu değildir, `curl -X DELETE http://localhost:8000/jobs` da olur.

---

## 4. `model.glb`

| Gereksinim | Detay |
|---|---|
| Format | glTF 2.0 binary (GLB), `p6_export` aşamasında trimesh ile üretilir |
| Mesh'ler | **Tek mesh: `head`.** Ayrı göz küresi mesh'i **yoktur**: FLAME'in 5023 vertex'i göz kürelerini zaten içerir. Burun bölgeleri göz vertex'i içermez, araçlar gözleri etkilemez |
| Texture | Gömülü (embedded) `baseColorTexture` (FLAME UV haritası, kişinin fotoğraflarından) |
| Attribute'lar | `POSITION`, `NORMAL`, `TEXCOORD_0`, indeksli üçgenler |
| Sıkıştırma | Draco/meshopt **kullanılmaz** |
| Vertex sırası | `regions.json` indeksleri, `GLTFLoader` ile yüklenen `head` mesh'inin `POSITION` sırasına **birebir** karşılık gelir. FLAME 5023 vertex'tir, ama UV dikişlerinde export vertex'leri çoğaltır. Bu yüzden backend GLB'yi export ettikten sonra **geri okur** ve indeksleri **export edilmiş GLB sırasına** göre üretir. Dikişteki çoğaltılmış vertex'ler de `vertices` listesindedir ve aynı ağırlığı alır, burunda çatlak oluşmaz |
| Koordinat sistemi | Dik duran baş, sağ-elli: **+X = kişinin solu** (kişinin sağı −X), **+Y yukarı**, **+Z ileri** (yüzün baktığı yön). Kameradan yüze bakan izleyici için +X ekranın sağına düşer. Aynı bilgi `regions.json > axes` içinde de var |
| Ölçek | Metrik, birim **metre**. `meta.json > scale_to_mm = 1000` |
| Boyut | Hedef < 30 MB |

---

## 5. `regions.json`

Burun düzenleme araçlarının tanımı. Frontend vertex indeksi, eksen veya koordinat **varsaymaz**; her şey bu dosyadan okunur.

Gerçek çıktıdan kısaltılmış örnek (`test_person1_api/regions.json`; listeler kısaltıldı):

```json
{
  "schema_version": "0.2",
  "units": "m",
  "axes": { "up": "+Y", "forward": "+Z", "right": "-X", "left": "+X",
            "note": "right/left = the subject's own right/left" },
  "vertex_order": "glb",
  "midline_x": -7.5e-05,
  "anchors": {
    "nasion":    { "vertex": 3576, "position": [0.000407, 0.02988, 0.049358] },
    "pronasale": { "vertex": 3589, "position": [-9.1e-05, -0.010863, 0.073983] },
    "alare_L":   { "vertex": 1609, "position": [0.018403, -0.013311, 0.053117] }
  },
  "measurement_lines": [
    { "id": "nose_length", "label": "Burun uzunluğu", "from": "nasion", "to": "pronasale", "view": "right_profile" },
    { "id": "nasolabial_angle", "label": "Nazolabial açı", "angle": ["columella", "subnasale", "labrale_superius"], "view": "right_profile" }
  ],
  "tools": [
    {
      "id": "tip_projection",
      "label": "Burun ucu çıkıklığı",
      "operation": "translate",
      "unit": "mm",
      "range": [-4, 4],
      "default": 0,
      "basic": true,
      "camera_preset": "right_profile",
      "secondary_camera_preset": "bottom",
      "direction": [0.0, 0.0, 1.0],
      "anchor": [-7.5e-05, -0.010863, 0.073983],
      "control_anchor": "pronasale",
      "vertices": [481, 482, 483],
      "weights": [0.1285, 0.1829, 0.2]
    },
    {
      "id": "tip_lateral_shift",
      "label": "Eğrilik düzeltme",
      "operation": "displace",
      "unit": "percent",
      "range": [0, 100],
      "default": 0,
      "basic": false,
      "camera_preset": "front",
      "anchor": [-7.5e-05, -0.010863, 0.073983],
      "control_anchor": "pronasale",
      "vertices": [464, 465, 466],
      "weights": [1.0, 1.0, 1.0],
      "offsets": [[0.0003343, 0.0, 0.0], [0.0002971, 0.0, 0.0], [0.0003419, 0.0, 0.0]],
      "max_deviation_mm": 0.493
    }
  ]
}
```

| Alan | Tip | Açıklama |
|---|---|---|
| `schema_version` | string | Dosya şema sürümü. Backend dosyaları şu an `"0.2"` yazar; v0.3 alanları geriye uyumlu eklemelerdir, frontend sürüm kontrolüne güvenmemelidir |
| `units` | `"m"` | Koordinat birimi (GLB ile aynı) |
| `axes` | object | `{"up": "+Y", "forward": "+Z", "right": "-X", "left": "+X"}`. Sağ/sol = **kişinin kendi** sağı/solu |
| `vertex_order` | `"glb"` | İndeksler export edilmiş GLB sırasındadır |
| `midline_x` | number (m) | Burnun orta çizgisinin X değeri (fit tam x = 0'da değildir) |
| `anchors` | object | Anatomik nokta adı → `{ "vertex": int (GLB indeksi), "position": [x,y,z] (m, düzenlenmemiş model) }`. Adlar: `glabella`, `nasion`, `rhinion`, `supratip`, `pronasale`, `columella`, `subnasale`, `labrale_superius`, `pogonion`, ve çiftler `alare_L/R`, `alar_crease_L/R`, `subalare_L/R`, `nostril_L/R`, `tip_defining_L/R`, `dorsum_side_L/R` (`_L` = kişinin solu, +X) |
| `measurement_lines` | array | Ölçüm çizgileri (F15). Mesafe: `{id, label, from, to, view}`; açı: `{id, label, angle: [a, tepe, c], view}`. `from`/`to`/`angle` değerleri `anchors` adlarıdır. Frontend noktaların **güncel** konumunu `anchors[ad].vertex` ile düzenlenmiş mesh'ten okur, böylece çizgi ve değer slider ile birlikte değişir |
| `tools[].id` | string | Kararlı araç kimliği (export JSON'da kullanılır) |
| `tools[].label` | string | Arayüzde görünen ad |
| `tools[].operation` | `"translate"` \| `"rotate"` \| `"widen"` \| `"displace"` | **Zorunlu.** Araç işlemi. (`"scale"` yalnızca opsiyonel/eski; backend üretmez) |
| `tools[].unit` | `"mm"` \| `"deg"` \| `"percent"` | Slider birimi. Zorunlu araçlar yalnızca `mm` veya `deg` kullanır; `percent` yalnızca `displace` (`tip_lateral_shift`) |
| `tools[].basic` | bool | `true` = 6 zorunlu araç, `false` = ek araç (ör. "Gelişmiş" bölümünde gösterilir) |
| `tools[].control_anchor` | string | Ağırlığı tam 1 olan kontrol noktası (`anchors` adı). Slider değeri bu noktada **tam olarak** o kadar mm/derece değişiklik yapar |
| `tools[].offsets` | `[x,y,z][]` (m) | Yalnızca **displace**: `vertices` ile aynı uzunlukta, vertex başına **%100'deki** yer değiştirme (metre) |
| `tools[].max_deviation_mm` | number | Yalnızca `tip_lateral_shift`: burundaki en büyük asimetri (mm, bilgi amaçlı; ör. "Eğrilik: 0,5 mm") |
| `tools[].range` | `[min, max]` | Slider sınırları (birim cinsinden) |
| `tools[].default` | number | Başlangıç değeri (0) |
| `tools[].direction` | `[x,y,z]` | **translate** için birim yön vektörü (model uzayında) |
| `tools[].axis` | `[x,y,z]` | **widen** için birim yanal eksen (genelde sağ-sol ekseni) |
| `tools[].anchor` | `[x,y,z]` | **rotate**: pivot. **widen**: orta çizgi noktası. **translate / displace**: referans nokta (model uzayında) |
| `tools[].rotation_axis` | `[x,y,z]` | **rotate** için eksen (sağ-el kuralı) |
| `tools[].camera_preset` | string | Araç seçilince açılacak görünüm: `front`, `right_45`, `left_45`, `right_profile`, `left_profile`, `bottom` |
| `tools[].secondary_camera_preset` | string | Opsiyonel ikinci referans görünüm (raporda iki görünüm verilen araçlar için) |
| `tools[].vertices` | int[] | Etkilenen vertex indeksleri (GLB sırası, dikiş kopyaları dahil) |
| `tools[].weights` | float[] | Falloff ağırlıkları, 0–1, `vertices` ile aynı uzunlukta |

**Deformation tanımı (frontend uygulaması):**

- **Translate:** `p' = p + direction × (value / scale_to_mm) × weight`. `value` mm cinsindendir; `scale_to_mm` (metre modelde 1000) ile model birimine çevrilir.
- **Rotate:** `p' = anchor + R(rotation_axis, value × weight) · (p − anchor)`. `value` derece cinsindendir.
- **Widen (mm):** `p' = p + sign((p − anchor)·axis) × axis × (value / 2 / scale_to_mm) × weight`. Her taraf `value/2` kadar dışa ya da içe kayar, böylece **toplam genişlik tam olarak `value` mm** değişir. Sağ ve sol taraf **eşit** etkilenir (rapor 6.3: simetrik araçlar).
- **Displace (`percent`, yalnızca `tip_lateral_shift`):** `p'ᵢ = pᵢ + offsetsᵢ × (value / 100)`. `offsetsᵢ` metre cinsindendir ve `vertices[i]`'ye aittir; `weights` bu formülde **kullanılmaz** (zaten offset'lere işlenmiştir, hepsi 1'dir). `value` 0–100: 0 = orijinal, 100 = burun orta çizgiye göre tam simetrik. Bu araç bilerek **simetrik değildir** (rapor 6.3 istisnası).
- **Scale (opsiyonel/eski, `percent`):** `p' = anchor + (p − anchor) ⊙ (1 + (value/100) × weight × axis_mask)`, `axis_mask` = `scale_axes`. Zorunlu araçlarda kullanılmaz.

**Genel kurallar:**
- Her araç yalnızca `regions.json` içindeki vertex'lere dokunur.
- Normaller frontend'de yeniden hesaplanır.
- Değerler **orijinal modele göre offset**'tir (absolute değil): 0 = orijinal.
- Rapor 6.3 gereği slider'daki değer, modelde **gerçekten** o kadar mm veya derece değişiklik yapmalıdır. Ölçek tutarlılığı backend'in ürettiği metre koordinatlarına ve yukarıdaki formüllere dayanır. Değer `control_anchor` noktasında tam olarak sağlanır.
- Birden fazla araç değiştiğinde her araç **orijinal** pozisyonlardan hesaplanan farkını ekler (ya da sabit bir sırayla uygulanır); sıra §7'deki `changes` sırasıdır.
- Python referans uygulaması: `model/regions.py > apply_tool()`.

### Altı zorunlu araç (rapor Bölüm 6)

| # | id | label | operation | Birim | Aralık | camera_preset | secondary | Not |
|---|---|---|---|---|---|---|---|---|
| 1 | `dorsum_hump` | Burun sırtı kemeri | translate | mm | [−4, 2] | `right_profile` | — | Yandan görünen kemer azalır ya da artar |
| 2 | `tip_projection` | Burun ucu çıkıklığı | translate | mm | [−4, 4] | `right_profile` | `bottom` | Burun ucu öne çıkar ya da geri gider |
| 3 | `tip_rotation` | Burun ucu kalkıklığı | rotate | deg | [−15, 15] | `right_profile` | — | Pivot (`anchor`) = **subnasale**; burun–dudak açısı değişir |
| 4 | `tip_width` | Burun ucu genişliği | widen | mm | [−3, 1] | `front` | `bottom` | Burun ucu incelir ya da genişler |
| 5 | `alar_base_width` | Kanat tabanı genişliği | widen | mm | [−4, 2] | `bottom` | `front` | Kanatların yüze birleştiği genişlik |
| 6 | `dorsum_width` | Burun sırtı genişliği | widen | mm | [−2, 2] | `front` | — | Önden bakışta sırt çizgisinin genişliği |

Her araç `p4_nose` aşamasındaki `FLAME_masks.pkl` burun bölgesinin bir alt kümesidir. Vertex'ler ve ağırlıklar `p6_export` aşamasında üretilir.

Bu altı araçta `basic: true`.

### Altı ek araç (F14, `basic: false`)

Raporun "Ek" araçları. **Backend bunları artık her zaman `regions.json`'a yazar**; şema aynıdır. Gösterim (ör. "Gelişmiş" bölümü) frontend'e kalmış.

| # | id | label | operation | Birim | Aralık | camera_preset | secondary | Kontrol noktası | Not |
|---|---|---|---|---|---|---|---|---|---|
| 7 | `radix_height` | Burun kökü | translate | mm | [−3, 3] | `right_profile` | — | `nasion` | `direction` +Z: + = kök öne çıkar |
| 8 | `nose_length` | Burun uzunluğu | translate | mm | [−5, 5] | `right_profile` | — | `pronasale` | `direction` sırt ekseni boyunca aşağı-ileri: + = burun uzar |
| 9 | `columella_show` | Delikler arası köprü | translate | mm | [−3, 3] | `right_profile` | `bottom` | `columella` | `direction` −Y: + = kolumella aşağı iner, daha çok görünür |
| 10 | `alar_flare` | Kanat açıklığı | widen | mm | [−2, 2] | `bottom` | `front` | `alare_L` | Kanatların en geniş noktası; simetrik |
| 11 | `tip_lateral_shift` | Eğrilik düzeltme | **displace** | percent | [0, 100] | `front` | — | `pronasale` | Burnu orta çizgiye göre simetrikleştirir. **Simetrik olmayan tek araç** (rapor 6.3 istisnası) |
| 12 | `supratip_break` | Uç üstü çukurluğu | translate | mm | [−2, 2] | `right_profile` | `right_45` | `supratip` | `direction` sırt normalinin tersi: + = çukur derinleşir |

Yönler (`direction`, `axis`, `rotation_axis`) her zaman dosyadan okunur; tablodaki açıklamalar yalnızca işaretin anlamını belirtir.

---

## 6. `meta.json`

Gerçek çıktı (`test_person1_api/meta.json`):

```json
{
  "schema_version": "0.2",
  "scale_to_mm": 1000,
  "n_vertices_glb": 5118,
  "n_vertices_flame": 5023,
  "texture_coverage": 0.668,
  "n_views": 5,
  "measurements": {
    "nose_length_mm": 47.61,
    "tip_projection_mm": 29.02,
    "goode_ratio": 0.61,
    "tip_projection_z_mm": 28.99,
    "alar_base_width_mm": 38.18,
    "alar_width_mm": 37.46,
    "tip_width_mm": 8.2,
    "dorsum_width_mm": 13.33,
    "nasofrontal_angle_deg": 142.3,
    "nasolabial_angle_deg": 117.4,
    "radix_z_mm": 49.36,
    "dorsal_hump_mm": 0.32
  },
  "inputs_used": ["left_profile", "left_45", "front", "right_45", "right_profile"],
  "fit_inputs": ["left_profile", "left_45", "front", "right_45", "right_profile"],
  "video_mode": "replace_profiles",
  "warnings": [],
  "stage_seconds": {
    "p1_validate": 0.51,
    "p2_preprocess": 5.01,
    "p3_fit": 57.25,
    "p4_nose": 0.0,
    "p5_texture": 0.19,
    "p6_export": 0.53
  },
  "processing_seconds": 63.5
}
```

- **Kullanılan alanlar:** Frontend `scale_to_mm` (model birimi → mm çarpanı; yoksa 1000 varsayılır), `warnings`, `stage_seconds` ve `measurements` alanlarını kullanır (süre göstergesi, ölçüm paneli ve tek sayfalık rapor için).
- **`measurements`:** **düzenlenmemiş** modelin ölçümleri ("önce" değerleri). Mesafeler mm, açılar derece:

| Anahtar | Anlamı | Karşılık gelen `measurement_lines` |
|---|---|---|
| `nose_length_mm` | Nasion → pronasale | `nose_length` |
| `tip_projection_mm` | Goode uç çıkıklığı: alar oluk ortası → pronasale (sagital düzlemde) | `tip_projection` |
| `goode_ratio` | `tip_projection_mm / nose_length_mm` (ideal ~0,55–0,60) | — |
| `tip_projection_z_mm` | Aynı, yalnızca Z (ileri) bileşeni | — |
| `alar_base_width_mm` | `alar_crease_R` ↔ `alar_crease_L` | `alar_base_width` |
| `alar_width_mm` | `alare_R` ↔ `alare_L` (kanatların en geniş yeri) | `alar_width` |
| `tip_width_mm` | `tip_defining_R` ↔ `tip_defining_L` | `tip_width` |
| `dorsum_width_mm` | `dorsum_side_R` ↔ `dorsum_side_L` | `dorsum_width` |
| `nasofrontal_angle_deg` | Glabella–nasion–rhinion açısı (sagital) | `nasofrontal_angle` |
| `nasolabial_angle_deg` | Kolumella–subnasale–üst dudak açısı (sagital) | `nasolabial_angle` |
| `radix_z_mm` | Nasion'un Z konumu (burun kökü yüksekliği, bilgi) | — |
| `dorsal_hump_mm` | Rhinion'un nasion–pronasale çizgisinin üstündeki yüksekliği (+ = kemer) | — |

  "Sonra" değerleri için frontend aynı ölçümü düzenlenmiş mesh'te `anchors[ad].vertex` noktalarıyla yeniden hesaplar (açılar Y-Z düzleminde). Python referansı: `model/regions.py > measurements()`.
- **Girdiler:**
  - `input_mode`: `"photos"` | `"video"` | `"photos+video"`.
  - `inputs_used`: fitting'de kullanılan **yüklemeler** (alan adları; video kullanıldıysa `"video"`). Ör. `["left_45", "front", "right_45", "video"]`.
  - `fit_inputs`: fitting'e giren görüntüler, soldan sağa sırayla. Video kareleri `video_<yaw>` (ör. `"video_-67"`, `"video_+63"`); sadece video modunda `video_left_45`, `video_front`, `video_right_45` ve `video_<yaw>` ekleri (`inputs_used` = `["video"]`).
  - `bottom` varsa ve kullanılabildiyse `inputs_used` içinde `"bottom"` yer alır (ama `fit_inputs`'ta yer almaz).
  - `bottom_view` (yalnızca `bottom` gönderildi ve yüz bulundu ise): `{"used": bool, "reason": str, "inliers": int, "reproj_px": float, "focal_scale": float, "elevation_deg": float, "seconds": float}`. `used=false` ise `reason` nedeni verir (ör. "camera not below") ve `warnings`'e "Alttan fotoğraf hizalanamadı; modelde kullanılmadı." eklenir.
  - `video_mode`: `replace_profiles` veya `fill_missing`.
  - `not_in_fit` (opsiyonel): yüklenip fitting'e girmeyen fotoğraflar (ör. video kareleri profillerin yerini aldıysa).
- **Bilgi alanları:** `n_vertices_glb`, `n_vertices_flame`, `texture_coverage` (UV haritasının fotoğraflarla kaplanan oranı), `n_views` (fitting'e giren görüntü sayısı).
- **`processing_seconds`:** yalnızca **backend tarafı** süredir: işin kuyruktan alınmasından dosyaların yazılmasına kadar. Yükleme, kuyrukta bekleme ve frontend'de model yükleme bu süreye dahil değildir. Jürinin ölçtüğü uçtan uca süre için frontend kendi zamanlayıcısını kullanır (F18).
- **Diğer alanlar** gösterim amaçlıdır; olmamaları sorun çıkarmaz.

---

## 7. Frontend Export Formatı (bilgi)

Kullanıcı düzenlemelerini şu JSON olarak indirir:

```json
{
  "schema_version": "0.2",
  "model_id": "example-job-id",
  "changes": [
    { "tool": "tip_projection", "value": 1.5, "unit": "mm" },
    { "tool": "tip_rotation", "value": -5, "unit": "deg" }
  ]
}
```

`tool` değerleri `regions.json` içindeki `tools[].id` ile aynıdır. Backend şu an bu JSON'u tüketmiyor; alan adları bu haliyle kesindir.

---

## 8. Backend Kararları

| # | Soru | Karar |
|---|---|---|
| 1 | Multipart alan adları | v0.1 ile **aynı**: `front`, `right_45`, `left_45`, `right_profile`, `left_profile`, `video` |
| 2 | Sonuç URL'leri göreli mi mutlak mı? | **Göreli** (`/jobs/{id}/...`), base URL'e eklenir |
| 3 | Dosyalar doğrudan mı sunuluyor? | **Doğrudan `GET`** |
| 4 | Eksen yönleri | **+Y yukarı, +Z ileri** (yüzün baktığı yön), **+X = kişinin solu** (bkz. #18) |
| 5 | GLB vertex sırası `regions.json` ile eşleşiyor mu? | **Evet, birebir.** Export edilmiş GLB sırası, dikiş kopyaları dahil |
| 6 | Mesafeler ve ölçek | **Metre**, `meta.json > scale_to_mm = 1000` |
| 7 | Değerler offset mi absolute mu? | **Offset** (0 = orijinal) |
| 8 | Rotate pivot ve yön kuralı | `anchor` + `rotation_axis`, sağ-el kuralı. `tip_rotation` pivotu **subnasale** |
| 9 | Altı aracın tanımları | Raporun **6 zorunlu aracı** (§5 tablosu). Genişlik araçları `widen` (mm) |
| 10 | Job ne kadar saklanıyor? | Demo süresince. **Etkinlik sonunda silinir** (gizlilik) |
| 11 | Progress yüzdesi | **Yok.** `stage` alanı verilir |
| 12 | Düzenlenmiş GLB'yi kim üretir? | **Frontend** (`GLTFExporter`). Backend yalnızca orijinal GLB'yi sunar |
| 13 | Dikiş kopyaları `regions.json`'da mı? | **Evet**, GLB sırasına göre, aynı ağırlıkla |
| 14 | Mesh adı ve göz küreleri | **Yalnızca `head`.** Ayrı göz mesh'i yok (gözler FLAME mesh'inde) |
| 15 | `processing` sırasında `stage` | **Evet, her zaman** |
| 16 | Ölçek araçları | Zorunlu araçlarda `percent` yerine **`widen` (mm)**. `scale` yalnızca opsiyonel/eski |
| 17 | P1 hataları | **Yüz yok veya çok küçük → `failed`.** Bulanıklık, baş açısı, çözünürlük, görünüm uyuşmazlığı → `warnings` |
| 18 | +X hangi taraf? | **+X = kişinin solu** (v0.3). +Y yukarı, +Z ileri, metre |
| 19 | Eğrilik düzeltme işlemi | Yeni **`displace`**: `p' = p + offsets × value/100`, `offsets` vertex başına metre |
| 20 | Ek araçlar | **6 ek araç her zaman** `regions.json`'da, `basic: false` |
| 21 | Ölçümler | "Önce" değerleri `meta.json > measurements`; çizgiler `regions.json > measurement_lines` + `anchors` |
| 22 | Sunucu hazır mı? | `GET /health > ready`. Açılış **~4,5 dk**, jüri testinden önce başlatılır |
| 23 | Kişisel verinin silinmesi | `DELETE /jobs` (etkinlik sonunda). İşlenen iş varken `409` |
| 24 | Yükleme sınırları | Fotoğraf ≤ 25 MB, video ≤ 100 MB (`413`), boş dosya `400`, HEIC `415`, eksik alan `422` |
| 25 | İş zaman aşımı | İşlenmeye başlayan iş **8 dk** içinde bitmezse `failed` (yarışma sınırı 10 dk) |
| 26 | Kaç görüntü fitting'e girer? | **En fazla 5.** Video varsa `VIDEO_MODE` belirler: varsayılan `replace_profiles` (video kareleri ~±65° profil yerlerini alır), alternatif `fill_missing` (yalnızca eksik profilleri doldurur) |
| 27 | Profil fotoğrafı uyarısı | Profilde yüz bulunamaması normal, **uyarı yok**. Yalnızca yüz bulunup açı yanlışsa uyarı |

---

## 9. Örnek Dosyalar

`frontend/public/samples/` içinde frontend'in mock olarak kullandığı örnekler bulunur: `model.glb`, `regions.json`, `meta.json`. Örnekler `npm run gen:sample` ile yeniden üretilebilir.

**Gerçek backend çıktısı hazır:** `test_person1_api/` (`model.glb`, `regions.json`, `meta.json`; 5 fotoğraf, uçtan uca 63,8 sn). Bu dosyalar kişisel veri içerir (gerçek yüz): yalnızca yerel geliştirmede kullanılır, repoya/herkese açık yere konmaz. Mock örnekleri bu dosyaların şemasıyla uyumlu hale getirin.

---

## 10. Frontend'e Etkisi / Yapılacaklar

### v0.3 ile gelenler

- [x] **`displace` işlemi:** `operation` tipine `"displace"` ekle; `offsets?: [number, number, number][]` ve `max_deviation_mm?` alanları. Formül: `p'ᵢ = pᵢ + offsetsᵢ × value/100` (ağırlık çarpılmaz). `tip_lateral_shift` slider'ı 0–100 %.
- [x] **6 ek araç:** `basic: false` olanları (`radix_height`, `nose_length`, `columella_show`, `alar_flare`, `tip_lateral_shift`, `supratip_break`) ayrı bir "Gelişmiş" bölümünde göster. Aralık/birim/kamera dosyadan okunur.
- [ ] Tiplere `basic` ve `offsets` eklendi; `control_anchor`, `vertex_order`, `midline_x`, `anchors`, `measurement_lines` henüz yok.
- [ ] **Ölçüm paneli / çizgileri (F15):** `measurement_lines` çizgilerini `anchors[ad].vertex` ile düzenlenmiş mesh'ten çiz; "önce" değerleri `meta.json > measurements`, "sonra" değerleri canlı hesap (§6).
- [ ] **Eksenler:** **+X = kişinin solu**. "Sağ profil" kamerası kişinin sağ tarafında (−X) durur ve +X yönüne bakar; sol/sağ kamera ön ayarlarını buna göre kontrol et.
- [x] **`GET /health`:** uygulama açılınca sorgula (ör. 5 sn'de bir); `ready: true` gelene kadar **"Model hazırlanıyor…"** göster. `phase: "error"` → "Sunucu başlatılamadı". Sunucu açılışı ~4,5 dk: **jüri testinden önce başlatılmalı.**
- [~] **HEIC (kısmen):** şimdilik tarayıcıda reddedilir ve JPG/PNG yüklenmesi istenir; otomatik JPEG'e çevirme yok. Eski not: iPhone fotoğraflarını yüklemeden önce **tarayıcıda JPEG'e çevir** (ör. `heic2any` kütüphanesi), ya da en azından `<input type="file" accept="image/jpeg,image/png,image/webp">` kullan (iOS Safari bu durumda JPEG'e çevirerek verir). Backend HEIC'i `415` ile reddeder.
- [x] **Hata mesajları:** `400`/`413`/`415`/`422` yanıtlarında `detail` Türkçe düz metindir; olduğu gibi göster (artık `422` de liste değil metin).
- [x] Ön kontrol sınırları: fotoğraf ≤ 25 MB (sunucu sınırı; 15 MB ön kontrol kalabilir), video ≤ 100 MB.
- [x] `failed` + zaman aşımı mesajı (8 dk) için ayrı bir şey gerekmez; `error` gösterilir, "Tekrar dene" düğmesi yeterli.
- [x] **Girdi önerisi (video kartında ipucu olarak):** 3 zorunlu fotoğraf + ya iki profil fotoğrafı ya da baş soldan sağa dönen kısa bir video (hedef 5 görüntü). Varsayılan modda video yüklenirse profil fotoğrafları yalnızca yedek olur.
- [ ] Rapor/sonuç ekranında istenirse `meta.json > inputs_used` gösterilebilir ("Kullanılan: ön, çaprazlar, video").
- [ ] (Opsiyonel) Ayarlar/yönetici ekranında "Tüm verileri sil" → `DELETE /jobs` (`409` gelirse "İş bitince tekrar deneyin").
- [ ] Mock örneklerini `test_person1_api/` şemasıyla güncelle (`anchors`, `measurement_lines`, 12 araç, `measurements`).

### v0.2'den kalanlar

- [ ] `src/types/model.ts`:
  - `operation` alanına `"widen"` ekle, alanı zorunlu yap.
  - `axis?: [number, number, number]` ve `secondary_camera_preset?` ekle.
  - `scale` işlemini opsiyonel/eski olarak bırak.
- [ ] Deformation:
  - `widen` formülünü uygula (§5).
  - Rotate'in `deg` ile, translate ve widen'ın `mm / scale_to_mm` ile çalıştığını doğrula.
- [ ] Araç listesi: §5'teki 6 zorunlu araç (id, label, aralık, `camera_preset`). `nostril_width`, `bridge_width`, `dorsum_height` kaldırılır veya yeniden adlandırılır, `tip_lateral_shift` ek araçlara taşınır.
- [ ] Göz mesh'i işlemeyi kaldır. Yalnızca `head` mesh'i aranır.
- [ ] `stage` gösterimi: altı aşama kimliği için Türkçe etiketler.
- [ ] Yükleme anından model görünene kadar geçen süre ekranda gösterilir (F18, hız bonusu kanıtı).
- [ ] Mock örnekleri (`npm run gen:sample`) v0.2 şemasıyla yeniden üret: `schema_version: "0.2"`, yeni araçlar, `stage_seconds` anahtarları.

### v0.3.1 ile gelenler

- [x] Video yükleme kartı (`VideoCard.tsx`), fotoğraf kartlarında poz çizimi (`PoseGlyph.tsx`).
- [x] Adım göstergesi, 6 aşamalı ilerleme çizgisi, geçen süre sayacı.
- [x] Model ekranı: araç çubuğu, ikonlu kamera görünümleri, gruplu araç paneli, "Öncesi" (basılı tut) karşılaştırması, GLB indirme.
- [x] Mock backend (`tools/mock-backend`), Vite `/api` proxy'si.
- [ ] Yan yana ve perde (curtain) karşılaştırma, `changes JSON` dışa aktarma, tek sayfalık rapor, fark haritası.

