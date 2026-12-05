import * as THREE from "three";
import type { NoseToolRegion } from "@/types/model";

const MM_DEADZONE = 0.001; // widen: merkez çizgisinde yırtılmayı önlemek için (m)

/**
 * orig'den başlayarak tüm araçları uygular; target geometry'sinin konum ve normallerini günceller.
 * Orijinal dizi değiştirilmez. values: araç id -> değer (mm/deg), orijinale göre offset.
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

  for (const t of tools) {
    const value = values[t.id] ?? 0;
    if (value === 0) continue;
    anchor.fromArray(t.anchor);
    const metres = value / scaleToMm;
    if (t.operation === "translate" && t.direction) {
      const d = new THREE.Vector3().fromArray(t.direction).normalize();
      t.vertices.forEach((i, k) => {
        const w = t.weights[k], o = i * 3;
        out[o] += d.x * metres * w; out[o + 1] += d.y * metres * w; out[o + 2] += d.z * metres * w;
      });
    } else if (t.operation === "rotate" && t.rotation_axis) {
      axis.fromArray(t.rotation_axis).normalize();
      t.vertices.forEach((i, k) => {
        const o = i * 3;
        q.setFromAxisAngle(axis, THREE.MathUtils.degToRad(value) * t.weights[k]);
        v.set(out[o], out[o + 1], out[o + 2]).sub(anchor).applyQuaternion(q).add(anchor);
        out[o] = v.x; out[o + 1] = v.y; out[o + 2] = v.z;
      });
    } else if (t.operation === "widen" && t.axis) {
      const a = new THREE.Vector3().fromArray(t.axis).normalize();
      t.vertices.forEach((i, k) => {
        const o = i * 3;
        v.set(out[o], out[o + 1], out[o + 2]);
        const side = THREE.MathUtils.clamp(v.clone().sub(anchor).dot(a) / MM_DEADZONE, -1, 1);
        const s = side * (metres / 2) * t.weights[k];
        out[o] += a.x * s; out[o + 1] += a.y * s; out[o + 2] += a.z * s;
      });
    }
  }
  attr.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}
