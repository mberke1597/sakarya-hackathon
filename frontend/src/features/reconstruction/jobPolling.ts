import { getJob } from "@/services/reconstructionApi";
import type { JobResponse } from "@/types/api";

export interface PollHandle { stop: () => void }

/** Terminal duruma (completed/failed) ulaşınca durur. Ağ hatalarında 5 ardışık denemeye kadar tekrar dener. */
export function pollJob(
  id: string,
  onUpdate: (j: JobResponse) => void,
  onError: (e: Error) => void,
  intervalMs = 1500,
): PollHandle {
  let stopped = false;
  let fails = 0;
  const tick = async () => {
    if (stopped) return;
    try {
      const job = await getJob(id);
      if (stopped) return;
      fails = 0;
      onUpdate(job);
      if (job.status === "completed" || job.status === "failed") return;
    } catch (e) {
      if (++fails >= 5) { stopped = true; onError(e as Error); return; }
    }
    setTimeout(tick, intervalMs);
  };
  tick();
  return { stop: () => { stopped = true; } };
}
