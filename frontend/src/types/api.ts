// ÖNERİLEN sözleşme (Phase 0) — backend ekibiyle kesinleştirilmeli.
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
}

/** Multipart alan adları (backend ile birebir eşleşmeli). */
export const FIELD_NAMES = {
  front: "front",
  right_45: "right_45",
  left_45: "left_45",
  right_profile: "right_profile",
  left_profile: "left_profile",
  video: "video",
} as const;
export type SlotKey = keyof typeof FIELD_NAMES;
