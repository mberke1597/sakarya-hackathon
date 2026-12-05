import type { JobResponse, ReconstructResponse, SlotKey } from "@/types/api";
import { FIELD_NAMES } from "@/types/api";
import { request } from "./api";

export async function submitReconstruction(files: Partial<Record<SlotKey, File>>): Promise<ReconstructResponse> {
  const form = new FormData();
  (Object.keys(FIELD_NAMES) as SlotKey[]).forEach((k) => {
    const f = files[k];
    if (f) form.append(FIELD_NAMES[k], f);
  });
  // Content-Type elle ayarlanmaz: tarayıcı boundary'yi ekler.
  return request<ReconstructResponse>("/reconstruct", { method: "POST", body: form });
}

export function getJob(id: string): Promise<JobResponse> {
  return request<JobResponse>(`/jobs/${encodeURIComponent(id)}`);
}
