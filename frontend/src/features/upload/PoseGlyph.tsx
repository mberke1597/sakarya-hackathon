import type { SlotKey } from "@/types/api";

/** Başın yukarıdan görünüşü: burun, kameraya (altta) göre dönüş açısını gösterir. */
const YAW: Partial<Record<SlotKey, number>> = {
  front: 0, right_45: 45, left_45: -45, right_profile: 90, left_profile: -90,
};

export function PoseGlyph({ slot, size = 64 }: { slot: SlotKey; size?: number }) {
  if (slot === "bottom") {
    // yandan görünüş: baş (burun sağda), kamera sol altta, burna doğru kesikli ok
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
        <ellipse cx="34" cy="26" rx="15" ry="17" stroke="#9ab0b1" strokeWidth="1.6" />
        <path d="M47.5 28L54 34.5l-6.5 1.5" stroke="#3cc7b1" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
        <rect x="6" y="48" width="14" height="6" rx="2" transform="rotate(-25 13 51)" stroke="#6f8788" strokeWidth="1.4" />
        <circle cx="13" cy="51" r="1.6" fill="#6f8788" />
        <path d="M19 45L45 38" stroke="#3cc7b1" strokeWidth="1.4" strokeDasharray="3 3" strokeLinecap="round" />
        <path d="M41 37.5l4.5.5-2 4" stroke="#3cc7b1" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  const yaw = YAW[slot] ?? 0;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
      {/* kamera */}
      <rect x="25" y="54" width="14" height="6" rx="2" stroke="#6f8788" strokeWidth="1.4" />
      <circle cx="32" cy="57" r="1.6" fill="#6f8788" />
      {/* baş */}
      <g transform={`rotate(${-yaw} 32 28)`}>
        <ellipse cx="32" cy="28" rx="15" ry="17" stroke="#9ab0b1" strokeWidth="1.6" />
        <ellipse cx="16.5" cy="28" rx="2.2" ry="4.2" stroke="#9ab0b1" strokeWidth="1.4" />
        <ellipse cx="47.5" cy="28" rx="2.2" ry="4.2" stroke="#9ab0b1" strokeWidth="1.4" />
        <path d="M28.5 43.2L32 50l3.5-6.8" stroke="#3cc7b1" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      </g>
    </svg>
  );
}
