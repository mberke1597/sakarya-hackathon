import { Link, Navigate } from "react-router-dom";
import { ModelViewer } from "@/features/viewer/ModelViewer";
import { AlertIcon } from "@/components/ui/icons";
import { JobProgress } from "./JobProgress";
import { useReconstruction } from "./ReconstructionContext";

export function ReconstructionPage() {
  const r = useReconstruction();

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
      <div className="card enter mx-auto mt-16 max-w-lg p-8">
        <div className="flex items-start gap-3">
          <AlertIcon className="mt-1 shrink-0 text-danger" width={20} height={20} />
          <div>
            <h1 className="text-lg font-semibold">Model oluşturulamadı</h1>
            <p role="alert" className="mt-1.5 text-sm leading-relaxed text-dim">{r.error}</p>
            <p className="mt-3 text-sm text-dim">Tekrar deneyebilir ya da fotoğrafları değiştirmek için geri dönebilirsiniz.</p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Link to="/" className="btn">Fotoğrafları değiştir</Link>
          <button onClick={() => r.submit()} className="btn btn-primary">Tekrar dene</button>
        </div>
      </div>
    );
  }
  if (r.status === "ready" || r.status === "loading-model") {
    return (
      <div className="space-y-3">
        {r.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-[10px] border border-warn/30 bg-warn/8 px-3.5 py-2.5 text-sm text-warn">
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
