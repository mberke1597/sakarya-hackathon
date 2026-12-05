# Frontend ↔ Backend Arayüz Sözleşmesi (v0.2)

Bu belge, desktop web frontend'in backend'den beklediği API'yi ve dosya formatlarını tanımlar. **Durum: v0.2, backend kararları işlendi.** v0.1 yedeği: `spec_v0.1.md`. Değişiklik olursa frontend tarafında `src/types/api.ts` ve `src/types/model.ts` güncellenir. Kesinleşen sürümü bu belgeye işleyin.

Frontend; reconstruction, preprocessing veya burun iyileştirme algoritması çalıştırmaz. Yalnızca aşağıdaki çıktıları tüketir.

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

| Aşama (`stage`) | İçerik | Frontend'e etkisi |
|---|---|---|
| `p1_validate` | Görüntü alma ve kontrol (OpenCV + MediaPipe): EXIF düzeltme, yüz var mı, baş açısı, bulanıklık, görünüm etiketleme | Engelleyen hata: `failed` + `error`. Diğerleri: `warnings` |
| `p2_preprocess` | Kırpma + PIPNet landmark'ları, facer segmentasyonu, Pixel3DMM normal ve UV tahmini | Yok |
| `p3_fit` | Pixel3DMM çoklu görüntü FLAME 2023 fitting (iters 300 / global 1000), sabit **5023 vertex**, nötr baş | Vertex sayısı ve topoloji sabit |
| `p4_nose` | Burun iyileştirme (`FLAME_masks.pkl` burun bölgesi; landmark, profil silüeti ve normal kaybı) | Yok |
| `p5_texture` | Fotoğrafların FLAME UV haritasına izdüşümü ve harmanlanması | GLB'de gömülü texture |
| `p6_export` | trimesh ile export: dik, +Z'ye bakan, metre; `model.glb`, `regions.json`, `meta.json` | Frontend'in tükettiği dosyalar |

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

Frontend altı burun aracını `regions.json` içindeki falloff ağırlıklarıyla **taşıma / genişletme / döndürme** işlemi olarak vertex pozisyonlarına uygular ve normalleri yeniden hesaplar.

**Hız bonusu:** Jüri süreyi, fotoğrafların yüklendiği andan düzenlenebilir modelin ekranda göründüğü ana kadar ölçer (ekran kaydından). Frontend yükleme anından model görünene kadar geçen süreyi ekranda göstermelidir (F18). `meta.json > processing_seconds` yalnızca backend süresidir.

---

## 1. Genel Kurallar

| Konu | Beklenti |
|---|---|
| Base URL | Frontend'de `VITE_API_BASE_URL` (varsayılan `http://localhost:8000`) |
| CORS | Frontend origin'i (`http://localhost:5173`) için `GET`, `POST`, `OPTIONS` ve `Content-Type` header'ına izin verilir |
| Kimlik doğrulama | Yok (yerel/ağ demo) |
| Hata yanıtı | HTTP 4xx/5xx + JSON `{ "detail": "insan okunur mesaj" }` (FastAPI varsayılanı) |
| Metin içerikleri | `warnings` ve `error` düz metindir; frontend HTML olarak render etmez |
| Gizlilik | Fotoğraf, video ve modeller kişisel veridir. Hepsi yalnızca yerel diskte (WSL) tutulur; herkese açık storage'a veya üçüncü taraf servise gönderilmez, etkinlik sonunda silinir |

---

## 2. `POST /reconstruct`

- Content-Type: `multipart/form-data` (boundary'yi tarayıcı ekler)

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `front` | image | Evet | Ön görünüm |
| `right_45` | image | Evet | Sağ çapraz (+45°) |
| `left_45` | image | Evet | Sol çapraz (−45°) |
| `right_profile` | image | Hayır | Sağ profil (+90°) |
| `left_profile` | image | Hayır | Sol profil (−90°) |
| `video` | video | Hayır | Kısa video (5–10 sn); backend keskin kareleri ek görünüm olarak kullanır |

**Doğrulama:**
- **Frontend (yalnızca ön kontrol):** görseller JPG/PNG/WebP ≤ 15 MB, video MP4/MOV/WebM ≤ 100 MB.
- **Backend (kesin kontrol):** P1'de yapılır. Görünüm etiketleri baş açısından da kontrol edilir; yükleme alanı yanlışsa (ör. sağ/sol karışmış) uyarı verilir.

**Yanıt `200`:**

```json
{ "job_id": "example-job-id", "status": "queued" }
```

**Hata:** Eksik zorunlu alan için `422`, desteklenmeyen dosya için `415`/`422`. `detail` mesajı kullanıcıya gösterilebilir.

---

## 3. `GET /jobs/{id}`

**Status değerleri:** `queued`, `processing`, `completed`, `failed`

- **Sorgulama:** Frontend yaklaşık 1,5 sn aralıkla sorgular, `completed` veya `failed` gelince durur.
- **`stage`:** `processing` iken backend **her zaman** `stage` alanını verir: `p1_validate`, `p2_preprocess`, `p3_fit`, `p4_nose`, `p5_texture`, `p6_export`. Frontend aşama adını gösterir.
- **Progress:** yüzde verilmez.

**Hatalar ve uyarılar:**
- **Engelleyen P1 hataları** (yüz bulunamadı, yüz çok küçük): `failed` + açıklayıcı `error`.
- **Engellemeyen P1 bulguları** (bulanıklık, baş açısı, düşük çözünürlük, görünüm etiketi uyuşmazlığı): `warnings` içinde gelir, işlem devam eder.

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
| Koordinat sistemi | Dik duran baş, **+Y yukarı**, **+Z yüzün baktığı yön**, sağ-elli. +X'in kişinin sağı mı solu mu olduğu `regions.json > axes` içinde belirtilir (backend export sırasında FLAME'den doğrular) |
| Ölçek | Metrik, birim **metre**. `meta.json > scale_to_mm = 1000` |
| Boyut | Hedef < 30 MB |

---

## 5. `regions.json`

Burun düzenleme araçlarının tanımı. Frontend vertex indeksi, eksen veya koordinat **varsaymaz**; her şey bu dosyadan okunur.

```json
{
  "schema_version": "0.2",
  "units": "m",
  "axes": { "up": "+Y", "forward": "+Z", "right": "+X" },
  "tools": [
    {
      "id": "tip_projection",
      "label": "Burun ucu çıkıklığı",
      "operation": "translate",
      "unit": "mm",
      "range": [-4, 4],
      "default": 0,
      "direction": [0, 0, 1],
      "anchor": [0.0, -0.005, 0.09],
      "camera_preset": "right_profile",
      "secondary_camera_preset": "bottom",
      "vertices": [101, 102, 103],
      "weights": [1.0, 0.8, 0.4]
    },
    {
      "id": "alar_base_width",
      "label": "Kanat tabanı genişliği",
      "operation": "widen",
      "unit": "mm",
      "range": [-4, 2],
      "default": 0,
      "axis": [1, 0, 0],
      "anchor": [0.0, -0.02, 0.07],
      "camera_preset": "bottom",
      "secondary_camera_preset": "front",
      "vertices": [201, 202, 203],
      "weights": [1.0, 0.7, 0.3]
    }
  ]
}
```

| Alan | Tip | Açıklama |
|---|---|---|
| `schema_version` | string | Şema sürümü (`"0.2"`) |
| `units` | `"m"` | Koordinat birimi (GLB ile aynı) |
| `axes` | object | Eksen yönlerinin modele göre tanımı |
| `tools[].id` | string | Kararlı araç kimliği (export JSON'da kullanılır) |
| `tools[].label` | string | Arayüzde görünen ad |
| `tools[].operation` | `"translate"` \| `"rotate"` \| `"widen"` | **Zorunlu.** Araç işlemi. (`"scale"` yalnızca opsiyonel/eski; zorunlu araçlarda kullanılmaz) |
| `tools[].unit` | `"mm"` \| `"deg"` \| `"percent"` | Slider birimi. Zorunlu araçlar yalnızca `mm` veya `deg` kullanır |
| `tools[].range` | `[min, max]` | Slider sınırları (birim cinsinden) |
| `tools[].default` | number | Başlangıç değeri (0) |
| `tools[].direction` | `[x,y,z]` | **translate** için birim yön vektörü (model uzayında) |
| `tools[].axis` | `[x,y,z]` | **widen** için birim yanal eksen (genelde sağ-sol ekseni) |
| `tools[].anchor` | `[x,y,z]` | **rotate**: pivot. **widen**: orta çizgi noktası. **translate**: referans nokta (model uzayında) |
| `tools[].rotation_axis` | `[x,y,z]` | **rotate** için eksen (sağ-el kuralı) |
| `tools[].camera_preset` | string | Araç seçilince açılacak görünüm: `front`, `right_45`, `left_45`, `right_profile`, `left_profile`, `bottom` |
| `tools[].secondary_camera_preset` | string | Opsiyonel ikinci referans görünüm (raporda iki görünüm verilen araçlar için) |
| `tools[].vertices` | int[] | Etkilenen vertex indeksleri (GLB sırası, dikiş kopyaları dahil) |
| `tools[].weights` | float[] | Falloff ağırlıkları, 0–1, `vertices` ile aynı uzunlukta |

**Deformation tanımı (frontend uygulaması):**

- **Translate:** `p' = p + direction × (value / scale_to_mm) × weight`. `value` mm cinsindendir; `scale_to_mm` (metre modelde 1000) ile model birimine çevrilir.
- **Rotate:** `p' = anchor + R(rotation_axis, value × weight) · (p − anchor)`. `value` derece cinsindendir.
- **Widen (mm):** `p' = p + sign((p − anchor)·axis) × axis × (value / 2 / scale_to_mm) × weight`. Her taraf `value/2` kadar dışa ya da içe kayar, böylece **toplam genişlik tam olarak `value` mm** değişir. Sağ ve sol taraf **eşit** etkilenir (rapor 6.3: simetrik araçlar). Frontend uygulama notu: orta çizgide yırtılmayı önlemek için `sign(d)` yerine `clamp(d / 1 mm, −1, 1)` kullanılır; orta çizgiye 1 mm'den yakın vertex'ler kısmi kayar.
- **Scale (opsiyonel/eski, `percent`):** `p' = anchor + (p − anchor) ⊙ (1 + (value/100) × weight × axis_mask)`, `axis_mask` = `scale_axes`. Zorunlu araçlarda kullanılmaz.

**Genel kurallar:**
- Her araç yalnızca `regions.json` içindeki vertex'lere dokunur.
- Normaller frontend'de yeniden hesaplanır.
- Değerler **orijinal modele göre offset**'tir (absolute değil): 0 = orijinal.
- Rapor 6.3 gereği slider'daki değer, modelde **gerçekten** o kadar mm veya derece değişiklik yapmalıdır. Ölçek tutarlılığı backend'in ürettiği metre koordinatlarına ve yukarıdaki formüllere dayanır.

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

### Burun bölgesi ve araç–bölge eşlemesi

**Mesh yapısı.** GLB'de burun için ayrı mesh **yoktur**. Tüm yüz tek `head` mesh'idir; "burun" bu mesh'in vertex alt kümesidir. Bir aracın hangi noktaları oynattığı yalnızca `tools[].vertices` ve `tools[].weights` ile belirlenir. Frontend hangi vertex'in burun olduğunu kendisi bulmaz.

**Kurallar (backend `p6_export` için):**

1. `FLAME_masks.pkl > nose` bölgesi tüm araçların üst kümesidir. Hiçbir araç bu bölgenin (ve ağırlığı 0 olan geçiş halkasının) dışındaki vertex'e dokunmaz; göz, dudak ve yanak vertex'leri hiçbir aracın listesinde yer almaz.
2. Araçlar **birbiriyle örtüşebilir** (örn. uç çıkıklığı ve uç genişliği aynı uç vertex'lerini paylaşır). Frontend araçları `regions.json` sırasıyla ve **toplamsal** uygular; bu yüzden her aracın etkisi bağımsız tanımlanmalıdır.
3. Ağırlıklar bölgenin kenarına doğru **0'a yumuşakça iner** (ör. geodezik mesafeye dayalı gaussian/smoothstep). Kenar vertex'inin ağırlığı 0'dır; böylece yüzeyde basamak oluşmaz (rapor 6.3).
4. Ağırlık merkezi 1.0'dır (`max(weights) = 1`), böylece slider değeri merkez vertex'te gerçekten o kadar mm/° hareket demektir.
5. Simetrik araçlarda (`tip_width`, `alar_base_width`, `dorsum_width`) bölge **orta düzleme göre simetrik** olmalı; sağ ve sol ağırlıklar eşit olmalı.
6. Her araçta en az ~30 vertex olması beklenir; çok az vertex yumuşak geçiş vermez.
7. UV dikişi kopyaları aynı ağırlıkla listeye girer (§4).

**Araç → burun alt bölgesi eşlemesi:**

| Araç (`id`) | Etkilediği alt bölge | Ağırlık merkezi | `anchor` | Yön / eksen |
|---|---|---|---|---|
| `dorsum_hump` | Burun sırtı (kemik–kıkırdak birleşimi çevresi), orta çizgi boyunca | Sırtın en yüksek noktası | Sırt üzerinde referans nokta | `direction` = yüzün baktığı yön (+Z): sırt öne/geriye |
| `tip_projection` | Burun ucu (tip) ve çevresi | Burun ucu (pronasale) | Pronasale | `direction` = +Z |
| `tip_rotation` | Burun ucu + columella üst kısmı | Burun ucu | **Subnasale** (pivot) | `rotation_axis` = sağ-sol ekseni; **pozitif değer ucu yukarı kaldırır** |
| `tip_width` | Burun ucu (tip defining points, alt-lateral bölge) | Burun ucu | Pronasale (orta çizgi) | `axis` = sağ-sol |
| `alar_base_width` | Burun kanatlarının yüzle birleştiği taban (alar base) | Her iki kanat tabanı | Subnasale | `axis` = sağ-sol |
| `dorsum_width` | Burun sırtının yan duvarları | Sırt orta çizgisinin iki yanı | Sırt orta çizgisinde nokta | `axis` = sağ-sol |

Birden çok araç aynı vertex'i etkiliyorsa sonuç araçların toplamıdır. Backend ekibi bu tablodaki bölge adlarını FLAME vertex gruplarına nasıl eşlediğini (hangi landmark vertex'leri merkez aldığını) `meta.json > tool_regions` altında yazarsa jüri sunumu ve hata ayıklama kolaylaşır (opsiyonel).

**Çözünürlük riski.** FLAME 5023 vertex'inde burun bölgesi yalnızca birkaç yüz vertex içerir. Slider hareketleri bu yoğunlukta köşeli görünebilir. Backend `p6_export` aşamasında burun bölgesini **alt bölümlendirebilir** (subdivision). Bu yapılırsa `regions.json` indeksleri, alt bölümlendirilmiş ve export edilmiş GLB'ye göre üretilmelidir ve aynı mesh içinde kalmalıdır (yeni mesh eklenmez). Frontend bir şey değiştirmeden çalışır.

### Ek araçlar (opsiyonel, sonra)

Raporun "Ek" araçları (F14). Zaman kalırsa eklenir; şema aynıdır.

| id (öneri) | Rapor adı | Birim, aralık | Referans görünüm |
|---|---|---|---|
| `tip_lateral_shift` | Eğrilik düzeltme | %, 0–100 | Ön |
| `radix_height` | Burun kökü | mm, ±3 | Profil |
| `nose_length` | Burun uzunluğu | mm, ±5 | Profil |
| `columella_show` | Delikler arası köprü | mm, ±3 | Profil, alt |
| `alar_flare` | Kanat açıklığı | mm, ±2 | Alt, ön |
| `supratip_break` | Uç üstü çukurluğu | mm, ±2 | Profil, çapraz |

`tip_lateral_shift` (eğrilik düzeltme) simetrik olmayan tek araçtır (rapor 6.3 istisnası).

---

## 6. `meta.json`

```json
{
  "schema_version": "0.2",
  "processing_seconds": 52.4,
  "stage_seconds": {
    "p1_validate": 0.8,
    "p2_preprocess": 9.5,
    "p3_fit": 36.0,
    "p4_nose": 3.0,
    "p5_texture": 2.5,
    "p6_export": 0.6
  },
  "scale_to_mm": 1000,
  "inputs_used": ["front", "right_45", "left_45", "right_profile"],
  "warnings": ["..."]
}
```

- **Kullanılan alanlar:** Frontend `scale_to_mm` (model birimi → mm çarpanı; yoksa 1000 varsayılır), `warnings` ve `stage_seconds` alanlarını kullanır (süre göstergesi ve tek sayfalık rapor için).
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
| 4 | Eksen yönleri | **+Y yukarı, +Z ileri** (yüzün baktığı yön). +X'in yönü `regions.json > axes` içinde |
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
| 18 | Burun için ayrı mesh var mı? Hangi vertex'ler burun? | **Ayrı mesh yok.** Burun = `head` mesh'inin `FLAME_masks.pkl > nose` alt kümesi; araç–vertex eşlemesi yalnızca `regions.json` (bkz. §5 «Burun bölgesi ve araç–bölge eşlemesi») |
| 19 | Burun bölgesi alt bölümlendirilecek mi (daha detaylı yüzey)? | **Açık karar (backend).** Yapılırsa indeksler export edilmiş GLB'ye göre üretilir |

---

## 9. Örnek Dosyalar

`frontend/public/samples/` içinde frontend'in mock olarak kullandığı örnekler bulunur: `model.glb`, `regions.json`, `meta.json`. v0.2 şemasına göre yeniden üretilmeleri gerekir (bkz. §10). Örnekler `npm run gen:sample` ile yeniden üretilebilir. Backend'in ilk gerçek çıktısı (Milestone 1) hazır olduğunda gerçek bir `model.glb` + `regions.json` paylaşılacak.

---

## 10. Frontend'e Etkisi / Yapılacaklar

- [x] `src/types/model.ts`: `widen`, `axis`, `secondary_camera_preset` eklendi, `operation` zorunlu.
- [x] Deformation (`nose-editor/deformation.ts`): translate, rotate, widen uygulanır; normaller yeniden hesaplanır.
- [x] Araç listesi: 6 zorunlu araç mock `regions.json` içinde (§5 tablosu).
- [x] Yalnızca `head` mesh'i aranır (yoksa ilk mesh'e düşer).
- [x] `stage` Türkçe etiketlerle gösterilir.
- [x] Yükleme anından model görünene kadar süre ekranda gösterilir (F18).
- [x] Mock örnekleri v0.2 ile yeniden üretildi.
- [x] Altı kamera görünümü ve araç seçilince `camera_preset` geçişi.
- [x] Geri al, araç sıfırla, tümünü sıfırla.
- [ ] Öncesi/sonrası (yan yana + perde), export (orijinal GLB + changes JSON, düzenlenmiş GLB).
- [ ] `secondary_camera_preset` için arayüz (ikinci görünüm düğmesi).
- [ ] Ek 6 araç (F14), ölçüm çizgileri, fark haritası, pafta.
