import { Link, Navigate } from "react-router-dom";
import { ModelViewer } from "@/features/viewer/ModelViewer";
import { JobProgress } from "./JobProgress";
import { useReconstruction } from "./ReconstructionContext";

export function ReconstructionPage() {
  const r = useReconstruction();

  if (r.status === "idle") {
    return (
      <div className="mx-auto max-w-md pt-20 text-center">
        <p className="mb-4 text-slate-400">Henüz bir iş başlatılmadı.</p>
        <Link to="/" className="text-sky-400 hover:underline">Fotoğraf yüklemeye git</Link>
      </div>
    );
  }
  if (r.status === "error") {
    return (
      <div className="mx-auto max-w-md space-y-4 pt-20 text-center">
        <p role="alert" className="text-rose-400">{r.error}</p>
        <div className="flex justify-center gap-3">
          <button onClick={() => r.submit()} className="rounded-md bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950">Tekrar dene</button>
          <Link to="/" className="rounded-md border border-slate-700 px-4 py-2 text-sm">Geri dön</Link>
        </div>
      </div>
    );
  }
  if (r.status === "ready" || r.status === "loading-model") {
    return (
      <div className="space-y-3">
        {r.warnings.length > 0 && (
          <ul className="rounded-md border border-amber-700/50 bg-amber-950/30 p-3 text-xs text-amber-300">
            {r.warnings.map((w, i) => <li key={i}>{w}</li>)}{/* düz metin olarak render edilir */}
          </ul>
        )}
        {r.modelUrl && <ModelViewer url={r.modelUrl} />}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-sm pt-20">
      <h1 className="mb-6 text-xl font-semibold">İşleniyor…</h1>
      <JobProgress />
    </div>
  );
}
export { Navigate };
