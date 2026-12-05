import { heatGradientCss } from "./heatmap";

export function HeatLegend({ range, observed }: { range: number; observed: number }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className="space-y-1.5" data-testid="heat-legend">
      <h3 className="text-[13px] font-semibold">Fark haritası (mm)</h3>
      <div className="h-3 rounded-full border border-line" style={{ background: heatGradientCss() }} role="img" aria-label={`0 ile ${range.toFixed(1)} mm arası renk ölçeği`} />
      <div className="num flex justify-between text-[11px] text-dim">
        {ticks.map((t) => <span key={t}>{(t * range).toFixed(1).replace(".", ",")}</span>)}
      </div>
      <p className="text-xs text-dim">
        {observed < 0.02 ? "Henüz değişiklik yok." : `En büyük yer değiştirme ${observed.toFixed(2).replace(".", ",")} mm.`} Gri: değişmedi.
      </p>
    </div>
  );
}
