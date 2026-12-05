import type { Anchor, MeasurementLine, Vec3 } from "@/types/model";

export interface MeasureItem {
  id: string;
  label: string;
  unit: "mm" | "°";
  value: number;
  /** Çizgi noktaları (model uzayı, metre): mesafe için 2, açı için 3 (uç, tepe, uç). */
  pts: Vec3[];
  /** meta.json measurements anahtarı */
  metaKey: string;
  view?: string;
}

type Pt = [number, number, number];

/**
 * backend/regions.py measurements() ile aynı tanımlar: mesafeler 3B, uç çıkıklığı (Goode) kanat izi ortası → pronasale
 * sagital (Y-Z) uzunluk, açılar Y-Z düzleminde.
 */
export function computeMeasure(
  pos: ArrayLike<number>,
  anchors: Record<string, Anchor> | undefined,
  lines: MeasurementLine[] | undefined,
  scaleToMm: number,
): MeasureItem[] {
  if (!anchors || !lines) return [];
  const P = (k: string): Pt | undefined => {
    const a = anchors[k];
    if (!a) return undefined;
    if (a.vertex >= 0 && a.vertex * 3 + 2 < pos.length) return [pos[a.vertex * 3], pos[a.vertex * 3 + 1], pos[a.vertex * 3 + 2]];
    return a.position;
  };
  const out: MeasureItem[] = [];
  for (const l of lines) {
    if (l.angle) {
      const [a, b, c] = l.angle.map(P);
      if (!a || !b || !c) continue;
      const u = [a[1] - b[1], a[2] - b[2]], v = [c[1] - b[1], c[2] - b[2]];
      const cos = (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])) || 1);
      out.push({ id: l.id, label: l.label, unit: "°", value: (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI, pts: [a, b, c], metaKey: `${l.id}_deg`, view: l.view });
    } else if (l.from && l.to) {
      let a = P(l.from);
      const b = P(l.to);
      if (l.id === "tip_projection") {
        const L = P("alar_crease_L"), R = P("alar_crease_R");
        if (L && R) a = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2, (L[2] + R[2]) / 2];
        if (!a || !b) continue;
        out.push({ id: l.id, label: l.label, unit: "mm", value: Math.hypot(b[1] - a[1], b[2] - a[2]) * scaleToMm, pts: [a, b], metaKey: `${l.id}_mm`, view: l.view });
        continue;
      }
      if (!a || !b) continue;
      out.push({ id: l.id, label: l.label, unit: "mm", value: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * scaleToMm, pts: [a, b], metaKey: `${l.id}_mm`, view: l.view });
    }
  }
  return out;
}

const nf = (d: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtMeasure = (v: number, unit: string) => `${nf(1).format(v)}${unit === "°" ? "°" : " mm"}`;
export const fmtDelta = (d: number, unit: string) => `${d > 0.049 ? "+" : d < -0.049 ? "−" : ""}${nf(1).format(Math.abs(d))}${unit === "°" ? "°" : " mm"}`;

export interface MeasureRow { id: string; label: string; unit: string; before?: number; after?: number }
export function mergeRows(before: MeasureItem[], after: MeasureItem[]): MeasureRow[] {
  const src = after.length ? after : before;
  return src.map((m) => ({
    id: m.id, label: m.label, unit: m.unit,
    before: before.find((b) => b.id === m.id)?.value,
    after: after.find((b) => b.id === m.id)?.value,
  }));
}
