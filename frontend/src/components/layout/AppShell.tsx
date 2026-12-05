import { Outlet } from "react-router-dom";
import { Header } from "./Header";

export function AppShell() {
  return (
    <div className="min-h-screen">
      <Header />
      <main className="p-6"><Outlet /></main>
      <footer className="px-6 pb-4 text-center text-xs text-slate-600">
        Bu araç bir görselleştirme prototipidir; tıbbi teşhis veya cerrahi sonuç garantisi vermez.
      </footer>
    </div>
  );
}
