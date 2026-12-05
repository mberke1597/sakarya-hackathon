// Saf TS (import yok): model/regions.py apply_tool() birebir portu. Node'da da çalışır.
export type V3 = [number, number, number];
export interface ToolLike { id: string; operation: string; vertices: number[]; weights: number[];
  direction?: V3; axis?: V3; rotation_axis?: V3; anchor?: V3; offsets?: V3[] }

/** Rodrigues: R = I + sinθ K + (1−cosθ) K², satır öncelikli 3×3. regions.py _rot() ile aynı. */
export function rotMat(axis: V3, deg: number): number[] {
  const n = Math.hypot(axis[0], axis[1], axis[2]); const x = axis[0] / n, y = axis[1] / n, z = axis[2] / n;
  const th = (deg * Math.PI) / 180, s = Math.sin(th), c = 1 - Math.cos(th);
  return [1 - c * (y * y + z * z), -s * z + c * x * y,  s * y + c * x * z,
           s * z + c * x * y, 1 - c * (x * x + z * z), -s * x + c * y * z,
          -s * y + c * x * z,  s * x + c * y * z, 1 - c * (x * x + y * y)];
}

/** `out` üzerinde yerinde (xyz dizili). value: mm | deg | percent. */
export function applyTool(out: Float32Array, t: ToolLike, value: number, scaleToMm = 1000): void {
  if (!value) return;
  const vs = t.vertices, ws = t.weights;
  if (t.operation === "translate" && t.direction) {
    const [dx, dy, dz] = t.direction, m = value / scaleToMm;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, f = m * ws[k];
      out[o] += dx * f; out[o + 1] += dy * f; out[o + 2] += dz * f; }
  } else if (t.operation === "widen" && t.axis && t.anchor) {
    const [ax, ay, az] = t.axis, [cx, cy, cz] = t.anchor, h = value / 2 / scaleToMm;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3;
      const sg = Math.sign((out[o] - cx) * ax + (out[o + 1] - cy) * ay + (out[o + 2] - cz) * az);
      const f = sg * h * ws[k]; out[o] += ax * f; out[o + 1] += ay * f; out[o + 2] += az * f; }
  } else if (t.operation === "rotate" && t.rotation_axis && t.anchor) {
    const [cx, cy, cz] = t.anchor;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, R = rotMat(t.rotation_axis, value * ws[k]);
      const px = out[o] - cx, py = out[o + 1] - cy, pz = out[o + 2] - cz;
      out[o]     = cx + R[0] * px + R[1] * py + R[2] * pz;
      out[o + 1] = cy + R[3] * px + R[4] * py + R[5] * pz;
      out[o + 2] = cz + R[6] * px + R[7] * py + R[8] * pz; }
  } else if (t.operation === "displace" && t.offsets) {
    const f = value / 100;                       // ağırlık kullanılmaz (offsets içinde)
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, q = t.offsets[k];
      out[o] += q[0] * f; out[o + 1] += q[1] * f; out[o + 2] += q[2] * f; }
  }
}

/** orig'den başla, araçları regions sırasıyla zincirle. */
export function applyAll(orig: Float32Array, out: Float32Array, tools: ToolLike[],
                         values: Record<string, number>, scaleToMm = 1000): void {
  out.set(orig);
  for (const t of tools) applyTool(out, t, values[t.id] ?? 0, scaleToMm);
}
