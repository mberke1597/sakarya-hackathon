import { useEffect, useRef, useState } from "react";
import { AlertIcon, CheckIcon, VideoIcon } from "@/components/ui/icons";
import { MAX_VIDEO_MB, validateFile } from "./uploadValidation";

const TIPS = [
  "5–10 saniye çekin.",
  "Başınızı soldan sağa yavaşça çevirin.",
  "Yüz her an kadrajda, ışık eşit olsun.",
  "Kamera sabit, ifade nötr, gözlüksüz.",
];

function durationWarning(sec: number): string | null {
  if (!Number.isFinite(sec)) return null;
  if (sec < 4) return "Video çok kısa. 5–10 saniye en iyi sonucu verir.";
  if (sec > 15) return "Video uzun. 5–10 saniye yeterli; yükleme gereğinden uzun sürebilir.";
  return null;
}

export function VideoCard({ file, onChange }: { file?: File; onChange: (f: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [duration, setDuration] = useState<number>();

  useEffect(() => {
    setDuration(undefined);
    if (!file) { setPreview(undefined); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const accept = (f?: File) => {
    if (!f) return;
    const err = validateFile("video", f);
    setError(err);
    if (!err) onChange(f);
  };
  const open = () => input.current?.click();
  const warn = duration !== undefined ? durationWarning(duration) : null;

  return (
    <div className="card enter grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-6 p-4">
      <div className="flex flex-col gap-2">
        <div
          role={file ? undefined : "button"}
          tabIndex={file ? undefined : 0}
          aria-label={file ? undefined : "Video dosyası seç"}
          onKeyDown={(e) => { if (!file && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); accept(e.dataTransfer.files[0]); }}
          onClick={() => !file && open()}
          className={`flex aspect-video items-center justify-center overflow-hidden rounded-[10px] border text-center transition-colors duration-200
            ${drag ? "border-accent bg-accent/10" : file ? "border-line bg-black" : "cursor-pointer border-dashed border-line-strong bg-ink/60 hover:border-accent/60 hover:bg-ink"}`}
        >
          {file && preview ? (
            <video src={preview} className="h-full w-full object-contain" muted controls onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} />
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 text-dim">
              <VideoIcon width={28} height={28} />
              <p className="text-sm">Video seçin veya sürükleyin</p>
              <p className="text-xs text-faint">MP4, MOV veya WebM, en fazla {MAX_VIDEO_MB} MB</p>
            </div>
          )}
        </div>
        {file && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-dim" title={file.name}>
              {file.name} <span className="num text-faint">{(file.size / 1048576).toFixed(1)} MB{duration ? `, ${duration.toFixed(1)} sn` : ""}</span>
            </span>
            <span className="flex shrink-0 gap-1">
              <button className="btn btn-quiet btn-sm" onClick={open}>Değiştir</button>
              <button className="btn btn-quiet btn-sm hover:!text-danger" onClick={() => { setError(null); onChange(undefined); }}>Kaldır</button>
            </span>
          </div>
        )}
        {warn && <p role="status" className="flex items-start gap-1.5 text-xs text-warn"><AlertIcon className="mt-px shrink-0" width={14} height={14} />{warn}</p>}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        <input ref={input} type="file" hidden accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => { accept(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      <div className="flex flex-col justify-center">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold">Kısa video ekleyin</h3>
          <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">Bonus puan</span>
          {file && <span className="flex items-center gap-1 text-xs font-medium text-accent"><CheckIcon width={13} height={13} strokeWidth={2.2} />Yüklendi</span>}
        </div>
        <p className="mt-1.5 max-w-[46ch] text-sm leading-relaxed text-dim">
          Video fotoğrafların yerine geçmez, onlarla birlikte kullanılır. Sunucu videodan en net yan kareleri seçip modele ekler.
        </p>
        <ul className="mt-3 space-y-1.5 text-sm text-dim">
          {TIPS.map((t) => (
            <li key={t} className="flex gap-2"><CheckIcon className="mt-0.5 shrink-0 text-accent" width={14} height={14} />{t}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
