import { useEffect, useRef, useState } from "react";
import type { SlotKey } from "@/types/api";
import { SLOT_LABELS, validateFile } from "./uploadValidation";

interface Props {
  slot: SlotKey;
  file?: File;
  required?: boolean;
  onChange: (f: File | undefined) => void;
}

export function PhotoSlot({ slot, file, required, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<string>();
  const isVideo = slot === "video";
  const { title, hint } = SLOT_LABELS[slot];

  useEffect(() => {
    if (!file) { setPreview(undefined); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const accept = (f?: File) => {
    if (!f) return;
    const err = validateFile(slot, f);
    setError(err);
    if (!err) onChange(f);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium">{title}</span>
        <span className={`text-xs ${required ? "text-amber-400" : "text-slate-500"}`}>{required ? "Zorunlu" : "İsteğe bağlı"}</span>
      </div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); accept(e.dataTransfer.files[0]); }}
        onClick={() => !file && input.current?.click()}
        className={`relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border-2 border-dashed text-center transition
          ${drag ? "border-sky-400 bg-sky-400/10" : file ? "border-emerald-600/60 bg-slate-900" : "cursor-pointer border-slate-700 bg-slate-900/60 hover:border-slate-500"}`}
      >
        {file && preview ? (
          isVideo ? <video src={preview} className="h-full w-full object-cover" muted controls />
                  : <img src={preview} alt={title} className="h-full w-full object-cover" />
        ) : (
          <div className="px-3 text-xs text-slate-400">
            <p className="mb-1 text-slate-300">Dosyayı sürükleyin veya tıklayın</p>
            <p>{hint}</p>
          </div>
        )}
      </div>
      <input ref={input} type="file" hidden accept={isVideo ? "video/*" : "image/jpeg,image/png,image/webp"}
        onChange={(e) => { accept(e.target.files?.[0]); e.target.value = ""; }} />
      {file && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
          <span className="truncate" title={file.name}>{file.name} · {(file.size / 1048576).toFixed(1)} MB</span>
          <span className="flex shrink-0 gap-2">
            <button className="text-sky-400 hover:underline" onClick={() => input.current?.click()}>Değiştir</button>
            <button className="text-rose-400 hover:underline" onClick={() => { setError(null); onChange(undefined); }}>Kaldır</button>
          </span>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
