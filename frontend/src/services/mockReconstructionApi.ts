// YALNIZCA geliştirme: backend olmadan job akışını simüle eder.
import type { JobResponse, ReconstructResponse, SlotKey } from "@/types/api";

const started = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function submitReconstruction(_files: Partial<Record<SlotKey, File>>): Promise<ReconstructResponse> {
  await sleep(600);
  const id = `mock-${Date.now()}`;
  started.set(id, Date.now());
  return { job_id: id, status: "queued" };
}

export async function getJob(id: string): Promise<JobResponse> {
  await sleep(200);
  const t = Date.now() - (started.get(id) ?? 0);
  if (t < 1500) return { job_id: id, status: "queued" };
  if (t < 5000) {
    const stages = ["p1_validate", "p2_preprocess", "p3_fit", "p4_nose", "p5_texture", "p6_export"];
    return { job_id: id, status: "processing", stage: stages[Math.min(5, Math.floor(((t - 1500) / 3500) * 6))] };
  }
  return {
    job_id: id,
    status: "completed",
    files: { model: "/samples/model.glb", regions: "/samples/regions.json", meta: "/samples/meta.json" },
    warnings: ["Mock veri: bu model gerçek bir yüz rekonstrüksiyonu değildir."],
  };
}
