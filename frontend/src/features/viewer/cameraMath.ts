import * as THREE from "three";
import type { CameraPresetId, RegionsFile } from "@/types/model";

export function parseAxis(s: string): THREE.Vector3 {
  const sign = s.startsWith("-") ? -1 : 1;
  const c = s.replace(/[+-]/, "").toUpperCase();
  return new THREE.Vector3(c === "X" ? sign : 0, c === "Y" ? sign : 0, c === "Z" ? sign : 0);
}

/** Hedefe göre kamera yön vektörü (birim). Axes regions.json'dan okunur. */
export function presetDirection(id: CameraPresetId, axes: RegionsFile["axes"]): THREE.Vector3 {
  const fwd = parseAxis(axes.forward), up = parseAxis(axes.up), right = parseAxis(axes.right);
  const ang = { front: 0, right_45: 45, left_45: -45, right_profile: 90, left_profile: -90, bottom: 0 }[id];
  if (id === "bottom") return up.clone().multiplyScalar(-0.98).add(fwd.clone().multiplyScalar(0.2)).normalize();
  const a = THREE.MathUtils.degToRad(ang);
  return fwd.clone().multiplyScalar(Math.cos(a)).add(right.clone().multiplyScalar(Math.sin(a))).normalize();
}
