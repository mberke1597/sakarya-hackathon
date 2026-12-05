import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { fetchMeta, fetchRegions } from "@/services/fileUrls";
import type { MetaFile, RegionsFile } from "@/types/model";

type Values = Record<string, number>;

interface Editor {
  regions?: RegionsFile;
  meta?: MetaFile;
  scaleToMm: number;
  error?: string;
  values: Values;
  history: Values[];
  activeId?: string;
  setActiveId: (id?: string) => void;
  setValue: (id: string, v: number) => void;
  checkpoint: () => void;
  undo: () => void;
  resetTool: (id: string) => void;
  resetAll: () => void;
  canUndo: boolean;
}

const C = createContext<Editor | null>(null);
export const useEditor = () => {
  const v = useContext(C);
  if (!v) throw new Error("EditorProvider eksik");
  return v;
};

const KEY = (jobId: string) => `nose-edits:${jobId}`;
const readStored = (jobId?: string): Values => {
  if (!jobId) return {};
  try {
    const o = JSON.parse(sessionStorage.getItem(KEY(jobId)) ?? "{}");
    return o && typeof o === "object" ? o : {};
  } catch { return {}; }
};

/** Düzenleme durumu (araç değerleri, geri alma) sayfalar arasında korunur: düzenleyici ↔ karşılaştırma. */
export function EditorProvider({ children }: { children: ReactNode }) {
  const { regionsUrl, metaUrl, jobId } = useReconstruction();
  const [regions, setRegions] = useState<RegionsFile>();
  const [meta, setMeta] = useState<MetaFile>();
  const [error, setError] = useState<string>();
  const [values, setValues] = useState<Values>({});
  const [history, setHistory] = useState<Values[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const jobRef = useRef(jobId);
  jobRef.current = jobId;

  useEffect(() => {
    setRegions(undefined); setMeta(undefined); setError(undefined);
    setHistory([]); setActiveId(undefined);
    setValues(regionsUrl ? readStored(jobId) : {});
    if (!regionsUrl) return;
    let off = false;
    fetchRegions(regionsUrl).then((r) => !off && setRegions(r)).catch((e) => !off && setError(e.message));
    if (metaUrl) fetchMeta(metaUrl).then((m) => !off && setMeta(m));
    return () => { off = true; };
  }, [regionsUrl, metaUrl, jobId]);

  // Yenilemede korunsun diye oturum depolamasına yaz (yalnızca değerler değişince).
  useEffect(() => {
    const id = jobRef.current;
    if (!id) return;
    try {
      if (Object.values(values).some((x) => x)) sessionStorage.setItem(KEY(id), JSON.stringify(values));
      else sessionStorage.removeItem(KEY(id));
    } catch { /* depolama kapalı olabilir */ }
  }, [values]);

  const scaleToMm = meta?.scale_to_mm || 1000;
  /** Slider sürüklemesi başlamadan önce çağrılır: tek geri alma adımı. */
  const checkpoint = useCallback(() => setHistory((h) => [...h, values]), [values]);
  const setValue = useCallback((id: string, v: number) => setValues((s) => ({ ...s, [id]: v })), []);
  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length) return h;
      setValues(h[h.length - 1]);
      return h.slice(0, -1);
    });
  }, []);
  const resetTool = useCallback((id: string) => { setHistory((h) => [...h, values]); setValues((s) => ({ ...s, [id]: 0 })); }, [values]);
  const resetAll = useCallback(() => { setHistory((h) => (Object.values(values).some((x) => x) ? [...h, values] : h)); setValues({}); }, [values]);

  const value = useMemo<Editor>(() => ({
    regions, meta, scaleToMm, error, values, history, activeId, setActiveId, setValue, checkpoint, undo, resetTool, resetAll,
    canUndo: history.length > 0,
  }), [regions, meta, scaleToMm, error, values, history, activeId, setValue, checkpoint, undo, resetTool, resetAll]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
