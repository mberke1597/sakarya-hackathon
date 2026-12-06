import * as THREE from "three";

type RGB = [number, number, number];
const GREY: RGB = [0.55, 0.6, 0.6], BLUE: RGB = [0x4a / 255, 0xa3 / 255, 1], ORANGE: RGB = [1, 0x9a / 255, 0x4a / 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** t in [0,1] -> sRGB renk: gri (0) -> mavi -> turuncu (doğrusal). */
export function heatColor(t: number): RGB {
  if (t <= 0) return GREY;
  if (t < 0.08) return mix(GREY, BLUE, t / 0.08);
  return mix(BLUE, ORANGE, Math.min(1, (t - 0.08) / 0.92));
}
export const heatGradientCss = () =>
  `linear-gradient(to right, ${[0, 0.04, 0.08, 1].map((t) => { const c = heatColor(t); return `rgb(${c.map((x) => Math.round(x * 255)).join(",")}) ${t * 100}%`; }).join(", ")})`;

/** Fark haritası: köşe başına |şimdiki − orijinal| (mm). Aralık = max(2 mm, gözlenen en büyük). Döner: aralık ve gözlenen maksimum. */
export function fillHeat(orig: Float32Array, cur: Float32Array, scaleToMm: number, color: Float32Array): { range: number; observed: number } {
  const n = orig.length / 3;
  const d = new Float32Array(n);
  let observed = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.hypot(cur[3 * i] - orig[3 * i], cur[3 * i + 1] - orig[3 * i + 1], cur[3 * i + 2] - orig[3 * i + 2]) * scaleToMm;
    d[i] = v;
    if (v > observed) observed = v;
  }
  const range = Math.max(2, observed);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = d[i] < 0.02 ? 0 : d[i] / range;
    const [r, g, b] = heatColor(t);
    c.setRGB(r, g, b, THREE.SRGBColorSpace); // doğrusal çalışma uzayına çevirir
    color[3 * i] = c.r; color[3 * i + 1] = c.g; color[3 * i + 2] = c.b;
  }
  return { range, observed };
}
