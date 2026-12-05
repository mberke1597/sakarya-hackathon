import type { SVGProps } from "react";

const base = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
type P = SVGProps<SVGSVGElement>;

export const CheckIcon = (p: P) => <svg {...base} {...p}><path d="M3 8.5l3.2 3L13 4.5" /></svg>;
export const AlertIcon = (p: P) => <svg {...base} {...p}><path d="M8 2.2l6 10.6H2L8 2.2z" /><path d="M8 6.8v2.8M8 11.6v.1" /></svg>;
export const UndoIcon = (p: P) => <svg {...base} {...p}><path d="M5.5 3.5L2.5 6.5l3 3" /><path d="M2.8 6.5h6.2a4 4 0 010 8H6" /></svg>;
export const ResetIcon = (p: P) => <svg {...base} {...p}><path d="M13 8a5 5 0 11-1.6-3.7" /><path d="M13 2.5v2.8h-2.8" /></svg>;
export const DownloadIcon = (p: P) => <svg {...base} {...p}><path d="M8 2.5v7.5M4.8 7.2L8 10.4l3.2-3.2M3 13h10" /></svg>;
export const EyeIcon = (p: P) => <svg {...base} {...p}><path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.8" /></svg>;
export const PlusIcon = (p: P) => <svg {...base} {...p}><path d="M8 3v10M3 8h10" /></svg>;
export const VideoIcon = (p: P) => <svg {...base} {...p}><rect x="1.8" y="3.6" width="8.4" height="8.8" rx="1.8" /><path d="M10.2 7l4-2v6l-4-2" /></svg>;
export const ChevronIcon = (p: P) => <svg {...base} {...p}><path d="M5 6.5l3 3 3-3" /></svg>;

/** Uygulama işareti: yandan profil çizgisi ve burun noktası. */
export const BrandMark = (p: P) => (
  <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden {...p}>
    <rect x="0.75" y="0.75" width="24.5" height="24.5" rx="7" stroke="#3cc7b1" strokeOpacity="0.55" strokeWidth="1.5" />
    <path d="M9 5.5c0 3.2.6 4.8 1.6 6.4.5.8 1.4 1.2 3.6 1.9.9.3.8 1.3-.2 1.5-.9.2-1 .9-.4 1.6 1 1.2.8 2.9-.6 3.7-1 .6-2.6.7-4 .2" stroke="#e8f0ef" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="14.6" cy="13.9" r="1.6" fill="#3cc7b1" />
  </svg>
);
