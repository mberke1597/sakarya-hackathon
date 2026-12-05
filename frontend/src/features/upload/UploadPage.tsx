import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth, type HealthState } from "@/services/useHealth";
import { CheckIcon } from "@/components/ui/icons";
import { PhotoSlot } from "./PhotoSlot";
import { VideoCard } from "./VideoCard";
import { MODES, OPTIONAL, OPTIONAL_EXTRA, REQUIRED, allRequiredPresent, modeSlots, requiredSlots, type InputMode } from "./uploadValidation";

const GUIDE = ["İyi ve eşit aydınlatma", "Nötr yüz ifadesi", "Yüz kadrajı doldursun", "Gözlük takmayın"];
const AUTO_START_SECONDS = 3;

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
  const { files, setFiles, submit, status, mode, setMode } = useReconstruction();
  const nav = useNavigate();
  const health = useHealth();
  const hv = healthView(health);
  const ready = allRequiredPresent(files, mode);
  const healthReady = health.kind === "ready";
  const idle = status === "idle" || status === "error";
  const canSubmit = ready && idle && healthReady;

  // Otomatik başlatma: gerekli girdiler tamamsa (ve sunucu hazırsa) geri sayım, sonra gönder.
  // Dosya/mod değişirse geri sayım yeniden başlar; İptal bir sonraki değişikliğe kadar durdurur.
  const sig = ready ? `${mode}|${modeSlots(mode).map((k) => { const f = files[k]; return f ? `${k}:${f.name}:${f.size}:${f.lastModified}` : ""; }).join("|")}` : "";
  const [cancelledSig, setCancelledSig] = useState<string>();
  const [left, setLeft] = useState<number>();
  const submittedSig = useRef<string | undefined>(undefined);
  const start = useCallback(async () => {
    submittedSig.current = sig;
    setLeft(undefined);
    nav("/reconstruction");
    await submit();
  }, [sig, nav, submit]);
  const startRef = useRef(start);
  startRef.current = start;
  const armed = ready && idle && !!sig && sig !== cancelledSig && sig !== submittedSig.current;
  useEffect(() => {
    if (!armed || !healthReady) { setLeft(undefined); return; }
    let n = AUTO_START_SECONDS;
    setLeft(n);
    const id = setInterval(() => {
      n -= 1;
      if (n <= 0) { clearInterval(id); void startRef.current(); } else setLeft(n);
    }, 1000);
    return () => clearInterval(id);
  }, [armed, healthReady, sig]);

  const set = (k: SlotKey) => (f?: File) => {
    const next = { ...files };
    if (f) next[k] = f; else delete next[k];
    setFiles(next);
  };
  const missing = requiredSlots(mode).filter((k) => !files[k]).length;
  const showPhotos = mode !== "video";
  const showVideo = mode !== "photos";

  const profiles = OPTIONAL.filter((k) => files[k]).length;
  const sent = [
    showPhotos ? "3 fotoğraf" : "",
    showPhotos && profiles ? `${profiles} profil` : "",
    showPhotos && files.bottom ? "alttan" : "",
    showVideo && files.video ? "video" : "",
  ].filter(Boolean);
  const reason = !ready
    ? `${missing} zorunlu dosya eksik`
    : !healthReady ? (armed ? "Sunucu hazırlanıyor… hazır olunca model otomatik oluşturulacak" : hv.text)
    : `Hazır: ${sent.join(", ")} gönderilecek`;

  return (
    <div className="mx-auto max-w-6xl space-y-9 pb-32">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight sm:text-[30px] tracking-tight">Fotoğraf veya videodan kişiye özel 3D baş</h1>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-dim">
            Önden ve iki çaprazdan çekilmiş fotoğrafları ya da bir baş çevirme videosunu yükleyin. Model otomatik oluşturulur; ardından burnu milimetre ve derece cinsinden düzenleyip öncesi ile karşılaştırabilirsiniz.
          </p>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-dim">
            {GUIDE.map((g) => <li key={g} className="flex items-center gap-1.5"><CheckIcon className="text-accent" width={14} height={14} />{g}</li>)}
          </ul>
        </div>
        <p role="status" data-testid="health" className={`flex w-fit max-w-full shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium
          ${hv.tone === "ok" ? "border-accent/40 bg-accent/10 text-accent" : hv.tone === "wait" ? "border-line-strong text-dim" : "border-warn/40 bg-warn/10 text-warn"}`}>
          <span className={`h-1.5 w-1.5 rounded-full bg-current ${hv.tone === "wait" ? "pulse-dot" : ""}`} />
          {hv.text}
        </p>
      </section>

      <section aria-labelledby="mode">
        <h2 id="mode" className="mb-3 text-base font-semibold">Girdi yöntemi</h2>
        <div role="radiogroup" aria-label="Girdi modu" data-testid="mode-selector" className="grid gap-3 sm:grid-cols-3">
          {MODES.map((m) => {
            const on = mode === m.key;
            return (
              <button key={m.key} type="button" role="radio" aria-checked={on} data-testid={`mode-${m.key}`}
                onClick={() => setMode(m.key as InputMode)}
                className={`rounded-lg border p-3 text-left transition ${on ? "border-accent bg-accent/10" : "border-line bg-panel hover:border-line-strong"}`}>
                <span className="block text-sm font-semibold">{m.title}</span>
                <span className="mt-1 block text-xs text-dim">{m.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      {showPhotos && (
        <>
          <section aria-labelledby="req">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="req" className="text-base font-semibold">Zorunlu fotoğraflar</h2>
              <span className="text-sm text-dim">Üçü de gerekli</span>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              {REQUIRED.map((k) => <PhotoSlot key={k} slot={k} required file={files[k]} onChange={set(k)} />)}
            </div>
          </section>

          <section aria-labelledby="opt">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="opt" className="text-base font-semibold">İsteğe bağlı fotoğraflar</h2>
              <span className="text-sm text-dim">Profiller burun profilini, alttan fotoğraf burun altını netleştirir</span>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              {[...OPTIONAL, ...OPTIONAL_EXTRA].map((k) => <PhotoSlot key={k} slot={k} file={files[k]} onChange={set(k)} />)}
            </div>
          </section>
        </>
      )}

      {showVideo && (
        <section aria-labelledby="vid">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 id="vid" className="text-base font-semibold">{mode === "video" ? "Baş çevirme videosu" : "Video"}</h2>
            <span className="text-sm text-dim">{mode === "video" ? "Zorunlu" : "Fotoğraflara ek"}</span>
          </div>
          <VideoCard file={files.video} onChange={set("video")} />
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-3 sm:gap-6 sm:px-6 sm:py-3.5">
          {armed && healthReady && left !== undefined ? (
            <p data-testid="auto-countdown" className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-accent sm:text-sm" aria-live="polite">
              Model {left} sn içinde oluşturuluyor…
              <button type="button" onClick={() => setCancelledSig(sig)} className="btn px-2 py-0.5 text-xs">İptal</button>
            </p>
          ) : (
            <p data-testid={armed && !healthReady ? "auto-wait" : undefined}
              className={`text-sm ${canSubmit ? "text-accent" : armed ? "text-warn" : "text-dim"}`} aria-live="polite">{reason}</p>
          )}
          <button
            disabled={!canSubmit}
            onClick={() => void start()}
            className="btn btn-primary shrink-0 px-4 py-2.5 text-[15px] sm:px-6"
          >
            Modeli oluştur
          </button>
        </div>
      </div>
    </div>
  );
}
