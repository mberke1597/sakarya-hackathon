import { type ElementRef, useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { OrbitControls } from "@react-three/drei";
import * as THREE from "three";

/** İki tuvalin kamerasını eşleyen paylaşımlı durum (React durumu değil; her karede okunur). */
export interface CamSync {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  /** Şu an kullanıcı tarafından sürüklenen tuval; null: hazır görünüm animasyonu (her iki tuval aynı animasyonu kendi çalıştırır). */
  owner: string | null;
  rev: number;
}
export const makeSync = (): CamSync => ({ pos: new THREE.Vector3(), target: new THREE.Vector3(), owner: null, rev: 0 });

/** Çift yönlü: kullanıcı hangi tuvali sürüklüyorsa onun kamerası yazar, diğeri kopyalar. */
export function SyncCamera({ id, sync }: { id: string; sync: CamSync }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as ElementRef<typeof OrbitControls> | null;
  const seen = useRef(-1);

  useEffect(() => {
    if (!controls) return;
    const start = () => { sync.owner = id; };
    controls.addEventListener("start", start);
    return () => controls.removeEventListener("start", start);
  }, [controls, id, sync]);

  useFrame(() => {
    if (!controls) return;
    if (sync.owner === id) {
      if (camera.position.distanceToSquared(sync.pos) > 1e-12 || controls.target.distanceToSquared(sync.target) > 1e-12) {
        sync.pos.copy(camera.position);
        sync.target.copy(controls.target);
        seen.current = ++sync.rev;
      }
    } else if (sync.owner !== null && sync.rev !== seen.current) {
      camera.position.copy(sync.pos);
      controls.target.copy(sync.target);
      controls.update();
      seen.current = sync.rev;
    }
  });
  return null;
}
