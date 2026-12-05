import { type ElementRef, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { CameraPresetId, NoseToolRegion, RegionsFile, Vec3 } from "@/types/model";
import { applyTools, makeBase } from "@/features/nose-editor/deformation";
import { presetDirection } from "./cameraMath";

export interface Bounds { center: THREE.Vector3; radius: number }
export interface CameraRequest { preset: CameraPresetId; nonce: number; focus?: Vec3 }
/** Düzenlenmiş modeli GLB olarak verir. */
export type ExportFn = () => Promise<ArrayBuffer>;

interface HeadProps {
  url: string;
  tools: NoseToolRegion[];
  values: Record<string, number>;
  scaleToMm: number;
  onLoaded: (b: Bounds) => void;
  exportRef?: { current: ExportFn | null };
}

function Head({ url, tools, values, scaleToMm, onLoaded, exportRef }: HeadProps) {
  const gltf = useGLTF(url);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf]);
  const mesh = useMemo(() => {
    let found: THREE.Mesh | undefined, first: THREE.Mesh | undefined;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      first ??= m;
      if (m.name === "head") found = m;
    });
    const m = found ?? first;
    if (m) m.geometry = m.geometry.clone(); // orijinal GLB geometrisine dokunma
    return m;
  }, [scene]);
  const orig = useMemo(() => (mesh ? makeBase(mesh.geometry) : undefined), [mesh]);

  useLayoutEffect(() => {
    if (!mesh) return;
    mesh.geometry.computeBoundingSphere();
    const s = mesh.geometry.boundingSphere!;
    onLoaded({ center: s.center.clone(), radius: s.radius });
  }, [mesh]);

  useLayoutEffect(() => {
    if (mesh && orig) applyTools(orig, mesh.geometry, tools, values, scaleToMm);
  }, [mesh, orig, tools, values, scaleToMm]);

  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = () =>
      new Promise<ArrayBuffer>((res, rej) =>
        new GLTFExporter().parse(scene, (r) => res(r as ArrayBuffer), rej, { binary: true }));
    return () => { exportRef.current = null; };
  }, [scene, exportRef]);

  // Yalnızca kendi klonladığımız geometriyi serbest bırak. Materyal/texture ve önbellek useGLTF'e aittir;
  // burada silmek StrictMode'da (effect iki kez çalışır) modelin kaybolup yeniden yüklenmesine yol açıyordu.
  useEffect(() => () => { mesh?.geometry.dispose(); }, [mesh]);
  return <primitive object={scene} />;
}

function CameraRig({ bounds, axes, request }: { bounds?: Bounds; axes?: RegionsFile["axes"]; request?: CameraRequest }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as ElementRef<typeof OrbitControls> | null;
  const anim = useRef<{ from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!bounds || !axes || !controls) return;
    const preset = request?.preset ?? "front";
    // Araç seçildiyse burun bölgesine odaklan ve yaklaş; aksi halde tüm kafa.
    const target = request?.focus ? new THREE.Vector3().fromArray(request.focus) : bounds.center.clone();
    const dist = bounds.radius * (request?.focus ? 1.6 : 3.2);
    const to = target.clone().add(presetDirection(preset, axes).multiplyScalar(dist));
    if (first.current) { controls.target.copy(target); camera.position.copy(to); controls.update(); first.current = false; return; }
    anim.current = { from: camera.position.clone(), to, tFrom: controls.target.clone(), tTo: target, t: 0 };
  }, [bounds, axes, request?.nonce, controls]);

  useFrame((_, dt) => {
    const a = anim.current;
    if (!a || !controls) return;
    a.t = Math.min(1, a.t + dt / 0.6);
    const e = a.t * a.t * (3 - 2 * a.t);
    const tgt = a.tFrom.clone().lerp(a.tTo, e);
    const from = a.from.clone().sub(a.tFrom), to = a.to.clone().sub(a.tTo);
    const len = THREE.MathUtils.lerp(from.length(), to.length(), e);
    const rot = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
    const part = new THREE.Quaternion().slerp(rot, e);
    controls.target.copy(tgt);
    camera.position.copy(from.normalize().applyQuaternion(part).multiplyScalar(len).add(tgt));
    controls.update();
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

interface Props extends Omit<HeadProps, "onLoaded"> {
  bounds?: Bounds;
  axes?: RegionsFile["axes"];
  request?: CameraRequest;
  onLoaded: (b: Bounds) => void;
}

export function ViewerCanvas({ bounds, axes, request, ...head }: Props) {
  return (
    <Canvas camera={{ position: [0, 0, 0.5], fov: 35, near: 0.01, far: 20 }} dpr={[1, 2]}>
      <color attach="background" args={["#0c1719"]} />
      {/* Yerel ışıklar: ağdan HDR indirmez (çevrimdışı çalışır) */}
      <hemisphereLight args={["#ffffff", "#445066", 1.1]} />
      <directionalLight position={[1, 1.5, 2]} intensity={2.2} />
      <directionalLight position={[-2, 0.5, 1.5]} intensity={0.9} />
      <directionalLight position={[0, 1, -2]} intensity={0.5} />
      <Suspense fallback={null}><Head {...head} /></Suspense>
      <OrbitControls makeDefault enableDamping />
      <CameraRig bounds={bounds} axes={axes} request={request} />
    </Canvas>
  );
}
