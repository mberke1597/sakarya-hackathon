import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth, type HealthState } from "@/services/useHealth";
import { CheckIcon } from "@/components/ui/icons";
import { PhotoSlot } from "./PhotoSlot";
import { VideoCard } from "./VideoCard";
import { MODES, OPTIONAL, OPTIONAL_EXTRA, REQUIRED, BULK_ORDER, allRequiredPresent, requiredSlots, validateFile, type InputMode } from "./uploadValidation";

const GUIDE = ["İyi ve eşit aydınlatma", "Nötr yüz ifadesi", "Yüz kadrajı doldursun", "Gözlük takmayın"];

function healthView(h: HealthState): { tone: "ok" | "wait" | "bad"; text: string } {
  switch (h.kind) {
    case "ready": return { tone: "ok", text: h.busy ? "Sunucu hazır, şu an başka bir iş var; sıraya alınırsınız" : "Sunucu hazır" };
    case "loading": return { tone: "wait", text: "Model hazırlanıyor" };
    case "error": return { tone: "bad", text: `Sunucu hatası: ${h.message}` };
    case "offline": return { tone: "bad", text: "Sunucuya ulaşılamıyor. Backend'in çalıştığından emin olun" };
    default: return { tone: "wait", text: "Sunucu denetleniyor" };
  }
}

export function UploadPage() {
  const { files, setFiles, submit, status, mode, setMode } = useReconstruction();
  const nav = useNavigate();
  const health = useHealth();
  const hv = healthView(health);
  const ready = allRequiredPresent(files, mode);
  const healthReady = health.kind === "ready";
  const idle = status === "idle" || status === "error";
  const canSubmit = ready && idle && healthReady;

  // Model yalnızca "Modeli oluştur" tuşuna basılınca oluşturulur (otomatik başlatma yok).
  const start = useCallback(async () => {
    if (!canSubmit) return;
    nav("/reconstruction");
    await submit();
  }, [canSubmit, nav, submit]);

  const set = (k: SlotKey) => (f?: File) =>
    setFiles((prev) => {
      const next = { ...prev };
      if (f) next[k] = f; else delete next[k];
      return next;
    });

  // Birden çok fotoğraf seçilir/bırakılırsa dosya adı sırasıyla boş alanlara dağıtılır.
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const bulkInput = useRef<HTMLInputElement>(null);
  const bulk = useCallback((list: File[]) => {
    const imgs = list.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!imgs.length) return;
    const errs: string[] = [];
    let placed = 0;
    setFiles((prev) => {
      const next = { ...prev };
      const free = BULK_ORDER.filter((k) => !next[k]);
      for (const f of imgs) {
        const err = validateFile("front", f);
        if (err) { errs.push(`${f.name}: ${err}`); continue; }
        const k = free.shift();
        if (!k) { errs.push(`${f.name}: boş alan kalmadı`); continue; }
        next[k] = f; placed++;
      }
      return next;
    });
    setBulkMsg(`${imgs.length} dosya sırayla boş alanlara yerleştirildi (ön, sağ 45°, sol 45°, sağ profil, sol profil, alttan). Yanlış yerdeyse "Değiştir" ile düzeltin.${errs.length ? " " + errs.join(" | ") : ""}`);
  }, [setFiles]);

  // Sayfanın herhangi bir yerine bırakılan dosya tarayıcıda açılıp uygulamadan çıkarmasın.
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      if (e.dataTransfer.files.length > 1) bulk(Array.from(e.dataTransfer.files));
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, [bulk]);
  const missing = requiredSlots(mode).filter((k) => !files[k]).length;
  const showPhotos = mode !== "video";
  const showVideo = mode !== "photos";

  const profiles = OPTIONAL.filter((k) => files[k]).length;
  const sent = [
    showPhotos ? "3 fotoğraf" : "",
    showPhotos && profiles ? `${profiles} profil` : "",
    showPhotos && files.bottom ? "alttan" : "",
    showVideo && files.video ? "video" : "",
  ].filter(Boolean);
  const reason = !ready
    ? `${missing} zorunlu dosya eksik`
    : !healthReady ? hv.text
    : `Hazır: ${sent.join(", ")} gönderilecek`;

  return (
    <div className="mx-auto max-w-6xl space-y-9 pb-32">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight sm:text-[30px] tracking-tight">Fotoğraf veya videodan kişiye özel 3D baş</h1>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-dim">
            Önden ve iki çaprazdan çekilmiş fotoğrafları ya da bir baş çevirme videosunu yükleyin, ardından “Modeli oluştur”a basın. Sonra burnu milimetre ve derece cinsinden düzenleyip öncesi ile karşılaştırabilirsiniz.
          </p>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-dim">
            {GUIDE.map((g) => <li key={g} className="flex items-center gap-1.5"><CheckIcon className="text-accent" width={14} height={14} />{g}</li>)}
          </ul>
        </div>
        <p role="status" data-testid="health" className={`flex w-fit max-w-full shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium
          ${hv.tone === "ok" ? "border-accent/40 bg-accent/10 text-accent" : hv.tone === "wait" ? "border-line-strong text-dim" : "border-warn/40 bg-warn/10 text-warn"}`}>
          <span className={`h-1.5 w-1.5 rounded-full bg-current ${hv.tone === "wait" ? "pulse-dot" : ""}`} />
          {hv.text}
        </p>
      </section>

      <section aria-labelledby="mode">
        <h2 id="mode" className="mb-3 text-base font-semibold">Girdi yöntemi</h2>
        <div role="radiogroup" aria-label="Girdi modu" data-testid="mode-selector" className="grid gap-3 sm:grid-cols-3">
          {MODES.map((m) => {
            const on = mode === m.key;
            return (
              <button key={m.key} type="button" role="radio" aria-checked={on} data-testid={`mode-${m.key}`}
                onClick={() => setMode(m.key as InputMode)}
                className={`rounded-lg border p-3 text-left transition ${on ? "border-accent bg-accent/10" : "border-line bg-panel hover:border-line-strong"}`}>
                <span className="block text-sm font-semibold">{m.title}</span>
                <span className="mt-1 block text-xs text-dim">{m.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      {showPhotos && (
        <>
          <section aria-labelledby="req">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="req" className="text-base font-semibold">Zorunlu fotoğraflar</h2>
              <span className="text-sm text-dim">Üçü de gerekli</span>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-dim">
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => bulkInput.current?.click()}>Birden çok fotoğraf seç</button>
              <input ref={bulkInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={(e) => { bulk(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              <span>veya dosyaları sayfaya sürükleyin (dosya adı sırasıyla boş alanlara yerleşir)</span>
            </div>
            {bulkMsg && <p role="status" className="mb-3 text-xs text-warn">{bulkMsg}</p>}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              {REQUIRED.map((k) => <PhotoSlot key={k} slot={k} required file={files[k]} onChange={set(k)} />)}
            </div>
          </section>

          <section aria-labelledby="opt">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="opt" className="text-base font-semibold">İsteğe bağlı fotoğraflar</h2>
              <span className="text-sm text-dim">Profiller burun profilini, alttan fotoğraf burun altını netleştirir</span>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              {[...OPTIONAL, ...OPTIONAL_EXTRA].map((k) => <PhotoSlot key={k} slot={k} file={files[k]} onChange={set(k)} />)}
            </div>
          </section>
        </>
      )}

      {showVideo && (
        <section aria-labelledby="vid">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 id="vid" className="text-base font-semibold">{mode === "video" ? "Baş çevirme videosu" : "Video"}</h2>
            <span className="text-sm text-dim">{mode === "video" ? "Zorunlu" : "Fotoğraflara ek"}</span>
          </div>
          <VideoCard file={files.video} onChange={set("video")} />
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-3 sm:gap-6 sm:px-6 sm:py-3.5">
          <p className={`text-sm ${canSubmit ? "text-accent" : "text-dim"}`} aria-live="polite">{reason}</p>
          <button
            disabled={!canSubmit}
            onClick={() => void start()}
            className="btn btn-primary shrink-0 px-4 py-2.5 text-[15px] sm:px-6"
          >
            Modeli oluştur
          </button>
        </div>
      </div>
    </div>
  );
}
