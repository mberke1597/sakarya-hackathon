import type { NoseToolRegion } from "@/types/model";

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Sunucudaki düzenlenmemiş, dokulu modeli (model.glb) olduğu gibi indirir (F12). */
export async function downloadUrl(url: string, name: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`İndirilemedi (${res.status})`);
  downloadBlob(await res.blob(), name);
}

export interface MeasureRow { id: string; label: string; unit: string; before?: number; after?: number }

/** Yapılan değişikliklerin makine okunur özeti (burun-degisiklikler.json). */
export function buildChangesJson(o: {
  jobId?: string;
  tools: NoseToolRegion[];
  values: Record<string, number>;
  scaleToMm: number;
  measurements?: MeasureRow[];
}) {
  const val = (t: NoseToolRegion) => Math.min(t.range[1], Math.max(t.range[0], o.values[t.id] ?? 0));
  return {
    schema: "nose-edit/1",
    job_id: o.jobId ?? null,
    created_at: new Date().toISOString(),
    units: { mm: "mm", deg: "derece", percent: "yüzde", model: "m", scale_to_mm: o.scaleToMm },
    tools: o.tools.map((t) => ({ id: t.id, label: t.label, unit: t.unit, value: val(t), range: t.range })),
    changed: o.tools.filter((t) => Math.abs(val(t)) > 1e-9).map((t) => t.id),
    measurements: (o.measurements ?? []).map((m) => ({
      id: m.id, label: m.label, unit: m.unit, before: m.before ?? null, after: m.after ?? null,
      delta: m.before != null && m.after != null ? +(m.after - m.before).toFixed(2) : null,
    })),
  };
}

export function downloadJson(obj: unknown, name = "burun-degisiklikler.json") {
  downloadBlob(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }), name);
}
