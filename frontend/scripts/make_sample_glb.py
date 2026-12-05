"""Sentetik örnek: texture'lı elipsoid kafa + burun çıkıntısı + varsayımsal regions.json.
Birimler metre, +Y yukarı, +Z yüzün baktığı yön (SADECE MOCK; gerçek backend ile doğrulanmalı)."""
import json, math, struct, zlib
import os
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "samples")
os.makedirs(OUT, exist_ok=True)
N_LAT, N_LON = 96, 128
RX, RY, RZ = 0.075, 0.11, 0.09
NOSE = (0.0, -0.005, RZ)  # burun ucu yaklaşık konumu
pos, uv, idx = [], [], []
for i in range(N_LAT + 1):
    th = math.pi * i / N_LAT
    for j in range(N_LON + 1):
        ph = 2 * math.pi * j / N_LON
        x = RX * math.sin(th) * math.sin(ph)
        y = RY * math.cos(th)
        z = RZ * math.sin(th) * math.cos(ph)
        d = math.hypot(x - NOSE[0], y - NOSE[1]) if z > 0 else 9
        if z > 0:
            z += 0.028 * math.exp(-(d / 0.022) ** 2)
        pos.append((x, y, z)); uv.append((j / N_LON, i / N_LAT))
for i in range(N_LAT):
    for j in range(N_LON):
        a = i * (N_LON + 1) + j; b = a + N_LON + 1
        idx += [a, b, a + 1, a + 1, b, b + 1]
# normals
nrm = [[0, 0, 0] for _ in pos]
for k in range(0, len(idx), 3):
    a, b, c = idx[k:k + 3]
    pa, pb, pc = pos[a], pos[b], pos[c]
    u = [pb[m] - pa[m] for m in range(3)]; v = [pc[m] - pa[m] for m in range(3)]
    n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]
    for t in (a, b, c):
        for m in range(3): nrm[t][m] += n[m]
for n in nrm:
    l = math.sqrt(sum(c*c for c in n)) or 1
    n[:] = [c / l for c in n]
# texture 256x256 PNG (ten tonu + gözler/dudak işaretleri + ızgara)
W = H = 256
rows = []
for y in range(H):
    r = b"\x00"
    for x in range(W):
        c = (224, 172, 140)
        if (x % 32 == 0) or (y % 32 == 0): c = (205, 150, 120)
        for ex in (0.5 - 0.1, 0.5 + 0.1):  # gözler (z>0 tarafı u≈0.25..0.75 aralığı; ph=0 ön)
            pass
        r += bytes(c)
    rows.append(r)
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")
# binary buffer
def pad(b, p=b"\x00"): return b + p * ((4 - len(b) % 4) % 4)
bp = pad(b"".join(struct.pack("<3f", *p) for p in pos))
bn = pad(b"".join(struct.pack("<3f", *n) for n in nrm))
bu = pad(b"".join(struct.pack("<2f", *u) for u in uv))
bi = pad(b"".join(struct.pack("<I", i) for i in idx))
bimg = pad(png)
blob = bp + bn + bu + bi + bimg
offs = [0, len(bp), len(bp)+len(bn), len(bp)+len(bn)+len(bu), len(bp)+len(bn)+len(bu)+len(bi)]
xs, ys, zs = zip(*pos)
gltf = {
 "asset": {"version": "2.0", "generator": "sample"},
 "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "head"}],
 "meshes": [{"name": "head", "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
 "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 0.8}}],
 "textures": [{"source": 0, "sampler": 0}], "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
 "images": [{"bufferView": 4, "mimeType": "image/png"}],
 "buffers": [{"byteLength": len(blob)}],
 "bufferViews": [
  {"buffer": 0, "byteOffset": offs[0], "byteLength": len(pos)*12, "target": 34962},
  {"buffer": 0, "byteOffset": offs[1], "byteLength": len(nrm)*12, "target": 34962},
  {"buffer": 0, "byteOffset": offs[2], "byteLength": len(uv)*8, "target": 34962},
  {"buffer": 0, "byteOffset": offs[3], "byteLength": len(idx)*4, "target": 34963},
  {"buffer": 0, "byteOffset": offs[4], "byteLength": len(png)}],
 "accessors": [
  {"bufferView": 0, "componentType": 5126, "count": len(pos), "type": "VEC3", "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]},
  {"bufferView": 1, "componentType": 5126, "count": len(nrm), "type": "VEC3"},
  {"bufferView": 2, "componentType": 5126, "count": len(uv), "type": "VEC2"},
  {"bufferView": 3, "componentType": 5125, "count": len(idx), "type": "SCALAR"}],
}
js = pad(json.dumps(gltf, separators=(",", ":")).encode(), b" ")
total = 12 + 8 + len(js) + 8 + len(blob)
with open(os.path.join(OUT, "model.glb"), "wb") as f:
    f.write(struct.pack("<4sII", b"glTF", 2, total))
    f.write(struct.pack("<I4s", len(js), b"JSON") + js)
    f.write(struct.pack("<I4s", len(blob), b"BIN\x00") + blob)
# regions.json (spec v0.2 — mock; gerçek vertex/ağırlıkları backend üretir)
NOSE_TIP = [0.0, -0.005, RZ + 0.028]
SUBNASALE = [0.0, -0.03, 0.095]
def region(id, label, op, unit, rng, cx, cy, sx, sy, cam, sec=None, **extra):
    sel = []
    for i, p in enumerate(pos):
        if p[2] <= 0.03: continue
        w = math.exp(-(((p[0]-cx)/sx)**2 + ((p[1]-cy)/sy)**2))
        if w > 0.02: sel.append((i, w))
    t = {"id": id, "label": label, "operation": op, "unit": unit, "range": rng, "default": 0,
         "camera_preset": cam, **extra,
         "vertices": [i for i, _ in sel], "weights": [round(w, 4) for _, w in sel]}
    if sec: t["secondary_camera_preset"] = sec
    return t
tools = [
 region("dorsum_hump", "Burun sırtı kemeri", "translate", "mm", [-4, 2], 0.0, 0.02, 0.012, 0.018, "right_profile",
        direction=[0, 0, 1], anchor=[0.0, 0.02, 0.105]),
 region("tip_projection", "Burun ucu çıkıklığı", "translate", "mm", [-4, 4], 0.0, -0.005, 0.016, 0.016, "right_profile", "bottom",
        direction=[0, 0, 1], anchor=NOSE_TIP),
 region("tip_rotation", "Burun ucu kalkıklığı", "rotate", "deg", [-15, 15], 0.0, -0.008, 0.02, 0.02, "right_profile",
        rotation_axis=[-1, 0, 0], anchor=SUBNASALE),
 region("tip_width", "Burun ucu genişliği", "widen", "mm", [-3, 1], 0.0, -0.008, 0.016, 0.014, "front", "bottom",
        axis=[1, 0, 0], anchor=NOSE_TIP),
 region("alar_base_width", "Kanat tabanı genişliği", "widen", "mm", [-4, 2], 0.0, -0.022, 0.03, 0.012, "bottom", "front",
        axis=[1, 0, 0], anchor=SUBNASALE),
 region("dorsum_width", "Burun sırtı genişliği", "widen", "mm", [-2, 2], 0.0, 0.012, 0.016, 0.022, "front",
        axis=[1, 0, 0], anchor=[0.0, 0.012, 0.1]),
]
regions = {"schema_version": "0.2", "units": "m", "axes": {"up": "+Y", "forward": "+Z", "right": "-X"}, "tools": tools}
json.dump(regions, open(os.path.join(OUT, "regions.json"), "w"))
json.dump({"schema_version": "0.2", "processing_seconds": 0, "scale_to_mm": 1000, "note": "mock",
           "stage_seconds": {k: 0 for k in ["p1_validate","p2_preprocess","p3_fit","p4_nose","p5_texture","p6_export"]}},
          open(os.path.join(OUT, "meta.json"), "w"))
print("ok", len(pos), "verts", [len(t["vertices"]) for t in tools])
