// Backend sözleşmesi: docs/spec.md v0.3.1 / backend/README_API.md
export type JobStatus = "queued" | "processing" | "completed" | "failed";

export interface ReconstructResponse {
  job_id: string;
  status: JobStatus;
}

export interface JobFiles {
  model: string;
  regions: string;
  meta?: string;
}

export interface JobResponse {
  job_id: string;
  status: JobStatus;
  files?: JobFiles;
  stage?: string;
  warnings?: string[];
  error?: string;
  elapsed_seconds?: number;
}

/** Multipart alan adları (backend ile birebir eşleşmeli). */
export const FIELD_NAMES = {
  front: "front",
  right_45: "right_45",
  left_45: "left_45",
  right_profile: "right_profile",
  left_profile: "left_profile",
  bottom: "bottom",
  video: "video",
} as const;
export type SlotKey = keyof typeof FIELD_NAMES;

export interface HealthResponse {
  ready: boolean;
  phase?: string;
  busy?: boolean;
  queued?: number;
  error?: string | null;
  max_image_mb?: number;
  max_video_mb?: number;
}
