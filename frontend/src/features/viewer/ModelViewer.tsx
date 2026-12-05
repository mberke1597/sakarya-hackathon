import { Component, useRef, useState, type ReactNode } from "react";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { NoseEditorPanel } from "@/features/nose-editor/NoseEditorPanel";
import { useNoseEditor } from "@/features/nose-editor/useNoseEditor";
import type { CameraPresetId, NoseToolRegion, Vec3 } from "@/types/model";
import { CameraPresets } from "./CameraPresets";
import { ViewerCanvas, type Bounds, type CameraRequest, type ExportFn } from "./ViewerCanvas";

class Boundary extends Component<{ children: ReactNode }, { err?: string }> {
  state: { err?: string } = {};
  static getDerivedStateFromError(e: Error) { return { err: e.message }; }
  render() {
    return this.state.err
      ? <div role="alert" className="flex h-full items-center justify-center text-rose-400">Model yüklenemedi. Dosya erişilemiyor veya süresi dolmuş olabilir.</div>
      : this.props.children;
  }
}

const NO_TOOLS: NoseToolRegion[] = [];

export function ModelViewer({ url }: { url: string }) {
  const { reset, regionsUrl, metaUrl, markReady, startedAt, readyAt } = useReconstruction();
  const ed = useNoseEditor(regionsUrl, metaUrl);
  const [bounds, setBounds] = useState<Bounds>();
  const [request, setRequest] = useState<CameraRequest>();
  const [activeId, setActiveId] = useState<string>();
  const [comparing, setComparing] = useState(false);
  const exportRef = useRef<ExportFn | null>(null);
  const loaded = !!bounds;
  const NO_VALUES = useRef({}).current;

  const go = (preset: CameraPresetId, focus?: Vec3) => setRequest((r) => ({ preset, focus, nonce: (r?.nonce ?? 0) + 1 }));
  // Araca basıldığı anda (sürükleme başlamadan) kamera referans görünüme gider; aynı araçta tekrar tetiklenmez.
  const select = (t: NoseToolRegion) => {
    if (t.id === activeId) return;
    setActiveId(t.id);
    if (t.camera_preset) go(t.camera_preset, t.anchor);
  };
  const doExport = async () => {
    if (!exportRef.current) return;
    const buf = await exportRef.current();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "model/gltf-binary" }));
    a.download = "burun-duzenlenmis.glb";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="grid grid-cols-[1fr_20rem] gap-4">
      <div className="relative h-[calc(100vh-9rem)] min-h-[480px] overflow-hidden rounded-lg border border-slate-800">
        <Boundary>
          <ViewerCanvas url={url} bounds={bounds} axes={ed.regions?.axes} request={request}
            tools={ed.regions?.tools ?? NO_TOOLS} values={comparing ? NO_VALUES : ed.values} exportRef={exportRef} scaleToMm={ed.scaleToMm}
            onLoaded={(b) => { setBounds(b); markReady(); }} />
        </Boundary>
        {!loaded && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Model yükleniyor…</div>}
        {startedAt && readyAt && (
          <span className="absolute left-3 top-3 rounded bg-slate-900/80 px-2 py-1 text-xs text-slate-300">
            Süre: {((readyAt - startedAt) / 1000).toFixed(1)} sn
          </span>
        )}
        {loaded && (
          <div className="absolute bottom-8 right-3 flex gap-2">
            <button
              onPointerDown={() => setComparing(true)} onPointerUp={() => setComparing(false)} onPointerLeave={() => setComparing(false)}
              className="rounded-md bg-slate-900/80 px-3 py-1.5 text-xs hover:bg-slate-800">Öncesi (basılı tut)</button>
            <button onClick={doExport} className="rounded-md bg-slate-900/80 px-3 py-1.5 text-xs hover:bg-slate-800">GLB indir</button>
          </div>
        )}
        {comparing && <span className="absolute left-3 bottom-8 rounded bg-amber-500/20 px-2 py-1 text-xs text-amber-300">Orijinal model</span>}
        <button onClick={reset} className="absolute right-3 top-3 rounded-md bg-slate-900/80 px-3 py-1.5 text-xs hover:bg-slate-800">Yeni oturum</button>
        <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-slate-500">Döndür: sol tık · Yakınlaştır: tekerlek · Kaydır: sağ tık</p>
      </div>

      <aside className="h-[calc(100vh-9rem)] min-h-[480px] space-y-6 overflow-y-auto pr-1">
        <CameraPresets active={request?.preset} onPick={go} />
        {ed.error && <p role="alert" className="text-sm text-rose-400">{ed.error}</p>}
        {!ed.regions && !ed.error && <p className="text-sm text-slate-500">Burun araçları yükleniyor…</p>}
        {ed.regions && (
          <NoseEditorPanel tools={ed.regions.tools} values={ed.values} activeId={activeId} canUndo={ed.canUndo}
            onSelect={select} onChange={ed.setValue} onCheckpoint={ed.checkpoint}
            onResetTool={ed.resetTool} onUndo={ed.undo} onResetAll={ed.resetAll} />
        )}
      </aside>
    </div>
  );
}
