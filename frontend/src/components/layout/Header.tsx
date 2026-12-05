import { Link } from "react-router-dom";
import { useReconstruction } from "@/features/reconstruction/ReconstructionContext";
import { BrandMark, CheckIcon } from "@/components/ui/icons";

const STEPS = ["Fotoğraflar", "Model", "Düzenleme"];

export function Header() {
  const { status } = useReconstruction();
  // 0: yükleme, 1: model oluşturuluyor/yükleniyor, 2: düzenleme
  const current = status === "ready" ? 2 : status === "uploading" || status === "processing" || status === "loading-model" ? 1 : 0;
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ink/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1500px] items-center justify-between px-6">
        <Link to="/" className="flex items-center gap-3" aria-label="Nose Studio ana sayfa">
          <BrandMark />
          <span className="text-[15px] font-semibold tracking-tight">Nose Studio</span>
        </Link>
        <ol className="flex items-center gap-2 text-sm" aria-label="Adımlar">
          {STEPS.map((label, i) => {
            const done = i < current;
            const active = i === current;
            return (
              <li key={label} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
                {i > 0 && <span className={`h-px w-8 ${done || active ? "bg-accent/60" : "bg-line-strong"}`} />}
                <span className={`flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3 transition-colors duration-200 ${active ? "bg-accent/12 text-fg" : done ? "text-dim" : "text-faint"}`}>
                  <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold num ${done ? "bg-accent text-accent-ink" : active ? "border border-accent text-accent" : "border border-line-strong"}`}>
                    {done ? <CheckIcon width={12} height={12} strokeWidth={2.2} /> : i + 1}
                  </span>
                  {label}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="w-[140px]" aria-hidden />
      </div>
    </header>
  );
}
