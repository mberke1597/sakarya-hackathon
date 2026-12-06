import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { useEditor } from "@/features/nose-editor/EditorContext";
import { CameraPresets } from "@/features/viewer/CameraPresets";
import { Boundary } from "@/features/viewer/ModelViewer";
import { makeSync } from "@/features/viewer/cameraSync";
import type { Bounds, CameraRequest, ExportFn, HeadObject } from "@/features/viewer/ViewerCanvas";
import { buildChangesJson, downloadBlob, downloadJson, downloadUrl } from "@/features/export/exportFiles";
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
  const doOrig = () => { if (r.modelUrl) void downloadUrl(r.modelUrl, "burun-orijinal.glb").catch((e) => setSheetErr((e as Error).message)); };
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
  const toggles: { key: string; title: string; help: string; on: boolean; set: () => void }[] = [
    ...(hasAnchors ? [{ key: "measure", title: "Ölçümler", help: "Çizgi ve değer etiketleri", on: measure, set: () => setMeasure((v) => !v) }] : []),
    { key: "heat", title: "Fark haritası", help: "Değişim miktarı, mm", on: heat, set: () => setHeat((v) => !v) },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" role="toolbar" aria-label="Karşılaştırma araçları">
        <div className="seg" role="group" aria-label="Görünüm düzeni">
          <button aria-pressed={layout === "side"} onClick={() => setLayout("side")}>Yan yana</button>
          <button aria-pressed={layout === "curtain"} onClick={() => setLayout("curtain")}>Perde</button>
        </div>
        <CameraPresets variant="seg" active={request?.preset} onPick={go} />
        <span className="pill hidden md:inline-flex"><span className="dot text-accent" />Kameralar eşzamanlı</span>
        <button className="btn ml-auto" onClick={back} data-testid="back-to-editor">← Düzenlemeye dön</button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_25rem]">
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
        <aside className="space-y-4 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto">
          <div className="card space-y-4 p-5" role="group" aria-label="Katmanlar">
            {toggles.map((t) => (
              <div key={t.key} className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">{t.title}</div>
                  <div className="text-xs text-faint">{t.help}</div>
                </div>
                <button type="button" role="switch" aria-checked={t.on} aria-label={t.title} className="switch" onClick={t.set} />
              </div>
            ))}
            <p className="border-t border-line-soft pt-3 text-[13px] text-dim" data-testid="changed-summary">
              {changed.length > 0 ? `${changed.length} araçta değişiklik var: ${changed.map((t) => t.label).join(", ")}.` : "Henüz değişiklik yapılmadı; iki görünüm aynı."}
            </p>
            {secs != null && <p className="num text-xs text-dim">{r.startedAt && r.readyAt ? "Hazır olma süresi" : "İşlem süresi"}: <span className="font-semibold text-fg">{secs.toFixed(1)} sn</span></p>}
            {heat && <HeatLegend range={heatInfo.range} observed={heatInfo.observed} />}
            {!hasAnchors && loaded && <p className="text-xs text-dim">Bu modelde ölçüm noktaları yok; ölçüm çizgileri kullanılamıyor.</p>}
          </div>
          {hasAnchors && rows.length > 0 && (
            <div className="card px-3 py-2" data-testid="measure-table">
              <table className="num w-full text-[13px]">
                <thead><tr className="text-left text-xs text-faint"><th className="py-2 font-medium">Ölçüm</th><th className="py-2 text-right font-medium">Öncesi</th><th className="py-2 text-right font-medium">Sonrası</th><th className="py-2 text-right font-medium">Δ</th></tr></thead>
                <tbody>
                  {rows.map((m) => {
                    const dl = m.before != null && m.after != null ? m.after - m.before : null;
                    return (
                      <tr key={m.id} className="border-b border-line-soft last:border-0">
                        <td className="py-[11px] pr-1 text-muted">{m.label}</td>
                        <td className="whitespace-nowrap py-[11px] pl-1 text-right">{m.before != null ? fmtMeasure(m.before, m.unit) : "–"}</td>
                        <td className="whitespace-nowrap py-[11px] pl-1 text-right">{m.after != null ? fmtMeasure(m.after, m.unit) : "–"}</td>
                        <td className={`whitespace-nowrap py-[11px] pl-1 text-right font-semibold ${dl != null && Math.abs(dl) > 1e-9 ? "text-accent" : "text-dim"}`}>{dl != null ? fmtDelta(dl, m.unit) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="card space-y-3 p-5">
            <h3 className="text-sm font-semibold">Dışa aktar</h3>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn btn-primary" onClick={doPng} disabled={!loaded || !!busy} data-testid="sheet-png"><DownloadIcon />{busy === "png" ? "Hazırlanıyor…" : "Pafta PNG"}</button>
              <button className="btn" onClick={doPdf} disabled={!loaded || !!busy} data-testid="sheet-pdf"><DownloadIcon />PDF</button>
              <button className="btn" onClick={doOrig} disabled={!r.modelUrl} title="Düzenlenmemiş, dokulu model (teslim için)" data-testid="glb-original"><DownloadIcon />Orijinal GLB</button>
              <button className="btn" onClick={doGlb} disabled={!loaded} title="Burun değişiklikleri uygulanmış model"><DownloadIcon />Düzenlenmiş GLB</button>
              <button className="btn col-span-2" onClick={doJson} disabled={!loaded} title="Uygulanan değişikliklerin listesi"><DownloadIcon />Değişiklik JSON</button>
            </div>
            {sheetErr && <p role="alert" className="rounded-[10px] border border-danger-line bg-danger-bg p-2 text-xs text-danger-fg">{sheetErr}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
