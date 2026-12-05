"""Nose tool regions + measurement anchors for regions.json (spec v0.2 §5).

FLAME 2023 canonical head (5023 verts, metres). Axis convention, verified on the
68-pt landmark embedding (lmk 31 = subject's right nostril -> x < 0):
    +Y up, +Z forward (face direction), +X = subject's LEFT  (so subject's right = -X).

Public API
    build_regions(canonical_vertices, faces) -> dict   # FLAME vertex order
    remap_to_glb(regions, glb_vertex_to_flame_index) -> dict   # GLB order, seam copies inherit weights
    measurements(vertices, glb_to_flame=None) -> dict  # mm / deg
    apply_tool(vertices, tool, value) -> new vertices  # reference implementation of the frontend formulas
    diff_map(v0, v1) -> per-vertex displacement in mm (F16)

All weights are smoothstep falloffs, zero outside each tool's vertex list, and
mirror-symmetric (except tip_lateral_shift, which is a symmetrisation by design).
Each tool's control vertex has weight 1, so the slider value is the true mm/deg
change at that point.
"""
from __future__ import annotations

import os
import numpy as np

_ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "flame_nose_assets.npz")
_A = None


def _assets():
    global _A
    if _A is None:
        z = np.load(_ASSETS)
        _A = {k: z[k] for k in z.files}
    return _A


# ----------------------------------------------------------------------------- anchors
# Fixed topology -> fixed candidate vertex IDs; where the landmark depends on the
# person (most prominent / deepest point) we pick among candidates on the actual mesh.
_MID_GLABELLA = [3524, 3786, 3540, 3495, 3704]
_MID_NASION = [3704, 3572, 3555, 3542, 3553, 3560]
_MID_TIP = [3501, 3508, 3526, 3564, 3563, 3668, 3534]
_MID_LABRALE = [3801, 3537, 3541, 3543, 3546]
_MID_POGONION = [3487, 3401, 3404, 3400, 3399]
_ALARE_L = [1606, 1607, 1608, 1609, 1611]
FIXED = {
    "rhinion": 3561,          # lmk 28, ~45 % down the dorsum
    "supratip": 3508,
    "columella": 3527,        # columella midpoint
    "subnasale": 3556,        # lmk 33
    "alar_crease_L": 2058,    # alar-facial groove (nose mask boundary)
    "subalare_L": 1618,       # alar base insertion at the nostril sill
    "nostril_L": 775,
    "tip_defining_L": 1819,   # dome
    "dorsum_side_L": 3842,    # dorsal sidewall at rhinion level
}
_MIRROR_FIXED = {"alar_crease_L": 3093, "subalare_L": 2750, "nostril_L": None,
                 "tip_defining_L": None, "dorsum_side_L": None}

MEASUREMENT_LINES = [
    {"id": "nose_length", "label": "Burun uzunluğu", "from": "nasion", "to": "pronasale", "view": "right_profile"},
    {"id": "tip_projection", "label": "Uç çıkıklığı (Goode)", "from": "alar_crease_R", "to": "pronasale", "view": "right_profile"},
    {"id": "alar_base_width", "label": "Kanat tabanı genişliği", "from": "alar_crease_R", "to": "alar_crease_L", "view": "bottom"},
    {"id": "alar_width", "label": "Kanat genişliği", "from": "alare_R", "to": "alare_L", "view": "front"},
    {"id": "tip_width", "label": "Uç genişliği", "from": "tip_defining_R", "to": "tip_defining_L", "view": "front"},
    {"id": "dorsum_width", "label": "Sırt genişliği", "from": "dorsum_side_R", "to": "dorsum_side_L", "view": "front"},
    {"id": "nasofrontal_angle", "label": "Nazofrontal açı", "angle": ["glabella", "nasion", "rhinion"], "view": "right_profile"},
    {"id": "nasolabial_angle", "label": "Nazolabial açı", "angle": ["columella", "subnasale", "labrale_superius"], "view": "right_profile"},
]


def _mirror_id(i):
    return int(_assets()["mirror"][i])


def anchor_ids(V):
    """V: (5023,3) metres, FLAME order -> {name: vertex id}."""
    z, x = V[:, 2], V[:, 0]
    ids = {
        "glabella": max(_MID_GLABELLA, key=lambda i: z[i]),
        "nasion": min(_MID_NASION, key=lambda i: z[i]),
        "pronasale": max(_MID_TIP, key=lambda i: z[i]),
        "labrale_superius": max(_MID_LABRALE, key=lambda i: z[i]),
        "pogonion": max(_MID_POGONION, key=lambda i: z[i]),
        "alare_L": max(_ALARE_L, key=lambda i: x[i]),
    }
    ids["alare_R"] = _mirror_id(ids["alare_L"])
    for k, i in FIXED.items():
        ids[k] = i
        if k.endswith("_L"):
            ids[k[:-2] + "_R"] = _MIRROR_FIXED.get(k) or _mirror_id(i)
    return ids


# ----------------------------------------------------------------------------- helpers
def _ss(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _edges(faces):
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    e = np.sort(e, 1)
    return np.unique(e, axis=0)


def _graph_dist(Vmm, faces, sources):
    """Geodesic-ish (edge graph) distance in mm from a vertex set."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    e = _edges(faces)
    w = np.linalg.norm(Vmm[e[:, 0]] - Vmm[e[:, 1]], axis=1)
    n = len(Vmm)
    G = coo_matrix((np.r_[w, w], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr()
    return dijkstra(G, directed=False, indices=np.asarray(sources), min_only=True)


def _unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def _rot(axis, deg):
    a = _unit(axis)
    th = np.deg2rad(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(th) * K + (1 - np.cos(th)) * K @ K


# ----------------------------------------------------------------------------- tools
TOOL_META = [
    # id, label, operation, unit, range, camera, secondary, basic
    ("dorsum_hump", "Burun sırtı kemeri", "translate", "mm", [-4, 2], "right_profile", None, True),
    ("tip_projection", "Burun ucu çıkıklığı", "translate", "mm", [-4, 4], "right_profile", "bottom", True),
    ("tip_rotation", "Burun ucu kalkıklığı", "rotate", "deg", [-15, 15], "right_profile", None, True),
    ("tip_width", "Burun ucu genişliği", "widen", "mm", [-3, 1], "front", "bottom", True),
    ("alar_base_width", "Kanat tabanı genişliği", "widen", "mm", [-4, 2], "bottom", "front", True),
    ("dorsum_width", "Burun sırtı genişliği", "widen", "mm", [-2, 2], "front", None, True),
    ("radix_height", "Burun kökü", "translate", "mm", [-3, 3], "right_profile", None, False),
    ("nose_length", "Burun uzunluğu", "translate", "mm", [-5, 5], "right_profile", None, False),
    ("columella_show", "Delikler arası köprü", "translate", "mm", [-3, 3], "right_profile", "bottom", False),
    ("alar_flare", "Kanat açıklığı", "widen", "mm", [-2, 2], "bottom", "front", False),
    ("tip_lateral_shift", "Eğrilik düzeltme", "displace", "percent", [0, 100], "front", None, False),
    ("supratip_break", "Uç üstü çukurluğu", "translate", "mm", [-2, 2], "right_profile", "right_45", False),
]

# vertex whose displacement equals the slider value exactly (weight 1)
CONTROL = {
    "dorsum_hump": "rhinion", "tip_projection": "pronasale", "tip_rotation": "pronasale",
    "tip_width": "tip_defining_L", "alar_base_width": "alar_crease_L", "dorsum_width": "dorsum_side_L",
    "radix_height": "nasion", "nose_length": "pronasale", "columella_show": "columella",
    "alar_flare": "alare_L", "tip_lateral_shift": "pronasale", "supratip_break": "supratip",
}


def build_regions(canonical_vertices, faces, min_weight=1e-3):
    """canonical_vertices (5023,3) metres FLAME order, faces (F,3). Returns regions dict
    (schema 0.2) whose tool `vertices` are FLAME indices; pass through remap_to_glb()."""
    V = np.asarray(canonical_vertices, np.float64)
    F = np.asarray(faces, np.int64)
    A = _assets()
    W = V * 1000.0                                          # mm
    ids = anchor_ids(V)
    P = lambda k: W[ids[k]]

    mid = ["nasion", "rhinion", "supratip", "pronasale", "columella", "subnasale"]
    x0 = float(np.mean([P(k)[0] for k in mid]))             # midline (fit is not exactly at x=0)
    X = W[:, 0] - x0
    ax = np.abs(X)
    y, z = W[:, 1], W[:, 2]

    N, T, S = P("nasion"), P("pronasale"), P("subnasale")
    a = np.array([0.0, T[1] - N[1], T[2] - N[2]]); L = np.linalg.norm(a); a /= L   # dorsal axis (sagittal)
    nrm = np.array([0.0, a[2], -a[1]])                      # dorsal normal, forward/up
    t = (W - np.r_[x0, N[1], N[2]]) @ a / L                 # 0 at nasion, 1 at tip

    valid = np.ones(len(V), bool)
    valid[A["left_eyeball"]] = False
    valid[A["right_eyeball"]] = False
    d_nose = _graph_dist(W, F, A["nose"])
    feather = lambda r: 1.0 - _ss(d_nose / r)               # 1 inside nose mask, fades over r mm
    dist = lambda p, sx=1.0, sy=1.0, sz=1.0: np.sqrt(((W[:, 0] - p[0]) * sx) ** 2 + ((y - p[1]) * sy) ** 2 + ((z - p[2]) * sz) ** 2)
    below_sn = lambda m: _ss((y - S[1] + m) / m)            # 0 at m mm below subnasale

    w, extra = {}, {}
    # --- basic
    w["dorsum_hump"] = _ss((t - 0.05) / 0.3) * (1 - _ss((t - 0.55) / 0.3)) * (1 - _ss((ax - 3) / 9)) * feather(6)
    w["tip_projection"] = (1 - _ss((dist(T) - 4) / 12)) * feather(5)
    w["tip_rotation"] = _ss((t - 0.25) / 0.65) * (1 - _ss((ax - 8) / 8)) * below_sn(3) * feather(5)
    w["tip_width"] = (1 - _ss((dist(T) - 6) / 9)) * _ss(ax / 3.5) * feather(5)
    w["alar_base_width"] = _ss((ax - 6) / 6) * (1 - _ss((y - T[1] - 4) / 10)) * below_sn(6) * feather(10)
    w["dorsum_width"] = _ss((t - 0.1) / 0.25) * (1 - _ss((t - 0.6) / 0.25)) * _ss((ax - 1) / 4) * (1 - _ss((ax - 9) / 7)) * feather(6)
    # --- extra
    w["radix_height"] = 1 - _ss((dist(N, sx=1.3) - 3) / 11)
    w["nose_length"] = _ss((t - 0.1) / 0.8) * (1 - _ss((ax - 8) / 8)) * below_sn(4) * _ss((dist(S) - 2) / 12) * feather(5)
    w["columella_show"] = (1 - _ss((dist(P("columella"), sx=1.6) - 2) / 6)) * below_sn(2)
    zac = 0.5 * (P("alar_crease_L")[2] + P("alar_crease_R")[2])
    d_al = np.minimum(dist(P("alare_L")), dist(P("alare_R")))
    w["alar_flare"] = (1 - _ss((d_al - 3) / 7)) * _ss((z - zac) / 5) * _ss((ax - 7) / 5) * feather(5)
    w["tip_lateral_shift"] = feather(6)
    w["supratip_break"] = (1 - _ss((dist(P("supratip"), sx=1.2) - 2) / 7)) * feather(5)

    mir = A["mirror"]
    for k in w:
        w[k] = np.where(valid, w[k], 0.0)
        if k != "tip_lateral_shift":
            w[k] = 0.5 * (w[k] + w[k][mir])                 # exact bilateral symmetry
        c = ids[CONTROL[k]]
        if w[k][c] > 0:
            w[k] = np.clip(w[k] / w[k][c], 0, 1)             # control vertex -> exactly 1

    # deviation correction: offsets toward the mirror-symmetrised nose (at 100 %)
    # lateral-only, then Laplacian-smoothed so imperfect mirror pairs (nostril interior) cannot fold faces
    off = np.zeros_like(W)
    off[:, 0] = 0.5 * ((2 * x0 - W[mir, 0]) - W[:, 0]) * w["tip_lateral_shift"]
    e = _edges(F)
    deg = np.bincount(e.ravel(), minlength=len(W)).astype(float)
    for _ in range(15):
        acc = np.zeros(len(W))
        np.add.at(acc, e[:, 0], off[e[:, 1], 0]); np.add.at(acc, e[:, 1], off[e[:, 0], 0])
        off[:, 0] = 0.5 * off[:, 0] + 0.5 * acc / np.maximum(deg, 1)
    off[:, 0] *= w["tip_lateral_shift"] > 0
    extra["tip_lateral_shift"] = {"offsets_mm": off,
                                  "max_deviation_mm": float(np.linalg.norm(off[A["nose"]], axis=1).max())}

    m2 = lambda p: (np.asarray(p) / 1000.0).round(6).tolist()
    mid_pt = lambda p: m2([x0, p[1], p[2]])
    geo = {
        "dorsum_hump": dict(direction=nrm, anchor=mid_pt(P("rhinion"))),
        "tip_projection": dict(direction=[0, 0, 1], anchor=mid_pt(T)),
        "tip_rotation": dict(rotation_axis=[-1, 0, 0], anchor=mid_pt(S)),   # +deg = tip up, nasolabial angle opens
        "tip_width": dict(axis=[1, 0, 0], anchor=mid_pt(T)),
        "alar_base_width": dict(axis=[1, 0, 0], anchor=mid_pt(S)),
        "dorsum_width": dict(axis=[1, 0, 0], anchor=mid_pt(P("rhinion"))),
        "radix_height": dict(direction=[0, 0, 1], anchor=mid_pt(N)),
        "nose_length": dict(direction=a, anchor=mid_pt(T)),
        "columella_show": dict(direction=[0, -1, 0], anchor=mid_pt(P("columella"))),
        "alar_flare": dict(axis=[1, 0, 0], anchor=mid_pt(S)),
        "tip_lateral_shift": dict(anchor=mid_pt(T)),
        "supratip_break": dict(direction=-nrm, anchor=mid_pt(P("supratip"))),  # +mm = deeper break
    }

    tools = []
    for tid, label, op, unit, rng, cam, cam2, basic in TOOL_META:
        idx = np.nonzero(w[tid] > min_weight)[0]
        tool = {"id": tid, "label": label, "operation": op, "unit": unit, "range": rng, "default": 0,
                "basic": basic, "camera_preset": cam}
        if cam2:
            tool["secondary_camera_preset"] = cam2
        for k, v in geo[tid].items():
            tool[k] = [round(float(q), 6) for q in v] if k != "anchor" else v
        tool["control_anchor"] = CONTROL[tid]
        tool["vertices"] = idx.tolist()
        tool["weights"] = w[tid][idx].round(4).tolist()
        if tid == "tip_lateral_shift":
            tool["offsets"] = (extra[tid]["offsets_mm"][idx] / 1000.0).round(7).tolist()
            tool["max_deviation_mm"] = round(extra[tid]["max_deviation_mm"], 3)
        tools.append(tool)

    return {
        "schema_version": "0.3",
        "units": "m",
        "axes": {"up": "+Y", "forward": "+Z", "right": "-X", "left": "+X",
                 "note": "right/left = the subject's own right/left"},
        "vertex_order": "flame",
        "midline_x": round(x0 / 1000.0, 6),
        "anchors": {k: {"vertex": int(i), "position": m2(W[i])} for k, i in ids.items()},
        "measurement_lines": MEASUREMENT_LINES,
        "tools": tools,
    }


def remap_to_glb(regions, glb_vertex_to_flame_index):
    """glb_vertex_to_flame_index: (n_glb,) FLAME index of every exported GLB vertex
    (seam duplicates repeat a FLAME index). Returns a copy in GLB vertex order."""
    g2f = np.asarray(glb_vertex_to_flame_index, np.int64)
    order = np.argsort(g2f, kind="stable")
    sf = g2f[order]
    out = {k: v for k, v in regions.items() if k not in ("tools", "anchors")}
    out["vertex_order"] = "glb"
    first = {}
    for g in order[::-1]:
        first[int(g2f[g])] = int(g)
    out["anchors"] = {k: {**a, "vertex": first.get(a["vertex"], -1)} for k, a in regions["anchors"].items()}
    out["tools"] = []
    for tool in regions["tools"]:
        fv = np.asarray(tool["vertices"], np.int64)
        lo, hi = np.searchsorted(sf, fv, "left"), np.searchsorted(sf, fv, "right")
        rep = hi - lo
        src = np.repeat(np.arange(len(fv)), rep)
        glb = order[np.concatenate([np.arange(l, h) for l, h in zip(lo, hi)])] if len(fv) else np.zeros(0, int)
        t2 = dict(tool)
        t2["vertices"] = glb.astype(int).tolist()
        t2["weights"] = [tool["weights"][i] for i in src]
        if "offsets" in tool:
            t2["offsets"] = [tool["offsets"][i] for i in src]
        out["tools"].append(t2)
    return out


# ----------------------------------------------------------------------------- deformation (= frontend)
def apply_tool(vertices, tool, value, scale_to_mm=1000.0):
    """Reference implementation of spec §5 formulas. vertices in the same order as tool['vertices']."""
    V = np.array(vertices, np.float64, copy=True)
    idx = np.asarray(tool["vertices"], np.int64)
    w = np.asarray(tool["weights"], np.float64)[:, None]
    p = V[idx]
    op = tool["operation"]
    if op == "translate":
        p = p + np.asarray(tool["direction"]) * (value / scale_to_mm) * w
    elif op == "widen":
        axv, anc = np.asarray(tool["axis"]), np.asarray(tool["anchor"])
        s = np.sign((p - anc) @ axv)[:, None]
        p = p + s * axv * (value / 2.0 / scale_to_mm) * w
    elif op == "rotate":
        anc, axv = np.asarray(tool["anchor"]), np.asarray(tool["rotation_axis"])
        p = np.stack([anc + _rot(axv, value * wi) @ (pi - anc) for pi, wi in zip(p, w[:, 0])]) if len(p) else p
    elif op == "displace":
        p = p + np.asarray(tool["offsets"]) * (value / 100.0)
    else:
        raise ValueError(op)
    V[idx] = p
    return V


def diff_map(v0, v1):
    """Per-vertex displacement magnitude in mm (difference map, F16)."""
    return np.linalg.norm((np.asarray(v1) - np.asarray(v0)) * 1000.0, axis=1)


# ----------------------------------------------------------------------------- measurements
def _ang(a, b, c, plane=(1, 2)):
    u, v = (a - b)[list(plane)], (c - b)[list(plane)]
    return float(np.degrees(np.arccos(np.clip(u @ v / (np.linalg.norm(u) * np.linalg.norm(v)), -1, 1))))


def measurements(vertices, glb_to_flame=None, ids=None):
    """vertices metres. FLAME order, or GLB order with glb_to_flame given. Returns mm / deg.
    Pass ids (e.g. from the 'before' model) to measure the same points after editing."""
    V = np.asarray(vertices, np.float64)
    if glb_to_flame is not None:
        g2f = np.asarray(glb_to_flame)
        Vf = np.zeros((5023, 3)); Vf[g2f[::-1]] = V[::-1]
        V = Vf
    W = V * 1000.0
    ids = ids or anchor_ids(V)
    P = lambda k: W[ids[k]]
    d = lambda a, b: float(np.linalg.norm(P(a) - P(b)))
    ac = 0.5 * (P("alar_crease_L") + P("alar_crease_R"))
    nose_len = d("nasion", "pronasale")
    tip_proj = float(np.linalg.norm((P("pronasale") - ac)[1:]))  # Goode: alar crease -> tip, sagittal
    return {
        "nose_length_mm": round(nose_len, 2),
        "tip_projection_mm": round(tip_proj, 2),
        "goode_ratio": round(tip_proj / nose_len, 3),
        "tip_projection_z_mm": round(float(P("pronasale")[2] - ac[2]), 2),
        "alar_base_width_mm": round(d("alar_crease_L", "alar_crease_R"), 2),
        "alar_width_mm": round(d("alare_L", "alare_R"), 2),
        "tip_width_mm": round(d("tip_defining_L", "tip_defining_R"), 2),
        "dorsum_width_mm": round(d("dorsum_side_L", "dorsum_side_R"), 2),
        "nasofrontal_angle_deg": round(_ang(P("glabella"), P("nasion"), P("rhinion")), 1),
        "nasolabial_angle_deg": round(_ang(P("columella"), P("subnasale"), P("labrale_superius")), 1),
        "radix_z_mm": round(float(P("nasion")[2]), 2),
        "dorsal_hump_mm": round(float(_hump(W, ids)), 2),
    }


def _hump(W, ids):
    """Height of rhinion above the nasion–pronasale line (sagittal), mm."""
    N, T, R = W[ids["nasion"]], W[ids["pronasale"]], W[ids["rhinion"]]
    a = _unit([0, T[1] - N[1], T[2] - N[2]])
    n = np.array([0.0, a[2], -a[1]])
    return (R - N) @ n
