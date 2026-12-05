import * as THREE from "three";
import type { NoseToolRegion } from "@/types/model";

/**
 * Referans: model/regions.py apply_tool(). Araçlar sırayla, önceki aracın sonucu üzerinde uygulanır.
 *  translate: p += direction * (value / scale_to_mm) * w          (direction normalize EDİLMEZ)
 *  widen:     p += sign((p - anchor)·axis) * axis * (value / 2 / scale_to_mm) * w   (np.sign: 0 -> 0)
 *  rotate:    p = anchor + R(rotation_axis, value * w) (p - anchor)
 *  displace:  p += offsets * (value / 100)                        (ağırlık uygulanmaz)
 * orig'den başlar, geometry'nin konum ve normallerini günceller. orig değiştirilmez.
 */
export function applyTools(
  orig: Float32Array,
  geometry: THREE.BufferGeometry,
  tools: NoseToolRegion[],
  values: Record<string, number>,
  scaleToMm: number,
) {
  const attr = geometry.getAttribute("position") as THREE.BufferAttribute;
  const out = attr.array as Float32Array;
  out.set(orig);
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const n = out.length / 3;

  for (const t of tools) {
    const value = values[t.id] ?? 0;
    if (value === 0) continue;
    const idx = t.vertices, w = t.weights;
    const ok = (i: number) => i >= 0 && i < n;

    if (t.operation === "translate" && t.direction) {
      dir.fromArray(t.direction);
      const m = value / scaleToMm;
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k]; if (!ok(i)) continue;
        const o = i * 3, s = m * w[k];
        out[o] += dir.x * s; out[o + 1] += dir.y * s; out[o + 2] += dir.z * s;
      }
    } else if (t.operation === "widen" && t.axis && t.anchor) {
      axis.fromArray(t.axis);
      anchor.fromArray(t.anchor);
      const m = value / 2 / scaleToMm;
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k]; if (!ok(i)) continue;
        const o = i * 3;
        const d = (out[o] - anchor.x) * axis.x + (out[o + 1] - anchor.y) * axis.y + (out[o + 2] - anchor.z) * axis.z;
        const s = Math.sign(d) * m * w[k];
        out[o] += axis.x * s; out[o + 1] += axis.y * s; out[o + 2] += axis.z * s;
      }
    } else if (t.operation === "rotate" && t.rotation_axis && t.anchor) {
      axis.fromArray(t.rotation_axis).normalize();
      anchor.fromArray(t.anchor);
      const rad = THREE.MathUtils.degToRad(value);
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k]; if (!ok(i)) continue;
        const o = i * 3;
        q.setFromAxisAngle(axis, rad * w[k]);
        v.set(out[o], out[o + 1], out[o + 2]).sub(anchor).applyQuaternion(q).add(anchor);
        out[o] = v.x; out[o + 1] = v.y; out[o + 2] = v.z;
      }
    } else if (t.operation === "displace" && t.offsets) {
      const f = value / 100;
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k]; if (!ok(i)) continue;
        const o = i * 3, off = t.offsets[k];
        out[o] += off[0] * f; out[o + 1] += off[1] * f; out[o + 2] += off[2] * f;
      }
    }
  }
  attr.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}
