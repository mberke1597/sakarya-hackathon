export const API_BASE_URL: string = (
  import.meta.env.VITE_API_URL ?? "/api"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/** Relative (/jobs/...) veya absolute sonuç URL'sini çözer. */
export function resolveUrl(path: string): string {
  return /^https?:\/\//.test(path) || path.startsWith("blob:") || (API_BASE_URL !== "" && (path === API_BASE_URL || path.startsWith(API_BASE_URL + "/")))
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** Backend hata gövdesindeki `detail` (metin) alanını okur; yoksa Türkçe genel mesaj döner. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string" && body.detail) return body.detail;
    if (Array.isArray(body?.detail) && body.detail.length) return "Gönderilen veriler geçersiz. Fotoğrafları kontrol edip tekrar deneyin.";
  } catch { /* gövde JSON değil */ }
  if (res.status === 413) return "Dosya çok büyük.";
  if (res.status === 415) return "Desteklenmeyen dosya biçimi.";
  if (res.status === 404) return "İstenen kaynak bulunamadı.";
  return `İstek başarısız oldu (HTTP ${res.status}).`;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(resolveUrl(path), init);
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. Bağlantınızı ve backend adresini kontrol edin.");
  }
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return (await res.json()) as T;
}
