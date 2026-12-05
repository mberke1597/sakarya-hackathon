import { type ElementRef, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { Anchor, CameraPresetId, MeasurementLine, NoseToolRegion, RegionsFile, Vec3 } from "@/types/model";
import { computeMeasure, type MeasureItem } from "@/features/compare/measurements";
import { MeasureOverlay } from "@/features/compare/MeasureOverlay";
import { fillHeat } from "@/features/compare/heatmap";
import { applyTools, makeBase, type DeformBase } from "@/features/nose-editor/deformation";
import { presetDirection } from "./cameraMath";
import { type CamSync, SyncCamera } from "./cameraSync";

export interface Bounds { center: THREE.Vector3; radius: number; vertexCount: number }
export interface CameraRequest { preset: CameraPresetId; nonce: number; focus?: Vec3 }
/** Düzenlenmiş modeli GLB olarak verir. */
export type ExportFn = () => Promise<ArrayBuffer>;
/** Pafta (çoklu görünüm PNG) için: yüklenen kafa nesneleri. */
export interface HeadObject { scene: THREE.Object3D; mesh: THREE.Mesh; base: DeformBase }

interface HeadProps {
  url: string;
  tools: NoseToolRegion[];
  values: Record<string, number>;
  scaleToMm: number;
  onLoaded: (b: Bounds) => void;
  exportRef?: { current: ExportFn | null };
  onObject?: (o: HeadObject | null) => void;
  /** Karşılaştırma: ölçüm çizgileri, ölçüm değerleri geri bildirimi, fark haritası */
  anchors?: Record<string, Anchor>;
  lines?: MeasurementLine[];
  measure?: boolean;
  measureTone?: "before" | "after";
  /** Yalnızca bu görünüme ait çizgiler çizilir (örtüşmeyi önler). */
  measureView?: string;
  onMeasure?: (items: MeasureItem[]) => void;
  heatmap?: boolean;
  onHeat?: (h: { range: number; observed: number }) => void;
}

function Head({ url, tools, values, scaleToMm, onLoaded, exportRef, onObject, anchors, lines, measure, measureTone = "after", measureView, onMeasure, heatmap, onHeat }: HeadProps) {
  const cb = useRef({ onMeasure, onHeat });
  cb.current = { onMeasure, onHeat };
  const [items, setItems] = useState<MeasureItem[]>([]);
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
    if (m) {
      m.geometry = m.geometry.clone(); // orijinal GLB geometrisine dokunma
      // İki Head (öncesi/sonrası) aynı useGLTF önbelleğini paylaşır: materyali kopyala (doku paylaşılır).
      m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
      // Fotoğraf dokusu gerçek ışığı zaten içerir: mat cilt, metal yok, ton eşleme yok (sRGB doğrudan).
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats as THREE.MeshStandardMaterial[]) {
        if (mat.map) { mat.map = mat.map.clone(); mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.anisotropy = 8; mat.map.needsUpdate = true; }
        mat.metalness = 0; mat.roughness = 1; mat.envMapIntensity = 0; mat.needsUpdate = true;
      }
    }
    return m;
  }, [scene]);
  const orig = useMemo(() => (mesh ? makeBase(mesh.geometry) : undefined), [mesh]);

  useLayoutEffect(() => {
    if (!mesh) return;
    mesh.geometry.computeBoundingSphere();
    const s = mesh.geometry.boundingSphere!;
    onLoaded({ center: s.center.clone(), radius: s.radius, vertexCount: mesh.geometry.getAttribute("position").count });
  }, [mesh]);

  // Fark haritası: aynı konum/indeks dizilerini paylaşan, kendi renk özniteliği olan ayrı geometri (GLB'ye girmez).
  const heat = useMemo(() => {
    if (!mesh || !heatmap) return undefined;
    const g = new THREE.BufferGeometry();
    const pa = mesh.geometry.getAttribute("position");
    g.setAttribute("position", pa);
    g.setAttribute("normal", mesh.geometry.getAttribute("normal"));
    g.setIndex(mesh.geometry.index);
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pa.count * 3), 3));
    return g;
  }, [mesh, heatmap]);
  const heatMat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true }), []);

  useLayoutEffect(() => {
    if (!mesh || !orig) return;
    applyTools(orig, mesh.geometry, tools, values, scaleToMm);
    const pos = mesh.geometry.getAttribute("position").array as Float32Array;
    if (anchors && lines && (measure || cb.current.onMeasure)) {
      const m = computeMeasure(pos, anchors, lines, scaleToMm);
      setItems(m);
      cb.current.onMeasure?.(m);
    }
    if (heat) {
      const h = fillHeat(orig.pos, pos, scaleToMm, heat.getAttribute("color").array as Float32Array);
      heat.getAttribute("color").needsUpdate = true;
      cb.current.onHeat?.(h);
    }
  }, [mesh, orig, tools, values, scaleToMm, anchors, lines, measure, heat]);

  useEffect(() => { scene.visible = !heatmap; }, [scene, heatmap]);

  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = () =>
      new Promise<ArrayBuffer>((res, rej) =>
        new GLTFExporter().parse(scene, (r) => res(r as ArrayBuffer), rej, { binary: true, onlyVisible: false }));
    return () => { exportRef.current = null; };
  }, [scene, exportRef]);

  useEffect(() => {
    if (!onObject || !mesh || !orig) return;
    onObject({ scene, mesh, base: orig });
    return () => onObject(null);
  }, [scene, mesh, orig, onObject]);

  // Yalnızca kendi klonladığımız geometriyi serbest bırak. Materyal/texture ve önbellek useGLTF'e aittir;
  // burada silmek StrictMode'da (effect iki kez çalışır) modelin kaybolup yeniden yüklenmesine yol açıyordu.
  useEffect(() => () => {
    mesh?.geometry.dispose();
    (Array.isArray(mesh?.material) ? mesh.material : mesh ? [mesh.material] : []).forEach((x) => x.dispose());
  }, [mesh]);
  return (
    <>
      <primitive object={scene} />
      {heat && <mesh geometry={heat} material={heatMat} frustumCulled={false} />}
      {measure && items.length > 0 && <MeasureOverlay items={measureView ? items.filter((i) => i.view === measureView) : items} tone={measureTone} />}
    </>
  );
}

/** Kameraya bağlı yumuşak yönlü ışık: hangi açıdan bakılırsa bakılsın yüz eşit aydınlanır, burun şekli gölgelenir. */
function CameraLight() {
  const camera = useThree((s) => s.camera);
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(() => {
    if (!light.current) return;
    light.current.position.copy(camera.position).add(new THREE.Vector3(0, 0.15, 0));
    light.current.target.position.set(0, 0, 0);
    light.current.target.updateMatrixWorld();
  });
  return <directionalLight ref={light} intensity={1.1} />;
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
    const dist = bounds.radius * (request?.focus ? 2.3 : 3.2);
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
  /** Karşılaştırma ekranı: iki tuvalin kamerası eşlenir. */
  sync?: CamSync;
  syncId?: string;
  /** false: sönümleme kapalı (eşlenen kameralarda gecikme farkı olmasın). */
  damping?: boolean;
}

export function ViewerCanvas({ bounds, axes, request, sync, syncId = "a", damping = true, ...head }: Props) {
  return (
    <Canvas flat camera={{ position: [0, 0, 0.5], fov: 35, near: 0.01, far: 20 }} dpr={[1, 2]}>
      <color attach="background" args={["#0c1719"]} />
      {/* Yerel ışıklar: ağdan HDR indirmez (çevrimdışı çalışır) */}
      {/* Doku zaten aydınlatılmış: güçlü ortam ışığı + kamerayla dönen yumuşak ışık (şekil değişimi görünsün diye) */}
      <ambientLight intensity={2.2} />
      <CameraLight />
      <Suspense fallback={null}><Head {...head} /></Suspense>
      <OrbitControls makeDefault enableDamping={damping} />
      {sync && <SyncCamera id={syncId} sync={sync} />}
      <CameraRig bounds={bounds} axes={axes} request={request} />
    </Canvas>
  );
}
