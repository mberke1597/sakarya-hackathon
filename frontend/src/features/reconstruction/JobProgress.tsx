import { useReconstruction, type AppStatus } from "./ReconstructionContext";

export const STAGE_LABELS: Record<string, string> = {
  p1_validate: "Fotoğraflar kontrol ediliyor",
  p2_preprocess: "Yüz hazırlanıyor",
  p3_fit: "3D kafa oturtuluyor",
  p4_nose: "Burun kişiye göre inceltiliyor",
  p5_texture: "Ten dokusu oluşturuluyor",
  p6_export: "Model hazırlanıyor",
};

const STEPS: { key: string; label: string }[] = [
  { key: "uploading", label: "Dosyalar gönderiliyor" },
  { key: "queued", label: "Sırada bekliyor" },
  { key: "processing", label: "Model oluşturuluyor" },
  { key: "loading-model", label: "Model yükleniyor" },
];

function currentIndex(status: AppStatus, jobStatus?: string) {
  if (status === "uploading") return 0;
  if (status === "loading-model" || status === "ready") return 3;
  if (jobStatus === "processing") return 2;
  return 1;
}

export function JobProgress() {
  const { status, jobStatus, jobId, stage } = useReconstruction();
  const idx = currentIndex(status, jobStatus);
  return (
    <ol className="space-y-3">
      {STEPS.map((s, i) => (
        <li key={s.key} className="flex items-center gap-3 text-sm">
          <span className={`h-3 w-3 rounded-full ${i < idx ? "bg-emerald-500" : i === idx ? "animate-pulse bg-sky-400" : "bg-slate-700"}`} />
          <span className={i <= idx ? "text-slate-100" : "text-slate-500"}>{s.label}{i === idx && i === 2 && stage ? ` — ${STAGE_LABELS[stage] ?? stage}` : ""}</span>
        </li>
      ))}
      {jobId && <li className="pt-2 text-xs text-slate-500">İş no: {jobId}</li>}
    </ol>
  );
}
