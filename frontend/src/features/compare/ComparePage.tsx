import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { useEditor } from "@/features/nose-editor/EditorContext";
import { CameraPresets } from "@/features/viewer/CameraPresets";
import { Boundary } from "@/features/viewer/ModelViewer";
import { makeSync } from "@/features/viewer/cameraSync";
import type { Bounds, CameraRequest, ExportFn, HeadObject } from "@/features/viewer/ViewerCanvas";
import { buildChangesJson, downloadBlob, downloadJson } from "@/features/export/exportFiles";
import type { CameraPresetId, NoseToolRegion } from "@/types/model";
import { DownloadIcon } from "@/components/ui/icons";
import { CompareViewer, type CompareLayout } from "./CompareViewer";

const NO_TOOLS: NoseToolRegion[] = [];
const NO_VALUES: Record<string, number> = {};

export function ComparePage() {
  const r = useReconstruction();
  const ed = useEditor();
  const nav = useNavigate();
  const sync = useRef(makeSync()).current;
  const [layout, setLayout] = useState<CompareLayout>("side");
  const [curtain, setCurtain] = useState(50);
  const [bounds, setBounds] = useState<Bounds>();
  const [request, setRequest] = useState<CameraRequest>();
  const exportRef = useRef<ExportFn | null>(null);
  const beforeObj = useRef<HeadObject | null>(null);
  const afterObj = useRef<HeadObject | null>(null);

  const tools = ed.regions?.tools ?? NO_TOOLS;
  const changed = useMemo(() => tools.filter((t) => Math.abs(ed.values[t.id] ?? 0) > 1e-9), [tools, ed.values]);
  const loaded = !!bounds;

  const reopening = !r.modelUrl && new URLSearchParams(window.location.search).has("job") && r.status === "idle";
  if (!r.modelUrl) {
    return (
      <div className="card enter mx-auto mt-16 max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold">{reopening ? "Model açılıyor…" : "Karşılaştırılacak model yok"}</h1>
        <p className="mt-1.5 text-sm text-dim">{reopening ? "Sunucudaki iş yeniden yükleniyor." : "Önce fotoğraf yükleyip modeli oluşturun, sonra düzenleyip karşılaştırın."}</p>
        {!reopening && <Link to="/" className="btn btn-primary mt-5">Fotoğraf yükle</Link>}
      </div>
    );
  }

  const go = (preset: CameraPresetId) => {
    sync.owner = null; // hazır görünüm: her iki tuval aynı animasyonu aynı noktadan çalıştırır
    setRequest((q) => ({ preset, nonce: (q?.nonce ?? 0) + 1 }));
  };
  const doGlb = async () => {
    if (exportRef.current) downloadBlob(new Blob([await exportRef.current()], { type: "model/gltf-binary" }), "burun-duzenlenmis.glb");
  };
  const doJson = () => downloadJson(buildChangesJson({ jobId: r.jobId, tools, values: ed.values, scaleToMm: ed.scaleToMm }));
  const back = () => nav("/reconstruction" + (r.jobId ? `?job=${r.jobId}` : ""));
  const seg = (on: boolean) => `btn btn-sm ${on ? "!border-accent/60 !bg-accent/12 !text-accent-strong" : "btn-quiet"}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2" role="toolbar" aria-label="Karşılaştırma araçları">
        <div className="glass flex items-center gap-0.5 p-1" role="group" aria-label="Görünüm düzeni">
          <button className={seg(layout === "side")} aria-pressed={layout === "side"} onClick={() => setLayout("side")}>Yan yana</button>
          <button className={seg(layout === "curtain")} aria-pressed={layout === "curtain"} onClick={() => setLayout("curtain")}>Perde</button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" onClick={doGlb} disabled={!loaded}><DownloadIcon />GLB</button>
          <button className="btn btn-sm" onClick={doJson} disabled={!loaded}><DownloadIcon />JSON</button>
          <button className="btn btn-primary btn-sm" onClick={back} data-testid="back-to-editor">← Düzenlemeye dön</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="relative min-w-0">
          <Boundary>
            <CompareViewer
              url={r.modelUrl} layout={layout} curtain={curtain} setCurtain={setCurtain} sync={sync}
              bounds={bounds} setBounds={(b) => { setBounds(b); r.markReady(); }} request={request} axes={ed.regions?.axes}
              tools={tools} values={ed.values} noValues={NO_VALUES} scaleToMm={ed.scaleToMm} exportRef={exportRef}
              onBefore={(o) => { beforeObj.current = o; }} onAfter={(o) => { afterObj.current = o; }} />
          </Boundary>
          {!loaded && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-dim">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
              Model yükleniyor
            </div>
          )}
          <p className="mt-2 text-xs text-dim">Döndür: sol tık. Yakınlaştır: tekerlek. Dokunmatik: tek parmak döndür, iki parmak yakınlaştır. İki görünüm birlikte hareket eder.</p>
        </div>
        <aside className="card space-y-5 p-4 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto">
          <CameraPresets active={request?.preset} onPick={go} />
          <hr className="border-line" />
          <p className="text-sm text-dim" data-testid="changed-summary">
            {changed.length > 0 ? `${changed.length} araçta değişiklik var: ${changed.map((t) => t.label).join(", ")}.` : "Henüz değişiklik yapılmadı; iki görünüm aynı."}
          </p>
        </aside>
      </div>
    </div>
  );
}
