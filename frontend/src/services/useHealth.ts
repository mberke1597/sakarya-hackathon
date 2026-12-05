import { useEffect, useState } from "react";
import { getHealth } from "./reconstructionApi";
import type { HealthResponse } from "@/types/api";

export type HealthState = { kind: "checking" } | { kind: "offline" } | { kind: "loading"; phase?: string } | { kind: "error"; message: string } | { kind: "ready"; busy: boolean };

/** /health'i periyodik yoklar; model hazır olana kadar "Model hazırlanıyor…" gösterilir. */
export function useHealth(intervalMs = 3000): HealthState {
  const [s, setS] = useState<HealthState>({ kind: "checking" });
  useEffect(() => {
    let off = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      let next: HealthState;
      try {
        const h: HealthResponse = await getHealth();
        next = h.ready ? { kind: "ready", busy: !!h.busy }
          : h.phase === "error" ? { kind: "error", message: h.error ?? "Sunucu hata durumunda." }
          : { kind: "loading", phase: h.phase };
      } catch { next = { kind: "offline" }; }
      if (off) return;
      setS(next);
      timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => { off = true; clearTimeout(timer); };
  }, [intervalMs]);
  return s;
}
