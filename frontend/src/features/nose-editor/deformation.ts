import * as THREE from "three";
import type { NoseToolRegion } from "@/types/model";
import { applyAll } from "./deformCore";

/** Yüklemede bir kez: orijinal konum/normal ve deforme edilmemiş mesh'in hesaplanmış normalleri. */
export interface DeformBase { pos: Float32Array; normal: Float32Array | null; baseNormal: Float32Array }

export function makeBase(geometry: THREE.BufferGeometry): DeformBase {
  const pos = (geometry.getAttribute("position").array as Float32Array).slice();
  const n = geometry.getAttribute("normal");
  const normal = n ? (n.array as Float32Array).slice() : null;
  geometry.computeVertexNormals();
  const baseNormal = (geometry.getAttribute("normal").array as Float32Array).slice();
  if (normal) (geometry.getAttribute("normal").array as Float32Array).set(normal);
  return { pos, normal, baseNormal };
}

/**
 * Konumları regions.py apply_tool() ile günceller. Normaller: orijinal GLB normali + (yeni − taban) hesaplanmış fark;
 * böylece değer 0 iken görüntü orijinalle aynıdır (dikiş/ışık farkı yok).
 */
export function applyTools(
  base: DeformBase,
  geometry: THREE.BufferGeometry,
  tools: NoseToolRegion[],
  values: Record<string, number>,
  scaleToMm: number,
) {
  const pa = geometry.getAttribute("position") as THREE.BufferAttribute;
  const out = pa.array as Float32Array;
  const na = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const nout = na.array as Float32Array;
  const clamped: Record<string, number> = {};
  for (const t of tools) {
    const v = values[t.id] ?? 0;
    clamped[t.id] = Math.min(t.range[1], Math.max(t.range[0], v));
  }
  applyAll(base.pos, out, tools as never, clamped, scaleToMm);
  pa.needsUpdate = true;
  if (!tools.some((t) => clamped[t.id])) {
    nout.set(base.normal ?? base.baseNormal);
  } else {
    geometry.computeVertexNormals(); // nout şimdi hesaplanmış normaller
    const o = base.normal;
    for (let i = 0; i < nout.length; i += 3) {
      let x = nout[i] - base.baseNormal[i], y = nout[i + 1] - base.baseNormal[i + 1], z = nout[i + 2] - base.baseNormal[i + 2];
      if (o) { x += o[i]; y += o[i + 1]; z += o[i + 2]; } else { x += base.baseNormal[i]; y += base.baseNormal[i + 1]; z += base.baseNormal[i + 2]; }
      const l = Math.hypot(x, y, z) || 1;
      nout[i] = x / l; nout[i + 1] = y / l; nout[i + 2] = z / l;
    }
  }
  na.needsUpdate = true;
  geometry.computeBoundingSphere();
}
