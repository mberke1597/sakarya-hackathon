import { Link, Navigate, useNavigate } from "react-router-dom";
import { ModelViewer } from "@/features/viewer/ModelViewer";
import { MODE_LABELS } from "@/features/upload/uploadValidation";
import { AlertIcon } from "@/components/ui/icons";
import { JobProgress } from "./JobProgress";
import { useReconstruction } from "./ReconstructionContext";

const INPUT_TR: Record<string, string> = {
  front: "ön fotoğraf", left_45: "sol çapraz fotoğraf", right_45: "sağ çapraz fotoğraf",
  left_profile: "sol profil fotoğraf", right_profile: "sağ profil fotoğraf", bottom: "alttan fotoğraf", video: "video",
};

export function ReconstructionPage() {
  const r = useReconstruction();
  const nav = useNavigate();

  if (r.status === "idle") {
    return (
      <div className="card enter mx-auto mt-16 max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold">Henüz model oluşturulmadı</h1>
        <p className="mt-1.5 text-sm text-dim">Önce üç fotoğraf yükleyin; model birkaç on saniyede hazır olur.</p>
        <Link to="/" className="btn btn-primary mt-5">Fotoğraf yükle</Link>
      </div>
    );
  }
  if (r.status === "error") {
    return (
      <div className="card enter mx-auto mt-10 max-w-[640px] !border-[#5a2a31] p-6 sm:p-10">
        <span className="grid h-12 w-12 place-items-center rounded-[12px] bg-danger-bg text-danger-fg"><AlertIcon width={24} height={24} /></span>
        <h1 className="mt-5 text-[26px] font-bold tracking-tight">Model oluşturulamadı</h1>
        <p role="alert" className="mt-2 text-[15px] leading-relaxed text-[#c3d1cf]">{r.error}</p>
        <div className="mt-6 rounded-[12px] bg-well p-4">
          <div className="cap">NASIL DÜZELTİLİR</div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-dim">
            <li>Yüzün kadrajı doldurduğundan ve net olduğundan emin olun.</li>
            <li>Gözlüksüz, eşit aydınlatmada ve nötr ifadeyle çekin.</li>
            <li>Ön ve iki çapraz fotoğrafın aynı kişiye ait olduğunu kontrol edin.</li>
          </ul>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <Link to="/" className="btn btn-primary btn-lg">Fotoğrafları düzelt</Link>
          {Object.keys(r.files).length > 0 && <button onClick={async () => { const id = await r.submit(); if (id) nav(`/jobs/${id}`); }} className="btn btn-lg">Yeniden dene</button>}
          {r.jobId && <span className="ml-auto text-xs text-faint">İş kodu <span className="num">{r.jobId}</span></span>}
        </div>
      </div>
    );
  }
  if (r.status === "ready" || r.status === "loading-model") {
    return (
      <div className="space-y-3">
        {(r.inputMode || r.inputsUsed) && (
          <p data-testid="inputs-used" className="pill h-auto flex-wrap whitespace-normal py-1.5">
            {r.inputMode && <>Girdi modu: <b>{MODE_LABELS[r.inputMode]}</b></>}
            {r.inputsUsed && r.inputsUsed.length > 0 && <>{r.inputMode ? " · " : ""}Kullanılan girdiler: {r.inputsUsed.map((n) => INPUT_TR[n] ?? n).join(", ")}</>}
          </p>
        )}
        {r.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-[12px] border border-warn-line bg-warn-bg px-3.5 py-2.5 text-sm text-warn-fg">
            {r.warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertIcon className="mt-0.5 shrink-0" width={14} height={14} />{w}</li>)}{/* düz metin */}
          </ul>
        )}
        {r.modelUrl && <ModelViewer url={r.modelUrl} />}
      </div>
    );
  }
  return <div className="pt-12"><JobProgress /></div>;
}
export { Navigate };
