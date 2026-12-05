// regions.json şeması v0.2 (bkz. docs/spec.md §5)
export type Vec3 = [number, number, number];
export type Operation = "translate" | "rotate" | "widen" | "displace";
export type CameraPresetId = "front" | "right_45" | "left_45" | "right_profile" | "left_profile" | "bottom";

export interface NoseToolRegion {
  id: string;
  label: string;
  operation: Operation;
  unit: "mm" | "deg" | "percent";
  range: [number, number];
  default?: number;
  direction?: Vec3;
  axis?: Vec3;
  rotation_axis?: Vec3;
  anchor?: Vec3;
  offsets?: Vec3[]; // displace: GLB köşe sırasında, metre
  basic?: boolean;
  camera_preset?: CameraPresetId;
  secondary_camera_preset?: CameraPresetId;
  vertices: number[];
  weights: number[];
}
export interface MeasurementLine {
  id: string;
  label: string;
  view?: CameraPresetId;
  /** Mesafe: iki donum noktasi adi */
  from?: string;
  to?: string;
  /** Aci: [uc, tepe, uc] donum noktasi adlari (Y-Z duzleminde) */
  angle?: [string, string, string];
}
export interface Anchor { vertex: number; position: Vec3 }
export interface RegionsFile {
  schema_version: string;
  units: string;
  vertex_order?: string;
  axes: { up: string; forward: string; right: string; left?: string };
  tools: NoseToolRegion[];
  anchors?: Record<string, Anchor>;
  measurement_lines?: MeasurementLine[];
}
export interface MetaFile {
  scale_to_mm?: number;
  stage_seconds?: Record<string, number>;
  warnings?: string[];
  /** Orijinal modelin olcumleri (mm / derece) */
  measurements?: Record<string, number>;
  processing_seconds?: number;
}
