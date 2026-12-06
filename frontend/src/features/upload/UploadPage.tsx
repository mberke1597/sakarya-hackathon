import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import type { SlotKey } from "@/types/api";
import { useHealth, type HealthState } from "@/services/useHealth";
import { CheckIcon, PlusIcon } from "@/components/ui/icons";
import { PhotoSlot } from "./PhotoSlot";
import { VideoCard } from "./VideoCard";
import { MODES, OPTIONAL, OPTIONAL_EXTRA, REQUIRED, BULK_ORDER, allRequiredPresent, requiredSlots, validateFile, type InputMode } from "./uploadValidation";

const GUIDE: [string, string][] = [
  ["İyi ve eşit aydınlatma", "Yüze gölge düşmeyen, yumuşak ve eşit bir ışık kullanın."],
  ["Nötr yüz ifadesi", "Gülmeden, kaşlarınızı kaldırmadan doğal durun."],
  ["Yüz kadrajı doldursun", "Yüzünüz kadrajın büyük bölümünü kaplasın."],
  ["Gözlük takmayın", "Gözlük ve yüzü kapatan aksesuarları çıkarın."],
];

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
  const { files, setFiles, submit, status, mode, setMode, quality, setQuality } = useReconstruction();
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
    const id = await submit();
    if (id) nav(`/jobs/${id}`, { replace: true });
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
    setBulkMsg(`${imgs.length} dosya sırayla boş alanlara yerleştirildi. Sıra yanlış olsa da sorun değil: açılar sunucuda otomatik algılanıp düzeltilir.${errs.length ? " " + errs.join(" | ") : ""}`);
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
  const qLabel = quality === "fast" ? "hızlı mod" : "yüksek kalite";
  const reason = !ready
    ? `${missing} zorunlu dosya eksik`
    : !healthReady ? hv.text
    : `Hazır: ${sent.join(", ")} gönderilecek (${qLabel})`;

  const selMode = MODES.find((m) => m.key === mode);

  return (
    <div className="mx-auto max-w-6xl pb-32">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
        <div>
          <h1 className="text-[26px] font-bold leading-[1.15] tracking-[-0.02em] sm:text-display">Yüzünüzün fotoğraflarını yükleyin</h1>
          <p className="mt-3 max-w-[58ch] text-base leading-relaxed text-dim">
            Önden ve iki çaprazdan çekilmiş fotoğrafları ya da bir baş çevirme videosunu yükleyin, ardından “Modeli oluştur”a basın. Sonra burnu milimetre ve derece cinsinden düzenleyip öncesi ile karşılaştırabilirsiniz.
          </p>
        </div>
        <p role="status" data-testid="health" className={`pill shrink-0 ${hv.tone === "ok" ? "pill-ok" : hv.tone === "wait" ? "" : "pill-bad"}`}>
          <span className={`dot ${hv.tone === "wait" ? "pulse-dot" : ""}`} />
          {hv.text}
        </p>
      </section>

      <div className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-9">
      <section aria-labelledby="mode">
        <h2 id="mode" className="mb-3 text-section font-semibold">Girdi yöntemi</h2>
        <div role="radiogroup" aria-label="Girdi modu" data-testid="mode-selector" className="seg w-full sm:w-fit">
          {MODES.map((m) => (
            <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} data-testid={`mode-${m.key}`}
              onClick={() => setMode(m.key as InputMode)} className="flex-1">
              {m.title}
            </button>
          ))}
        </div>
        {selMode && <p className="mt-2.5 text-help text-dim">{selMode.desc}</p>}
      </section>

      <section aria-labelledby="quality">
        <h2 id="quality" className="mb-3 text-section font-semibold">Kalite</h2>
        <div role="radiogroup" aria-label="Kalite modu" data-testid="quality-selector" className="seg w-full sm:w-fit">
          {([["high", "Yüksek kalite"], ["fast", "Hızlı"]] as const).map(([k, t]) => (
            <button key={k} type="button" role="radio" aria-checked={quality === k} data-testid={`quality-${k}`}
              onClick={() => setQuality(k)} className="flex-1">
              {t}
            </button>
          ))}
        </div>
        <p className="mt-2.5 text-help text-dim">
          {quality === "high"
            ? "En iyi benzerlik: uzun fit ve burun ince ayarı. Yaklaşık 3 dakika."
            : "Canlı demo için: kısa fit, burun ince ayarı yok. Yaklaşık 1 dakika."}
        </p>
      </section>

      {showPhotos && (
        <>
          <section aria-labelledby="req">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="req" className="text-section font-semibold">Zorunlu fotoğraflar</h2>
              <span className="text-sm text-dim">{3 - missing} / 3 hazır</span>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-dim">
              <button type="button" className="btn w-full border-accent-line text-accent sm:w-auto sm:border-line-strong sm:text-fg" onClick={() => bulkInput.current?.click()}><PlusIcon />Birden çok fotoğraf seç</button>
              <input ref={bulkInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={(e) => { bulk(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              <span>veya dosyaları sayfaya sürükleyin (dosya adı sırasıyla boş alanlara yerleşir)</span>
            </div>
            {bulkMsg && <p role="status" className="mb-3 text-xs text-warn">{bulkMsg}</p>}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {REQUIRED.map((k) => <PhotoSlot key={k} slot={k} required file={files[k]} onChange={set(k)} />)}
            </div>
          </section>

          <section aria-labelledby="opt">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 id="opt" className="text-section font-semibold">İsteğe bağlı fotoğraflar</h2>
              <span className="text-sm text-dim">Profiller burun profilini, alttan fotoğraf burun altını netleştirir</span>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[...OPTIONAL, ...OPTIONAL_EXTRA].map((k) => <PhotoSlot key={k} slot={k} file={files[k]} onChange={set(k)} />)}
            </div>
          </section>
        </>
      )}

      {showVideo && (
        <section aria-labelledby="vid">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 id="vid" className="text-section font-semibold">{mode === "video" ? "Baş çevirme videosu" : "Video"}</h2>
            <span className="text-sm text-dim">{mode === "video" ? "Zorunlu" : "Fotoğraflara ek"}</span>
          </div>
          <VideoCard file={files.video} onChange={set("video")} />
        </section>
      )}

      </div>

      <aside className="card h-fit space-y-4 p-5 lg:sticky lg:top-24">
        <h2 className="text-[17px] font-semibold">İyi bir çekim için</h2>
        <ul className="space-y-4">
          {GUIDE.map(([t, d]) => (
            <li key={t} className="flex gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-raised text-accent"><CheckIcon /></span>
              <span><span className="block text-sm font-semibold">{t}</span><span className="block text-help text-dim">{d}</span></span>
            </li>
          ))}
        </ul>
      </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-well">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`pill shrink-0 ${canSubmit || ready ? "pill-ok" : "pill-warn"}`}>{ready ? "Hazır" : "Eksik"}</span>
            <p className={`text-sm ${canSubmit ? "text-accent" : "text-dim"}`} aria-live="polite">{reason}</p>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden text-xs text-faint md:inline">Başlatma yalnızca sizin onayınızla yapılır</span>
            <button
              disabled={!canSubmit}
              onClick={() => void start()}
              className="btn btn-primary btn-lg w-full sm:w-auto"
            >
              Modeli oluştur
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
