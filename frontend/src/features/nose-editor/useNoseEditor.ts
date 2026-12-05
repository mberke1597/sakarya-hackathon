import { useCallback, useEffect, useState } from "react";
import { fetchMeta, fetchRegions } from "@/services/fileUrls";
import type { RegionsFile } from "@/types/model";

type Values = Record<string, number>;

export function useNoseEditor(regionsUrl?: string, metaUrl?: string) {
  const [regions, setRegions] = useState<RegionsFile>();
  const [scaleToMm, setScaleToMm] = useState(1000);
  const [error, setError] = useState<string>();
  const [values, setValues] = useState<Values>({});
  const [history, setHistory] = useState<Values[]>([]);

  useEffect(() => {
    if (!regionsUrl) return;
    let off = false;
    fetchRegions(regionsUrl).then((r) => !off && setRegions(r)).catch((e) => !off && setError(e.message));
    if (metaUrl) fetchMeta(metaUrl).then((m) => !off && m.scale_to_mm && setScaleToMm(m.scale_to_mm));
    return () => { off = true; };
  }, [regionsUrl, metaUrl]);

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

  return { regions, scaleToMm, error, values, setValue, checkpoint, undo, resetTool, resetAll, canUndo: history.length > 0 };
}
