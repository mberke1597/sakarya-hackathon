# Video kare servisi API sözleşmesi (v1)

Base URL: `http://localhost:8001`; frontend ortam değişkeni: `VITE_VIDEO_API_BASE_URL=http://localhost:8001`. İstekler `multipart/form-data`; dosya URL’leri base URL’ye göreli döner. Video MP4/MOV/WebM, en çok 100 MB; fotoğraflar JPG/PNG/WebP, en çok 15 MB. Hata gövdesi her zaman `{"detail":"Türkçe mesaj"}` biçimindedir.

## Mimari

```text
Seçenek A: React --POST /extract-frames--> Kareler + önizleme
           React gösterir/seçer --POST localhost:8000/reconstruct--> Mesh işi
Seçenek B: React --POST /video-to-reconstruct--> CPU kare seçimi
           servis --POST localhost:8000/reconstruct--> {job_id,status}
```

Mesh alan anahtarları: `front`, `right_45`, `left_45` zorunlu; `right_profile`, `left_profile` isteğe bağlı.

## Uç noktalar

### `GET /health`
200: `{"status":"ok","service":"video_frame_service","device":"cpu","models_loaded":true,"mesh_api_url":"http://localhost:8000"}`.

### `POST /extract-frames`
Form alanları: `video` (zorunlu dosya), `target_views` (isteğe bağlı virgülle ayrılmış anahtarlar; varsayılan tüm beş açı). Yanıt 200:

```json
{"extraction_id":"ext-…","processing_seconds":2.3,"frames":[{"view":"front","yaw_deg":1.8,"pitch_deg":-2.1,"blur_score":295.4,"width":1024,"height":1024,"url":"/extractions/ext-…/front.jpg"}],"missing_views":["left_profile"],"preview_grid":"/extractions/ext-…/preview_grid.jpg","warnings":[]}
```

Hedefler: `front` -15..15° (0°), `right_45` +25..60° (+45°), `left_45` -60..-25° (-45°), `right_profile` +65..100° (+85°), `left_profile` -100..-65° (-85°). Her hedef için en çok bir kare döner.

### `GET /extractions/{extraction_id}/{filename}`
Yalnızca seçili `{view}.jpg` veya `preview_grid.jpg` döner (`image/jpeg`). Bilinmeyen dosya/kimlik 404.

### `POST /video-to-reconstruct`
Form: `video` zorunlu; beş açı anahtarı isteğe bağlı fotoğraf. Kullanıcı fotoğrafları korunur, boş alanlar videodan tamamlanır. Mesh API’ye mevcut olan 3–5 JPEG alanı gönderilir; ham video gönderilmez. 200:

```json
{"job_id":"…","status":"queued","extraction_id":"ext-…","preview_grid":"/extractions/ext-…/preview_grid.jpg","views_sent":["front","right_45","left_45"],"warnings":[]}
```

## Hatalar

| HTTP | Anlam |
|---|---|
| 413 | Video 100 MB sınırını aşıyor |
| 415 | Desteklenmeyen video/fotoğraf biçimi |
| 422 | Video okunamadı, yüz bulunamadı, açı eksik veya form geçersiz |
| 404 | Çıkarma kimliği/dosyası bulunamadı |
| 502 | Mesh servisine erişilemedi veya beklenmeyen yanıt verdi |

## TypeScript (`src/types/videoApi.ts`)

```ts
export type ViewKey = "front" | "right_45" | "left_45" | "right_profile" | "left_profile";
export interface ExtractedFrame { view: ViewKey; yaw_deg: number; pitch_deg: number; blur_score: number; width: number; height: number; url: string }
export interface ExtractionResponse { extraction_id: string; processing_seconds: number; frames: ExtractedFrame[]; missing_views: ViewKey[]; preview_grid: string; warnings: string[] }
export interface ReconstructResponse { job_id: string; status: string; extraction_id: string; preview_grid: string; views_sent: ViewKey[]; warnings: string[] }
export interface ApiError { detail: string }
export const VIDEO_API_BASE_URL = import.meta.env.VITE_VIDEO_API_BASE_URL ?? "http://localhost:8001";
export const videoAssetUrl = (path: string) => new URL(path, VIDEO_API_BASE_URL).toString();
export async function extractFrames(video: File, targetViews?: ViewKey[]): Promise<ExtractionResponse> {
  const body = new FormData(); body.append("video", video);
  if (targetViews?.length) body.append("target_views", targetViews.join(","));
  const response = await fetch(`${VIDEO_API_BASE_URL}/extract-frames`, { method: "POST", body });
  if (!response.ok) throw new Error(((await response.json()) as ApiError).detail);
  return response.json();
}
export async function videoToReconstruct(video: File, photos: Partial<Record<ViewKey, File>> = {}): Promise<ReconstructResponse> {
  const body = new FormData(); body.append("video", video);
  for (const [view, file] of Object.entries(photos)) if (file) body.append(view, file);
  const response = await fetch(`${VIDEO_API_BASE_URL}/video-to-reconstruct`, { method: "POST", body });
  if (!response.ok) throw new Error(((await response.json()) as ApiError).detail);
  return response.json();
}
```

React önizleme: `<img src={videoAssetUrl(result.preview_grid)} alt="Çıkarılan kareler" />`. `FormData` için `Content-Type` başlığını elle vermeyin; tarayıcı boundary ekler.
