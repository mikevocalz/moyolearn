"""Measure Natalie-on-GNM defects in Blender: weights, pose battery, face, mesh, GLB.

Runs headless against the build output of blender_build_natalie_gnm.py:

  blender -b OUT/natalie_gnm_body_v4.blend --python natalie_defect_sweep.py -- \
    --rest-dump nat_two_rest.npz --glb OUT/natalie_gnm_body_v4.glb \
    --out-json OUT/sweep.json [--render-dir DIR --render-tag before] \
    [--pack gnm_body_v4_template.npz --fixtures gnm_body_v4_fixtures.npz \
     --twist-out OUT/twist_fixture.json]

Every number in docs/verification/natalie-gnm-body-v4/defects_report.json comes
from this script, run once on the build without fixes and once with them.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie defect sweep skin weights pose battery intersection
"""

from __future__ import annotations

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree


def parse_args() -> dict:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = {}
    for i in range(0, len(argv), 2):
        out[argv[i].lstrip("-").replace("-", "_")] = argv[i + 1]
    return out


ARGS = parse_args()
RIG = bpy.data.objects["NatalieRig"]
NAT = bpy.data.objects["Natalie"]
REST = np.load(ARGS["rest_dump"])
TRI = REST["triangles"].astype(np.int64)
# blender_natalie_fixes.smooth_jaw() appends its new vertices after Nat's
# original ones; every per-vertex measure here reads the originals.
N = len(REST["vertices"])
NV = len(NAT.data.vertices)


def _get(collection, attr: str = "co") -> np.ndarray:
    out = np.empty(NV * 3, np.float32)
    collection.foreach_get(attr, out)
    return out.reshape(-1, 3)[:N]

# ---------------------------------------------------------------- labels

albedo = REST["albedo"]
vmax, vmin = albedo.max(1), albedo.min(1)
sat = (vmax - vmin) / np.maximum(vmax, 1e-6)
r, g, b = albedo.T
hue = np.where(vmax == r, ((g - b) / np.maximum(vmax - vmin, 1e-6)) / 6.0, 0.0)
hue = np.where(vmax == g, ((b - r) / np.maximum(vmax - vmin, 1e-6) + 2.0) / 6.0, hue)
hue = np.where(vmax == b, ((r - g) / np.maximum(vmax - vmin, 1e-6) + 4.0) / 6.0, hue) % 1.0
LABEL = np.full(N, "other", dtype=object)
LABEL[(hue > 0.08) & (hue < 0.16) & (sat > 0.8)] = "sweater"
LABEL[(hue > 0.5) & (hue < 0.72)] = "jeans"
LABEL[(hue > 0.0) & (hue < 0.09) & (sat > 0.3) & (sat < 0.75) & (vmax > 0.15)] = "skin"
LABEL[(vmax < 0.13)] = "dark"


def islands() -> np.ndarray:
    lab = np.arange(N)
    e = np.concatenate([TRI[:, [0, 1]], TRI[:, [1, 2]], TRI[:, [2, 0]]])
    for _ in range(1000):
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]])
        new = lab.copy()
        np.minimum.at(new, e[:, 0], m)
        np.minimum.at(new, e[:, 1], m)
        new = new[new]
        if (new == lab).all():
            break
        lab = new
    return np.unique(lab, return_inverse=True)[1]


ISLAND = islands()


def rest_coords() -> np.ndarray:
    co = _get(NAT.data.vertices)
    return co.reshape(-1, 3).astype(np.float64)


REST_CO = rest_coords()
# Labels use GNM's bind-frame heights; blender_natalie_fixes.ground() lifts
# the whole bind by this much.
GROUND = float(RIG.get("gnm_ground_offset_m", 0.0))
LABEL_CO = REST_CO - np.array([0.0, GROUND, 0.0])


def hair_islands(co: np.ndarray) -> np.ndarray:
    """Dark UV islands off the front of the face: braids, cornrows, hairline."""
    hair = np.zeros(N, bool)
    for i in np.unique(ISLAND):
        m = ISLAND == i
        c = co[m].mean(0)
        if np.median(vmax[m]) < 0.15 and c[1] > 1.0 and (c[2] < 0.075 or c[1] > 1.54):
            hair |= m
    return hair


HAIR = hair_islands(LABEL_CO)


def _load_fixes():
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        "blender_natalie_fixes", os.path.join(os.path.dirname(os.path.abspath(__file__)), "blender_natalie_fixes.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Head hair, per vertex, with the same rule the fix uses.
HEAD_HAIR = _load_fixes().hair_mask(LABEL_CO, albedo)


def coincident_groups(co: np.ndarray) -> list[np.ndarray]:
    key = np.round(co / 1e-6).astype(np.int64)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    order = np.argsort(inv)
    splits = np.split(order, np.cumsum(np.bincount(inv))[:-1])
    return [s for s in splits if len(s) > 1]


SEAMS = coincident_groups(REST_CO)
SEAM_A = np.concatenate([np.full(len(s) - 1, s[0]) for s in SEAMS]) if SEAMS else np.zeros(0, int)
SEAM_B = np.concatenate([s[1:] for s in SEAMS]) if SEAMS else np.zeros(0, int)

# ---------------------------------------------------------------- weights


def weight_matrix() -> tuple[np.ndarray, list[str]]:
    names = [vg.name for vg in NAT.vertex_groups]
    w = np.zeros((N, len(names)), np.float64)
    for v in NAT.data.vertices[:N]:
        for ge in v.groups:
            w[v.index, ge.group] = ge.weight
    return w, names


W, WNAMES = weight_matrix()


def weights_report() -> dict:
    sums = W.sum(1)
    nz = (W > 1e-6).sum(1)
    srt = -np.sort(-W, axis=1)
    dropped = srt[:, 4:].sum(1)
    deform = {b.name for b in RIG.data.bones if b.use_deform}
    non_deform = [n for n in WNAMES if n not in deform]
    side = np.array([1 if n.startswith("left_") else -1 if n.startswith("right_") else 0 for n in WNAMES])
    left_w = W[:, side == 1].sum(1)
    right_w = W[:, side == -1].sum(1)
    x = LABEL_CO[:, 0]
    cross_left = (x > 0.04) & (right_w > 0.01)
    cross_right = (x < -0.04) & (left_w > 0.01)
    legs = np.array([n.split("_")[1] in ("leg", "knee", "foot", "toe") if "_" in n else False for n in WNAMES])
    thigh_bleed = ((W[:, legs & (side == 1)].sum(1) > 0.2) & (W[:, legs & (side == -1)].sum(1) > 0.01))
    arm_cols = np.array([any(k in n for k in ("_arm", "_elbow", "_hand")) for n in WNAMES])
    torso = (np.abs(x) < 0.13) & (LABEL_CO[:, 1] < 1.22) & (LABEL_CO[:, 1] > 0.85)
    arm_on_torso = torso & (W[:, arm_cols].sum(1) > 0.05)
    spine_cols = np.array([n in ("hips", "spine_1", "spine_2", "spine_3") for n in WNAMES])
    sleeve = (np.abs(x) > 0.26) & ~HAIR
    chest_on_sleeve = sleeve & (W[:, spine_cols].sum(1) > 0.05)
    return {
        "vertices": N,
        "weightSum": {"min": float(sums.min()), "max": float(sums.max())},
        "zeroWeightVertices": int((sums < 1e-6).sum()),
        "nonDeformingGroups": non_deform,
        "influencesPerVertex": {"max": int(nz.max()), "over4": int((nz > 4).sum())},
        "massBeyond4": {"max": float(dropped.max()), "p99": float(np.percentile(dropped, 99)),
                        "verticesOver0.01": int((dropped > 0.01).sum())},
        "leftRightBleed": {"vertices": int(cross_left.sum() + cross_right.sum()),
                           "maxWeight": float(max(right_w[cross_left].max(initial=0), left_w[cross_right].max(initial=0)))},
        "thighToThighVertices": int(thigh_bleed.sum()),
        "armOnTorsoVertices": int(arm_on_torso.sum()),
        "armOnTorsoMaxWeight": float(W[arm_on_torso][:, arm_cols].sum(1).max(initial=0)),
        "spineOnSleeveVertices": int(chest_on_sleeve.sum()),
        "spineOnSleeveMaxWeight": float(W[chest_on_sleeve][:, spine_cols].sum(1).max(initial=0)),
    }

# ---------------------------------------------------------------- posing


def reset_pose() -> None:
    for pb in RIG.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    settle()


def settle() -> None:
    bpy.context.view_layer.update()
    RIG.update_tag(refresh={"OBJECT", "DATA"})
    bpy.context.view_layer.update()


def _apply(pb, rot: Matrix) -> None:
    head = pb.head.copy()
    m = Matrix.Translation(head) @ rot.to_4x4() @ Matrix.Translation(-head) @ pb.matrix
    pb.matrix = m
    settle()


CHILD = {"arm": "elbow", "elbow": "hand", "hand": "hand_middle_1", "leg": "knee", "knee": "foot",
         "foot": "toe_base", "neck": "head", "spine_1": "spine_2", "spine_2": "spine_3", "spine_3": "neck"}


def limb(name: str) -> Vector:
    """Direction from a joint to its child joint. GNM bone axes (each bone's
    Y here) do not point along the limb, so poses aim joint-to-joint."""
    pb = RIG.pose.bones[name]
    side, _, part = name.partition("_")
    if side in ("left", "right") and part in CHILD:
        child = side + "_" + CHILD[part]
    elif name in CHILD:
        child = CHILD[name]
    else:
        stem, k = name.rsplit("_", 1)
        child = f"{stem}_{int(k) + 1}"
    return (RIG.pose.bones[child].head - pb.head).normalized()


def aim(name: str, direction) -> None:
    pb = RIG.pose.bones[name]
    cur = limb(name)
    _apply(pb, cur.rotation_difference(Vector(direction).normalized()).to_matrix())


def turn(name: str, axis, degrees: float) -> None:
    pb = RIG.pose.bones[name]
    if axis == "self":
        # GNM twists about each bone's own axis (Blender bone Y here).
        axis = (pb.tail - pb.head).normalized()
    _apply(pb, Matrix.Rotation(math.radians(degrees), 3, Vector(axis).normalized()))


def both(fn, name: str, *a) -> None:
    fn("left_" + name, *a)
    mir = []
    for v in a:
        if isinstance(v, (tuple, list)):
            mir.append((-v[0], v[1], v[2]))
        else:
            mir.append(v)
    fn("right_" + name, *mir)


def wrist_axis(side: str):
    return tuple(limb(side + "_hand").cross(Vector((0, 0, 1))).normalized())


POSES = {
    "arms_up": lambda: both(aim, "arm", (0.25, 1.0, 0.0)),
    "arms_forward": lambda: both(aim, "arm", (0.12, 0.0, 1.0)),
    "arms_crossed": lambda: (aim("left_arm", (-0.3, -0.25, 1.0)), aim("left_elbow", (-1.0, 0.1, 0.15)),
                             aim("right_arm", (0.3, -0.3, 1.0)), aim("right_elbow", (1.0, -0.05, 0.2))),
    "deep_squat": lambda: (turn("spine_1", (1, 0, 0), 25), both(aim, "leg", (0.15, -0.2, 1.0)),
                           both(aim, "knee", (0.05, -0.55, -0.85))),
    "sit": lambda: (both(aim, "leg", (0.08, 0.0, 1.0)), both(aim, "knee", (0.0, -1.0, 0.05))),
    "twist_pos60": lambda: [turn(s, (0, 1, 0), 20) for s in ("spine_1", "spine_2", "spine_3")],
    "twist_neg60": lambda: [turn(s, (0, 1, 0), -20) for s in ("spine_1", "spine_2", "spine_3")],
    "look_up": lambda: (turn("neck", (1, 0, 0), -20), turn("head", (1, 0, 0), -20)),
    "look_down": lambda: (turn("neck", (1, 0, 0), 22), turn("head", (1, 0, 0), 22)),
    "look_left": lambda: (turn("neck", (0, 1, 0), 30), turn("head", (0, 1, 0), 30)),
    "look_right": lambda: (turn("neck", (0, 1, 0), -30), turn("head", (0, 1, 0), -30)),
    "wrist_flex": lambda: (turn("left_hand", wrist_axis("left"), 65), turn("right_hand", wrist_axis("right"), -65)),
    "wrist_extend": lambda: (turn("left_hand", wrist_axis("left"), -55), turn("right_hand", wrist_axis("right"), 55)),
    "forearm_twist90": lambda: (turn("left_hand", "self", 90), turn("right_hand", "self", -90)),
    "upperarm_twist90": lambda: (turn("left_arm", "self", 90), turn("right_arm", "self", -90)),
    "thigh_twist60": lambda: (turn("left_leg", "self", 60), turn("right_leg", "self", -60)),
}

FIST_JOINTS = [f"{s}_hand_{f}_{k}" for s in ("left", "right") for f in ("index", "middle", "ring", "pinky") for k in (1, 2, 3)]


def fist() -> None:
    for name in FIST_JOINTS:
        pb = RIG.pose.bones[name]
        side = name.split("_")[0]
        d = limb(name)
        across = (RIG.pose.bones[side + "_hand_index_1"].head - RIG.pose.bones[side + "_hand_pinky_1"].head).normalized()
        axis = d.cross(across).normalized()
        palm = d.cross(axis)
        # Curl toward the palm: the palm faces away from the hand's side of the body.
        sign = 1.0
        test = Matrix.Rotation(math.radians(80), 3, axis) @ d
        if (test - d).dot(palm) < 0:
            sign = -1.0
        _apply(pb, Matrix.Rotation(math.radians(80 * sign), 3, axis))


POSES["finger_fist"] = fist

# Joint regions: centre joint, radius, and the two bone segments either side.
JOINT_REGIONS = {
    "left_shoulder": ("left_arm", 0.10, ("left_shoulder", "left_arm"), ("left_arm", "left_elbow")),
    "right_shoulder": ("right_arm", 0.10, ("right_shoulder", "right_arm"), ("right_arm", "right_elbow")),
    "left_elbow": ("left_elbow", 0.07, ("left_arm", "left_elbow"), ("left_elbow", "left_hand")),
    "right_elbow": ("right_elbow", 0.07, ("right_arm", "right_elbow"), ("right_elbow", "right_hand")),
    "left_wrist": ("left_hand", 0.045, ("left_elbow", "left_hand"), ("left_hand", "left_hand_middle_1")),
    "right_wrist": ("right_hand", 0.045, ("right_elbow", "right_hand"), ("right_hand", "right_hand_middle_1")),
    "left_hip": ("left_leg", 0.12, ("hips", "spine_1"), ("left_leg", "left_knee")),
    "right_hip": ("right_leg", 0.12, ("hips", "spine_1"), ("right_leg", "right_knee")),
    "left_knee": ("left_knee", 0.08, ("left_leg", "left_knee"), ("left_knee", "left_foot")),
    "right_knee": ("right_knee", 0.08, ("right_leg", "right_knee"), ("right_knee", "right_foot")),
    "spine": ("spine_2", 0.14, ("hips", "spine_2"), ("spine_2", "neck")),
    "neck": ("neck", 0.08, ("spine_3", "neck"), ("neck", "head")),
}


def _seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


def _heads(posed: bool, names) -> list[np.ndarray]:
    if posed:
        return [np.array(RIG.pose.bones[n].head) for n in names]
    return [np.array(RIG.data.bones[n].head_local) for n in names]


REGION_VERTS = {}
for label, (centre, radius, s1, s2) in JOINT_REGIONS.items():
    head = np.array(RIG.data.bones[centre].head_local)
    # Only skin the joint's own bones move: chest skin near a crossed arm
    # is not shoulder volume.
    stems = set(s1 + s2)
    cols = [i for i, n in enumerate(WNAMES)
            if any(n == st or n.startswith(st + "_twist") or n == st + "_untwisted" for st in stems)]
    REGION_VERTS[label] = ((np.linalg.norm(REST_CO - head, axis=1) < radius) & ~HAIR
                           & (W[:, cols].sum(1) > 0.5))


def thickness(co: np.ndarray, posed: bool, label: str) -> np.ndarray:
    _, _, s1, s2 = JOINT_REGIONS[label]
    m = REGION_VERTS[label]
    a1, b1 = _heads(posed, s1)
    a2, b2 = _heads(posed, s2)
    return np.minimum(_seg_dist(co[m], a1, b1), _seg_dist(co[m], a2, b2))


REST_THICK = {label: thickness(REST_CO, False, label) for label in JOINT_REGIONS}


def thickness_ratios(co: np.ndarray) -> dict:
    """Per-vertex distance to the joint's two bone segments, posed over rest.
    p2 is the inner-crease collapse; p98 the outer bulge."""
    out = {}
    for label in JOINT_REGIONS:
        ratio = thickness(co, True, label) / np.maximum(REST_THICK[label], 1e-4)
        out[label] = [round(float(np.percentile(ratio, 2)), 3), round(float(np.percentile(ratio, 98)), 3)]
    return out


def evaluated() -> np.ndarray:
    dg = bpy.context.evaluated_depsgraph_get()
    ev = NAT.evaluated_get(dg)
    mesh = ev.to_mesh()
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3)[:N].astype(np.float64)


def tri_normals(co: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    a, b, c = co[TRI[:, 0]], co[TRI[:, 1]], co[TRI[:, 2]]
    n = np.cross(b - a, c - a)
    area = np.linalg.norm(n, axis=1) * 0.5
    return n / np.maximum(area[:, None] * 2, 1e-12), area


REST_N, REST_AREA = tri_normals(REST_CO)
TRI_LABEL = np.array([max(("skin", "sweater", "jeans", "dark", "other"),
                          key=lambda l: int((LABEL[t] == l).sum())) for t in TRI], dtype=object)
TRI_HAIR = HAIR[TRI].sum(1) >= 2


def intersections(co: np.ndarray) -> set:
    tree = BVHTree.FromPolygons(co.tolist(), TRI.tolist(), all_triangles=True, epsilon=0.0)
    pairs = set()
    for i, j in tree.overlap(tree):
        if i == j:
            continue
        if set(TRI[i]) & set(TRI[j]):
            continue
        a, b = (i, j) if i < j else (j, i)
        # Coincident seam vertices touch without crossing; ignore pairs that
        # share a position.
        if np.min(np.linalg.norm(co[TRI[a]][:, None] - co[TRI[b]][None], axis=2)) < 1e-6:
            continue
        pairs.add((a, b))
    return pairs


REST_PAIRS = None


def pair_kinds(pairs) -> dict:
    kinds = {}
    for a, b in pairs:
        la = "hair" if TRI_HAIR[a] else TRI_LABEL[a]
        lb = "hair" if TRI_HAIR[b] else TRI_LABEL[b]
        k = "/".join(sorted((la, lb)))
        kinds[k] = kinds.get(k, 0) + 1
    return dict(sorted(kinds.items(), key=lambda kv: -kv[1]))


def deform_rot_per_vertex() -> np.ndarray:
    dom = np.argmax(W, axis=1)
    mats = []
    for name in WNAMES:
        pb = RIG.pose.bones[name]
        m = pb.matrix @ RIG.data.bones[name].matrix_local.inverted()
        mats.append(np.array(m.to_3x3()))
    return np.array(mats)[dom]


def forearm_radius_ratio(co: np.ndarray, side: str) -> float:
    cols = [i for i, n in enumerate(WNAMES) if n.startswith(side + "_elbow")]
    m = (W[:, cols].sum(1) > 0.5) & ~HAIR
    e0 = np.array(RIG.data.bones[side + "_elbow"].head_local)
    h0 = np.array(RIG.data.bones[side + "_hand"].head_local)
    e1 = np.array(RIG.pose.bones[side + "_elbow"].head)
    h1 = np.array(RIG.pose.bones[side + "_hand"].head)

    def radius(p, a, b):
        d = (b - a) / np.linalg.norm(b - a)
        v = p - a
        return np.linalg.norm(v - np.outer(v @ d, d), axis=1)

    r0 = radius(REST_CO[m], e0, h0)
    r1 = radius(co[m], e1, h1)
    ratio = r1 / np.maximum(r0, 1e-6)
    return float(np.percentile(ratio, 2))


def pose_battery(render_dir: str | None, tag: str) -> dict:
    global REST_PAIRS
    reset_pose()
    rest = evaluated()
    REST_PAIRS = intersections(rest)
    feet = [WNAMES.index(n) for n in ("left_foot", "right_foot", "left_toe_base", "right_toe_base")]
    foot_ids = (W[:, feet] > 0.2).any(1)
    out = {"rest": {"soleHeightCm": round(float(rest[foot_ids, 1].min()) * 100, 2),
                    "intersectingPairs": len(REST_PAIRS), "kinds": pair_kinds(REST_PAIRS),
                    "seamGapMm": float(np.linalg.norm(rest[SEAM_A] - rest[SEAM_B], axis=1).max(initial=0) * 1000)}}
    for name, fn in POSES.items():
        reset_pose()
        fn()
        co = evaluated()
        pairs = intersections(co)
        new = pairs - REST_PAIRS
        n_posed, area = tri_normals(co)
        rot = deform_rot_per_vertex()
        rot_tri = rot[TRI[:, 0]]
        expected = np.einsum("tij,tj->ti", rot_tri, REST_N)
        flipped = (np.einsum("ij,ij->i", n_posed, expected) < 0) & (REST_AREA > 1e-9)
        ratio = area / np.maximum(REST_AREA, 1e-12)
        out[name] = {
            "newIntersectingPairs": len(new),
            "newKinds": pair_kinds(new),
            "flippedTriangles": int(flipped.sum()),
            "collapsedTriangles": int(((ratio < 0.2) & (REST_AREA > 1e-8)).sum()),
            "stretchedTriangles": int((ratio > 4.0).sum()),
            "thicknessRatioP2P98": thickness_ratios(co),
            "seamGapMm": float(np.linalg.norm(co[SEAM_A] - co[SEAM_B], axis=1).max(initial=0) * 1000),
        }
        if name in ("forearm_twist90", "upperarm_twist90", "arms_crossed", "finger_fist"):
            out[name]["forearmRadiusP2"] = {s: round(forearm_radius_ratio(co, s), 4) for s in ("left", "right")}
        if render_dir:
            render_pose(render_dir, tag, name)
    reset_pose()
    return out

# ---------------------------------------------------------------- face


def face_report() -> dict:
    keys = NAT.data.shape_keys.key_blocks
    basis = _get(keys[0].data).reshape(-1)
    basis = basis.reshape(-1, 3)
    # Expression keys only; pose correctives are body keys, measured below.
    face_keys = [k for k in keys[1:] if not k.name.startswith("corrective_")]
    names = [k.name for k in face_keys]
    edges = np.unique(np.sort(np.concatenate([TRI[:, [0, 1]], TRI[:, [1, 2]], TRI[:, [2, 0]]]), 1), axis=0)
    elen = np.linalg.norm(REST_CO[edges[:, 0]] - REST_CO[edges[:, 1]], axis=1)
    hair_max, neck_max, seam_max, strain_max = 0.0, 0.0, 0.0, 0.0
    hair_key = ""
    moved_any = np.zeros(N, bool)
    lr = []
    deltas_by_name = {}
    head_y = RIG.data.bones["neck"].head_local[1]
    for k, name in zip(face_keys, names):
        co = _get(k.data).reshape(-1)
        d = co.reshape(-1, 3) - basis
        mag = np.linalg.norm(d, axis=1) * 2.5  # renders and rigs drive keys to 2.5
        moved_any |= mag > 1e-5
        if mag[HEAD_HAIR].max(initial=0) > hair_max:
            hair_max, hair_key = float(mag[HEAD_HAIR].max()), name
        neck_max = max(neck_max, float(mag[REST_CO[:, 1] < head_y].max(initial=0)))
        if len(SEAM_A):
            seam_max = max(seam_max, float(np.linalg.norm(d[SEAM_A] - d[SEAM_B], axis=1).max() * 2.5))
        strain = np.linalg.norm(d[edges[:, 0]] - d[edges[:, 1]], axis=1) * 2.5 / np.maximum(elen, 1e-5)
        strain_max = max(strain_max, float(np.percentile(strain, 99.99)))
        if name.startswith(("left_eye_region", "right_eye_region")):
            deltas_by_name[name] = float(np.abs(d).sum())
    for name, total in deltas_by_name.items():
        if name.startswith("left_eye_region"):
            other = name.replace("left_", "right_", 1)
            if other in deltas_by_name and max(total, deltas_by_name[other]) > 1e-6:
                lr.append(min(total, deltas_by_name[other]) / max(total, deltas_by_name[other]))
    eye_iris = {}
    for side in ("left", "right"):
        eye = np.array(RIG.data.bones[side + "_eye"].head_local)
        front = (np.abs(REST_CO[:, 0] - eye[0]) < 0.006) & (np.abs(REST_CO[:, 1] - eye[1]) < 0.006) & (REST_CO[:, 2] > eye[2] - 0.01)
        worst = 0.0
        for k in keys[1:]:
            if not k.name.startswith(side + "_eye_region"):
                continue
            co = _get(k.data).reshape(-1)
            d = co.reshape(-1, 3) - basis
            worst = max(worst, float(np.linalg.norm(d[front], axis=1).max(initial=0) * 2.5))
        eye_iris[side] = {"irisVertices": int(front.sum()), "maxIrisMotionMmAt2.5": round(worst * 1000, 2)}
    return {
        "shapeKeys": len(names),
        "movedVertices": int(moved_any.sum()),
        "headHairVertices": int(HEAD_HAIR.sum()),
        "hairMotionMmAt2.5": {"max": round(hair_max * 1000, 2), "key": hair_key,
                              "movedHairVertices": int((moved_any & HEAD_HAIR).sum())},
        "belowNeckMotionMmAt2.5": round(neck_max * 1000, 2),
        "seamSplitMmAt2.5": round(seam_max * 1000, 4),
        "edgeStrainP9999At2.5": round(strain_max, 3),
        "leftRightEyeKeyBalance": {"median": round(float(np.median(lr)), 3) if lr else None,
                                   "min": round(float(np.min(lr)), 3) if lr else None},
        "paintedIris": eye_iris,
        "correctiveSeamSplitMm": round(corrective_seam_split(keys) * 1000, 3),
    }


def corrective_seam_split(keys) -> float:
    """Largest gap a pose corrective opens between coincident seam copies."""
    basis = _get(keys[0].data)
    worst = 0.0
    for k in keys[1:]:
        if k.name.startswith("corrective_") and len(SEAM_A):
            d = _get(k.data) - basis
            worst = max(worst, float(np.linalg.norm(d[SEAM_A] - d[SEAM_B], axis=1).max()))
    return worst

# ---------------------------------------------------------------- mesh


def mesh_report() -> dict:
    bm = bmesh.new()
    bm.from_mesh(NAT.data)
    non_manifold = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    wire = sum(1 for e in bm.edges if not e.link_faces)
    zero = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
    bm.free()
    normals = _get(NAT.data.vertices, "normal").reshape(-1)
    normals = normals.reshape(-1, 3)
    corner = np.empty(len(NAT.data.loops) * 3, np.float32)
    NAT.data.corner_normals.foreach_get("vector", corner)
    loop_v = np.empty(len(NAT.data.loops), np.int32)
    NAT.data.loops.foreach_get("vertex_index", loop_v)
    vn = np.zeros((NV, 3))
    np.add.at(vn, loop_v, corner.reshape(-1, 3))
    vn = vn[:N]
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-9)
    seam_dot = np.einsum("ij,ij->i", vn[SEAM_A], vn[SEAM_B]) if len(SEAM_A) else np.ones(1)
    ref_n = REST["normals"]
    return {
        "vertices": NV, "originalVertices": N, "triangles": len(NAT.data.polygons), "uvIslands": int(ISLAND.max() + 1),
        "coincidentSeamVertices": int(sum(len(s) for s in SEAMS)),
        "nonManifoldEdges": non_manifold, "boundaryEdges": boundary, "wireEdges": wire,
        "zeroAreaFaces": zero,
        "hasCustomNormals": bool(NAT.data.has_custom_normals),
        "seamNormalAngleDeg": {"max": round(float(np.degrees(np.arccos(np.clip(seam_dot.min(), -1, 1)))), 2),
                               "over10deg": int((seam_dot < math.cos(math.radians(10))).sum())},
        "referenceSeamNormalAngleDegMax": round(float(np.degrees(np.arccos(np.clip(
            np.einsum("ij,ij->i", ref_n[SEAM_A], ref_n[SEAM_B]).min(), -1, 1)))), 2) if len(SEAM_A) else 0,
    }

# ---------------------------------------------------------------- export


def glb_report(path: str) -> dict:
    import struct
    blob = open(path, "rb").read()
    jlen = struct.unpack("<I", blob[12:16])[0]
    doc = json.loads(blob[20:20 + jlen])
    prim = doc["meshes"][0]["primitives"][0]
    images = []
    off = 20 + jlen + 8
    for im in doc.get("images", []):
        view = doc["bufferViews"][im["bufferView"]]
        head = blob[off + view.get("byteOffset", 0): off + view.get("byteOffset", 0) + 32]
        if im["mimeType"] == "image/png":
            w, h = struct.unpack(">II", head[16:24])
        else:
            w = h = None
        images.append({"name": im.get("name"), "mime": im["mimeType"], "bytes": view["byteLength"], "size": [w, h]})
    skin = doc["skins"][0]
    names = [doc["nodes"][j]["name"] for j in skin["joints"]]
    # Re-import into an empty scene and compare against the source rig and mesh.
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in imported if o.type == "ARMATURE")
    mesh = max((o for o in imported if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    rest_err = max((Vector(arm.data.bones[b.name].head_local) - b.head_local).length
                   for b in RIG.data.bones if b.name in arm.data.bones)
    sums, top4 = [], []
    for v in mesh.data.vertices:
        ws = sorted((g.weight for g in v.groups), reverse=True)
        sums.append(sum(ws))
        top4.append(sum(ws[:4]))
    sums, top4 = np.array(sums), np.array(top4)
    morphs = len(mesh.data.shape_keys.key_blocks) - 1 if mesh.data.shape_keys else 0
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    return {
        "bytes": len(blob),
        "attributes": sorted(prim["attributes"].keys()),
        "morphTargets": len(prim.get("targets", [])),
        "sparseMorphTargets": sum(1 for t in prim.get("targets", []) if "sparse" in doc["accessors"][t["POSITION"]]),
        "images": images,
        "joints": len(names),
        "untwistedJoints": [n for n in names if n.endswith("_untwisted")],
        "nodeExtrasWithTwistTable": any("gnm_twist_helpers" in (n.get("extras") or {}) for n in doc["nodes"]),
        "reimport": {"morphs": morphs,
                     "jointRestMaxErrMm": round(rest_err * 1000, 4),
                     "weightSum": [float(sums.min()), float(sums.max())],
                     "threeJsTop4Sum": {"min": float(top4.min()), "verticesUnder0.99": int((top4 < 0.99).sum())}},
    }

# ---------------------------------------------------------------- renders


def setup_render() -> None:
    scene = bpy.context.scene
    scene.render.resolution_x = scene.render.resolution_y = 900
    scene.render.film_transparent = False
    RIG.hide_render = True


def camera_to(target, distance, yaw_deg, ortho) -> None:
    scene = bpy.context.scene
    cam = scene.camera or bpy.data.objects.get("Cam")
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ortho
    yaw = math.radians(yaw_deg)
    # World is Z-up; the rig object turns GNM's Y-up into it.
    t = Vector(target)
    cam.location = t + Vector((math.sin(yaw) * distance, -math.cos(yaw) * distance, 0.0))
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam


SHOTS = {
    "arms_up": ((0, 0, 1.2), 0, 2.2), "arms_crossed": ((0, 0, 1.15), 0, 1.0),
    "deep_squat": ((0, 0, 0.7), 70, 1.8), "sit": ((0, 0, 0.75), 70, 1.6),
    "forearm_twist90": ((0.35, 0, 1.05), 0, 0.6), "finger_fist": ((0.5, 0, 0.95), 0, 0.35),
    "look_up": ((0, 0, 1.45), 60, 0.6), "twist_pos60": ((0, 0, 1.1), 0, 1.4),
}


def render_pose(out_dir: str, tag: str, pose: str) -> None:
    if pose not in SHOTS:
        return
    setup_render()
    target, yaw, ortho = SHOTS[pose]
    camera_to(target, 4.0, yaw, ortho)
    bpy.context.scene.render.filepath = os.path.join(out_dir, f"sweep_{tag}_{pose}.png")
    bpy.ops.render.render(write_still=True)


def twist_fixture(fixtures_path: str, pack_names: list[str], out_path: str) -> dict:
    """Pose GNM's `extreme` fixture (deep bends, 1.2 rad forearm and 0.8 rad
    thigh twist) and write every 7th vertex's world position in glTF axes for
    verify_gnm_twist_three.mjs, which repeats the pose in three.js."""
    fixtures = np.load(fixtures_path)
    rotations = fixtures["extreme_rotations"]
    reset_pose()
    rest = evaluated()
    for j, name in enumerate(pack_names):
        r = rotations[j]
        v = Vector((float(r[0]), float(r[2]), float(-r[1])))
        pb = RIG.pose.bones[name]
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion(v.normalized(), v.length) if v.length > 1e-9 else Quaternion()
    settle()
    posed = evaluated()
    reset_pose()
    mw = np.array(NAT.matrix_world)

    def gltf(p):
        w = p @ mw[:3, :3].T + mw[:3, 3]
        return np.stack([w[:, 0], w[:, 2], -w[:, 1]], 1)

    sample = np.arange(0, N, 7)
    data = {"jointNames": pack_names, "rotations": rotations.tolist(),
            "rest": gltf(rest[sample]).round(6).tolist(), "posed": gltf(posed[sample]).round(6).tolist()}
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(data, fh)
    return {"samples": len(sample), "maxDisplacementMm": round(float(np.linalg.norm(posed - rest, axis=1).max()) * 1000, 1)}


def main() -> None:
    report = {"weights": weights_report(), "mesh": mesh_report(), "face": face_report()}
    report["poses"] = pose_battery(ARGS.get("render_dir"), ARGS.get("render_tag", "x"))
    if ARGS.get("twist_out"):
        names = [str(n) for n in np.load(ARGS["pack"])["joint_names"]]
        report["twistFixture"] = twist_fixture(ARGS["fixtures"], names, ARGS["twist_out"])
    if ARGS.get("glb"):
        report["glb"] = glb_report(ARGS["glb"])
    with open(ARGS["out_json"], "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=1, default=str)
    print("SWEEP_DONE", ARGS["out_json"])


if not os.environ.get("SWEEP_LIBRARY"):
    main()
