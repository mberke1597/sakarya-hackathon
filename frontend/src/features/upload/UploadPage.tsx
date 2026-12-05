import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth, type HealthState } from "@/services/useHealth";
import { CheckIcon } from "@/components/ui/icons";
import { PhotoSlot } from "./PhotoSlot";
import { VideoCard } from "./VideoCard";
import { REQUIRED, allRequiredPresent } from "./uploadValidation";

const PROFILES: SlotKey[] = ["right_profile", "left_profile"];
const GUIDE = ["İyi ve eşit aydınlatma", "Nötr yüz ifadesi", "Yüz kadrajı doldursun", "Gözlük takmayın"];

function healthView(h: HealthState): { tone: "ok" | "wait" | "bad"; text: string } {
  switch (h.kind) {
    case "ready": return { tone: "ok", text: h.busy ? "Sunucu hazır, şu an başka bir iş var; sıraya alınırsınız" : "Sunucu hazır" };
    case "loading": return { tone: "wait", text: "Model hazırlanıyor" };
    case "error": return { tone: "bad", text: `Sunucu hatası: ${h.message}` };
    case "offline": return { tone: "bad", text: "Sunucuya ulaşılamıyor. Backend'in çalıştığından emin olun" };
    default: return { tone: "wait", text: "Sunucu denetleniyor" };
  }
}

export function UploadPage() {
  const { files, setFiles, submit, status } = useReconstruction();
  const nav = useNavigate();
  const health = useHealth();
  const hv = healthView(health);
  const ready = allRequiredPresent(files);
  const set = (k: SlotKey) => (f?: File) => {
    const next = { ...files };
    if (f) next[k] = f; else delete next[k];
    setFiles(next);
  };
  const missing = REQUIRED.filter((k) => !files[k]).length;
  const canSubmit = ready && status !== "uploading" && health.kind === "ready";

  const extras = [PROFILES.filter((k) => files[k]).length ? `${PROFILES.filter((k) => files[k]).length} profil` : "", files.video ? "video" : ""].filter(Boolean);
  const reason = !ready
    ? `${missing} zorunlu fotoğraf eksik`
    : health.kind !== "ready" ? hv.text
    : `Hazır: 3 fotoğraf${extras.length ? " ve " + extras.join(", ") : ""} gönderilecek`;

  return (
    <div className="mx-auto max-w-6xl space-y-9 pb-28">
      <section className="flex items-end justify-between gap-8">
        <div>
          <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Üç fotoğraftan kişiye özel 3D baş</h1>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-dim">
            Önden ve iki çaprazdan çekilmiş fotoğrafları yükleyin. Modeli oluşturduktan sonra burnu milimetre ve derece cinsinden düzenleyip öncesi ile karşılaştırabilirsiniz.
          </p>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-dim">
            {GUIDE.map((g) => <li key={g} className="flex items-center gap-1.5"><CheckIcon className="text-accent" width={14} height={14} />{g}</li>)}
          </ul>
        </div>
        <p role="status" data-testid="health" className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium
          ${hv.tone === "ok" ? "border-accent/40 bg-accent/10 text-accent" : hv.tone === "wait" ? "border-line-strong text-dim" : "border-warn/40 bg-warn/10 text-warn"}`}>
          <span className={`h-1.5 w-1.5 rounded-full bg-current ${hv.tone === "wait" ? "pulse-dot" : ""}`} />
          {hv.text}
        </p>
      </section>

      <section aria-labelledby="req">
        <div className="mb-3 flex items-baseline gap-3">
          <h2 id="req" className="text-base font-semibold">Zorunlu fotoğraflar</h2>
          <span className="text-sm text-dim">Üçü de gerekli</span>
        </div>
        <div className="grid grid-cols-3 gap-5">
          {REQUIRED.map((k) => <PhotoSlot key={k} slot={k} required file={files[k]} onChange={set(k)} />)}
        </div>
      </section>

      <section aria-labelledby="opt">
        <div className="mb-3 flex items-baseline gap-3">
          <h2 id="opt" className="text-base font-semibold">Profil fotoğrafları</h2>
          <span className="text-sm text-dim">İsteğe bağlı, burun profilini netleştirir</span>
        </div>
        <div className="grid grid-cols-3 gap-5">
          {PROFILES.map((k) => <PhotoSlot key={k} slot={k} file={files[k]} onChange={set(k)} />)}
        </div>
      </section>

      <section aria-labelledby="vid">
        <div className="mb-3 flex items-baseline gap-3">
          <h2 id="vid" className="text-base font-semibold">Video</h2>
          <span className="text-sm text-dim">İsteğe bağlı</span>
        </div>
        <VideoCard file={files.video} onChange={set("video")} />
      </section>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-3.5">
          <p className={`text-sm ${canSubmit ? "text-accent" : "text-dim"}`} aria-live="polite">{reason}</p>
          <button
            disabled={!canSubmit}
            onClick={async () => { nav("/reconstruction"); await submit(); }}
            className="btn btn-primary px-6 py-2.5 text-[15px]"
          >
            Modeli oluştur
          </button>
        </div>
      </div>
    </div>
  );
}
