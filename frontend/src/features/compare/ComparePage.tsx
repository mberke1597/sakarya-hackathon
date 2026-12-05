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
import { HeatLegend } from "./HeatLegend";
import { fmtDelta, fmtMeasure, mergeRows, type MeasureItem } from "./measurements";
import { canvasToBlob, renderSheet, writePrintWindow } from "./sheet";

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
  const [measure, setMeasure] = useState(false);
  const [heat, setHeat] = useState(false);
  const [heatInfo, setHeatInfo] = useState({ range: 2, observed: 0 });
  const [mBefore, setMBefore] = useState<MeasureItem[]>([]);
  const [mAfter, setMAfter] = useState<MeasureItem[]>([]);
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  const [sheetErr, setSheetErr] = useState<string>();
  const exportRef = useRef<ExportFn | null>(null);
  const beforeObj = useRef<HeadObject | null>(null);
  const afterObj = useRef<HeadObject | null>(null);

  const tools = ed.regions?.tools ?? NO_TOOLS;
  const changed = useMemo(() => tools.filter((t) => Math.abs(ed.values[t.id] ?? 0) > 1e-9), [tools, ed.values]);
  const loaded = !!bounds;
  const secs = r.startedAt && r.readyAt ? (r.readyAt - r.startedAt) / 1000 : ed.meta?.processing_seconds;
  const hasAnchors = !!ed.regions?.anchors && Object.keys(ed.regions.anchors).length > 0 && !!ed.regions.measurement_lines?.length;
  const rows = useMemo(() => mergeRows(mBefore, mAfter), [mBefore, mAfter]);
  const mview = ({ front: "front", bottom: "bottom" } as Record<string, string>)[request?.preset ?? "front"] ?? "right_profile";
  const common = { anchors: ed.regions?.anchors, lines: ed.regions?.measurement_lines, measure: measure && hasAnchors, measureView: mview };
  const beforeExtra = useMemo(() => ({ ...common, measureTone: "before" as const, onMeasure: setMBefore }), [ed.regions, measure, hasAnchors, mview]); // eslint-disable-line react-hooks/exhaustive-deps
  const afterExtra = useMemo(() => ({ ...common, measureTone: "after" as const, onMeasure: setMAfter, heatmap: heat, onHeat: setHeatInfo }), [ed.regions, measure, hasAnchors, heat, mview]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const doJson = () => downloadJson(buildChangesJson({ jobId: r.jobId, tools, values: ed.values, scaleToMm: ed.scaleToMm, measurements: rows }));
  const makeSheet = async () => {
    if (!beforeObj.current || !afterObj.current || !bounds || !ed.regions) throw new Error("Model henüz hazır değil.");
    return renderSheet({
      before: beforeObj.current, after: afterObj.current, bounds, axes: ed.regions.axes, rows, jobId: r.jobId,
      changed: changed.map((t) => ({ label: t.label, unit: t.unit, value: ed.values[t.id] ?? 0 })),
    });
  };
  const doPng = async () => {
    setBusy("png"); setSheetErr(undefined);
    try { downloadBlob(await canvasToBlob(await makeSheet()), "burun-pafta.png"); }
    catch (e) { setSheetErr((e as Error).message); } finally { setBusy(null); }
  };
  const doPdf = async () => {
    const w = window.open("", "_blank"); // tıklama anında (eşzamanlı) aç: açılır pencere engelleyiciye takılmasın
    if (!w) { setSheetErr("Açılır pencere engellendi. Tarayıcıda bu site için açılır pencerelere izin verin ya da \"Pafta PNG\" ile indirip yazdırın."); return; }
    setBusy("pdf"); setSheetErr(undefined);
    try {
      const url = (await makeSheet()).toDataURL("image/png");
      writePrintWindow(w, url);
    } catch (e) { w.close(); setSheetErr((e as Error).message); } finally { setBusy(null); }
  };
  const back = () => nav("/reconstruction" + (r.jobId ? `?job=${r.jobId}` : ""));
  const seg = (on: boolean) => `btn btn-sm ${on ? "!border-accent/60 !bg-accent/12 !text-accent-strong" : "btn-quiet"}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2" role="toolbar" aria-label="Karşılaştırma araçları">
        <div className="glass flex items-center gap-0.5 p-1" role="group" aria-label="Görünüm düzeni">
          <button className={seg(layout === "side")} aria-pressed={layout === "side"} onClick={() => setLayout("side")}>Yan yana</button>
          <button className={seg(layout === "curtain")} aria-pressed={layout === "curtain"} onClick={() => setLayout("curtain")}>Perde</button>
        </div>
        <div className="glass flex items-center gap-0.5 p-1" role="group" aria-label="Katmanlar">
          {hasAnchors && <button className={seg(measure)} aria-pressed={measure} onClick={() => setMeasure((v) => !v)}>Ölçümler</button>}
          <button className={seg(heat)} aria-pressed={heat} onClick={() => setHeat((v) => !v)}>Fark haritası</button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" onClick={doPng} disabled={!loaded || !!busy} data-testid="sheet-png"><DownloadIcon />{busy === "png" ? "Hazırlanıyor…" : "Pafta PNG"}</button>
          <button className="btn btn-sm" onClick={doPdf} disabled={!loaded || !!busy} data-testid="sheet-pdf"><DownloadIcon />PDF</button>
          <button className="btn btn-sm" onClick={doGlb} disabled={!loaded}><DownloadIcon />GLB</button>
          <button className="btn btn-sm" onClick={doJson} disabled={!loaded}><DownloadIcon />JSON</button>
          <button className="btn btn-primary btn-sm" onClick={back} data-testid="back-to-editor">← Düzenlemeye dön</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="relative min-w-0">
          <Boundary>
            <CompareViewer
              url={r.modelUrl} layout={layout} curtain={curtain} setCurtain={setCurtain} sync={sync}
              bounds={bounds} setBounds={(b) => { setBounds(b); r.markReady(); }} request={request} axes={ed.regions?.axes}
              tools={tools} values={ed.values} noValues={NO_VALUES} scaleToMm={ed.scaleToMm} exportRef={exportRef}
              beforeExtra={beforeExtra} afterExtra={afterExtra}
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
          {secs != null && <p className="num text-xs text-dim">{r.startedAt && r.readyAt ? "Hazır olma süresi" : "İşlem süresi"}: <span className="font-semibold text-fg">{secs.toFixed(1)} sn</span></p>}
          {sheetErr && <p role="alert" className="rounded-md border border-danger/40 p-2 text-xs text-danger">{sheetErr}</p>}
          {heat && <HeatLegend range={heatInfo.range} observed={heatInfo.observed} />}
          {!hasAnchors && loaded && <p className="text-xs text-dim">Bu modelde ölçüm noktaları yok; ölçüm çizgileri kullanılamıyor.</p>}
          {hasAnchors && rows.length > 0 && (
            <div data-testid="measure-table">
              <h3 className="mb-1.5 text-[13px] font-semibold">Ölçümler</h3>
              <table className="num w-full text-xs">
                <thead><tr className="text-left text-faint"><th className="pb-1 font-medium"> </th><th className="pb-1 text-right font-medium text-warn">Önce</th><th className="pb-1 text-right font-medium text-accent-strong">Sonra</th><th className="pb-1 text-right font-medium">Δ</th></tr></thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id} className="border-t border-line">
                      <td className="py-1 pr-1 text-dim">{m.label}</td>
                      <td className="whitespace-nowrap py-1 pl-1 text-right">{m.before != null ? fmtMeasure(m.before, m.unit) : "–"}</td>
                      <td className="whitespace-nowrap py-1 pl-1 text-right">{m.after != null ? fmtMeasure(m.after, m.unit) : "–"}</td>
                      <td className="whitespace-nowrap py-1 pl-1 text-right">{m.before != null && m.after != null ? fmtDelta(m.after - m.before, m.unit) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
