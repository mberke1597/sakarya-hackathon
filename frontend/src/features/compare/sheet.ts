import * as THREE from "three";
import type { CameraPresetId, RegionsFile } from "@/types/model";
import { PRESETS } from "@/features/viewer/CameraPresets";
import { parseAxis, presetDirection } from "@/features/viewer/cameraMath";
import type { Bounds, HeadObject } from "@/features/viewer/ViewerCanvas";
import { fmtDelta, fmtMeasure, type MeasureRow } from "./measurements";

const CELL = 400;
const tr = (n: number, d = 1) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

/** Bir modeli tüm hazır açılardan, ekran dışı tek bir WebGL bağlamıyla çizer (görünür tuvallere dokunmaz). */
function renderViews(objs: HeadObject[], bounds: Bounds, axes: RegionsFile["axes"], ids: CameraPresetId[]): HTMLCanvasElement[][] {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(CELL, CELL, false);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0xeef2f1, 1);
    const up = parseAxis(axes.up);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
    cam.up.copy(up);
    const light = new THREE.DirectionalLight(0xffffff, 1.1);
    return objs.map((o) => {
      // Aynı geometri/materyal paylaşılır (kopya yalnızca düğüm); canlı görünümlerin durumu değişmez.
      const m = o.mesh.clone();
      m.visible = true;
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 2.2), light, light.target, m);
      return ids.map((id) => {
        cam.position.copy(bounds.center).add(presetDirection(id, axes).multiplyScalar(bounds.radius * 3.0));
        cam.lookAt(bounds.center);
        light.position.copy(cam.position).add(new THREE.Vector3(0, 0.15, 0));
        light.target.position.set(0, 0, 0);
        renderer.render(scene, cam);
        const c = document.createElement("canvas");
        c.width = c.height = CELL;
        c.getContext("2d")!.drawImage(renderer.domElement, 0, 0);
        return c;
      });
    });
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export interface SheetInput {
  before: HeadObject;
  after: HeadObject;
  bounds: Bounds;
  axes: RegionsFile["axes"];
  changed: { label: string; unit: string; value: number }[];
  rows: MeasureRow[];
  jobId?: string;
}

/** 6 açı × (öncesi / sonrası) pafta; başlık, tarih, değişen araçlar, ölçümler ve uyarı notu ile. */
export async function renderSheet(inp: SheetInput): Promise<HTMLCanvasElement> {
  try { await document.fonts.load('600 28px "Instrument Sans"'); } catch { /* yedek yazı tipi */ }
  const ids = PRESETS.map((p) => p.id);
  const [before, after] = renderViews([inp.before, inp.after], inp.bounds, inp.axes, ids);

  const M = 36, GAP = 10, LBL = 110;
  const W = M * 2 + LBL + ids.length * CELL + (ids.length - 1) * GAP;
  const F = '"Instrument Sans", "Segoe UI", system-ui, sans-serif';
  const meas = inp.rows.filter((r) => r.after != null || r.before != null);
  const tools = inp.changed.length
    ? inp.changed.map((c) => `${c.label} ${c.value > 0 ? "+" : c.value < 0 ? "−" : ""}${tr(Math.abs(c.value))}${c.unit === "deg" ? "°" : c.unit === "percent" ? "%" : " mm"}`).join("  ·  ")
    : "Değişiklik yapılmadı";
  const rowsPerCol = Math.ceil(meas.length / 2);
  const tableH = meas.length ? 40 + rowsPerCol * 30 + 10 : 0;
  const H = 150 + 2 * (CELL + 40) + 20 + 60 + tableH + 80;

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbfcfb"; g.fillRect(0, 0, W, H);
  g.textBaseline = "alphabetic";
  g.fillStyle = "#13201f"; g.font = `700 44px ${F}`;
  g.fillText("Burun Simülasyonu Paftası", M, 66);
  g.fillStyle = "#5b6e6b"; g.font = `500 22px ${F}`;
  g.fillText(`${new Date().toLocaleString("tr-TR", { dateStyle: "long", timeStyle: "short" })}${inp.jobId ? `  ·  İş ${inp.jobId}` : ""}`, M, 100);
  g.fillStyle = "#13201f"; g.fillRect(M, 112, W - 2 * M, 2);
  g.fillStyle = "#13201f"; g.font = `600 22px ${F}`;
  // uzun araç listesini satırlara böl
  let y = 134;
  const wrap = (txt: string, maxW: number) => {
    const words = txt.split(" "); const out: string[] = []; let line = "";
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line); return out;
  };
  const toolLines = wrap(`Değişen araçlar: ${tools}`, W - 2 * M);
  toolLines.forEach((l, i) => g.fillText(l, M, y + i * 28));
  const top = y + toolLines.length * 28 + 14;

  const rowsY = [top, top + CELL + 40 + 8];
  [["Öncesi", "#5b6e6b", before], ["Sonrası", "#1a8f7d", after]].forEach(([name, color, cells], r) => {
    const ry = rowsY[r];
    g.fillStyle = color as string; g.font = `700 26px ${F}`;
    g.fillText(name as string, M, ry + CELL / 2 + 8);
    (cells as HTMLCanvasElement[]).forEach((cv, i) => {
      const x = M + LBL + i * (CELL + GAP);
      g.drawImage(cv, x, ry);
      g.strokeStyle = "#dfe5e3"; g.lineWidth = 1; g.strokeRect(x + 0.5, ry + 0.5, CELL - 1, CELL - 1);
      g.fillStyle = "#5b6e6b"; g.font = `500 20px ${F}`;
      g.fillText(PRESETS[i].label, x + 4, ry + CELL + 28);
    });
  });

  let yy = rowsY[1] + CELL + 40 + 36;
  if (meas.length) {
    g.fillStyle = "#13201f"; g.font = `700 26px ${F}`;
    g.fillText("Ölçümler", M, yy);
    yy += 14;
    const colW = (W - 2 * M - 40) / 2;
    meas.forEach((m, i) => {
      const col = Math.floor(i / rowsPerCol), row = i % rowsPerCol;
      const x = M + col * (colW + 40), ry = yy + 24 + row * 30;
      g.font = `500 20px ${F}`; g.fillStyle = "#5b6e6b"; g.textAlign = "left";
      g.fillText(m.label, x, ry);
      g.textAlign = "right"; g.fillStyle = "#5b6e6b";
      g.fillText(m.before != null ? fmtMeasure(m.before, m.unit) : "–", x + colW * 0.62, ry);
      g.fillStyle = "#1a8f7d";
      g.fillText(m.after != null ? fmtMeasure(m.after, m.unit) : "–", x + colW * 0.82, ry);
      g.fillStyle = "#13201f";
      g.fillText(m.before != null && m.after != null ? fmtDelta(m.after - m.before, m.unit) : "", x + colW, ry);
      g.textAlign = "left";
    });
    yy += tableH;
  }
  g.fillStyle = "#5b6e6b"; g.font = `500 18px ${F}`;
  g.fillText("Bu görsel bir görselleştirme prototipidir; tıbbi teşhis veya cerrahi sonuç garantisi vermez.", M, H - 30);
  return c;
}

export const canvasToBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("PNG oluşturulamadı"))), "image/png"));

/** Tarayıcının yazdır penceresi: "PDF olarak kaydet". Pencere, tıklama anında (eşzamanlı) açılmış olmalı. */
export function writePrintWindow(w: Window, dataUrl: string) {
  w.document.open();
  w.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Burun simülasyonu</title>
<style>@page{size:landscape;margin:8mm}html,body{margin:0;background:#fbfcfb}img{width:100%;height:auto;display:block}</style></head>
<body><img src="${dataUrl}" alt="Burun öncesi/sonrası paftası"></body></html>`);
  w.document.close();
  const img = w.document.querySelector("img");
  const go = () => setTimeout(() => w.print(), 200);
  if (img && !img.complete) img.onload = go; else go();
}
