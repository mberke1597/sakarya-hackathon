import type { CameraPresetId } from "@/types/model";

export const PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: "front", label: "Ön 0°" },
  { id: "right_45", label: "Sağ +45°" },
  { id: "left_45", label: "Sol −45°" },
  { id: "right_profile", label: "Sağ +90°" },
  { id: "left_profile", label: "Sol −90°" },
  { id: "bottom", label: "Alt" },
];

export function CameraPresets({ active, onPick }: { active?: CameraPresetId; onPick: (p: CameraPresetId) => void }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Görünümler</h2>
      <div className="grid grid-cols-3 gap-2">
        {PRESETS.map((p) => (
          <button key={p.id} onClick={() => onPick(p.id)}
            className={`rounded border px-2 py-1.5 text-xs ${active === p.id ? "border-sky-500 bg-sky-500/10 text-sky-300" : "border-slate-700 hover:bg-slate-800"}`}>
            {p.label}
          </button>
        ))}
      </div>
    </section>
  );
}
