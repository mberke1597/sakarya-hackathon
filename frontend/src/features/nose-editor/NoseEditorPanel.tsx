import type { CSSProperties } from "react";
import type { NoseToolRegion } from "@/types/model";
import { ChevronIcon, ResetIcon } from "@/components/ui/icons";

interface Props {
  tools: NoseToolRegion[];
  values: Record<string, number>;
  activeId?: string;
  canUndo: boolean;
  onSelect: (t: NoseToolRegion) => void;
  onChange: (id: string, v: number) => void;
  onCheckpoint: () => void;
  onResetTool: (id: string) => void;
  onUndo: () => void;
  onResetAll: () => void;
}

const stepFor = (u: string) => (u === "deg" ? 0.5 : u === "percent" ? 1 : 0.1);
const unitLabel = (u: string) => (u === "deg" ? "°" : u === "percent" ? "%" : "mm");
const fmtVal = (v: number, u: string) => (u === "percent" ? v.toFixed(0) : v.toFixed(1)).replace("-", "−");

export function NoseEditorPanel(p: Props) {
  const basic = p.tools.filter((t) => t.basic !== false);
  const extra = p.tools.filter((t) => t.basic === false);
  const profile = basic.filter((t) => t.operation !== "widen");
  const width = basic.filter((t) => t.operation === "widen");
  const changed = p.tools.filter((t) => Math.abs(p.values[t.id] ?? 0) > 1e-9).length;

  return (
    <section className="space-y-5" aria-label="Burun araçları">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Burun araçları</h2>
        <span className="text-xs text-dim">{changed > 0 ? `${changed} araçta değişiklik var` : "Henüz değişiklik yok"}</span>
      </div>
      {profile.length > 0 && <Group title="Profil" hint="Yandan görünüm" {...p} tools={profile} />}
      {width.length > 0 && <Group title="Genişlik" hint="Önden ve alttan görünüm" {...p} tools={width} />}
      {extra.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer select-none list-none items-center justify-between rounded-[9px] border border-line px-3 py-2 text-sm font-medium text-dim transition-colors hover:border-line-strong hover:text-fg [&::-webkit-details-marker]:hidden">
            <span>Gelişmiş araçlar <span className="num text-faint">({extra.length})</span></span>
            <ChevronIcon className="transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <div className="mt-3"><ToolList {...p} tools={extra} /></div>
        </details>
      )}
    </section>
  );
}

function Group(p: Props & { title: string; hint: string }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline gap-2">
        <h3 className="text-[13px] font-semibold text-fg">{p.title}</h3>
        <span className="text-xs text-faint">{p.hint}</span>
      </div>
      <ToolList {...p} />
    </div>
  );
}

function ToolList(p: Props & { tools: NoseToolRegion[] }) {
  return (
    <ul className="space-y-2">
      {p.tools.map((t) => {
        const v = p.values[t.id] ?? 0;
        const [min, max] = t.range;
        const active = t.id === p.activeId;
        const pct = (x: number) => ((Math.min(max, Math.max(min, x)) - min) / (max - min)) * 100;
        const style = { "--from": `${Math.min(pct(0), pct(v))}%`, "--to": `${Math.max(pct(0), pct(v))}%` } as CSSProperties;
        const nonZero = Math.abs(v) > 1e-9;
        return (
          <li key={t.id} onPointerDown={() => p.onSelect(t)} onFocusCapture={() => p.onSelect(t)}
            className={`cursor-pointer rounded-[11px] border px-3.5 pb-2.5 pt-3 transition-colors duration-150
              ${active ? "border-accent/60 bg-accent/[0.07]" : "border-line bg-ink/40 hover:border-line-strong"}`}>
            <div className="flex items-start justify-between gap-3">
              <span className={`text-sm ${active ? "font-semibold text-fg" : "font-medium text-fg"}`}>{t.label}</span>
              <span className="flex items-center gap-1.5">
                <button
                  aria-label={`${t.label} değerini sıfırla`}
                  title="Sıfırla"
                  className={`grid h-6 w-6 place-items-center rounded-md text-dim transition-opacity hover:bg-raised hover:text-fg ${nonZero ? "opacity-100" : "pointer-events-none opacity-0"}`}
                  onClick={(e) => { e.stopPropagation(); p.onResetTool(t.id); }}>
                  <ResetIcon width={13} height={13} />
                </button>
                <span className={`num min-w-[4.2rem] text-right text-xl font-semibold leading-none tracking-tight ${nonZero ? "text-accent-strong" : "text-dim"}`}>
                  {v > 0 ? "+" : ""}{fmtVal(v, t.unit)}<span className="ml-0.5 text-xs font-medium text-dim">{unitLabel(t.unit)}</span>
                </span>
              </span>
            </div>
            <input type="range" className="measure mt-2" style={style} min={min} max={max} step={stepFor(t.unit)} value={v}
              aria-label={`${t.label}, ${unitLabel(t.unit)}`}
              onPointerDown={p.onCheckpoint}
              onKeyDown={(e) => { if (e.key.startsWith("Arrow")) p.onCheckpoint(); }}
              onChange={(e) => { p.onSelect(t); p.onChange(t.id, parseFloat(e.target.value)); }} />
            <div className="num relative h-4 text-[11px] text-faint" aria-hidden>
              <span className="absolute left-0">{String(min).replace("-", "−")}</span>
              {pct(0) > 8 && pct(0) < 92 && <span className="absolute -translate-x-1/2" style={{ left: `${pct(0)}%` }}>0</span>}
              <span className="absolute right-0">{max > 0 ? "+" : ""}{max}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
