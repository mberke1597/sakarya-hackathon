# Nose Studio — Desktop Web Frontend (Phase 1–4)

```
npm install
npm run dev        # http://localhost:5173
```

- `.env`: `VITE_API_BASE_URL`, `VITE_USE_MOCK=true` (mock servis + `public/samples`). Gerçek backend için `false`.
- `npm run gen:sample` sentetik `model.glb` / `regions.json` / `meta.json` üretir (regions şeması varsayımsaldır).
- Mock mantığı yalnızca `src/services/mockReconstructionApi.ts` içindedir; UI bileşenleri servis seçimini bilmez.
- Sıradaki: Phase 5 (burun araçları), kamera presetleri, karşılaştırma, undo/export.
