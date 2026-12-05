import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth } from "@/services/useHealth";
import { PhotoSlot } from "./PhotoSlot";
import { MODES, OPTIONAL, REQUIRED, allRequiredPresent, modeSlots, requiredSlots, type InputMode } from "./uploadValidation";

const GUIDE = ["İyi, eşit aydınlatma", "Nötr yüz ifadesi", "Yüz kadrajı doldursun", "Gözlük takmayın"];
const VIDEO_TIPS = [
  "6–10 saniyelik tek bir video çekin.",
  "Önce kameraya düz bakın, sonra başınızı yavaşça bir yana tam profile kadar çevirin, ardından diğer yana çevirin.",
  "İyi ışık kullanın, gözlük takmayın, yüzünüz kadrajda kalsın.",
  "Telefondaki orijinal dosyayı gönderin; WhatsApp'tan gelen sıkıştırılmış kopya kaliteyi düşürür.",
];

const AUTO_START_SECONDS = 3;

export function UploadPage() {
  const { files, setFiles, submit, status, mode, setMode } = useReconstruction();
  const nav = useNavigate();
  const health = useHealth();
  const ready = allRequiredPresent(files, mode);
  const healthReady = health.kind === "ready";
  const canSubmit = ready && (status === "idle" || status === "error");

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
  const armed = canSubmit && !!sig && sig !== cancelledSig && sig !== submittedSig.current;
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

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section>
        <h1 className="text-2xl font-semibold">Girdi yöntemini seçin ve yükleyin</h1>
        <div role="radiogroup" aria-label="Girdi modu" data-testid="mode-selector" className="mt-4 grid gap-3 sm:grid-cols-3">
          {MODES.map((m) => {
            const on = mode === m.key;
            return (
              <button key={m.key} type="button" role="radio" aria-checked={on} data-testid={`mode-${m.key}`}
                onClick={() => setMode(m.key as InputMode)}
                className={`rounded-lg border-2 p-3 text-left transition ${on ? "border-sky-400 bg-sky-400/10" : "border-slate-700 bg-slate-900/60 hover:border-slate-500"}`}>
                <span className="block text-sm font-semibold">{m.title}</span>
                <span className="mt-1 block text-xs text-slate-400">{m.desc}</span>
              </button>
            );
          })}
        </div>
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

      {showPhotos && (
        <>
          <section>
            <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-400">Zorunlu fotoğraflar</h2>
            <p className="mb-3 text-xs text-slate-400">Üç fotoğraf gerekli: ön, sağ çapraz (+45°) ve sol çapraz (−45°).</p>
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
        </>
      )}

      {showVideo && (
        <section>
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-400">
            {mode === "video" ? "Baş çevirme videosu" : "Video (fotoğraflara ek)"}
          </h2>
          <ul data-testid="video-tips" className="mb-3 list-disc space-y-1 pl-5 text-xs text-slate-400">
            {VIDEO_TIPS.map((t) => <li key={t}>{t}</li>)}
          </ul>
          <div className="max-w-md">
            <PhotoSlot slot="video" required file={files.video} onChange={set("video")} />
          </div>
        </section>
      )}

      <div className="flex items-center justify-end gap-4 border-t border-slate-800 pt-5">
        {!ready && <span className="text-sm text-slate-400">{missing} zorunlu dosya eksik</span>}
        {armed && !healthReady && <span data-testid="auto-wait" className="text-sm text-amber-300">Sunucu hazırlanıyor… hazır olunca model otomatik oluşturulacak.</span>}
        {armed && healthReady && left !== undefined && (
          <span data-testid="auto-countdown" className="flex items-center gap-2 text-sm text-sky-300">
            Model {left} sn içinde oluşturuluyor…
            <button type="button" onClick={() => setCancelledSig(sig)} className="rounded border border-slate-600 px-2 py-0.5 text-xs text-slate-200 hover:bg-slate-800">İptal</button>
          </span>
        )}
        <button
          disabled={!ready || status === "uploading" || !healthReady}
          onClick={() => void start()}
          className="rounded-md bg-sky-500 px-5 py-2 text-sm font-medium text-slate-950 transition enabled:hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Modeli oluştur
        </button>
      </div>
    </div>
  );
}
