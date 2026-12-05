import * as THREE from "three";

/** Geometry/material/texture nesnelerini serbest bırakır. */
export function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((mat) => {
      Object.values(mat).forEach((v) => { if (v instanceof THREE.Texture) v.dispose(); });
      mat.dispose();
    });
  });
}
