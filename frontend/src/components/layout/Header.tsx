import { Link, useLocation } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { BrandMark, CheckIcon } from "@/components/ui/icons";

const STEPS = ["Yükle", "İşleniyor", "Düzenle", "Karşılaştır"];

export function Header() {
  const { status } = useReconstruction();
  const { pathname } = useLocation();
  // 0: yükleme, 1: model oluşturuluyor/yükleniyor, 2: düzenleme
  const current = pathname === "/compare" ? 3 : status === "ready" ? 2 : status === "uploading" || status === "processing" || status === "loading-model" ? 1 : 0;
  return (
    <header className="sticky top-0 z-20 border-b border-line-soft bg-ink">
      <div className="mx-auto flex max-w-[1500px] flex-col gap-2 px-3 py-3 sm:h-16 sm:flex-row sm:items-center sm:justify-between sm:gap-0 sm:px-6 sm:py-0">
        <Link to="/" className="flex items-center gap-3" aria-label="Nose Studio ana sayfa">
          <BrandMark />
          <span className="text-[15px] font-semibold tracking-tight">Nose Studio</span>
          {current === 0 && <span className="hidden text-xs text-faint lg:inline">Fotoğraftan 3D burun simülasyonu</span>}
        </Link>
        <ol className="hidden items-center gap-2 sm:flex" aria-label="Adımlar">
          {STEPS.map((label, i) => {
            const done = i < current;
            const active = i === current;
            return (
              <li key={label} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
                {i > 0 && <span className={`h-px w-8 ${done || active ? "bg-accent-line" : "bg-line-strong"}`} />}
                <span className="flex items-center gap-2">
                  <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] num ${active ? "bg-accent font-bold text-accent-ink" : done ? "bg-accent-wash text-accent" : "border border-line-strong text-faint"}`}>
                    {done ? <CheckIcon width={12} height={12} strokeWidth={2.2} /> : i + 1}
                  </span>
                  <span className={`text-[13px] font-medium ${active ? "text-fg" : "text-faint"}`}>{label}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="sm:hidden">
          <div className="flex gap-1.5" aria-hidden>
            {STEPS.map((l, i) => <span key={l} className={`h-1 flex-1 rounded ${i <= current ? "bg-accent" : "bg-track"}`} />)}
          </div>
          <p className="mt-1.5 text-xs text-dim">Adım {current + 1} / 4 · <b className="font-semibold text-fg">{STEPS[current]}</b></p>
        </div>
      </div>
    </header>
  );
}
