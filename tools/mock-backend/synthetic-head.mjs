// Sentetik "kafa": küre + burun çıkıntısı. regions.json gerçek şemayla (v0.2, GLB köşe sırası) aynıdır.
// Eksenler: +X = öznenin solu, +Y yukarı, +Z ileri. Birim: metre. UV kenar dikişi arkada (çift köşeler).
const R = 0.1, STACKS = 48, SLICES = 64;
const ss = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export function buildHead() {
  const pos = [], uv = [], idx = [];
  const bump = (x, y, z) => 0.022 * Math.exp(-(((x / 0.018) ** 2) + (((y + 0.005) / 0.03) ** 2))) * (z > 0 ? 1 : 0);
  for (let i = 0; i <= STACKS; i++) {
    const phi = (i / STACKS) * Math.PI;
    for (let j = 0; j <= SLICES; j++) {
      const th = (j / SLICES) * 2 * Math.PI;
      let x = -Math.sin(phi) * Math.sin(th) * R, y = Math.cos(phi) * R, z = -Math.sin(phi) * Math.cos(th) * R;
      z += bump(x, y, z);
      pos.push(x, y, z); uv.push(j / SLICES, i / STACKS);
    }
  }
  const W = SLICES + 1;
  for (let i = 0; i < STACKS; i++) for (let j = 0; j < SLICES; j++) {
    const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const n = pos.length / 3;
  const P = (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
  // normaller
  const nor = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map(P);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const k of [idx[t], idx[t + 1], idx[t + 2]]) for (let q = 0; q < 3; q++) nor[3 * k + q] += f[q];
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(nor[3 * i], nor[3 * i + 1], nor[3 * i + 2]) || 1; for (let q = 0; q < 3; q++) nor[3 * i + q] /= l; }

  // --- araçlar (gerçek regions.py ile aynı id/etiket/operasyon/aralık)
  const zFace = R + 0.022;
  const A = {
    nasion: [0, 0.03, 0.096], rhinion: [0, 0.012, 0.108], supratip: [0, -0.002, 0.118], tip: [0, -0.008, 0.122],
    columella: [0, -0.016, 0.115], subnasale: [0, -0.02, 0.108],
  };
  const META = [
    ["dorsum_hump", "Burun sırtı kemeri", "translate", "mm", [-4, 2], "right_profile", null, true, "rhinion", { direction: [0, 0.6, 0.8] }],
    ["tip_projection", "Burun ucu çıkıklığı", "translate", "mm", [-4, 4], "right_profile", "bottom", true, "tip", { direction: [0, 0, 1] }],
    ["tip_rotation", "Burun ucu kalkıklığı", "rotate", "deg", [-15, 15], "right_profile", null, true, "tip", { rotation_axis: [-1, 0, 0], anchorKey: "subnasale" }],
    ["tip_width", "Burun ucu genişliği", "widen", "mm", [-3, 1], "front", "bottom", true, "tip", { axis: [1, 0, 0] }],
    ["alar_base_width", "Kanat tabanı genişliği", "widen", "mm", [-4, 2], "bottom", "front", true, "subnasale", { axis: [1, 0, 0] }],
    ["dorsum_width", "Burun sırtı genişliği", "widen", "mm", [-2, 2], "front", null, true, "rhinion", { axis: [1, 0, 0] }],
    ["radix_height", "Burun kökü", "translate", "mm", [-3, 3], "right_profile", null, false, "nasion", { direction: [0, 0, 1] }],
    ["nose_length", "Burun uzunluğu", "translate", "mm", [-5, 5], "right_profile", null, false, "tip", { direction: [0, -0.5, 0.87] }],
    ["columella_show", "Delikler arası köprü", "translate", "mm", [-3, 3], "right_profile", "bottom", false, "columella", { direction: [0, -1, 0] }],
    ["alar_flare", "Kanat açıklığı", "widen", "mm", [-2, 2], "bottom", "front", false, "subnasale", { axis: [1, 0, 0] }],
    ["tip_lateral_shift", "Eğrilik düzeltme", "displace", "percent", [0, 100], "front", null, false, "tip", {}],
    ["supratip_break", "Uç üstü çukurluğu", "translate", "mm", [-2, 2], "right_profile", "right_45", false, "supratip", { direction: [0, 0.6, -0.8] }],
  ];
  const tools = META.map(([id, label, operation, unit, range, cam, cam2, basic, ctl, geo]) => {
    const c = A[ctl], radius = operation === "widen" ? 0.016 : 0.02;
    const vertices = [], weights = [], offsets = [];
    for (let i = 0; i < n; i++) {
      const [x, y, z] = P(i);
      if (z < 0.05) continue;
      let w = 1 - ss(Math.hypot(x - c[0], y - c[1], z - c[2]) / radius);
      if (operation === "widen") w *= ss(Math.abs(x) / 0.004); // gerçek regions gibi merkezde 0
      if (w <= 1e-3) continue;
      vertices.push(i); weights.push(+w.toFixed(4));
      offsets.push([+(-x * 0.15).toFixed(7), 0, 0]); // displace: orta hatta doğru
    }
    const t = { id, label, operation, unit, range, default: 0, basic, camera_preset: cam };
    if (cam2) t.secondary_camera_preset = cam2;
    const { anchorKey, ...g } = geo;
    Object.assign(t, g, { anchor: A[anchorKey ?? ctl] });
    t.vertices = vertices; t.weights = weights;
    if (operation === "displace") { t.offsets = offsets; t.weights = weights.map(() => 1); }
    return t;
  });

  const regions = {
    schema_version: "0.2", units: "m", vertex_order: "glb", midline_x: 0,
    axes: { up: "+Y", forward: "+Z", right: "-X", left: "+X", note: "right/left = öznenin kendi sağı/solu" },
    anchors: {}, measurement_lines: [], tools, synthetic: true,
  };
  const meta = { scale_to_mm: 1000, synthetic: true, vertex_count: n };

  // --- GLB
  const posB = Buffer.from(new Float32Array(pos).buffer), norB = Buffer.from(nor.buffer), uvB = Buffer.from(new Float32Array(uv).buffer);
  const idxB = Buffer.from(new Uint16Array(idx).buffer);
  const parts = [posB, norB, uvB, idxB];
  const views = []; let off = 0;
  for (const p of parts) { views.push({ buffer: 0, byteOffset: off, byteLength: p.length }); off += p.length; }
  const bin = Buffer.concat(parts);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], pos[3 * i + q]); mx[q] = Math.max(mx[q], pos[3 * i + q]); }
  const gltf = {
    asset: { version: "2.0", generator: "mock-backend" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "head" }],
    meshes: [{ name: "head", primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.85, 0.65, 0.55, 1], metallicFactor: 0, roughnessFactor: 0.7 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: "VEC3", min: mn, max: mx },
      { bufferView: 1, componentType: 5126, count: n, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: n, type: "VEC2" },
      { bufferView: 3, componentType: 5123, count: idx.length, type: "SCALAR" },
    ],
    bufferViews: views.map((v, i) => ({ ...v, target: i === 3 ? 34963 : 34962 })),
    buffers: [{ byteLength: bin.length }],
  };
  let js = Buffer.from(JSON.stringify(gltf)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const binP = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const hdr = Buffer.alloc(12); hdr.write("glTF", 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(12 + 8 + js.length + 8 + binP.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.write(type, 4, "latin1"); return b; };
  const glb = Buffer.concat([hdr, ch(js.length, "JSON"), js, ch(binP.length, "BIN\0"), binP]);
  return { glb, regions, meta };
}
