import { getJob } from "@/services/reconstructionApi";
import type { JobResponse } from "@/types/api";

export interface PollHandle { stop: () => void }

/** Terminal duruma (completed/failed) ulaşınca durur. Ağ hatalarında vazgeçmez: sunucu dönene kadar dener. */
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
      fails++;
      if (e instanceof Error && /bulunamad|404/i.test(e.message)) { stopped = true; onError(e); return; }
    }
    setTimeout(tick, fails ? Math.min(5000, intervalMs * (1 + fails)) : intervalMs);
  };
  tick();
  return { stop: () => { stopped = true; } };
}
