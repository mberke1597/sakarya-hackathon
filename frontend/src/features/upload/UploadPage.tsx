import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth } from "@/services/useHealth";
import { PhotoSlot } from "./PhotoSlot";
import { OPTIONAL, REQUIRED, allRequiredPresent } from "./uploadValidation";

const GUIDE = ["İyi, eşit aydınlatma", "Nötr yüz ifadesi", "Yüz kadrajı doldursun", "Gözlük takmayın"];

export function UploadPage() {
  const { files, setFiles, submit, status } = useReconstruction();
  const nav = useNavigate();
  const health = useHealth();
  const ready = allRequiredPresent(files);
  const set = (k: SlotKey) => (f?: File) => {
    const next = { ...files };
    if (f) next[k] = f; else delete next[k];
    setFiles(next);
  };
  const missing = REQUIRED.filter((k) => !files[k]).length;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section>
        <h1 className="text-2xl font-semibold">Fotoğraflarınızı yükleyin</h1>
        <ul className="mt-3 flex flex-wrap gap-2 text-xs text-slate-300">
          {GUIDE.map((g) => <li key={g} className="rounded-full border border-slate-700 px-3 py-1">{g}</li>)}
        </ul>
      </section>

      <p role="status" data-testid="health" className={`rounded-md border px-3 py-2 text-sm ${health.kind === "ready" ? "border-emerald-700/50 text-emerald-300" : health.kind === "checking" ? "border-slate-700 text-slate-400" : "border-amber-700/50 text-amber-300"}`}>
        {health.kind === "ready" ? (health.busy ? "Sunucu hazır (şu an başka bir iş işleniyor; sıraya alınırsınız)." : "Sunucu hazır.")
          : health.kind === "loading" ? "Model hazırlanıyor…"
          : health.kind === "error" ? `Sunucu hatası: ${health.message}`
          : health.kind === "offline" ? "Sunucuya ulaşılamıyor. Backend'in çalıştığından emin olun." : "Sunucu denetleniyor…"}
      </p>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Zorunlu fotoğraflar</h2>
        <div className="grid grid-cols-3 gap-5">
          {REQUIRED.map((k) => <PhotoSlot key={k} slot={k} required file={files[k]} onChange={set(k)} />)}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">İsteğe bağlı</h2>
        <div className="grid grid-cols-3 gap-5">
          {OPTIONAL.map((k) => <PhotoSlot key={k} slot={k} file={files[k]} onChange={set(k)} />)}
        </div>
      </section>

      <div className="flex items-center justify-end gap-4 border-t border-slate-800 pt-5">
        {!ready && <span className="text-sm text-slate-400">{missing} zorunlu fotoğraf eksik</span>}
        <button
          disabled={!ready || status === "uploading" || health.kind !== "ready"}
          onClick={async () => { nav("/reconstruction"); await submit(); }}
          className="rounded-md bg-sky-500 px-5 py-2 text-sm font-medium text-slate-950 transition enabled:hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Modeli oluştur
        </button>
      </div>
    </div>
  );
}
