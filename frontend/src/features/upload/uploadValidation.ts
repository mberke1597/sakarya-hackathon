import type { SlotKey } from "@/types/api";

export type InputMode = "photos" | "video" | "photos+video";

export const REQUIRED: SlotKey[] = ["front", "right_45", "left_45"];
export const OPTIONAL: SlotKey[] = ["right_profile", "left_profile"];
/** Yalnızca dokuya katkı veren, isteğe bağlı ek fotoğraf (fit'e girmez). */
export const OPTIONAL_EXTRA: SlotKey[] = ["bottom"];

export const MODES: { key: InputMode; title: string; desc: string }[] = [
  { key: "photos", title: "Sadece fotoğraf", desc: "3 zorunlu fotoğraf (ön, sol ve sağ çapraz); profiller isteğe bağlı." },
  { key: "video", title: "Sadece video", desc: "Tek bir baş çevirme videosu; gerekli görüntüler videodan alınır." },
  { key: "photos+video", title: "Fotoğraf + video", desc: "Fotoğraflar ve video birlikte kullanılır." },
];
export const MODE_LABELS: Record<InputMode, string> = { photos: "Sadece fotoğraf", video: "Sadece video", "photos+video": "Fotoğraf + video" };

/** Seçilen modda gönderilecek alanlar. */
export const modeSlots = (mode: InputMode): SlotKey[] =>
  mode === "photos" ? [...REQUIRED, ...OPTIONAL, ...OPTIONAL_EXTRA] : mode === "video" ? ["video"] : [...REQUIRED, ...OPTIONAL, ...OPTIONAL_EXTRA, "video"];
export const requiredSlots = (mode: InputMode): SlotKey[] =>
  mode === "photos" ? REQUIRED : mode === "video" ? ["video"] : [...REQUIRED, "video"];

export const SLOT_LABELS: Record<SlotKey, { title: string; hint: string }> = {
  front: { title: "Ön (Front)", hint: "Kameraya doğrudan bakın" },
  right_45: { title: "Sağ oblik (+45°)", hint: "Yüzü sağa yaklaşık 45° çevirin" },
  left_45: { title: "Sol oblik (−45°)", hint: "Yüzü sola yaklaşık 45° çevirin" },
  right_profile: { title: "Sağ profil (+90°)", hint: "İsteğe bağlı" },
  left_profile: { title: "Sol profil (−90°)", hint: "İsteğe bağlı" },
  bottom: { title: "Alttan (burun altı)", hint: "İsteğe bağlı: telefonu çenenin altına tutup yukarı doğru çekin" },
  video: { title: "Baş çevirme videosu", hint: "6–10 sn, MP4/MOV" },
};

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
export const MAX_IMAGE_MB = 25;
export const MAX_VIDEO_MB = 100;

/** Hata mesajı döndürür; geçerliyse null. */
export function validateFile(slot: SlotKey, f: File): string | null {
  const isVideo = slot === "video";
  const types = isVideo ? VIDEO_TYPES : IMAGE_TYPES;
  if (/\.(heic|heif)$/i.test(f.name) || /hei[cf]/i.test(f.type))
    return "HEIC/HEIF desteklenmiyor. Fotoğrafı JPG veya PNG olarak kaydedip yükleyin.";
  // Bazı sistemlerde (ve sürükle-bırakta) file.type boş gelebilir: uzantıya bak.
  const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? "").toLowerCase();
  const extOk = (isVideo ? ["mp4", "mov", "webm"] : ["jpg", "jpeg", "png", "webp"]).includes(ext);
  const typeOk = types.includes(f.type.toLowerCase()) || (!f.type && extOk);
  if (!typeOk)
    return isVideo ? "Desteklenmeyen biçim. MP4, MOV veya WebM yükleyin." : "Desteklenmeyen biçim. JPG, PNG veya WebP yükleyin.";
  const max = (isVideo ? MAX_VIDEO_MB : MAX_IMAGE_MB) * 1024 * 1024;
  if (f.size > max) return `Dosya çok büyük (en fazla ${isVideo ? MAX_VIDEO_MB : MAX_IMAGE_MB} MB).`;
  if (f.size === 0) return "Dosya boş.";
  return null;
}

export const allRequiredPresent = (files: Partial<Record<SlotKey, File>>, mode: InputMode = "photos") =>
  requiredSlots(mode).every((k) => !!files[k]);

/** Toplu seçim/bırakma: fotoğraflar bu sırayla boş alanlara dağıtılır. */
export const BULK_ORDER: SlotKey[] = ["front", "right_45", "left_45", "right_profile", "left_profile", "bottom"];
