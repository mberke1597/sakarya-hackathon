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

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function JobProgress() {
  const { status, jobStatus, jobId, stage, startedAt, warnings, inputMode } = useReconstruction();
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
    <div className="card enter mx-auto w-full max-w-3xl p-8">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight" aria-live="polite">{headline}</h1>
          <p className="mt-1.5 text-sm text-dim">
            {status === "uploading" ? "Fotoğraflarınız bu bilgisayardaki sunucuya aktarılıyor."
              : processing ? "Birkaç on saniye sürer. Bu sayfayı açık tutun."
              : loadingModel ? "Neredeyse hazır."
              : "Önünüzdeki iş bitince başlayacak."}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <div data-testid="elapsed" className="num text-4xl font-semibold tracking-tight" aria-label={`Geçen süre ${fmt(elapsed)}`}>{fmt(elapsed)}</div>
          <div className="text-xs text-dim">geçen süre</div>
        </div>
      </div>

      <ol className="mt-9 grid grid-cols-6 gap-2" aria-label="İşlem aşamaları">
        {STAGE_IDS.map((id, i) => {
          const done = i < stageIdx;
          const active = i === stageIdx;
          return (
            <li key={id} className="min-w-0" aria-current={active ? "step" : undefined}>
              <div className="h-1.5 overflow-hidden rounded-full bg-line-strong">
                <div className={`h-full rounded-full transition-all duration-500 ${done ? "w-full bg-accent" : active ? "w-1/2 bg-accent pulse-dot" : "w-0"}`} />
              </div>
              <div className={`mt-2.5 flex items-center gap-1.5 text-[13px] ${done ? "text-dim" : active ? "font-medium text-fg" : "text-faint"}`}>
                {done && <CheckIcon className="shrink-0 text-accent" width={13} height={13} strokeWidth={2.2} />}
                <span className="truncate">{STAGE_SHORT[id]}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {inputMode && <p data-testid="input-mode" className="mt-5 text-xs text-dim">Girdi: {MODE_LABELS[inputMode]}</p>}

      {warnings.length > 0 && (
        <ul className="mt-7 space-y-1.5 rounded-[10px] border border-warn/30 bg-warn/8 p-3.5 text-sm text-warn">
          {warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertIcon className="mt-0.5 shrink-0" width={14} height={14} />{w}</li>)}
        </ul>
      )}
      {jobId && <p className="mt-7 text-xs text-faint">İş no: <span className="num">{jobId}</span></p>}
    </div>
  );
}
