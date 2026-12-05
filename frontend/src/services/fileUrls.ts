import type { MetaFile, RegionsFile } from "@/types/model";
import { request } from "./api";

export async function fetchRegions(url: string): Promise<RegionsFile> {
  const r = await request<RegionsFile>(url);
  if (!r?.tools || !r.axes) throw new Error("regions.json biçimi geçersiz.");
  for (const t of r.tools) {
    if (t.vertices.length !== t.weights.length) throw new Error(`Araç ${t.id}: vertices ve weights uzunlukları eşit değil.`);
  }
  return r;
}

export async function fetchMeta(url: string): Promise<MetaFile> {
  try { return await request<MetaFile>(url); } catch { return {}; }
}
