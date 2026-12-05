import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// Telefon/LAN erişimi için tarayıcı yalnızca Vite ile konuşur: /api/* -> backend (CORS yok).
// Mock backend için: API_TARGET=http://localhost:8001 npm run dev
const target = process.env.API_TARGET ?? "http://127.0.0.1:8000" // 127.0.0.1: Node may resolve localhost to ::1, which WSL does not forward;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: { proxy: { "/api": { target, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } } },
});
