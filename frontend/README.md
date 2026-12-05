# Nose Studio — frontend

```
npm install
npm run dev        # http://localhost:5173 (ağdan telefon: http://<pc-ip>:5173)
```

Tarayıcı yalnızca Vite ile konuşur: `/api/*` -> backend (`vite.config.ts`, varsayılan http://localhost:8000).

- Gerçek backend: `model/run_server.sh` çalışırken `npm run dev`.
- Mock backend (GPU yok, sentetik veri): `node ../tools/mock-backend/server.mjs` (port 8001), sonra `API_TARGET=http://localhost:8001 npm run dev`.
- `VITE_API_URL` ile doğrudan adres verilebilir (`.env.example`).
- Deformasyon: `src/features/nose-editor/deformCore.ts` = `model/regions.py apply_tool()` portu.
