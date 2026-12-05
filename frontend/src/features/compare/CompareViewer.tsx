import { useRef, type ReactNode } from "react";
import type { NoseToolRegion, RegionsFile } from "@/types/model";
import { ViewerCanvas, type Bounds, type CameraRequest, type ExportFn, type HeadObject } from "@/features/viewer/ViewerCanvas";
import { type CamSync } from "@/features/viewer/cameraSync";

export type CompareLayout = "side" | "curtain";

interface Props {
  url: string;
  layout: CompareLayout;
  /** Perde konumu: sol kenardan yüzde. Sağ tarafta "Sonrası" görünür. */
  curtain: number;
  setCurtain: (x: number) => void;
  sync: CamSync;
  bounds?: Bounds;
  setBounds: (b: Bounds) => void;
  request?: CameraRequest;
  axes?: RegionsFile["axes"];
  tools: NoseToolRegion[];
  values: Record<string, number>;
  noValues: Record<string, number>;
  scaleToMm: number;
  exportRef: { current: ExportFn | null };
  onBefore: (o: HeadObject | null) => void;
  onAfter: (o: HeadObject | null) => void;
  /** Ek tuval ayarları (ölçüm, fark haritası) */
  beforeExtra?: object;
  afterExtra?: object;
}

const label = "glass pointer-events-none absolute top-3 z-10 px-2.5 py-1 text-xs font-semibold tracking-wide";

export function CompareViewer(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const common = { bounds: p.bounds, axes: p.axes, request: p.request, tools: p.tools, scaleToMm: p.scaleToMm, sync: p.sync, damping: false, url: p.url, onLoaded: p.setBounds };
  const before = (
    <ViewerCanvas {...common} syncId="before" values={p.noValues} onObject={p.onBefore} {...p.beforeExtra} />
  );
  const after = (
    <ViewerCanvas {...common} syncId="after" values={p.values} onObject={p.onAfter} exportRef={p.exportRef} {...p.afterExtra} />
  );

  if (p.layout === "side") {
    const pane = (name: string, tone: string, child: ReactNode) => (
      <div className="relative h-[42vh] min-h-[300px] touch-none overflow-hidden rounded-[16px] border border-line bg-panel shadow-[var(--shadow-lift)] md:h-[calc(100vh-15rem)]">
        {child}
        <span className={`${label} left-3 ${tone}`}>{name}</span>
      </div>
    );
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="compare-side">
        {pane("Öncesi", "text-warn", before)}
        {pane("Sonrası", "text-accent-strong", after)}
      </div>
    );
  }

  // Perde: iki tuval üst üste; "Sonrası" sağ kısımda görünür (clip-path), her iki yarı da sürüklenebilir.
  const drag = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    p.setCurtain(Math.min(98, Math.max(2, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div className="space-y-2" data-testid="compare-curtain">
      <div ref={box} className="relative h-[55vh] min-h-[320px] touch-none overflow-hidden rounded-[16px] border border-line bg-panel shadow-[var(--shadow-lift)] md:h-[calc(100vh-17rem)]">
        <div className="absolute inset-0">{before}</div>
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${p.curtain}%)` }}>{after}</div>
        <span className={`${label} left-3 text-warn`}>Öncesi</span>
        <span className={`${label} right-3 text-accent-strong`}>Sonrası</span>
        <div
          role="presentation"
          className="absolute inset-y-0 z-20 w-8 -translate-x-1/2 cursor-ew-resize touch-none"
          style={{ left: `${p.curtain}%` }}
          onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.stopPropagation(); drag(e); } }}
          onPointerUp={(e) => { e.stopPropagation(); e.currentTarget.releasePointerCapture(e.pointerId); }}
        >
          <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-accent-strong/90 shadow-[0_0_0_1px_rgb(0_0_0/0.4)]" />
          <span className="absolute left-1/2 top-1/2 grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-accent bg-ink/80 text-accent-strong backdrop-blur">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5.5 3.5L2 8l3.5 4.5M10.5 3.5L14 8l-3.5 4.5" /></svg>
          </span>
        </div>
      </div>
      <label className="flex items-center gap-3 text-xs text-dim">
        <span className="shrink-0">Perde konumu</span>
        <input type="range" min={2} max={98} step={1} value={Math.round(p.curtain)} onChange={(e) => p.setCurtain(+e.target.value)}
          className="measure" aria-label="Öncesi / sonrası perdesi konumu" />
        <span className="num w-10 shrink-0 text-right">{Math.round(p.curtain)}%</span>
      </label>
    </div>
  );
}
