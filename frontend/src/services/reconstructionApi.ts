import type { HealthResponse, JobResponse, ReconstructResponse, SlotKey } from "@/types/api";
import { FIELD_NAMES } from "@/types/api";
import { request } from "./api";

export type Quality = "high" | "fast";

export async function submitReconstruction(files: Partial<Record<SlotKey, File>>, quality?: Quality): Promise<ReconstructResponse> {
  const form = new FormData();
  if (quality) form.append("quality", quality);
  (Object.keys(FIELD_NAMES) as SlotKey[]).forEach((k) => {
    const f = files[k];
    if (f) form.append(FIELD_NAMES[k], f);
  });
  // Content-Type elle ayarlanmaz: tarayıcı boundary'yi ekler.
  return request<ReconstructResponse>("/reconstruct", { method: "POST", body: form });
}

export const cancelJob = (id: string) => request<{ cancelled: boolean }>(`/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" });
export const getJob = (id: string) => request<JobResponse>(`/jobs/${encodeURIComponent(id)}`);
export const getHealth = () => request<HealthResponse>("/health");
