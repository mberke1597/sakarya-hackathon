import { NavLink } from "react-router-dom";

export function Header() {
  const link = ({ isActive }: { isActive: boolean }) => `text-sm ${isActive ? "text-sky-400" : "text-slate-400 hover:text-slate-200"}`;
  return (
    <header className="flex items-center justify-between border-b border-slate-800 px-6 py-3">
      <span className="font-semibold">Nose Studio</span>
      <nav className="flex items-center gap-5">
        <NavLink to="/" end className={link}>Yükle</NavLink>
        <NavLink to="/reconstruction" className={link}>Model</NavLink>
      </nav>
    </header>
  );
}
