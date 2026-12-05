# Desktop Web Frontend — Geliştirme Planı

## 1. Kapsam ve Sorumluluklar

Bu plan yalnızca tarayıcı tarafındaki desktop web uygulamasını kapsar.

### Kapsam Dahilinde

- React uygulama yapısı ve desktop-first UI
- Fotoğraf ve isteğe bağlı video yükleme
- Client-side image kontrolleri ve kullanıcıya yönelik uyarılar
- FastAPI entegrasyonu (`POST /reconstruct`, `GET /jobs/{id}`)
- Job durumu ve sonuçların yönetimi
- 3D model yükleme ve etkileşim
- Altı burun düzenleme aracı
- Camera presets ve araca özel kamera navigasyonu
- Öncesi/sonrası karşılaştırması
- Undo, reset ve export kontrolleri
- Frontend testleri, entegrasyon ve demo hazırlığı

### Kapsam Dışında

- Reconstruction modellerinin eğitilmesi, fine-tuning yapılması, seçilmesi veya uygulanması
- OpenCV / MediaPipe backend pipeline'ları
- Pixel3DMM preprocessing veya FLAME fitting
- Backend tarafındaki burun iyileştirme algoritmaları
- Texture reconstruction
- GLB generation veya backend export implementasyonu
- GPU kurulumu, model yükleme ve WSL/FastAPI iç işleyişi

Frontend, backend tarafından üretilen çıktıları kullanır. P1–P6 süreçlerini tekrar uygulamamalı veya bu süreçlerin sorumluluğunu üstlenmemelidir.

---

## 2. Mimari ve Teknolojiler

### Frontend Tech Stack

- React
- Vite
- TypeScript
- Tailwind CSS
- shadcn/ui
- Three.js
- React Three Fiber
- Drei (React Three Fiber yardımcı araçları)
- React Three Drei controls / loaders (gerektiğinde)

### Tarayıcı Tarafının Sorumlulukları

1. Gerekli fotoğrafları toplamak:
   - Front
   - Right oblique (+45°)
   - Left oblique (−45°)
2. İsteğe bağlı profile fotoğraflarını ve videoyu kabul etmek.
3. Gerekli dosyaları doğrulamak ve anlaşılır yükleme geri bildirimi göstermek.
4. İsteğe bağlı olarak anlık fotoğraf uyarıları için hafif MediaPipe JS kontrolleri çalıştırmak.
5. Dosyaları backend'e göndermek.
6. Reconstruction job durumunu takip etmek.
7. Döndürülen textured GLB dosyasını yüklemek.
8. Backend tarafından sağlanan region metadata üzerinden tarayıcıda burun düzenlemeleri uygulamak.
9. Standart görünümleri ve öncesi/sonrası karşılaştırmalarını göstermek.
10. Orijinal GLB dosyasını ve kullanıcının değişikliklerini JSON olarak export etmek.

### Veri Akışı

```text
User
  |
  v
React + Vite + TypeScript
  |
  +--> Upload UI
  |      |
  |      +--> Optional MediaPipe JS quality/pose hints
  |
  +--> POST /reconstruct
  |      |
  |      v
  |   FastAPI backend (backend/model ekibinin sorumluluğunda)
  |      |
  |      +--> P1–P6 reconstruction pipeline
  |
  +<-- job_id
  |
  +--> GET /jobs/{id} (durum sorgulama)
  |
  +<-- result files / metadata
  |
  +--> Three.js / React Three Fiber
         |
         +--> Load model.glb
         +--> Read regions.json
         +--> Nose editing tools
         +--> Camera presets
         +--> Before/after comparison
         +--> Export GLB + changes JSON
```

---

## 3. Frontend Proje Yapısı

Feature-oriented bir proje yapısı kullanın. API iletişimini, 3D mantığını ve UI bileşenlerini birbirinden ayrı tutun.

```text
src/
├── app/
│   ├── App.tsx
│   ├── main.tsx
│   └── routes.tsx
├── components/
│   ├── layout/
│   │   ├── AppShell.tsx
│   │   ├── Header.tsx
│   │   └── Sidebar.tsx
│   └── ui/
├── features/
│   ├── upload/
│   │   ├── UploadPage.tsx
│   │   ├── PhotoSlot.tsx
│   │   ├── VideoUpload.tsx
│   │   ├── UploadSummary.tsx
│   │   └── uploadValidation.ts
│   ├── reconstruction/
│   │   ├── ReconstructionPage.tsx
│   │   ├── JobProgress.tsx
│   │   └── jobPolling.ts
│   ├── viewer/
│   │   ├── ModelViewer.tsx
│   │   ├── ViewerCanvas.tsx
│   │   ├── CameraPresets.tsx
│   │   └── modelLoader.ts
│   ├── nose-editor/
│   │   ├── NoseEditorPanel.tsx
│   │   ├── NoseToolSlider.tsx
│   │   ├── noseTools.ts
│   │   └── deformation.ts
│   ├── comparison/
│   │   ├── ComparisonPage.tsx
│   │   ├── SideBySideView.tsx
│   │   └── CurtainSlider.tsx
│   └── export/
│       ├── ExportPanel.tsx
│       └── exportChanges.ts
├── services/
│   ├── api.ts
│   ├── reconstructionApi.ts
│   └── fileUrls.ts
├── types/
│   ├── api.ts
│   ├── model.ts
│   └── editing.ts
├── hooks/
├── lib/
└── styles/
```

Başlangıçta bütün dosyaları oluşturmak için zaman harcamayın. Dosyaları ilgili özellik geliştirildikçe ekleyin.

---

## 4. Uygulama Aşamaları

## Phase 0 — Frontend/Backend Sözleşmesini Netleştirme

**Hedef:** Entegrasyona başlamadan önce istek ve yanıt formatları üzerinde anlaşmak.

Backend ekibiyle aşağıdaki detayları netleştirin.

### Reconstruction Request

`POST /reconstruct`

- Content type: `multipart/form-data`
- Zorunlu dosyalar:
  - `front`
  - `right_45`
  - `left_45`
- İsteğe bağlı dosyalar:
  - `right_profile`
  - `left_profile`
  - `video`

Multipart field isimleri backend implementasyonuyla birebir eşleşmelidir. Backend ekibi farklı isimler belirlediyse backend sözleşmesini değiştirmek yerine frontend'de bu isimleri kullanın.

### Job Response

Mimariye göre istek, `job_id` döndürür. Tam JSON yapısı üzerinde anlaşın.

Örnek:

```json
{
  "job_id": "example-job-id",
  "status": "queued"
}
```

### Job Status ve Result

`GET /jobs/{id}`

Status değerleri ve son yanıt formatı üzerinde anlaşın.

Frontend için önerilen yanıt yapısı:

```json
{
  "job_id": "example-job-id",
  "status": "completed",
  "files": {
    "model": "/jobs/example-job-id/model.glb",
    "regions": "/jobs/example-job-id/regions.json",
    "meta": "/jobs/example-job-id/meta.json"
  },
  "warnings": []
}
```

Önerilen status değerleri:

- `queued`
- `processing`
- `completed`
- `failed`

Bu JSON örnekleri önerilen arayüz sözleşmeleridir; hâlihazırda implement edilmiş bir backend'in var olduğunu göstermez. Backend ekibiyle kesinleştirin.

### Frontend'in Kullanacağı Sonuç Dosyaları

| Dosya | Frontend sorumluluğu |
|---|---|
| `model.glb` | Textured 3D head modelini yüklemek |
| `regions.json` | Burun araçlarına ait vertices, falloff weights ve anchor points bilgilerini okumak |
| `meta.json` | İlgili processing uyarılarını veya süre bilgilerini göstermek |

**Çıktı:** Her iki ekip tarafından onaylanmış ortak bir API sözleşmesi.

## Phase 1 — Web Uygulamasını Başlatma

**Hedef:** Kısa sürede kararlı şekilde çalışan bir uygulama elde etmek.

Görevler:

- Vite React TypeScript projesi oluşturun.
- Tailwind CSS ve shadcn/ui yapılandırmasını yapın.
- Birden fazla sayfa/route gerekiyorsa React Router ekleyin.
- Three.js, React Three Fiber ve Drei paketlerini ekleyin.
- Backend base URL için environment variables yapılandırmasını yapın.
- Ana uygulama kabuğunu ve responsive layout'u oluşturun.
- Merkezi bir API client ve TypeScript interfaces oluşturun.
- Loading, error ve empty state ekranlarını ekleyin.

Önerilen environment variable:

```env
VITE_API_BASE_URL=http://localhost:8000
```

Backend URL'sini bileşenlerin içine doğrudan yazmayın.

**Çıktı:** Uygulama yerel ortamda başlar ve ana layout'u görüntüler.

## Phase 2 — Upload Deneyimini Oluşturma

**Hedef:** Kullanıcının gerekli girdileri herhangi bir belirsizlik olmadan sağlayabilmesini sağlamak.

Zorunlu upload alanları:

- Front photo
- Right oblique photo (+45°)
- Left oblique photo (−45°)

İsteğe bağlı upload alanları:

- Right profile photo
- Left profile photo
- Short video

Görevler:

- Her görünüm için ayrı bir upload alanı oluşturun.
- File picker ve drag-and-drop desteği sağlayın.
- Preview, filename ve upload state gösterin.
- Seçilen dosyanın değiştirilmesine ve kaldırılmasına izin verin.
- Zorunlu dosyaları, desteklenen formatları ve makul dosya boyutlarını doğrulayın.
- Tüm zorunlu fotoğraflar eklenene kadar devam butonunu devre dışı bırakın.
- Zorunlu ve isteğe bağlı girdileri açıkça birbirinden ayırın.
- Fotoğraf çekim yönergelerini gösterin:
  - İyi aydınlatma
  - Nötr yüz ifadesi
  - Yüzün kadrajı doldurması
  - Gözlük kullanılmaması
- Fotoğraf uyarılarını anlaşılır ve uygulanabilir şekilde gösterin.

### İsteğe Bağlı Browser-side Kontroller

Zaman kalırsa hızlı ön uyarılar için MediaPipe JS kullanın:

- Yüz algılanamadı.
- Yüz kadrajda çok küçük görünüyor.
- Head pose, seçilen görünümle uyumsuz görünüyor.

Bu kontroller yalnızca tavsiye niteliğindedir. P1 validation ve kesin uyarılardan backend sorumludur.

Backend'in OpenCV veya MediaPipe pipeline'ını frontend'de yeniden implement etmeyin.

**Çıktı:** Preview, validation ve açık bir gönderim butonu içeren eksiksiz bir upload ekranı.

## Phase 3 — Reconstruction API ve Job Progress Entegrasyonu

**Hedef:** Seçilen dosyaları göndermek ve oluşturulan modelin hazır olmasını beklemek.

Görevler:

- Seçilen dosyalardan `FormData` oluşturun.
- `POST /reconstruct` isteğini gönderin.
- Multipart `Content-Type` header'ını manuel olarak ayarlamayın; boundary bilgisini tarayıcının eklemesine izin verin.
- Döndürülen `job_id` değerini okuyun ve saklayın.
- Makul bir aralıkla `GET /jobs/{id}` endpoint'ini sorgulayın (polling).
- `completed` veya `failed` durumunda polling işlemini durdurun.
- Progress state'lerini ve faydalı bilgilendirme mesajlarını gösterin.
- Job ile birlikte döndürülen backend uyarılarını görüntüleyin.
- Network hatalarını, başarısız job'ları ve retry işlemlerini yönetin.
- İstek devam ederken tekrarlanan gönderimleri engelleyin.

Mimari, ayrıntılı progress yüzdeleri tanımlamaz. Backend bu yüzdeleri sağlamıyorsa kendiniz üretmeyin. Yalnızca status bilgisi mevcutsa açık bir aşama/durum göstergesi kullanın.

**Çıktı:** Kullanıcı fotoğrafları gönderebilir ve tamamlanmış veya başarısız bir job durumuna ulaşabilir.

## Phase 4 — 3D Modeli Yükleme ve Görüntüleme

**Hedef:** Backend tarafından oluşturulan textured GLB modelini etkileşimli bir viewer içerisinde göstermek.

Görevler:

- Tamamlanmış job'a ait `model.glb` dosyasını alın.
- Three.js / React Three Fiber kullanarak yükleyin.
- Loading ve model-load error durumlarını gösterin.
- Kullanışlı bir başlangıç kamera açısı ve model kadrajı belirleyin.
- Orbit/rotation ve zoom özelliklerini etkinleştirin.
- Uygun lighting ve background ekleyin.
- Modelin texture bilgisini koruyun.
- Viewer'ın bulunduğu container'a göre doğru boyutlandırılmasını sağlayın.
- Gerektiğinde değiştirilen geometry, material ve texture nesnelerini dispose edin.

Viewer, backend tarafından sağlanan GLB dosyasını kullanmalıdır. Frontend'de head geometry oluşturmayın veya yeniden oluşturmayın.

**Çıktı:** Textured 3D head modeli fare ile döndürülebilir ve yakınlaştırılabilir.

## Phase 5 — Altı Burun Düzenleme Aracının Implementasyonu

**Hedef:** Kullanıcının burun üzerinde tarayıcı üzerinden etkileşimli değişiklikler yapabilmesini sağlamak.

Frontend, burun bölgesine ait verileri `regions.json` dosyasından alır. Bu metadata'nın oluşturulması ve anlamı backend ekibinin sorumluluğundadır. Implementasyondan önce kesin schema üzerinde anlaşın.

Frontend görevleri:

- Nose tool vertices, falloff weights ve anchor points bilgilerini parse edin.
- Her araç için typed representation tanımlayın.
- Slider içeren altı kontrol oluşturun.
- Her slider'ın yanında mevcut değeri ve birimini (`mm` veya `°`) gösterin.
- Seçilen işlemi ilgili vertices üzerinde uygulayın.
- Yumuşak geçişler için falloff weights kullanın.
- Deformation sonrasında etkilenen normals değerlerini yeniden hesaplayın.
- Before/after karşılaştırması ve reset işlemi için orijinal model geometry'sini değiştirmeden koruyun.
- Slider değiştiğinde viewer'ı anında güncelleyin.
- Mevcut araç için reset ve tüm araçlar için reset-all işlemi ekleyin.

Altı kontrol, üzerinde anlaşılmış backend region metadata'sına ve ekibin belirlediği araç tanımlarına uygun olmalıdır. Kendi başınıza vertex index belirlemeyin veya koordinat sistemi varsaymayın.

Aşağıdakileri kesinleştirin:

- Axis directions ve model orientation
- Mesafelerin metrik birimlerde olup olmadığı
- Rotation pivot ve direction kuralları
- Tool-to-region mapping
- Değerlerin absolute settings mi yoksa orijinal modelden offset mi olduğu

**Çıktı:** Altı çalışan slider, burun modelini görünür ve yumuşak geçişlerle değiştirebilir.

## Phase 6 — Camera Presets ve Araca Özel Görünümler

**Hedef:** Burunun tutarlı açılardan kolayca incelenmesini sağlamak.

Altı standart kamera görünümü implement edin:

- Front
- Right oblique (+45°)
- Left oblique (−45°)
- Right profile (+90°)
- Left profile (−90°)
- Bottom

Görevler:

- Tek tıklamayla kullanılabilen camera preset kontrolleri ekleyin.
- Tutarlı bir target point ve distance kullanın.
- Uygun olduğunda kamera geçişlerini animasyonlu yapın.
- Bir burun aracı seçildiğinde kamerayı ilgili referans görünümüne taşıyın.
- Orijinal ve düzenlenmiş modeller arasında kamera davranışını tutarlı tutun.

**Çıktı:** Altı görünümün tamamına erişilebilir ve araç seçildiğinde ilgili referans açısı açılır.

## Phase 7 — Before/After Comparison

**Hedef:** Yapılan değişikliklerin etkisinin kolayca değerlendirilebilmesini sağlamak.

### Side-by-side Comparison

- Orijinal ve düzenlenmiş modelleri yan yana görüntüleyin.
- Kamera konumunu, target ve zoom değerlerini senkronize edin.
- Her iki modelde eşdeğer lighting ve scale kullanın.
- Her iki tarafta da aynı standart görünümün seçili olmasını sağlayın.

### Curtain Comparison

- Orijinal ve düzenlenmiş görünümleri aynı viewport içerisinde render edin.
- Sürüklenebilir dikey bir split/curtain ekleyin.
- Kullanıcının her iki tarafı da görebilmesi için iki görünümü clip edin.
- Her iki görünümün kamera senkronizasyonunu koruyun.

**Çıktı:** Hem side-by-side hem de sürüklenebilir curtain comparison güvenilir şekilde çalışır.

## Phase 8 — Undo, Reset ve Export

**Hedef:** Kullanıcıların düzenlemelerini yönetebilmesini ve gerekli çıktıları export edebilmesini sağlamak.

### Editing History

- Slider değişikliklerinin geçmişini tutun.
- En son değişikliği geri almak için undo implement edin.
- Orijinal modele dönmek için reset-all implement edin.
- Undo/reset sonrasında comparison görünümlerinin güncellenmesini sağlayın.

### Export

- Düzenlenmemiş/orijinal textured GLB dosyasını export edin.
- Uygulanan değişiklikleri JSON olarak export edin.
- Kararlı ve üzerinde anlaşılmış bir JSON schema kullanın.

Önerilen changes JSON yapısı:

```json
{
  "model_id": "example-job-id",
  "changes": [
    {
      "tool": "tool_name",
      "value": 1.5,
      "unit": "mm"
    }
  ]
}
```

Bu, önerilen bir frontend export formatıdır. Son property isimlerini ve birimleri ekiple kesinleştirin.

Orijinal GLB değiştirilmeden kalmalıdır. Düzenlenmiş state ile orijinal asset birbirinden ayrı tutulmalıdır.

**Çıktı:** Kullanıcı düzenlemeleri geri alabilir/reset edebilir ve orijinal GLB ile changes JSON dosyasını indirebilir.

## Phase 9 — İyileştirmeler ve İsteğe Bağlı Ek Özellikler

Bu aşamaya yalnızca zorunlu iş akışı baştan sona çalıştıktan sonra başlayın.

Öncelik sırası:

1. Daha küçük ekranlar için responsive layout
2. Açık processing ve error state'leri
3. Measurement lines
4. Colour difference map
5. Tek sayfalık sonuç raporu
6. Görünür processing timer

İsteğe bağlı özelliklerin temel akışın tamamlanmasını geciktirmesine izin vermeyin:

Upload → Reconstruction → Viewer → Editing → Comparison → Export

---

## 5. Frontend State Model

Uygulama state'ini açık ve öngörülebilir tutun.

Önerilen üst seviye state:

```ts
type AppStatus =
  | "idle"
  | "uploading"
  | "processing"
  | "loading-model"
  | "ready"
  | "error";

interface ReconstructionState {
  status: AppStatus;
  jobId?: string;
  modelUrl?: string;
  regionsUrl?: string;
  metaUrl?: string;
  error?: string;
  warnings: string[];
}
```

Aşağıdaki sorumlulukları birbirinden ayrı tutun:

- Seçilen input dosyaları
- Reconstruction job state
- Orijinal GLB asset
- Düzenlenmiş geometry/state
- Aktif burun aracı ve slider değerleri
- Aktif camera preset
- Undo history
- Comparison mode

Tüm uygulama state'ini tek ve büyük bir component içerisinde tutmaktan kaçının.

---

## 6. API ve Entegrasyon Kuralları

- Tüm backend URL'leri tek bir API configuration üzerinden yönetilmelidir.
- Request logic, UI components içerisinde değil `services/` klasöründe bulunmalıdır.
- Request ve response type tanımları `types/api.ts` içerisinde tutulmalıdır.
- Backend uyarılarını ve hatalarını güvenilmeyen input olarak değerlendirin; HTML olarak değil, text olarak render edin.
- Erişilemeyen result dosyalarını ve süresi dolmuş job URL'lerini uygun şekilde yönetin.
- Result file URL'lerinin absolute veya relative olup olmadığını kesinleştirin.
- CORS configuration ayarlarını backend ekibiyle netleştirin.
- Backend'in GLB ve JSON dosyalarını doğrudan sunup sunmadığını veya ayrı download URL'leri döndürüp döndürmediğini kesinleştirin.
- Üzerinde anlaşılmış API'de bulunmayan progress yüzdelerini veya ek endpoint'leri varsaymayın.

### Integration Checkpoint

Backend pipeline tamamlanmadan önce frontend geliştirmesi aşağıdakilerle sürdürülebilir:

- Yerel bir sample GLB
- Örnek bir `regions.json`
- Mock edilmiş bir job response
- Mock edilmiş bir status-polling service

Mock verilerini yalnızca geliştirme ortamında kullanılan ayrı bir service arkasında tutun. Böylece gerçek API'ye geçerken UI components yeniden yazılmak zorunda kalmaz.

---

## 7. Testing Checklist

### Upload

- [ ] Zorunlu fotoğraflardan birinin eksik olması
- [ ] Tüm zorunlu fotoğrafların seçilmesi
- [ ] İsteğe bağlı profile fotoğraflarının eklenmemesi
- [ ] İsteğe bağlı video seçilmesi
- [ ] Desteklenmeyen dosya türü
- [ ] Dosya boyutunun çok büyük olması
- [ ] Seçilen dosyanın değiştirilmesi/kaldırılması
- [ ] Açık validation mesajları

### API ve Job Yönetimi

- [ ] Request'in üzerinde anlaşılmış multipart field isimlerini kullanması
- [ ] Job ID'nin saklanması
- [ ] Queued/processing durumunun gösterilmesi
- [ ] Completed job'un işlenmesi
- [ ] Failed job'un işlenmesi
- [ ] Network kesintisinin yönetilmesi
- [ ] Terminal state sonrasında polling işleminin durması
- [ ] Backend uyarılarının görüntülenmesi

### 3D Viewer

- [ ] GLB'nin başarıyla yüklenmesi
- [ ] Texture'ın görünmesi
- [ ] Rotate ve zoom işlemlerinin çalışması
- [ ] Kamera kadrajının doğru olması
- [ ] Viewer'ın doğru şekilde yeniden boyutlandırılması
- [ ] Model yükleme hatasının yönetilmesi

### Nose Editor ve Comparison

- [ ] Altı kontrolün görünür olması
- [ ] Doğru birimlerin gösterilmesi
- [ ] Slider değişikliklerinin modeli güncellemesi
- [ ] Deformation işleminin yumuşak olması
- [ ] Reset işleminin orijinal modeli geri getirmesi
- [ ] Undo işleminin önceki state'i geri getirmesi
- [ ] Altı camera preset'in çalışması
- [ ] Araç seçiminin ilgili referans görünümüne geçmesi
- [ ] Side-by-side kameraların senkronize kalması
- [ ] Curtain comparison özelliğinin çalışması

### Export

- [ ] Orijinal textured GLB'nin indirilmesi
- [ ] Changes JSON dosyasının indirilmesi
- [ ] Export edilen JSON'un uygulanan değerleri ve birimleri içermesi
- [ ] Reset edilmiş state'in istenmeyen değişiklikleri export etmemesi

---

## 8. Hackathon İçin Önerilen Çalışma Sırası

Birbirinden bağımsız özellikleri mükemmelleştirmek yerine baştan sona çalışan bir vertical slice oluşturmaya öncelik verin.

| Sıra | Görev | Tamamlanma Kriteri |
|---|---|---|
| 1 | Project setup ve app shell | Uygulama yerel ortamda çalışır |
| 2 | Upload UI | Üç zorunlu fotoğraf seçilebilir ve doğrulanabilir |
| 3 | API contract + mock service | Frontend tamamlanmış bir job'u simüle edebilir |
| 4 | 3D viewer | Örnek textured GLB yüklenir ve döndürülebilir |
| 5 | Real API integration | Gerçek job sonucu viewer'a ulaşır |
| 6 | Nose tools | Altı kontrol modeli günceller |
| 7 | Camera presets | Altı standart görünüm ve araca özel görünümler çalışır |
| 8 | Before/after | Side-by-side ve curtain comparison çalışır |
| 9 | Undo/reset/export | Orijinal GLB ve changes JSON indirilebilir |
| 10 | Polish ve demo | Temel akış kararlı ve sunuma hazırdır |

### Kritik Kural

Upload UI oluşturulur oluşturulmaz mock response ve sample GLB ile entegrasyona başlayın.

Viewer ve editing arayüzünü geliştirmek için model ekibinin pipeline'ı tamamlamasını beklemeyin.

---

## 9. Gizlilik ve Demo Kısıtlamaları

- Yüz fotoğrafları, videolar ve oluşturulan yüz modelleri kişisel veridir.
- Bu dosyaları herkese açık storage alanlarına veya ilgisiz üçüncü taraf servislere yüklemeyin.
- Frontend'i yalnızca ekibin üzerinde anlaştığı yerel/ağ backend'ine bağlayın.
- Kullanıcı görsellerini ileten analytics, external image hosting veya telemetry servisleri eklemeyin.
- Session sona erdiğinde veya kullanıcı workflow'u resetlediğinde tarayıcı tarafındaki geçici dosya referanslarını temizleyin.
- Etkinlik sonunda fotoğrafların, videoların ve oluşturulan yüz modellerinin silinmesine ilişkin etkinlik kurallarına uyun.
- Çıktıyı tıbbi teşhis, garantili cerrahi sonuç veya klinik tahmin olarak sunmayın.

---

## 10. Definition of Done

Desktop web frontend, demo için aşağıdaki işlemler kullanıcı tarafından gerçekleştirilebildiğinde hazır kabul edilir:

1. Web uygulamasını açmak.
2. Front, +45° ve −45° fotoğraflarını yüklemek.
3. İsteğe bağlı profile fotoğrafları veya video eklemek.
4. Girdileri göndermek ve reconstruction job durumunu görmek.
5. Döndürülen textured 3D head modelini görüntülemek.
6. Modeli döndürmek ve yakınlaştırmak.
7. Görünür birimlere sahip altı burun düzenleme slider'ını kullanmak.
8. Altı standart görünüme ve araca özel referans görünümlerine geçmek.
9. Orijinal ve düzenlenmiş modelleri yan yana karşılaştırmak.
10. Sürüklenebilir curtain comparison özelliğini kullanmak.
11. Düzenlemeleri undo etmek ve orijinal modele resetlemek.
12. Orijinal textured GLB ve changes JSON dosyalarını indirmek.

Frontend, yalnızca mock data ile değil, gerçek backend ile bu akış baştan sona çalıştığında tamamlanmış kabul edilir.