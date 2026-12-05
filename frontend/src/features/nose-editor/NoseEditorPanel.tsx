import type { NoseToolRegion } from "@/types/model";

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

const unitLabel = (u: string) => (u === "deg" ? "°" : u === "percent" ? "%" : "mm");

export function NoseEditorPanel(p: Props) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Burun araçları</h2>
        <div className="flex gap-2">
          <button disabled={!p.canUndo} onClick={p.onUndo} className="rounded border border-slate-700 px-2 py-1 text-xs enabled:hover:bg-slate-800 disabled:opacity-40">Geri al</button>
          <button onClick={p.onResetAll} className="rounded border border-slate-700 px-2 py-1 text-xs hover:bg-slate-800">Tümünü sıfırla</button>
        </div>
      </div>
      <ul className="space-y-2">
        {p.tools.map((t) => {
          const v = p.values[t.id] ?? 0;
          const active = t.id === p.activeId;
          const step = t.unit === "deg" ? 0.5 : 0.1;
          return (
            <li key={t.id} onClick={() => p.onSelect(t)}
              className={`cursor-pointer rounded-md border p-3 ${active ? "border-sky-500 bg-sky-500/10" : "border-slate-800 bg-slate-900/60"}`}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span>{t.label}</span>
                <span className="tabular-nums text-sky-300">{v > 0 ? "+" : ""}{v.toFixed(1)} {unitLabel(t.unit)}</span>
              </div>
              <input type="range" className="w-full accent-sky-400" min={t.range[0]} max={t.range[1]} step={step} value={v}
                aria-label={t.label}
                onPointerDown={p.onCheckpoint}
                onKeyDown={(e) => { if (e.key.startsWith("Arrow")) p.onCheckpoint(); }}
                onChange={(e) => p.onChange(t.id, parseFloat(e.target.value))} />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>{t.range[0]}</span>
                <button className="text-slate-400 hover:text-slate-200" onClick={(e) => { e.stopPropagation(); p.onResetTool(t.id); }}>sıfırla</button>
                <span>+{t.range[1]}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
