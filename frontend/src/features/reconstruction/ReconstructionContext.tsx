import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { SlotKey } from "@/types/api";
import { submitReconstruction } from "@/services/reconstructionApi";
import { resolveUrl } from "@/services/api";
import { pollJob, type PollHandle } from "./jobPolling";

export type AppStatus = "idle" | "uploading" | "processing" | "loading-model" | "ready" | "error";

interface State {
  status: AppStatus;
  jobStatus?: string;
  stage?: string;
  startedAt?: number;
  readyAt?: number;
  jobId?: string;
  modelUrl?: string;
  regionsUrl?: string;
  metaUrl?: string;
  error?: string;
  warnings: string[];
}
const initial: State = { status: "idle", warnings: [] };

interface Ctx extends State {
  files: Partial<Record<SlotKey, File>>;
  setFiles: (f: Partial<Record<SlotKey, File>>) => void;
  submit: () => Promise<void>;
  markReady: () => void;
  reset: () => void;
}
const C = createContext<Ctx | null>(null);
export const useReconstruction = () => {
  const v = useContext(C);
  if (!v) throw new Error("ReconstructionProvider eksik");
  return v;
};

export function ReconstructionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(initial);
  const [files, setFiles] = useState<Partial<Record<SlotKey, File>>>({});
  const poll = useRef<PollHandle | null>(null);
  const busy = useRef(false);

  useEffect(() => () => poll.current?.stop(), []);

  // Geliştirme/sunum: /reconstruction?job=<id> ile sunucudaki tamamlanmış bir işi yeniden aç (sayfa yenilense de).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("job");
    if (!id) return;
    let off = false;
    fetch(resolveUrl(`/jobs/${id}`)).then((r) => r.json()).then((job) => {
      if (off || job.status !== "completed" || !job.files) return;
      setState({
        ...initial, status: "loading-model", jobId: id, jobStatus: job.status, warnings: job.warnings ?? [],
        modelUrl: resolveUrl(job.files.model), regionsUrl: resolveUrl(job.files.regions),
        metaUrl: job.files.meta ? resolveUrl(job.files.meta) : undefined,
      });
    }).catch(() => {});
    return () => { off = true; };
  }, []);

  const submit = useCallback(async () => {
    if (busy.current) return; // tekrarlı gönderimi engelle
    busy.current = true;
    poll.current?.stop();
    setState({ ...initial, status: "uploading", startedAt: Date.now() });
    try {
      const r = await submitReconstruction(files);
      setState((s) => ({ ...s, status: "processing", jobId: r.job_id, jobStatus: r.status }));
      poll.current = pollJob(
        r.job_id,
        (job) => {
          if (job.status === "completed" && job.files) {
            busy.current = false;
            setState((s) => ({
              ...s, status: "loading-model", jobStatus: job.status, warnings: job.warnings ?? [],
              modelUrl: resolveUrl(job.files!.model), regionsUrl: resolveUrl(job.files!.regions),
              metaUrl: job.files!.meta ? resolveUrl(job.files!.meta) : undefined,
            }));
          } else if (job.status === "failed") {
            busy.current = false;
            setState((s) => ({ ...s, status: "error", jobStatus: job.status, error: job.error ?? "İşlem başarısız oldu.", warnings: job.warnings ?? [] }));
          } else {
            setState((s) => ({ ...s, jobStatus: job.status, stage: job.stage, warnings: job.warnings ?? s.warnings }));
          }
        },
        (e) => { busy.current = false; setState((s) => ({ ...s, status: "error", error: e.message })); },
      );
    } catch (e) {
      busy.current = false;
      setState((s) => ({ ...s, status: "error", error: (e as Error).message }));
    }
  }, [files]);

  const markReady = useCallback(() => {
    setState((s) => (s.readyAt ? s : { ...s, status: "ready", readyAt: Date.now() }));
  }, []);

  const reset = useCallback(() => {
    poll.current?.stop();
    busy.current = false;
    setFiles({}); // dosya referanslarını temizle (gizlilik)
    setState(initial);
  }, []);

  return <C.Provider value={{ ...state, files, setFiles, submit, markReady, reset }}>{children}</C.Provider>;
}
