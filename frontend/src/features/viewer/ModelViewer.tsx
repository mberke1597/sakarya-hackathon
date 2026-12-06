import { Component, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { buildChangesJson, downloadBlob, downloadJson, downloadUrl } from "@/features/export/exportFiles";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { NoseEditorPanel } from "@/features/nose-editor/NoseEditorPanel";
import { useNoseEditor } from "@/features/nose-editor/useNoseEditor";
import type { CameraPresetId, NoseToolRegion, Vec3 } from "@/types/model";
import { DownloadIcon, EyeIcon, ResetIcon, UndoIcon } from "@/components/ui/icons";
import { CameraPresets } from "./CameraPresets";
import { ViewerCanvas, type Bounds, type CameraRequest, type ExportFn } from "./ViewerCanvas";

export class Boundary extends Component<{ children: ReactNode }, { err?: string }> {
  state: { err?: string } = {};
  static getDerivedStateFromError(e: Error) { return { err: e.message }; }
  render() {
    return this.state.err
      ? <div role="alert" className="flex h-full items-center justify-center px-8 text-center text-danger">Model yüklenemedi. Dosya erişilemiyor veya süresi dolmuş olabilir. Yeni oturum başlatıp tekrar deneyin.</div>
      : this.props.children;
  }
}

const NO_TOOLS: NoseToolRegion[] = [];

export function ModelViewer({ url }: { url: string }) {
  const { reset, markReady, startedAt, readyAt, jobId, modelUrl } = useReconstruction();
  const nav = useNavigate();
  const ed = useNoseEditor();
  const { activeId, setActiveId } = ed;
  const [bounds, setBounds] = useState<Bounds>();
  const [request, setRequest] = useState<CameraRequest>();
  const [comparing, setComparing] = useState(false);
  const exportRef = useRef<ExportFn | null>(null);
  const loaded = !!bounds;
  // regions.json bu GLB ile uyumlu mu? (köşe sırası "glb" olmalı, indeksler köşe sayısını aşmamalı)
  const toolsProblem = (() => {
    const r = ed.regions;
    if (!r || !bounds) return undefined;
    if (!r.tools.length) return "Burun araçları sunucudan boş geldi (regions.json içinde araç yok). Yeni bir model oluşturmayı deneyin.";
    if (r.vertex_order && r.vertex_order !== "glb") return `regions.json köşe sırası "${r.vertex_order}"; GLB ile eşleşmiyor, düzenleme kapalı.`;
    const max = Math.max(...r.tools.map((t) => t.vertices.reduce((m, v) => (v > m ? v : m), -1)));
    if (max >= bounds.vertexCount) return `regions.json köşe indeksleri (${max}) modelin köşe sayısını (${bounds.vertexCount}) aşıyor; düzenleme kapalı.`;
    return undefined;
  })();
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
    downloadBlob(new Blob([buf], { type: "model/gltf-binary" }), "burun-duzenlenmis.glb");
  };
  const doJson = () => downloadJson(buildChangesJson({ jobId, tools: ed.regions?.tools ?? NO_TOOLS, values: ed.values, scaleToMm: ed.scaleToMm }));
  const canCompare = loaded && !!ed.regions && ed.regions.tools.length > 0 && !toolsProblem;

  const holdBefore = (on: boolean) => () => setComparing(on);
  // Sayfa ?job= ile yeniden açıldıysa tarayıcı süresi yoktur: sunucunun işlem süresini göster.
  const clientTotal = startedAt && readyAt ? (readyAt - startedAt) / 1000 : undefined;
  const total = (clientTotal ?? ed.meta?.processing_seconds)?.toFixed(1) ?? null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="flex min-w-0 flex-col gap-3 lg:h-[calc(100vh-8.5rem)] lg:min-h-[540px]">
        {loaded && (
          <div className="flex flex-wrap items-center justify-between gap-2" role="toolbar" aria-label="Düzenleme araçları">
            {total ? (
              <span className="pill num" title="Yüklemeden düzenlenebilir modele kadar geçen süre">
                <span className="dot text-accent" />
                {clientTotal != null ? `Model ${total} sn'de hazırlandı` : `İşlem süresi ${total} sn`}
              </span>
            ) : <span />}
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-sm" disabled={!ed.canUndo} onClick={ed.undo}><UndoIcon />Geri al</button>
              <button className="btn btn-sm" onClick={ed.resetAll}><ResetIcon />Sıfırla</button>
              <button className="btn btn-sm" disabled={!modelUrl} onClick={() => { if (modelUrl) void downloadUrl(modelUrl, "burun-orijinal.glb"); }} title="Düzenlenmemiş, dokulu model (teslim için)"><DownloadIcon />Orijinal GLB</button>
              <button className="btn btn-sm" onClick={doExport} title="Burun değişiklikleri uygulanmış model"><DownloadIcon />Düzenlenmiş GLB</button>
              <button className="btn btn-sm" onClick={doJson} title="Yapılan değişikliklerin listesi (JSON)"><DownloadIcon />JSON indir</button>
              <button className="btn btn-sm" onClick={() => { reset(); nav("/"); }}>Yeni oturum</button>
            </div>
          </div>
        )}
        <div className="relative h-[56vh] min-h-[340px] touch-none overflow-hidden rounded-[16px] border border-line bg-panel lg:h-auto lg:min-h-[440px] lg:flex-1">
          <Boundary>
            <ViewerCanvas url={url} bounds={bounds} axes={ed.regions?.axes} request={request}
              tools={ed.regions?.tools ?? NO_TOOLS} values={comparing ? NO_VALUES : ed.values} exportRef={exportRef} scaleToMm={ed.scaleToMm}
              onLoaded={(b) => { setBounds(b); markReady(); }} />
          </Boundary>
          {/* sahne: hafif vinyet ve zemin ışığı (yalnızca görsel katman) */}
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(120% 90% at 50% 38%, transparent 55%, rgb(5 10 11 / 0.55) 100%)" }} />
          {!loaded && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-dim">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
              Model yükleniyor
            </div>
          )}
          {loaded && (
            <button
              className={`absolute right-3 top-3 z-10 inline-flex h-9 items-center gap-2 rounded-[10px] border px-3 sm:h-11 sm:px-4 text-[13px] font-semibold ${comparing ? "border-warn-line bg-warn-bg text-warn-fg" : "border-accent bg-well text-accent"}`}
              aria-pressed={comparing}
              onPointerDown={holdBefore(true)} onPointerUp={holdBefore(false)} onPointerLeave={holdBefore(false)} onBlur={holdBefore(false)}
              onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setComparing(true); } }}
              onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") setComparing(false); }}
              title="Basılı tutarak orijinal modeli görün"><EyeIcon /><span className="sm:hidden">Öncesi</span><span className="hidden sm:inline">Öncesini görmek için basılı tut</span></button>
          )}
          {comparing && <span className="glass absolute left-1/2 top-16 -translate-x-1/2 px-3 py-1.5 text-sm font-medium text-warn-fg">Orijinal model gösteriliyor</span>}
          <p className="glass pointer-events-none absolute left-3 top-3 hidden max-w-[300px] px-2.5 py-1.5 text-xs text-dim lg:block">Döndür: sol tık. Yakınlaştır: tekerlek. Kaydır: sağ tık. Dokunmatik: tek parmak döndür, iki parmak yakınlaştır.</p>
          <div className="absolute bottom-3 left-1/2 z-10 hidden max-w-[calc(100%-1.5rem)] -translate-x-1/2 lg:block">
            <CameraPresets variant="seg" active={request?.preset} onPick={go} />
          </div>
        </div>
        <div className="lg:hidden"><CameraPresets variant="seg" active={request?.preset} onPick={go} /></div>
      </div>

      <aside className="flex flex-col overflow-hidden rounded-none border-l border-line-soft bg-well p-0 lg:h-[calc(100vh-8.5rem)] lg:min-h-[540px] lg:rounded-[16px]">
        <div className="flex-1 space-y-7 px-6 py-5 lg:overflow-y-auto">
          {ed.error && <p role="alert" data-testid="regions-error" className="rounded-md border border-danger/40 p-3 text-sm text-danger">Burun araçları yüklenemedi: {ed.error}</p>}
          {!ed.regions && !ed.error && <p className="text-sm text-dim">Burun araçları yükleniyor…</p>}
          {toolsProblem && <p role="alert" data-testid="tools-problem" className="rounded-md border border-danger/40 p-3 text-sm text-danger">{toolsProblem}</p>}
          {ed.regions && ed.regions.tools.length > 0 && !toolsProblem && (
            <NoseEditorPanel tools={ed.regions.tools} values={ed.values} activeId={activeId} canUndo={ed.canUndo}
              onSelect={select} onChange={ed.setValue} onCheckpoint={ed.checkpoint}
              onResetTool={ed.resetTool} onUndo={ed.undo} onResetAll={ed.resetAll} />
          )}
        </div>
        <div className="mt-auto border-t border-line-soft p-5">
          <button className="btn btn-primary btn-lg w-full" disabled={!canCompare} data-testid="compare-btn"
            title="Önce / sonra modelini farklı açılardan karşılaştırın"
            onClick={() => nav("/compare" + (jobId ? `?job=${jobId}` : ""))}>Karşılaştır</button>
          <p className="mt-3 text-center text-xs text-faint">Sonuç bir tahmindir; gerçek cerrahi sonucu garanti etmez.</p>
        </div>
      </aside>
    </div>
  );
}
