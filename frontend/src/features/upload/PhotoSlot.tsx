import { useEffect, useRef, useState } from "react";
import type { SlotKey } from "@/types/api";
import { CheckIcon } from "@/components/ui/icons";
import { PoseGlyph } from "./PoseGlyph";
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
  const [name, angle] = title.includes("(") ? [title.slice(0, title.indexOf("(")).trim(), title.slice(title.indexOf("("))] : [title, ""];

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

  const open = () => input.current?.click();

  return (
    <div className={`card enter flex flex-col gap-2.5 p-3 ${error ? "!border-danger-line" : file ? "!border-accent-line" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold">{name}{angle && <span className="ml-1 text-accent">{angle}</span>}</span>
        {!file && <span className={`text-xs ${required ? "font-medium text-warn-fg" : "text-faint"}`}>{required ? "Zorunlu" : "İsteğe bağlı"}</span>}
      </div>

      <div
        role={file ? undefined : "button"}
        tabIndex={file ? undefined : 0}
        aria-label={file ? undefined : `${title} dosyası seç`}
        onKeyDown={(e) => { if (!file && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { if (e.dataTransfer.files.length > 1) { setDrag(false); return; } e.preventDefault(); setDrag(false); accept(e.dataTransfer.files[0]); }}
        onClick={() => !file && open()}
        className={`relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[12px] border text-center sm:aspect-auto sm:h-44 transition-colors duration-200
          ${drag ? "border-accent bg-accent/10" : error ? "border-danger-line bg-danger-wash" : file ? "border-accent-line bg-ok-bg" : "cursor-pointer border-dashed border-[#34494f] bg-well hover:border-accent/60"}`}
      >
        {file && preview ? (
          isVideo ? <video src={preview} className="h-full w-full object-cover" muted controls />
                  : <img src={preview} alt={title} className="h-full w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-2 px-4">
            <PoseGlyph slot={slot} />
            <p className="text-xs text-dim">{hint}</p>
            <p className="text-xs text-faint">Sürükleyin veya tıklayın</p>
          </div>
        )}
        {file && <span className="pill pill-ok absolute left-2.5 top-2.5"><CheckIcon width={12} height={12} strokeWidth={2.2} />Yüklendi</span>}
        {error && !file && <span className="pill pill-bad absolute left-2.5 top-2.5">Hata</span>}
      </div>

      <input ref={input} type="file" hidden accept={isVideo ? "video/*" : "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"}
        onChange={(e) => { accept(e.target.files?.[0]); e.target.value = ""; }} />

      {file && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0 truncate text-dim" title={file.name}>
            {file.name} <span className="num text-faint">· {(file.size / 1048576).toFixed(1).replace(".", ",")} MB</span>
          </span>
          <span className="flex shrink-0 gap-1">
            <button className="btn btn-quiet btn-sm" onClick={open}>Değiştir</button>
            <button className="btn btn-quiet btn-sm hover:!text-danger" onClick={() => { setError(null); onChange(undefined); }}>Kaldır</button>
          </span>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger-fg">{error}</p>}
    </div>
  );
}
