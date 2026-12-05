// Sentetik geliştirme backend'i: /health, /reconstruct, /jobs/{id}, /jobs/{id}/{model.glb|regions.json|meta.json}
// Yalnızca üretilmiş (sentetik) veri kullanır; gerçek kişi verisi içermez. Bağımlılık yok.
//   node tools/mock-backend/server.mjs            (varsayılan port 8001; gerçek backend 8000'dir)
//   PORT=8001 READY_DELAY=3 STAGE_SECONDS=1.2 node tools/mock-backend/server.mjs
// Test tetikleyicileri: herhangi bir dosya adında "fail" -> iş başarısız; "warn" -> uyarı; video-only + "turn" -> yetersiz dönüş hatası.
// Modlar: yalnız fotoğraf (3 zorunlu), yalnız video (tek video), fotoğraf + video.
import http from "node:http";
import { buildHead } from "./synthetic-head.mjs";

const PORT = Number(process.env.PORT ?? 8001);
const READY_DELAY = Number(process.env.READY_DELAY ?? 3) * 1000;
const STAGE_MS = Number(process.env.STAGE_SECONDS ?? 1.2) * 1000;
const QUEUE_MS = 1500;
const STAGES = ["p1_validate", "p2_preprocess", "p3_fit", "p4_nose", "p5_texture", "p6_export"];
const REQUIRED = { front: "ön", left_45: "sol çapraz", right_45: "sağ çapraz" };
const FIELDS = ["front", "left_45", "right_45", "left_profile", "right_profile", "bottom", "video"];

const t0 = Date.now();
const head = buildHead();
const jobs = new Map();

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Access-Control-Allow-Headers": "*" };
const json = (res, code, obj) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const detail = (res, code, msg) => json(res, code, { detail: msg });

function jobView(j) {
  const t = Date.now() - j.created;
  const total = QUEUE_MS + STAGES.length * STAGE_MS;
  const base = { job_id: j.id, warnings: j.warnings };
  if (t < QUEUE_MS) return { ...base, status: "queued" };
  if (j.turn && t >= QUEUE_MS + 1 * STAGE_MS) return { ...base, status: "failed", error: "Videoda başın yeterince dönmediği için ön ve çapraz görüntüler çıkarılamadı. Lütfen başınızı yavaşça önce bir yana, sonra diğer yana, profile kadar çevirerek videoyu tekrar çekin." };
  if (j.fail && t >= QUEUE_MS + 2 * STAGE_MS) return { ...base, status: "failed", error: "Yüz algılanamadı. Lütfen net, iyi aydınlatılmış fotoğraflar yükleyin." };
  if (t < total) return { ...base, status: "processing", stage: STAGES[Math.min(5, Math.floor((t - QUEUE_MS) / STAGE_MS))] };
  const b = `/jobs/${j.id}`;
  return { ...base, status: "completed", files: { model: `${b}/model.glb`, regions: `${b}/regions.json`, meta: `${b}/meta.json` } };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (url.pathname === "/health") {
    const ready = Date.now() - t0 >= READY_DELAY;
    const busy = [...jobs.values()].some((j) => ["queued", "processing"].includes(jobView(j).status));
    return json(res, 200, { ready, phase: ready ? "ready" : "loading_models", error: null, busy, queued: 0, jobs: jobs.size, version: "mock", max_image_mb: 25, max_video_mb: 100 });
  }
  if (url.pathname === "/reconstruct" && req.method === "POST") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      const given = {};
      for (const m of body.matchAll(/name="(\w+)"; filename="([^"]*)"/g)) if (FIELDS.includes(m[1]) && m[2]) given[m[1]] = m[2];
      const photos = Object.keys(given).filter((k) => k !== "video");
      const mode = given.video ? (photos.length ? "photos+video" : "video") : "photos";
      const missing = Object.keys(REQUIRED).filter((k) => !given[k]).map((k) => REQUIRED[k]);
      if (!Object.keys(given).length) return detail(res, 422, "Dosya gönderilmedi.");
      if (missing.length && mode !== "video") return detail(res, 422, `Eksik fotoğraf: ${missing.join(", ")}. Ön, sağ çapraz ve sol çapraz zorunludur.`);
      if (Object.values(given).some((n) => /\.(heic|heif)$/i.test(n))) return detail(res, 415, "HEIC desteklenmiyor. JPG veya PNG yükleyin.");
      const id = Math.random().toString(16).slice(2, 14);
      const trig = Object.values(given).join(" ");
      if (mode === "video" && /turn/i.test(trig)) { /* "turn" -> yetersiz dönüş hatası */ }
      const warnings = /warn/i.test(trig) ? ["Sol profil fotoğrafı yok; sol taraf çapraz görüntüden tahmin edildi."] : [];
      jobs.set(id, { id, created: Date.now(), fail: /fail/i.test(trig), turn: mode === "video" && /turn/i.test(trig), mode, warnings, fields: Object.keys(given) });
      console.log(`[mock] job ${id} queued: ${Object.keys(given).sort()}`);
      json(res, 200, { job_id: id, status: "queued" });
    });
    return;
  }
  const m = url.pathname.match(/^\/jobs\/(\w+)(?:\/(model\.glb|regions\.json|meta\.json))?$/);
  if (m && req.method === "GET") {
    const j = jobs.get(m[1]);
    if (!j) return detail(res, 404, "İş bulunamadı.");
    if (!m[2]) return json(res, 200, jobView(j));
    if (jobView(j).status !== "completed") return detail(res, 404, "Dosya henüz hazır değil.");
    if (m[2] === "model.glb") { res.writeHead(200, { ...cors, "Content-Type": "model/gltf-binary" }); return res.end(head.glb); }
    if (m[2] === "regions.json") return json(res, 200, head.regions);
    return json(res, 200, { ...head.meta, stage_seconds: Object.fromEntries(STAGES.map((s) => [s, STAGE_MS / 1000])), input_mode: j.mode, inputs_used: j.mode === "video" ? ["video"] : j.fields,
      fit_inputs: j.mode === "video" ? ["video_left_45", "video_front", "video_right_45", "video_-70", "video_+70"] : j.fields.filter((k) => k !== "bottom"), warnings: j.warnings });
  }
  if (url.pathname === "/jobs" && req.method === "DELETE") { const n = jobs.size; jobs.clear(); return json(res, 200, { deleted: true, count: n }); }
  detail(res, 404, "Bulunamadı.");
});
server.listen(PORT, () => console.log(`[mock] http://localhost:${PORT} (hazır olması ${READY_DELAY / 1000} sn)`));
