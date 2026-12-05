# AI Integration Plan: frontend ↔ Photo → 3D Nose backend

Branch: `ai-integration` (from `main` @ `ed02f74`). Code freeze: **Sun 6 Dec 2026, 12:30**.
Audience: the implementer (Sonnet). Work top to bottom; every task has acceptance checks.
Backend contract: `spec.md` **v0.3** in the backend folder (`NoseHackathon/spec.md`). The copy at the repo root
(`/spec.md`) is still **v0.2** and is out of date: Task 0 replaces it.

Split of work (as of 5 Dec evening): a first implementer is building the **core connection** now
(T0–T4 plus the minimum of T5: upload → poll → load GLB → regions.json → 6 mandatory tools). Everything after that
(the rest of T5, T6, **T7 compare**, **T8 timer**, **T9 export**, Band B **T10 measurement lines, T11 diff map, T12 report,
T13 mobile**, plus the extra tools incl. `displace` from T4/T5) is the follow-up work. For the follow-up, re-read
T4 first: `deformCore.ts` (exact `apply_tool` port incl. `displace`) is the shared base for compare, export,
measurements and the diff map. If the core implementer kept the old `deformation.ts` (deadzone widen, no
`displace`), fix that first.

Hard rules for the implementer

- Do **not** edit the backend (`NoseHackathon/model/**`). Backend needs are listed in §6; hand them to the backend owner.
- Do **not** commit to `main`, do **not** push. Commit on `ai-integration` only.
- **Never** copy real person data (`NoseHackathon/test_person*/`, anything from `~/nose_jobs`, any real `model.glb`,
  `regions.json`, `meta.json`, photos, videos) into the repo, the mock server, screenshots in the repo, or any
  online service. Use the synthetic sample (§5). Real files may only be *read in place* by local test scripts.
- UI text stays Turkish. Backend `detail` / `error` / `warnings` are plain text: render as text, never as HTML.

---

## 1. Current state

Stack: React 19 + Vite 8 + TypeScript 7 (`tsc -b`), Tailwind 4, three 0.187, @react-three/fiber 9, drei 10,
react-router 7. No test runner. No shadcn/ui despite `web-plan.md`.

Commands (from `frontend/`): `npm ci`, `npm run dev` (http://localhost:5173), `npm run build`,
`npm run gen:sample` (`python3 scripts/make_sample_glb.py`; on Windows use `python scripts/make_sample_glb.py`).

**Build result (checked 5 Dec):** `npm ci` OK (0 vulnerabilities), `npm run build` **passes**. Warnings only:
`__dirname` in `vite.config.ts` (use `import.meta.dirname`), single 1.39 MB JS chunk.

Mode switch: `frontend/.env` is **committed** with `VITE_USE_MOCK=true`, so a fresh checkout talks to the in-app mock,
not the backend. `src/services/reconstructionApi.ts` chooses `mockReconstructionApi.ts` or `realReconstructionApi.ts`.

### Requirement → status

| # | Requirement (points) | Status | Where / note |
|---|---|---|---|
| 1 | Upload front, left_45, right_45 (required) | **done** | `features/upload/UploadPage.tsx`, `PhotoSlot.tsx`, `uploadValidation.ts` |
| 2 | Optional left/right profile | **done** | same; no hint that 5 photos is the fast path |
| 3 | Optional video (bonus) | **done (UI)** | `video` slot sent as multipart `video` |
| 4 | `POST /reconstruct`, field names | **done** | `services/realReconstructionApi.ts`, `types/api.ts > FIELD_NAMES` match backend |
| 5 | Error messages from backend (`detail`, 400/413/415/422) | **partial** | `services/api.ts > request()` throws `HTTP <code>` and drops the Turkish `detail` |
| 6 | Poll `GET /jobs/{id}` ~1.5 s, stop on terminal | **done** | `features/reconstruction/jobPolling.ts` (5 network retries) |
| 7 | Stage display (p1…p6) | **done** | `JobProgress.tsx > STAGE_LABELS` |
| 8 | `GET /health` "Model hazırlanıyor…" | **missing** | not called anywhere |
| 9 | Relative file URLs → base URL | **done** | `services/api.ts > resolveUrl()` |
| 10 | Load textured GLB, mesh `head` | **done, at risk** | `viewer/ViewerCanvas.tsx > Head`; `<Environment preset="studio">` downloads an HDR from `raw.githack.com` → **offline venue = canvas error "Model yüklenemedi"** |
| 11 | Orbit / zoom / pan | **done** | `OrbitControls` |
| 12 | 6 mandatory tools (30) | **partial** | `nose-editor/deformation.ts`: translate/rotate OK; **widen deviates** from spec (1 mm deadzone clamp instead of `sign`); all 12 tools shown in one flat list |
| 13 | Extra tools F14 | **partial** | listed, but `displace` (`tip_lateral_shift`) is a **no-op**; `percent` step 0.1; no basic/advanced split |
| 14 | Units mm / ° on sliders | **done** | `NoseEditorPanel.tsx > unitLabel` |
| 15 | 6 standard camera views | **done** | `CameraPresets.tsx`, `cameraMath.ts > presetDirection` (axes read from regions.json; right = −X is correct) |
| 16 | Tool → camera jump | **partial** | `ModelViewer.tsx > select` uses `camera_preset`; target is head centre, not the nose; `secondary_camera_preset` unused |
| 17 | Undo / reset tool / reset all | **done** | `useNoseEditor.ts` (checkpoint on pointer-down) |
| 18 | Before/after side-by-side (20) | **missing** | |
| 19 | Before/after curtain (20) | **missing** | |
| 20 | Before/after in the 6 standard views | **missing** | |
| 21 | Export GLB / OBJ | **missing** | |
| 22 | Export changes JSON (spec §7) | **missing** | |
| 23 | Speed timer F18 | **partial** | `ModelViewer.tsx` shows the final `readyAt - startedAt` only; nothing ticks during processing |
| 24 | Measurement lines F15 | **missing** | types lack `anchors`, `measurement_lines` |
| 25 | Difference map F16 | **missing** | |
| 26 | One-page report F17 | **missing** | |
| 27 | Mobile F19 | **partial** | fixed `grid-cols-3` upload and `grid-cols-[1fr_20rem]` viewer; backend unreachable from a phone (see G7) |
| 28 | Delete all data (`DELETE /jobs`) | **missing** (optional) | |
| 29 | Dev mock | **mocked, outdated** | `services/mockReconstructionApi.ts` + `public/samples/*` use the old v0.2 shape: 6 tools, no `anchors`, `measurement_lines`, `basic`, `control_anchor`, `displace`, `measurements` |
| 30 | Privacy disclaimer | **done** | `AppShell.tsx` footer |

---

## 2. Gaps between the app and the API contract (v0.3)

| # | Topic | Backend (truth) | App today | Fix (task) |
|---|---|---|---|---|
| G1 | Base URL / port | `http://localhost:8000`, FastAPI in WSL | `VITE_API_BASE_URL` default OK | T1 |
| G2 | Mock flag | real backend for the demo | `.env` committed with `VITE_USE_MOCK=true` | T1 |
| G3 | Error body | `{ "detail": "<Türkçe metin>" }` on 400/404/409/413/415/422 | generic `İstek başarısız oldu (HTTP n)` | T2 |
| G4 | `/health` | `{ready, phase, busy, queued, current_job_seconds, …}`; start-up ~4.5 min | not used | T3 |
| G5 | Job JSON | `{job_id, status, stage?, files?, warnings[], error?, processing_seconds?}`; `stage` dropped when terminal | types OK; `processing_seconds` missing from type | T2 |
| G6 | File URLs | relative `/jobs/{id}/model.glb` etc., direct `GET`, 404 until completed | `resolveUrl` OK | — |
| G7 | CORS / LAN | origins `localhost`, `127.0.0.1`, `192.168.*`, `10.*` (any port). WSL2 NAT forwards 8000 to Windows **localhost only**, so a phone cannot reach `:8000` | direct cross-origin fetch | T1: Vite dev proxy, so the browser only talks to Vite (same origin, no CORS, works from a phone) |
| G8 | Vertex order | `regions.json` indices = **GLB `POSITION` order** of mesh `head` (5118 verts incl. 95 seam-duplicate groups; duplicates listed with equal weights/offsets). Single primitive, no Draco | `Head` picks mesh named `head`, clones geometry, indexes `position` directly: correct. Must never call `mergeVertices`/`toNonIndexed` or anything that reorders | keep; T4 adds a guard |
| G9 | Units | metres; `meta.scale_to_mm = 1000`; slider values mm / deg / percent; offsets from original | OK (`useNoseEditor` reads `scale_to_mm`) | — |
| G10 | Axes | +X = subject's **left**, +Y up, +Z forward; `axes.right = "-X"`, `axes.left = "+X"` | `presetDirection` reads `axes`: `right_profile` camera sits at −X looking +X. Correct | T6 adds `left` to type |
| G11 | `widen` | `p += sign((p−anchor)·axis) · axis · value/2/scale · w` | deadzone clamp ±1 mm → vertices < 1 mm off midline move less than spec | T4 |
| G12 | `displace` (new) | `p_i += offsets_i · value/100`, **weights not used**, unit `percent`, range [0,100] | not implemented (silently ignored) | T4 |
| G13 | Tool order with several tools | chained: each tool applied to the output of the previous, in `regions.tools` order (= chaining `apply_tool`) | same (loops `tools`, mutates `out`) | keep, T4 |
| G14 | New fields | top: `vertex_order`, `midline_x`, `anchors`, `measurement_lines`; tool: `basic`, `control_anchor`, `offsets`, `max_deviation_mm` | missing in `types/model.ts` | T4 |
| G15 | meta.json | `measurements` (before values), `n_views`, `texture_coverage`, `inputs_used`, `fit_inputs`, `stage_seconds`, `processing_seconds`, `warnings` | type only has 3 fields | T4 |
| G16 | Export JSON | `{schema_version:"0.2", model_id, changes:[{tool,value,unit}]}` | not implemented | T9 |
| G17 | Normals | frontend recomputes; GLB already has `NORMAL` | `computeVertexNormals()` on the whole mesh → lighting changes everywhere and seams show, even at value 0 | T4 (delta normals) |
| G18 | `schema_version` | files say `"0.2"` while content is v0.3 | don't gate on it | — |

Verified on the real backend output (read in place, nothing copied): a JS port of `apply_tool` (the code in T4)
moves every tool's `control_anchor` by exactly the slider value (translate: |Δ| = value mm; rotate: 15.000°;
widen: L–R distance changes by exactly value mm), seam duplicates move identically, and a JS port of
`measurements()` reproduces `meta.json > measurements` within 0.05 (rounding).

---

## 3. Implementation tasks (ordered)

Priority bands: **A** = end-to-end flow (must work before anything else; covers resemblance 40 + tools 30 +
comparison 20). **B** = cheap bonuses. **C** = polish. Commit after every task (`git commit` on `ai-integration`).

### Band A

#### T0. Housekeeping (10 min)
- Replace repo-root `spec.md` with the current backend `NoseHackathon/spec.md` (v0.3). It's contract text with no
  personal data. Check: `grep -c "v0.3" spec.md` ≥ 1.
- Add a repo-root `.gitignore` with: `test_person*/`, `*_api/`, `nose_jobs/`, `*.heic`, `*.HEIC`, `**/real_*/`,
  `frontend/.env.local`.
- `vite.config.ts`: replace `__dirname` with `import.meta.dirname`.
- Accept: `npm run build` passes, no `__dirname` warning.

#### T1. Config: real backend by default + dev proxy (20 min)
- `frontend/.env` → `VITE_USE_MOCK=false`, `VITE_API_BASE_URL=` (empty = same origin through the proxy).
  Add `frontend/.env.mock` with `VITE_USE_MOCK=false` and `VITE_API_BASE_URL=` too (the mock is now a separate
  server, §5) and npm scripts:
  - `"dev": "vite --host"` (LAN/phone access, F19),
  - `"dev:mock": "concurrently -k \"node ../tools/mock-backend/server.mjs\" \"vite --host\""`, or document two terminals if
    you don't want the `concurrently` devDependency.
- `vite.config.ts`: `server.proxy` for `/reconstruct`, `/jobs`, `/health` → `process.env.API_TARGET ?? "http://localhost:8000"`
  (`changeOrigin: true`). The mock server listens on 8000 too (configurable), so the same proxy serves both.
- `services/api.ts`: `API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ""`; `resolveUrl` with an empty base returns
  the path unchanged (keep the `/samples/` and absolute cases).
- Keep the in-app mock (`mockReconstructionApi.ts`) reachable with `VITE_USE_MOCK=true` for offline UI work, but it is no
  longer the default.
- Accept: with the backend (or mock server) on :8000, `npm run dev` and a phone on the same Wi-Fi
  (`http://<pc-ip>:5173`) both reach `/health` (Network tab: same-origin request, no CORS preflight error).
  Windows firewall may prompt for Node: allow private networks.

#### T2. API client: Turkish errors, types (20 min)
- `services/api.ts > request()`: on `!res.ok` read the body: if JSON with string `detail` → `ApiError(detail, status)`;
  if `detail` is an array (FastAPI default 422) → join the `msg` fields; else `İstek başarısız oldu (HTTP n).`
  Add `requestBlob(path)` (for GLB export) with the same error handling.
- `types/api.ts`: add `processing_seconds?: number` to `JobResponse`; add
  `HealthResponse { ready: boolean; phase: "starting"|"loading_models"|`warmup_${number}_views`|"ready"|"error"|string; error: string|null; busy: boolean; queued: number; jobs: number; current_job_seconds: number|null; max_image_mb?: number; max_video_mb?: number; version?: string }`.
- `jobPolling.ts`: on HTTP 404 (job wiped / server restarted) stop at once with
  `İş bulunamadı. Sunucu yeniden başlatılmış olabilir.`; keep 5 retries for network errors only.
- Accept: upload a `.gif` renamed to `.jpg`: the real/mock backend returns 415 and the UI shows the exact Turkish
  `detail`. Missing field 422 shows `Eksik fotoğraf: …`.

#### T3. Health gate (20 min)
- New `services/healthApi.ts > getHealth(): Promise<HealthResponse>` and `features/reconstruction/useHealth.ts`
  polling every 5 s while `!ready`, every 30 s after.
- `Header.tsx`: badge: `ready` → green `Sunucu hazır`; `loading_models`/`warmup_*`/`starting` → amber
  `Model hazırlanıyor…`; `phase=error` → red `Sunucu başlatılamadı`; fetch fails → grey `Sunucuya ulaşılamıyor`.
  If `busy || queued > 0` add `· sırada iş var`.
- `UploadPage.tsx`: when not ready show a notice: `Sunucu hazırlanıyor (~4,5 dk). Yükleyebilirsiniz; iş sırada bekler.`
  (do **not** disable the button: spec allows queued jobs).
- Hide the badge logic when `USE_MOCK` (in-app mock): treat as ready.
- Accept: mock server with `MOCK_STARTUP_S=20` shows amber, then green; killing it shows grey.

#### T4. Types + exact deformation port (60 min). Most important task (tools, 30 pts).
`types/model.ts`:
```ts
export type Operation = "translate" | "rotate" | "widen" | "displace" | "scale";
export interface Anchor { vertex: number; position: Vec3 }
export type MeasurementLine =
  | { id: string; label: string; from: string; to: string; view: CameraPresetId }
  | { id: string; label: string; angle: [string, string, string]; view: CameraPresetId };
export interface NoseToolRegion { /* existing */ basic?: boolean; control_anchor?: string;
  offsets?: Vec3[]; max_deviation_mm?: number; anchor?: Vec3 /* optional for displace safety */ }
export interface RegionsFile { schema_version: string; units: string;
  axes: { up: string; forward: string; right: string; left?: string; note?: string };
  vertex_order?: "glb" | "flame"; midline_x?: number; anchors?: Record<string, Anchor>;
  measurement_lines?: MeasurementLine[]; tools: NoseToolRegion[] }
export interface MetaFile { scale_to_mm?: number; stage_seconds?: Record<string, number>; warnings?: string[];
  measurements?: Record<string, number>; processing_seconds?: number; n_views?: number;
  texture_coverage?: number; inputs_used?: string[]; n_vertices_glb?: number }
```
New file **`src/features/nose-editor/deformCore.ts`** with **no imports** (pure TS on `Float32Array`, so Node can run it
directly for tests). Port of `model/regions.py > apply_tool()`; this exact code was verified against the real output:
```ts
export type V3 = [number, number, number];
export interface ToolLike { id: string; operation: string; vertices: number[]; weights: number[];
  direction?: V3; axis?: V3; rotation_axis?: V3; anchor?: V3; offsets?: V3[] }

/** Rodrigues: R = I + sinθ K + (1−cosθ) K², row-major 3×3. Same as regions.py _rot(). */
export function rotMat(axis: V3, deg: number): number[] {
  const n = Math.hypot(axis[0], axis[1], axis[2]); const x = axis[0] / n, y = axis[1] / n, z = axis[2] / n;
  const th = (deg * Math.PI) / 180, s = Math.sin(th), c = 1 - Math.cos(th);
  return [1 - c * (y * y + z * z), -s * z + c * x * y,  s * y + c * x * z,
           s * z + c * x * y, 1 - c * (x * x + z * z), -s * x + c * y * z,
          -s * y + c * x * z,  s * x + c * y * z, 1 - c * (x * x + y * y)];
}

/** In place on `out` (xyz packed). value: mm | deg | percent. Same as apply_tool(). */
export function applyTool(out: Float32Array, t: ToolLike, value: number, scaleToMm = 1000): void {
  if (!value) return;
  const vs = t.vertices, ws = t.weights;
  if (t.operation === "translate" && t.direction) {
    const [dx, dy, dz] = t.direction, m = value / scaleToMm;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, f = m * ws[k];
      out[o] += dx * f; out[o + 1] += dy * f; out[o + 2] += dz * f; }
  } else if (t.operation === "widen" && t.axis && t.anchor) {
    const [ax, ay, az] = t.axis, [cx, cy, cz] = t.anchor, h = value / 2 / scaleToMm;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3;
      const sg = Math.sign((out[o] - cx) * ax + (out[o + 1] - cy) * ay + (out[o + 2] - cz) * az);
      const f = sg * h * ws[k]; out[o] += ax * f; out[o + 1] += ay * f; out[o + 2] += az * f; }
  } else if (t.operation === "rotate" && t.rotation_axis && t.anchor) {
    const [cx, cy, cz] = t.anchor;
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, R = rotMat(t.rotation_axis, value * ws[k]);
      const px = out[o] - cx, py = out[o + 1] - cy, pz = out[o + 2] - cz;
      out[o]     = cx + R[0] * px + R[1] * py + R[2] * pz;
      out[o + 1] = cy + R[3] * px + R[4] * py + R[5] * pz;
      out[o + 2] = cz + R[6] * px + R[7] * py + R[8] * pz; }
  } else if (t.operation === "displace" && t.offsets) {
    const f = value / 100;                       // weights are NOT used (already in offsets)
    for (let k = 0; k < vs.length; k++) { const o = vs[k] * 3, q = t.offsets[k];
      out[o] += q[0] * f; out[o + 1] += q[1] * f; out[o + 2] += q[2] * f; }
  } // "scale" is legacy: ignore
}

/** Start from orig, apply tools chained in regions order (= chaining apply_tool). */
export function applyAll(orig: Float32Array, out: Float32Array, tools: ToolLike[],
                         values: Record<string, number>, scaleToMm = 1000): void {
  out.set(orig);
  for (const t of tools) applyTool(out, t, values[t.id] ?? 0, scaleToMm);
}
```
Notes: do **not** normalise `direction`/`axis` (the file gives unit vectors; Python does not normalise them
either). Clamp each value to `tool.range` before applying.

`deformation.ts` (three-specific wrapper), replace `applyTools`:
- At load (in `Head`, once): keep `origPos` (copy of POSITION), `origNormal` (copy of the GLB NORMAL), and
  `baseNormal` = normals of the *undeformed* mesh computed by the same `computeVertexNormals()` on a scratch geometry.
- On change: `applyAll(origPos, posArray, tools, values, scale)`; then if all values are 0 → copy `origNormal`
  back. Otherwise `computeVertexNormals()` into scratch → `n = normalize(origNormal + (computed − baseNormal))` per
  vertex. Result: no lighting change where geometry is unchanged, no visible seams.
- Guard (G8): if `regions.vertex_order && regions.vertex_order !== "glb"`, or any tool index ≥ vertex count, or
  `offsets.length !== vertices.length` → show `regions.json bu modelle uyumsuz.` and disable tools (don't crash).
  Put this in `services/fileUrls.ts > fetchRegions` (vertex count check happens in `Head` after load).
- Accept:
  1. New `frontend/scripts/verify-deformation.ts` (run `node scripts/verify-deformation.ts <dir>`; Node 22.18
     strips types natively; import `../src/features/nose-editor/deformCore.ts`). It parses the GLB POSITION accessor,
     applies every tool at `range[1]` (or `range[0]` if `range[1]` is 0) and prints `|Δ control_anchor|`.
     Expected: translate tools = value mm (±0.001); `tip_rotation` 15° about `anchor` in the Y-Z plane; widen tools change
     `|ctrl_L − ctrl_R|` by exactly value mm; seam duplicates (same position) move identically. Run it on
     `public/samples` (synthetic) in CI-style and **locally only** on a real backend output folder (read in place).
  2. In the app: `tip_lateral_shift` at 100 % visibly symmetrises (front view); value 0 = untouched mesh
     (byte-identical positions and normals to the loaded GLB).

#### T5. Editor panel: basic / advanced, steps, secondary view (30 min)
- `NoseEditorPanel.tsx`: two sections: `Zorunlu araçlar` (`basic !== false`; old files without `basic` → treat the 6
  ids of spec §5 as basic) and a collapsible `Gelişmiş (ek araçlar)` (`basic === false`).
- Step: `deg` 0.5, `mm` 0.1, `percent` 1. Display: `percent` → `%` with 0 decimals; for `tip_lateral_shift` show
  `max_deviation_mm` as `Asimetri: 0,5 mm` (format with `toLocaleString("tr-TR")`).
- Double-click on the slider resets that tool. Keyboard: ←/→ already works; add `Ctrl+Z` → undo in `ModelViewer`.
- In each tool card show small buttons for `camera_preset` and `secondary_camera_preset` (labels from `PRESETS`).
- Accept: 6 sliders on top, 6 in "Gelişmiş"; every slider's min/max/unit comes from the file; undo restores the last
  drag in one step.

#### T6. Camera: nose-centred views (30 min)
- `ViewerCanvas.tsx > CameraRig`: new prop `focus?: { target: Vector3; dist: number }`. Head views (preset buttons):
  target = bounds centre, dist = radius × 3.2 (as now). Tool jump and comparison views: target = `anchors.pronasale.position`
  (fallback: mean of `tools[0].anchor`), dist = 0.28 m (≈ nose filling 40 % of the frame at fov 35). Add a
  `Burun / Baş` toggle.
- `bottom` preset: when the view direction is near ±up, set `camera.up` to `forward` (+Z) for that view, otherwise
  `OrbitControls` flips. Restore `(0,1,0)` for other presets.
- `types/model.ts`: axes `left?` (G10). No other axis assumptions.
- Accept: each of the 6 buttons gives the labelled view (`Sağ +90°` shows the subject's right cheek, i.e. camera on −X);
  selecting `tip_rotation` frames the nose in right profile; `Alt` shows the nostrils, the nose on top.

#### T7. Before/after: side-by-side + curtain in one canvas (90 min). Comparison, 20 pts.
Design: **one** `<Canvas>`, two copies of the head in the same scene: `before` (original geometry, values {}) and
`after` (deformed). One camera → views are always in sync. A custom render pass decides what goes where.
- `Head` becomes `HeadPair`: loads the GLTF once, makes two `scene.clone(true)`; clone geometry for both (materials
  shared). `before` keeps the original positions/normals forever.
- New `features/comparison/CompareRenderer.tsx`: `useFrame((s) => { … }, 1)` (priority 1 disables R3F auto-render):
  - `mode="single"`: render with only `after` visible.
  - `mode="side"`: `gl.setScissorTest(true)`; left half viewport + scissor → `before` only; right half → `after` only;
    set `camera.aspect = (w/2)/h` before rendering and restore after. Labels `Önce` / `Sonra` as HTML overlays.
  - `mode="curtain"`: full viewport twice; scissor `[0, x)` → `before`, `[x, w)` → `after`, where `x` comes from a
    draggable vertical bar (HTML overlay, pointer events, `touch-action: none` for mobile).
  - Remember `gl.setScissorTest(false)` at the end.
- `ModelViewer.tsx`: segmented control `Düzenle | Yan yana | Perde`. OrbitControls stay active in all modes.
- **6-view sheet** (the "6 standard views" requirement): `features/comparison/viewSheet.ts > renderViewSheet(gl, scene,
  before, after, presets, focus) → Promise<{ preset, beforeUrl, afterUrl }[]>`: for each of the 6 presets, place a
  temporary `PerspectiveCamera` (same direction math as `presetDirection`), render `before` and `after` to a
  512×512 `WebGLRenderTarget` (or `gl.domElement.toDataURL()` after a manual render with
  `preserveDrawingBuffer: true`) and collect data URLs. Show it as a 6×2 grid modal `6 görünüm karşılaştırma`, with each
  cell clickable to jump the live camera there. Reused by the report (T12).
- Accept: in `Yan yana` orbiting moves both halves identically; in `Perde` dragging the bar reveals before/after on
  the same pixels; with all values 0 the two sides are pixel-identical; the sheet shows 12 images in the correct
  views; 60 fps on the dev laptop (only 2 × 5k-vertex meshes).

#### T8. Speed timer F18 (20 min, do it with Band A: it is the proof for the < 1 min bonus)
- `ReconstructionContext`: `startedAt` = click on `Modeli oluştur` (already). `readyAt` = first frame where the GLB is
  rendered (`markReady` from `onLoaded`; OK). Add a live `useElapsed(startedAt, readyAt)` hook (requestAnimationFrame
  or 100 ms interval).
- Show a big `mm:ss.s` timer on `ReconstructionPage` during upload/queued/processing/loading and a final badge
  `Yükleme → model: 52,3 sn (sunucu 47,9 sn)` in the viewer (server time = `job.processing_seconds` or
  `meta.processing_seconds`), plus a breakdown of `meta.stage_seconds` on hover.
- Accept: the timer runs from click to visible model; the final number equals `readyAt − startedAt`.

#### T9. Export (45 min)
New `features/export/ExportPanel.tsx` + `exportChanges.ts`, shown in the viewer sidebar:
- `Değişiklikler (JSON)`: exactly spec §7: `{ "schema_version": "0.2", "model_id": jobId, "changes": [...] }` where
  `changes` lists only tools with value ≠ 0, in `regions.tools` order, `{ tool: id, value: round(value, 2), unit }`.
  Add (extra keys are allowed) `"measurements": { "before": {...}, "after": {...} }` once T10 exists, and
  `"exported_at"` ISO string. File name `burun_degisiklikleri_<jobId>.json`.
- `Orijinal model (GLB)`: `requestBlob(modelUrl)` → download `model_<jobId>.glb` (byte-identical to the backend file).
- `Düzenlenmiş model (GLB)`: `GLTFExporter` (`three/examples/jsm/exporters/GLTFExporter.js`) on the `after` scene,
  `{ binary: true }`, → `model_duzenlenmis_<jobId>.glb`. The texture is an `ImageBitmap` from GLTFLoader; the
  0.187 exporter supports `ImageBitmap`. If it throws, catch and retry with the material's map removed and show
  `Doku dışa aktarılamadı; geometri indirildi.`
- `Düzenlenmiş model (OBJ)`: `OBJExporter` on the `after` mesh → `.obj` (no texture; label it `doku içermez`).
- Do downloads with `URL.createObjectURL` + a temporary `<a download>`; revoke afterwards.
- Accept: JSON validates against §7 (keys/units); after `Tümünü sıfırla`, `changes` is `[]`; edited GLB re-opened in
  https://gltf-viewer.donmccurdy.com is **not allowed** (it is personal data). Instead re-load it in our own viewer
  (drag into a dev-only route or `useGLTF(blobUrl)`) and check the vertex count stays 5118 and the nose shows the
  edit; OBJ opens in Windows 3D Viewer / Blender locally.

### Band B (bonuses, after Band A works end to end with the real backend)

#### T10. Measurement lines + panel F15 (60 min)
- `features/measure/measureCore.ts` (no imports): port of `regions.py > measurements()` on a `Float32Array` + anchor
  map (verified: matches `meta.measurements` within 0.05):
  - distances in mm between anchor vertices, read from the **current** deformed positions;
  - `tip_projection_mm` = |(pronasale − mid(alar_crease_L, alar_crease_R)) restricted to (y,z)| (note: the
    `measurement_lines` entry draws `alar_crease_R → pronasale`, but the number uses the crease midpoint);
  - angles: `acos` of the Y-Z components only (plane (1,2)) for `[a, apex, c]`;
  - `goode_ratio`, `dorsal_hump_mm` (rhinion height above nasion–pronasale line in the sagittal plane), `radix_z_mm`.
- "Before" = same function on the original positions (consistent with "after"); show `meta.measurements` as the
  backend reference only if they differ by > 0.1.
- Render: for each `measurement_lines` item draw a drei `<Line>` (distance) or two segments + arc (angle) between the
  current anchor positions, with `<Html>` labels `47,6 mm (+1,2)`; only on the `after` head; `depthTest: false`,
  toggle `Ölçüm çizgileri`. Panel table: name, önce, sonra, fark.
- Accept: moving `tip_projection` by +2 mm changes `tip_projection_mm` by ≈ +2 and the line follows the tip live.

#### T11. Difference map F16 (40 min)
- Per-vertex `|after − before| · scale_to_mm` (mm). Add a `color` attribute to the `after` geometry; colormap
  0 mm → skin texture untouched, else blend toward blue→yellow→red, saturating at 3 mm (scale bar overlay
  `0 … 3+ mm`). Implementation: material clone with `vertexColors: true` and `onBeforeCompile` mixing, or a simple
  `MeshBasicMaterial({ vertexColors: true })` swap (fine for a hackathon). Toggle `Fark haritası`.
- Accept: with one tool moved, only the nose is coloured, max colour at the control anchor.

#### T12. One-page report F17 (45 min)
- Route `/report` (or a modal) printable with `window.print()` (CSS `@media print`, A4 portrait): title, date,
  job id, timer result + `stage_seconds`, inputs used (`meta.inputs_used`, `n_views`, `texture_coverage`),
  6-view before/after sheet (T7), measurements table (T10), changes list (T9), disclaimer
  (`tıbbi teşhis değildir`). No external fonts/CDNs. Button `Rapor (PDF)`.
- Accept: Chrome "Save as PDF" gives one page, images present.

#### T13. Mobile F19 (40 min)
- Upload grid: `grid-cols-1 sm:grid-cols-3`; photo inputs keep `accept="image/jpeg,image/png,image/webp"` (iOS then
  delivers JPEG, avoiding the backend's HEIC 415). Optional `capture="environment"` button `Kamerayla çek`.
- Viewer: `grid-cols-1 lg:grid-cols-[1fr_20rem]`, viewer height `60vh` on small screens, sidebar below; curtain bar
  and sliders usable by touch.
- Accept: Chrome devtools iPhone 12 viewport and a real phone via `http://<pc-ip>:5173` complete the whole flow.

### Band C (only if time remains)
- T14 `Tüm verileri sil` (settings dialog) → `DELETE /jobs`; show 409 `detail`. Must exist before the event ends or use curl.
- T15 Upload page: tip `En hızlı: 5 fotoğraf (2 profil dahil)`; show `meta.inputs_used` and warnings after completion.
- T16 Replace `<Environment preset="studio">` (do this **in Band A** if the venue Wi-Fi is doubtful: it is a crash risk
  offline): use `<Environment resolution={256}><Lightformer …/></Environment>` (no download) or just
  `hemisphereLight` + 2 directional lights. Add a `Doku (ışıksız)` toggle (`MeshBasicMaterial` with the same map):
  the baked photo texture often looks more like the person unlit (resemblance, 40 pts).
- T17 Code-split three/drei (`import()` the viewer route) to cut the 1.4 MB initial chunk.
- T18 Remove `export { Navigate }` from `ReconstructionPage.tsx` (unused re-export).

---

## 4. End-to-end acceptance (definition of done for Band A)

With the real backend ready (`/health ready:true`):
1. Open `http://localhost:5173`, header shows `Sunucu hazır`.
2. Upload 5 photos (own test photos, kept outside the repo), click `Modeli oluştur`; timer runs; stages p1…p6 shown.
3. Model appears with texture; final timer shown (target < 60 s with 5 photos).
4. Each of the 6 basic tools at its min and max visibly changes the nose; value shown in mm/°; camera jumps to the
   tool's view; undo and reset work.
5. `Yan yana` and `Perde` work and stay in sync; the 6-view sheet renders.
6. Export JSON + original GLB + edited GLB + OBJ download.
7. Repeat steps 2–6 with the mock server (§5) without the GPU.

---

## 5. Mock backend (dev only, no GPU, no personal data)

Location: `tools/mock-backend/server.mjs` (Node ≥ 22, **zero dependencies**, `node:http`), plus
`tools/mock-backend/README.md` (how to run, env vars). Sample data: the **synthetic** files in
`frontend/public/samples/` produced by `frontend/scripts/make_sample_glb.py`.

Step 1: upgrade the synthetic sample generator (`make_sample_glb.py`, stays pure Python, no numpy) to the v0.3 shape:
- Keep the ellipsoid head + Gaussian nose bump. Note the sphere's UV seam (`j = 0` / `j = N_LON`) runs down the front
  midline: those duplicates are a free test for seam handling (both copies must be listed with equal weights).
- `asset.generator = "nose-studio synthetic sample"` (the mock server checks this).
- `anchors`: pick the nearest vertex to fixed synthetic landmark points for all 21 names in spec §5 (`glabella`,
  `nasion`, `rhinion`, `supratip`, `pronasale`, `columella`, `subnasale`, `labrale_superius`, `pogonion`,
  `alare_L/R`, `alar_crease_L/R`, `subalare_L/R`, `nostril_L/R`, `tip_defining_L/R`, `dorsum_side_L/R`;
  `_L` at +X), `{vertex, position}`.
- `tools`: all 12 ids with the labels, operations, units, ranges, camera presets and `basic` flags of spec §5 tables;
  weights = Gaussian around the control anchor, mirrored (w = ½(w(x) + w(−x)) by nearest mirrored vertex), then
  divided by the control vertex's weight so `control_anchor` has weight 1; `tip_lateral_shift` gets `offsets`
  (e.g. `[-0.0004·w, 0, 0]`), `max_deviation_mm`, all weights 1.
- `measurement_lines`: the 8 entries of `regions.py > MEASUREMENT_LINES`.
- `vertex_order: "glb"`, `midline_x: 0`, axes incl. `left`.
- `meta.json`: `scale_to_mm`, `n_vertices_glb`, `n_views: 5`, `texture_coverage`, `inputs_used`, `stage_seconds`
  (6 keys), `processing_seconds`, `warnings: []`, `measurements` (compute with the same formulas on the synthetic mesh,
  or leave out and let the UI compute "before" itself).
- Texture: keep the procedural grid (helps see deformation); optionally draw simple eyes/mouth. No photos.

Step 2: `server.mjs`
| Endpoint | Behaviour |
|---|---|
| `GET /health` | `ready=false, phase` `loading_models` → `warmup_5_views` → `ready` over `MOCK_STARTUP_S` (default 0) after start; all spec fields |
| `POST /reconstruct` | Read the multipart body (raw buffer, ≤ 130 MB). Find parts by `name="…"` and `filename="…"` in headers (no full parser needed). Missing `front`/`right_45`/`left_45` → 422 `Eksik fotoğraf: …`; empty part → 400; filename `.heic` → 415 HEIC text; part > 25 MB → 413. **Discard the bytes immediately** (never write uploads to disk). Return `{job_id, status:"queued"}` |
| `GET /jobs/{id}` | Timeline from creation: `queued` until `MOCK_QUEUE_S` (1), then `processing` with `stage` p1…p6 spread over `MOCK_PROCESS_S` (8), then `completed` with relative `files`, `warnings`, `processing_seconds`. `MOCK_FAIL=p1` → `failed` with `Yüz algılanamadı: right_45`; `MOCK_WARN=1` adds a warning. Unknown id → 404 `{detail:"İş bulunamadı."}` |
| `GET /jobs/{id}/{model.glb,regions.json,meta.json}` | 404 until completed; then stream the file from `frontend/public/samples/` with the right content type. Before serving `model.glb`, check that its glTF JSON `asset.generator` contains `synthetic sample`; otherwise 500 `Mock yalnızca sentetik örnek sunar.` |
| `DELETE /jobs` | 409 if any job not terminal, else clear the map, `{deleted:true,count}` |
| `OPTIONS *` | CORS: echo `Origin`, allow `GET, POST, DELETE, OPTIONS`, `*` headers (only matters without the Vite proxy) |
- Port `MOCK_PORT` (default 8000; refuse to start if busy, so it never shadows the real server unnoticed). Log
  `MOCK BACKEND` loudly; jobs get id prefix `mock-`.
- No CLI/env option to serve any other directory. No file writes.
- Optional check script `frontend/scripts/check-no-personal-data.mjs` (npm `check:data`): fails if any tracked `*.glb`
  lacks the synthetic generator string or any tracked image/video exists outside `public/samples`.
- Accept: `node tools/mock-backend/server.mjs` + `npm run dev` → full flow (upload any 3 small JPEGs) reaches the
  editor with 12 tools in ~10 s; `MOCK_FAIL=p1` shows the error and `Tekrar dene`; 415/422 messages appear.

---

## 6. Backend change requests (for the backend owner; the implementer must not edit `model/`)

1. **Video policy vs spec.** `server.py` default `VIDEO_MODE=replace_profiles` replaces the two profile photos with
   video frames whenever a video is sent, but spec v0.3 §0/§2 says "5 photos → video not used". Pick one and update
   the spec (frontend shows `meta.inputs_used`, so either works; the hint text on the upload page depends on it).
2. **`schema_version`:** regions.json/meta.json still say `"0.2"` although they carry v0.3 fields. Bump to `"0.3"`
   (frontend won't gate on it, but it helps debugging).
3. **CORS for hotspots:** `allow_origin_regex` lacks `172.16–31.*` (common for phone hotspots and Docker/WSL). Add
   `172\.(1[6-9]|2\d|3[01])\.\d+\.\d+`. Low priority: the Vite proxy (T1) avoids CORS.
4. **LAN reachability (ops):** WSL2 NAT exposes :8000 only on Windows localhost. With the Vite proxy nothing is
   needed. If anyone must hit the backend directly from another device: WSL mirrored networking
   (`networkingMode=mirrored` in `.wslconfig`) or `netsh interface portproxy add v4tov4 listenport=8000 connectaddress=<wsl-ip> connectport=8000` + firewall rule.
5. **Optional UX fields** in `GET /jobs/{id}`: `queue_position` while queued and `elapsed_seconds` while processing.
   Not required: the frontend timer covers F18.
6. **Optional:** add `measurement_lines` entry semantics to the spec: `tip_projection` is drawn `alar_crease_R →
   pronasale` but the number uses the crease midpoint. Frontend handles this; just document it.
7. **Startup reminder:** start the server ≥ 5 min before the jury test (`/health ready:true`), and run
   `curl -X DELETE http://localhost:8000/jobs` at the end (privacy).

No backend change is *blocking* for Band A.

---

## 7. Risks and what to cut

| Risk | Impact | Mitigation |
|---|---|---|
| Venue offline → drei `Environment preset` CDN fetch fails → viewer error | demo dead | T16 first thing in Band A if unsure; test with Wi-Fi off |
| Committed `.env` with mock on | demo shows fake model | T1; check the `MOCK` header badge is absent before the jury |
| Side-by-side scissor rendering bugs (aspect, scissor left on) | comparison points | Fallback: two `<Canvas>` with a shared camera state (copy position/target each frame from the main controls) |
| GLTFExporter fails on ImageBitmap texture | edited GLB export | Fallback: export without texture + original GLB + JSON (spec only requires the original GLB + JSON) |
| Backend not ready (4.5 min warm-up) or restarts (jobs are in memory → 404) | timer bonus, flow | `/health` badge (T3); 404 message (T2); start server early |
| Phone cannot reach the app | F19 | `vite --host`, firewall prompt, same Wi-Fi; else skip F19 |
| Several tools combined change `control_anchor` exactness | slider honesty | Expected (chained, spec allows); each slider alone is exact |
| Personal data leaking into the repo | rules | `.gitignore` (T0), synthetic-only mock with generator check (§5), `check:data` |

Cut order if short on time (cut from the bottom first): T17, T18, T14, T15 → T12 report → T11 diff map →
T13 mobile → T10 measurement lines (keep the panel numbers, drop the 3D lines) → OBJ export → 6-view sheet
(keep side-by-side + curtain with preset buttons). Never cut: T1–T9 minus OBJ.

Suggested schedule (Sat evening → Sun 12:30): T0–T4 tonight (≈ 3 h), T5–T9 by Sun 09:00, real-backend dry run
with own photos 09:00–09:30, then Band B in order T10, T11, T12, T13, final dry run 12:00, freeze 12:30.
