import { NavLink } from "react-router-dom";
import { USE_MOCK } from "@/services/api";

export function Header() {
  const link = ({ isActive }: { isActive: boolean }) => `text-sm ${isActive ? "text-sky-400" : "text-slate-400 hover:text-slate-200"}`;
  return (
    <header className="flex items-center justify-between border-b border-slate-800 px-6 py-3">
      <span className="font-semibold">Nose Studio</span>
      <nav className="flex items-center gap-5">
        <NavLink to="/" end className={link}>Yükle</NavLink>
        <NavLink to="/reconstruction" className={link}>Model</NavLink>
        {USE_MOCK && <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs text-amber-300">MOCK</span>}
      </nav>
    </header>
  );
}
