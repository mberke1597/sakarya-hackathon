export const API_BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
export const USE_MOCK: boolean = import.meta.env.VITE_USE_MOCK === "true";

export class ApiError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/** Relative veya absolute sonuç URL'sini çözer. */
export function resolveUrl(path: string): string {
  return /^https?:\/\//.test(path) || path.startsWith("blob:") || path.startsWith("/samples/")
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(resolveUrl(path), init);
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. Bağlantınızı ve backend adresini kontrol edin.");
  }
  if (!res.ok) throw new ApiError(`İstek başarısız oldu (HTTP ${res.status}).`, res.status);
  return (await res.json()) as T;
}
