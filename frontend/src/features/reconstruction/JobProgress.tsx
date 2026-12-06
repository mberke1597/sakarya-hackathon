import { useEffect, useState } from "react";
import { MODE_LABELS } from "@/features/upload/uploadValidation";
import { useReconstruction } from "./ReconstructionContext";
import { AlertIcon, CheckIcon } from "@/components/ui/icons";

export const STAGE_LABELS: Record<string, string> = {
  p1_validate: "Girdiler kontrol ediliyor (videodan kareler seçiliyor)",
  p2_preprocess: "Yüz hazırlanıyor",
  p3_fit: "3D kafa oturtuluyor",
  p4_nose: "Burun kişiye göre inceltiliyor",
  p5_texture: "Ten dokusu oluşturuluyor",
  p6_export: "Model hazırlanıyor",
};
const STAGE_SHORT: Record<string, string> = {
  p1_validate: "Kontrol",
  p2_preprocess: "Yüz",
  p3_fit: "3D baş",
  p4_nose: "Burun",
  p5_texture: "Doku",
  p6_export: "Çıktı",
};
const STAGE_IDS = Object.keys(STAGE_LABELS);

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function JobProgress() {
  const { status, jobStatus, jobId, stage, startedAt, warnings, inputMode, jobQuality, cancel } = useReconstruction();
  const [confirm, setConfirm] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;

  const loadingModel = status === "loading-model" || status === "ready";
  const processing = jobStatus === "processing" && !loadingModel;
  const stageIdx = loadingModel ? STAGE_IDS.length : processing && stage ? Math.max(0, STAGE_IDS.indexOf(stage)) : -1;

  const headline = status === "uploading" ? "Dosyalar gönderiliyor"
    : loadingModel ? "Model ekrana yükleniyor"
    : processing ? (stage ? STAGE_LABELS[stage] ?? stage : "Model oluşturuluyor")
    : "Sırada bekliyor";

  return (
    <div className="enter mx-auto grid w-full max-w-5xl gap-5 lg:grid-cols-[1fr_1.4fr]">
      <div className="card flex flex-col items-center p-8 text-center">
        <div className="relative grid h-[260px] w-[260px] place-items-center">
          <svg width="260" height="260" viewBox="0 0 260 260" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="130" cy="130" r="120" fill="none" stroke="#1d2e34" strokeWidth="8" />
            <circle cx="130" cy="130" r="120" fill="none" stroke="#3cc7b1" strokeWidth="8" strokeLinecap="round"
              strokeDasharray="754" strokeDashoffset={754 * (1 - Math.min(1, Math.max(0, stageIdx + 0.5) / STAGE_IDS.length))} className="transition-all duration-500" />
          </svg>
          <div>
            <div className="cap">GEÇEN SÜRE</div>
            <div data-testid="elapsed" className="num mt-1 text-[56px] font-bold leading-none tracking-[-0.03em] sm:text-[64px]" aria-label={`Geçen süre ${fmt(elapsed)}`}>{fmt(elapsed)}</div>
          </div>
        </div>
        <p className="mt-5 text-sm text-dim">{jobQuality === "fast" ? "Hızlı mod: tahmini süre yaklaşık 1 dakika" : "Yüksek kalite: tahmini süre yaklaşık 3 dakika"}</p>
        {inputMode && <p data-testid="input-mode" className="pill mt-4">Girdi: {MODE_LABELS[inputMode]}</p>}
        <p className="mt-4 text-help text-faint">Bu sayfayı kapatsanız bile iş sunucuda devam eder.{jobId && <> Geri dönmek için: <span className="num">/jobs/{jobId}</span></>}</p>
        {jobId && !loadingModel && (confirm
          ? <div className="mt-4 flex gap-2"><button data-testid="cancel-confirm" className="btn btn-sm !border-[#5a2a31] text-danger-fg" onClick={() => { setConfirm(false); void cancel(); }}>Evet, iptal et</button><button className="btn btn-sm" onClick={() => setConfirm(false)}>Vazgeç</button></div>
          : <button data-testid="cancel-job" className="btn btn-sm mt-4" onClick={() => setConfirm(true)}>İşi iptal et</button>)}
      </div>

      <div className="card p-6 sm:p-8">
        <h1 className="text-section font-semibold" aria-live="polite">{headline}</h1>
        <p className="mt-1 text-sm text-dim">
          {status === "uploading" ? "Fotoğraflarınız bu bilgisayardaki sunucuya aktarılıyor."
            : processing ? "Birkaç on saniye sürer. Bu sayfayı açık tutun."
            : loadingModel ? "Neredeyse hazır."
            : "Önünüzdeki iş bitince başlayacak."}
        </p>
        <ol className="mt-5" aria-label="İşlem aşamaları">
          {STAGE_IDS.map((id, i) => {
            const done = i < stageIdx;
            const active = i === stageIdx;
            return (
              <li key={id} className="flex items-center gap-4 border-b border-line-soft py-3.5 last:border-0" aria-current={active ? "step" : undefined}>
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold num ${done ? "bg-accent-wash text-accent" : active ? "bg-accent text-accent-ink" : "border border-line-strong text-faint"}`}>
                  {done ? <CheckIcon width={13} height={13} strokeWidth={2.4} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[15px] font-semibold ${active ? "text-accent" : done ? "text-fg" : "text-faint"}`}>{STAGE_SHORT[id]}</span>
                  <span className="block text-help text-dim">{STAGE_LABELS[id]}</span>
                </span>
                {active && <span className="pulse-dot h-1.5 w-6 shrink-0 rounded-full bg-accent" aria-hidden />}
              </li>
            );
          })}
        </ol>
        {warnings.length > 0 && (
          <ul className="mt-5 space-y-2">
            {warnings.map((w, i) => <li key={i} className="flex gap-2 rounded-[12px] border border-warn-line bg-warn-bg p-3 text-sm text-warn-fg"><AlertIcon className="mt-0.5 shrink-0" width={14} height={14} />{w}</li>)}
          </ul>
        )}
        {jobId && <p className="mt-5 text-xs text-faint">İş no: <span className="num">{jobId}</span></p>}
      </div>
    </div>
  );
}
