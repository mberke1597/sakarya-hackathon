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
const fmtVal = (v: number, u: string) => (u === "percent" ? v.toFixed(0) : v.toFixed(1)).replace("-", "−").replace(".", ",");

export function NoseEditorPanel(p: Props) {
  const basic = p.tools.filter((t) => t.basic !== false);
  const extra = p.tools.filter((t) => t.basic === false);
  const profile = basic.filter((t) => t.operation !== "widen");
  const width = basic.filter((t) => t.operation === "widen");
  const changed = p.tools.filter((t) => Math.abs(p.values[t.id] ?? 0) > 1e-9).length;

  return (
    <section className="space-y-5" aria-label="Burun araçları">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[17px] font-semibold">Temel araçlar</h2>
        <span className="text-[13px] text-dim">{changed} / {basic.length} değişti</span>
      </div>
      {profile.length > 0 && <Group title="Profil" hint="Yandan görünüm" {...p} tools={profile} />}
      {width.length > 0 && <Group title="Genişlik" hint="Önden ve alttan görünüm" {...p} tools={width} />}
      {extra.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer select-none list-none items-center justify-between rounded-[10px] border border-line px-3.5 py-3 text-sm font-medium text-dim transition-colors hover:border-line-strong hover:text-fg [&::-webkit-details-marker]:hidden">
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
        <h3 className="cap">{p.title}</h3>
        <span className="text-xs text-faint">{p.hint}</span>
      </div>
      <ToolList {...p} />
    </div>
  );
}

function ToolList(p: Props & { tools: NoseToolRegion[] }) {
  return (
    <ul>
      {p.tools.map((t) => {
        const v = p.values[t.id] ?? 0;
        const [min, max] = t.range;
        const active = t.id === p.activeId;
        const pct = (x: number) => ((Math.min(max, Math.max(min, x)) - min) / (max - min)) * 100;
        const style = { "--from": `${Math.min(pct(0), pct(v))}%`, "--to": `${Math.max(pct(0), pct(v))}%` } as CSSProperties;
        const nonZero = Math.abs(v) > 1e-9;
        return (
          <li key={t.id} onPointerDown={() => p.onSelect(t)} onFocusCapture={() => p.onSelect(t)}
            className={`cursor-pointer border-b border-line-soft py-3.5 transition-colors duration-150
              ${active ? "border-l-2 border-l-accent bg-accent/[.05] pl-3" : "hover:bg-accent/[.02]"}`}>
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm font-medium text-fg">{t.label}</span>
              <span className="flex items-center gap-2">
                {nonZero && (
                  <button
                    aria-label={`${t.label} değerini sıfırla`}
                    title="Sıfırla"
                    className="pill h-[22px] px-2 text-[11px] hover:text-fg"
                    onClick={(e) => { e.stopPropagation(); p.onResetTool(t.id); }}>
                    Sıfırla
                  </button>
                )}
                <span className={`num min-w-[3.6rem] text-right text-sm font-semibold ${nonZero ? "text-accent" : "text-dim"}`}>
                  {v > 0 ? "+" : ""}{fmtVal(v, t.unit)}<span className="ml-0.5 text-xs font-medium text-dim">{unitLabel(t.unit)}</span>
                </span>
              </span>
            </div>
            <div className="relative mt-2">
              <span aria-hidden className="pointer-events-none absolute top-[5px] h-3 w-0.5 bg-tick" style={{ left: `calc(9px + (100% - 18px) * ${pct(0) / 100})` }} />
              <input type="range" className="measure relative" style={style} min={min} max={max} step={stepFor(t.unit)} value={v}
                aria-label={`${t.label}, ${unitLabel(t.unit)}`}
                onPointerDown={p.onCheckpoint}
                onKeyDown={(e) => { if (e.key.startsWith("Arrow")) p.onCheckpoint(); }}
                onChange={(e) => { p.onSelect(t); p.onChange(t.id, parseFloat(e.target.value)); }} />
            </div>
            <div className="num relative h-4 text-[11px] text-faint" aria-hidden>
              <span className="absolute left-0">{String(min).replace("-", "−")} {unitLabel(t.unit)}</span>
              <span className="absolute right-0">{max > 0 ? "+" : ""}{max} {unitLabel(t.unit)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
