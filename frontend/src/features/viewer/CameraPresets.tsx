import type { CameraPresetId } from "@/types/model";

export const PRESETS: { id: CameraPresetId; label: string; short: string; yaw: number }[] = [
  { id: "left_profile", label: "Sol −90°", short: "Sol 90°", yaw: -90 },
  { id: "left_45", label: "Sol −45°", short: "Sol 45°", yaw: -45 },
  { id: "front", label: "Ön 0°", short: "Ön", yaw: 0 },
  { id: "right_45", label: "Sağ +45°", short: "Sağ 45°", yaw: 45 },
  { id: "right_profile", label: "Sağ +90°", short: "Sağ 90°", yaw: 90 },
  { id: "bottom", label: "Alt", short: "Alt", yaw: 0 },
];

/** Yukarıdan görünüş: burun yönü kamera açısını gösterir. */
function Glyph({ yaw, bottom }: { yaw: number; bottom?: boolean }) {
  return (
    <svg width="30" height="30" viewBox="0 0 64 64" fill="none" aria-hidden>
      {bottom ? (
        <>
          <ellipse cx="32" cy="30" rx="15" ry="13" stroke="currentColor" strokeWidth="2.2" />
          <path d="M26 30l6 9 6-9" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
          <path d="M32 52v-6M28.5 49l3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <g transform={`rotate(${-yaw} 32 28)`}>
          <ellipse cx="32" cy="28" rx="15" ry="17" stroke="currentColor" strokeWidth="2.2" />
          <path d="M28 43.5L32 52l4-8.5" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

const SEG_ORDER: CameraPresetId[] = ["front", "right_45", "left_45", "right_profile", "left_profile", "bottom"];

export function CameraPresets({ active, onPick, variant = "grid" }: { active?: CameraPresetId; onPick: (p: CameraPresetId) => void; variant?: "grid" | "seg" }) {
  if (variant === "seg") {
    const items = SEG_ORDER.map((id) => PRESETS.find((p) => p.id === id)!);
    return (
      <div className="seg max-w-full overflow-x-auto" role="group" aria-label="Kamera görünümü">
        {items.map((p) => (
          <button key={p.id} onClick={() => onPick(p.id)} aria-pressed={active === p.id}>{p.short}</button>
        ))}
      </div>
    );
  }
  return (
    <section className="space-y-2.5" aria-labelledby="views">
      <h2 id="views" className="text-sm font-semibold">Görünümler</h2>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Kamera görünümü">
        {PRESETS.map((p) => {
          const on = active === p.id;
          return (
            <button key={p.id} onClick={() => onPick(p.id)} aria-pressed={on}
              className={`flex flex-col items-center gap-0.5 rounded-[9px] border px-1 pb-1.5 pt-1 text-xs transition-colors duration-150
                ${on ? "border-accent/70 bg-accent/12 text-accent-strong" : "border-line bg-ink/40 text-dim hover:border-line-strong hover:text-fg"}`}>
              <Glyph yaw={p.yaw} bottom={p.id === "bottom"} />
              <span className="num">{p.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
