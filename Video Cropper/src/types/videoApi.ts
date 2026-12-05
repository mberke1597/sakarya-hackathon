export type ViewKey =
  | "front"
  | "right_45"
  | "left_45"
  | "right_profile"
  | "left_profile";

export interface ExtractedFrame {
  view: ViewKey;
  yaw_deg: number;
  pitch_deg: number;
  blur_score: number;
  width: number;
  height: number;
  url: string;
}

export interface ExtractionResponse {
  extraction_id: string;
  processing_seconds: number;
  frames: ExtractedFrame[];
  missing_views: ViewKey[];
  preview_grid: string;
  warnings: string[];
}

export interface ReconstructResponse {
  job_id: string;
  status: string;
  extraction_id: string;
  preview_grid: string;
  views_sent: ViewKey[];
  warnings: string[];
}

export interface ApiError {
  detail: string;
}

const envBaseUrl = (import.meta as ImportMeta & {
  env?: { VITE_VIDEO_API_BASE_URL?: string };
}).env?.VITE_VIDEO_API_BASE_URL;

export const VIDEO_API_BASE_URL = envBaseUrl ?? "http://localhost:8001";

export function videoAssetUrl(path: string): string {
  return new URL(path, VIDEO_API_BASE_URL).toString();
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `Video servisi HTTP ${response.status} hatası verdi.`;
    try {
      message = ((await response.json()) as ApiError).detail || message;
    } catch {
      // HTTP response might not contain JSON.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export async function extractFrames(
  video: File,
  targetViews?: ViewKey[],
): Promise<ExtractionResponse> {
  const body = new FormData();
  body.append("video", video);
  if (targetViews?.length) body.append("target_views", targetViews.join(","));

  const response = await fetch(`${VIDEO_API_BASE_URL}/extract-frames`, {
    method: "POST",
    body,
  });
  return readResponse<ExtractionResponse>(response);
}

export async function videoToReconstruct(
  video: File,
  photos: Partial<Record<ViewKey, File>> = {},
): Promise<ReconstructResponse> {
  const body = new FormData();
  body.append("video", video);
  for (const [view, file] of Object.entries(photos)) {
    if (file) body.append(view, file);
  }

  const response = await fetch(`${VIDEO_API_BASE_URL}/video-to-reconstruct`, {
    method: "POST",
    body,
  });
  return readResponse<ReconstructResponse>(response);
}
