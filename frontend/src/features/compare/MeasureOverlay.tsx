import { useMemo } from "react";
import { Html, Line } from "@react-three/drei";
import type { MeasureItem } from "./measurements";
import { fmtMeasure } from "./measurements";

/** 3B ölçüm çizgileri ve değer etiketleri (derinlik testi kapalı: burun içinde de görünür). */
export function MeasureOverlay({ items, tone }: { items: MeasureItem[]; tone: "before" | "after" }) {
  const color = tone === "before" ? "#e6ae4c" : "#62dcc8";
  const lines = useMemo(() => items, [items]);
  return (
    <group renderOrder={10}>
      {lines.map((m) => {
        const at = m.pts.length === 3 ? m.pts[1] : ([0, 1, 2].map((i) => (m.pts[0][i] + m.pts[1][i]) / 2) as [number, number, number]);
        return (
          <group key={m.id}>
            <Line points={m.pts} color={color} lineWidth={2} depthTest={false} renderOrder={10} transparent />
            <Html position={at} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
              <span title={m.label} className="num whitespace-nowrap rounded bg-ink/80 px-1.5 py-0.5 text-[11px] font-semibold"
                style={{ color, transform: "translate(0,-12px)" }}>{fmtMeasure(m.value, m.unit)}</span>
            </Html>
          </group>
        );
      })}
    </group>
  );
}
