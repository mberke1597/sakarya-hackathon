import { Outlet } from "react-router-dom";
import { Header } from "./Header";

export function AppShell() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-[1500px] flex-1 px-3 py-4 sm:px-6 sm:py-6"><Outlet /></main>
      <footer className="px-6 pb-4 text-center text-xs text-faint">
        Bu araç bir görselleştirme prototipidir; tıbbi teşhis veya cerrahi sonuç garantisi vermez.
      </footer>
    </div>
  );
}
