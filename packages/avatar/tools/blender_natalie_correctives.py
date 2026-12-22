"""Pose-driven corrective shape keys for Natalie on the GNM Body v4 rig.

Linear blend skinning collapses the inside of a bent joint: under the pose
battery in natalie_defect_sweep.py her shoulder kept 44-51% of its rest
thickness with the arms raised, her hips 44% seated and her knees 49-52% in a
deep squat. Each key here stores, in rest space, the difference between
Blender's volume-preserving (dual quaternion) skinning and linear skinning at
one joint pose, limited to the skin that joint moves. A driver turns the key
on from the joint's swing (its rotation with the twist about the bone axis
removed), so linear skinning plus the key reproduces the volume-preserving
shape at that pose and blends toward rest below it.

The same table ships in the rig's glTF extras as `gnm_pose_correctives`;
src/gnm/body-v4-contract.ts (solveGNMPoseCorrectives) evaluates it in
three.js. blender_natalie_fixes.apply() calls add() once weights are final.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie corrective shape keys pose driver volume dual quaternion
"""

from __future__ import annotations

import json
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

# Child joint used to aim each limb joint-to-joint (GNM bone axes do not run
# along the limb).
CHILD = {"arm": "elbow", "elbow": "hand", "hand": "hand_middle_1", "leg": "knee", "knee": "foot"}

# name, driver joint, aims (joint, direction in armature space for the left
# side; x is mirrored for the right), bones whose skin the key may move,
# region radius in metres, key it continues (in-between) or None.
CORRECTIVES = [
    ("shoulder_up", "arm", [("arm", (0.25, 1.0, 0.0))],
     ("shoulder", "arm"), 0.16, None),
    ("shoulder_forward", "arm", [("arm", (0.12, 0.0, 1.0))],
     ("shoulder", "arm"), 0.16, None),
    ("shoulder_across", "arm", [("arm", (-0.3, -0.25, 1.0))],
     ("shoulder", "arm"), 0.16, None),
    ("elbow_bend", "elbow", [("arm", (0.12, 0.0, 1.0)), ("elbow", (-1.0, 0.1, 0.15))],
     ("arm", "elbow"), 0.11, None),
    ("hip_flex", "leg", [("leg", (0.08, 0.0, 1.0))],
     ("hips", "leg"), 0.19, None),
    ("knee_bend", "knee", [("leg", (0.08, 0.0, 1.0)), ("knee", (0.0, -1.0, 0.05))],
     ("leg", "knee"), 0.13, None),
    ("knee_bend_deep", "knee", [("leg", (0.15, -0.2, 1.0)), ("knee", (0.05, -0.55, -0.85))],
     ("leg", "knee"), 0.13, "knee_bend"),
    ("wrist_flex", "hand", [("hand", "flex")],
     ("elbow", "hand"), 0.07, None),
]
CONE_COS = 0.5  # a key fades out by 60 degrees off its swing direction
FALLOFF = 1.6   # region weight fades from radius to radius * FALLOFF


def _limb(rig, name: str) -> Vector:
    side, _, part = name.partition("_")
    child = f"{side}_{CHILD[part]}"
    return (rig.pose.bones[child].head - rig.pose.bones[name].head).normalized()


def _rotate(rig, pb, rot: Matrix) -> None:
    head = pb.head.copy()
    pb.matrix = Matrix.Translation(head) @ rot.to_4x4() @ Matrix.Translation(-head) @ pb.matrix
    bpy.context.view_layer.update()


def _pose(rig, side: str, aims) -> None:
    sx = 1.0 if side == "left" else -1.0
    for joint, direction in aims:
        pb = rig.pose.bones[f"{side}_{joint}"]
        if direction == "flex":
            axis = _limb(rig, pb.name).cross(Vector((0, 0, 1))).normalized()
            _rotate(rig, pb, Matrix.Rotation(math.radians(65 * sx), 3, axis))
        else:
            target = Vector((direction[0] * sx, direction[1], direction[2])).normalized()
            _rotate(rig, pb, _limb(rig, pb.name).rotation_difference(target).to_matrix())


def _reset(rig) -> None:
    for pb in rig.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    bpy.context.view_layer.update()


def swing(q) -> tuple[float, float, float]:
    """Swing of a bone-local quaternion (w, x, y, z) with the twist about the
    bone axis (local Y) removed: returns (sx, sz, angle). (sx, sz) is the
    unnormalised swing axis in the bone's XZ plane."""
    w, x, y, z = q
    sx, sz = x * w + z * y, z * w - x * y
    return sx, sz, 2.0 * math.atan2(math.hypot(sx, sz), w * w + y * y)


def _evaluated(nat) -> np.ndarray:
    dg = bpy.context.evaluated_depsgraph_get()
    ev = nat.evaluated_get(dg)
    mesh = ev.to_mesh()
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3).astype(np.float64)


def _weights(nat) -> tuple[np.ndarray, list[str]]:
    names = [g.name for g in nat.vertex_groups]
    w = np.zeros((len(nat.data.vertices), len(names)))
    for v in nat.data.vertices:
        for g in v.groups:
            w[v.index, g.group] = g.weight
    return w / np.maximum(w.sum(1, keepdims=True), 1e-12), names


SX, SZ = "(qx * qw + qz * qy)", "(qz * qw - qx * qy)"
R = f"sqrt({SX} * {SX} + {SZ} * {SZ})"


def _quat_driver(owner, path: str, rig, bone: str, expression: str) -> None:
    drv = owner.driver_add(path).driver
    drv.type = "SCRIPTED"
    for comp in "WXYZ":
        var = drv.variables.new()
        var.name = "q" + comp.lower()
        var.type = "TRANSFORMS"
        t = var.targets[0]
        t.id = rig
        t.bone_target = bone
        t.transform_type = "ROT_" + comp
        t.rotation_mode = "QUATERNION"
        t.transform_space = "LOCAL_SPACE"
    drv.expression = expression
    if not drv.is_simple_expression:
        raise RuntimeError(f"driver {path} needs Python auto-run: {expression}")


def _drive_key(nat, rig, key, bone: str, direction, start: float, end: float) -> None:
    """Blender caps simple driver expressions at 255 characters, so the swing
    angle (per bone) and the cosine to the key's direction (per key) live in
    driven properties on the mesh, and the key's driver combines them."""
    mesh = nat.data
    angle_prop = f"gnm_swing_angle_{bone}"
    if angle_prop not in mesh:
        mesh[angle_prop] = 0.0
        _quat_driver(mesh, f'["{angle_prop}"]', rig, bone, f"2 * atan2({R}, qw * qw + qy * qy)")
    cos_prop = f"gnm_swing_cos_{key.name}"
    mesh[cos_prop] = 0.0
    kx, kz = (round(float(v), 6) for v in direction)
    _quat_driver(mesh, f'["{cos_prop}"]', rig, bone, f"({SX} * {kx} + {SZ} * {kz}) / max({R}, 1e-9)")
    drv = key.driver_add("value").driver
    drv.type = "SCRIPTED"
    for name, prop in (("a", angle_prop), ("c", cos_prop)):
        var = drv.variables.new()
        var.name = name
        var.type = "SINGLE_PROP"
        var.targets[0].id_type = "MESH"
        var.targets[0].id = mesh
        var.targets[0].data_path = f'["{prop}"]'
    drv.expression = (f"clamp((a * c - {round(start, 6)}) / {round(end - start, 6)}, 0, 1)"
                      f" * clamp((c - {CONE_COS}) / {1 - CONE_COS}, 0, 1)")
    if not drv.is_simple_expression:
        raise RuntimeError(f"driver for {key.name} needs Python auto-run")


def add(rig, nat, hair: np.ndarray) -> dict:
    """Bake every corrective as a shape key with a driver; store the table on
    the rig as `gnm_pose_correctives`."""
    arm = next(m for m in nat.modifiers if m.type == "ARMATURE")
    w, names = _weights(nat)
    # Dark texels also cover sweater under the braids' baked shadow; hair is
    # the dark skin that rides the head.
    hair = hair & (w[:, [i for i, nm in enumerate(names) if nm.startswith(("head", "jaw"))]].sum(1) > 0.5)
    rest = np.empty(len(nat.data.vertices) * 3, np.float32)
    nat.data.vertices.foreach_get("co", rest)
    rest = rest.reshape(-1, 3).astype(np.float64)
    to_arm = (rig.matrix_world.inverted() @ nat.matrix_world).to_3x3()
    a3 = np.array(to_arm)
    a3_inv = np.linalg.inv(a3)
    rest_arm = rest @ a3.T
    _, weld = np.unique(np.round(rest / 1e-6).astype(np.int64), axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    keys = nat.data.shape_keys.key_blocks
    for k in keys:
        k.value = 0.0
    table, report, deltas = [], {}, {}
    for name, driver, aims, bones, radius, follows in CORRECTIVES:
        for side in ("left", "right"):
            _reset(rig)
            _pose(rig, side, aims)
            arm.use_deform_preserve_volume = False
            lbs = _evaluated(nat)
            arm.use_deform_preserve_volume = True
            dq = _evaluated(nat)
            arm.use_deform_preserve_volume = False
            mats = np.array([np.array((rig.pose.bones[n].matrix @ rig.data.bones[n].matrix_local.inverted()).to_3x3())
                             for n in names])
            m = np.einsum("vj,jab->vab", w, mats)
            d_arm = np.linalg.solve(m, ((dq - lbs) @ a3.T)[..., None])[..., 0]
            delta = d_arm @ a3_inv.T
            # Region: skin weighted to this joint's bones, near the joint.
            cols = [i for i, n in enumerate(names)
                    if any(n == (b if b == "hips" else f"{side}_{b}") or n.startswith(f"{side}_{b}_")
                           for b in bones)]
            chain = w[:, cols].sum(1)
            centre = np.array(rig.data.bones[f"{side}_{driver}"].head_local)
            dist = np.linalg.norm(rest_arm - centre, axis=1)
            fade = np.clip((radius * FALLOFF - dist) / (radius * (FALLOFF - 1)), 0.0, 1.0)
            mask = np.clip(chain * 2 - 0.5, 0.0, 1.0) * fade * ~hair
            # Coincident UV-seam copies (hair is read from each copy's own
            # texture) take the smallest mask, so seams never split.
            low = np.full(weld.max() + 1, np.inf)
            np.minimum.at(low, weld, mask)
            mask = low[weld]
            delta *= mask[:, None]
            key_name = f"corrective_{side}_{name}"
            deltas[key_name] = delta.copy()
            if follows:
                # In-between: this key adds to the one it continues.
                delta = delta - deltas[f"corrective_{side}_{follows}"]
            q = tuple(rig.pose.bones[f"{side}_{driver}"].rotation_quaternion)
            sx, sz, angle = swing(q)
            norm = math.hypot(sx, sz)
            direction = (sx / norm, sz / norm)
            start = 0.0
            if follows:
                prev = next(t for t in table if t["morph"] == f"corrective_{side}_{follows}")
                start = prev["end"]
            key = nat.shape_key_add(name=key_name, from_mix=False)
            key.data.foreach_set("co", (rest + delta).astype(np.float32).reshape(-1))
            key.slider_max = 1.0
            _drive_key(nat, rig, key, f"{side}_{driver}", direction, start, angle)
            table.append({"morph": key_name, "driver": f"{side}_{driver}",
                          "direction": [direction[0], direction[1]], "start": start, "end": angle})
            report[key_name] = {"angleDeg": round(math.degrees(angle), 1),
                                "vertices": int((np.abs(delta).max(1) > 1e-5).sum()),
                                "maxMm": round(float(np.linalg.norm(delta, axis=1).max()) * 1000, 1)}
    _reset(rig)
    report.update(add_contacts(rig, nat, hair, table))
    _reset(rig)
    rig["gnm_pose_correctives"] = json.dumps({
        "version": 1, "frame": "gltf", "swingPlane": "xz", "coneCos": CONE_COS, "correctives": table})
    return report


# ---------------------------------------------------------------- contacts
#
# The keys above restore each joint's volume as if nothing else were there.
# In a squat the calf then pushes through the thigh, sitting pushes the
# thigh into the belly, and crossed arms press the upper arm into the chest
# while the armpit collapses. Each contact pose below is solved once in pose
# space and stored per side as a key driven by the product of two joints'
# swings, so it is on only when both joints are near that pose. The solve
# repeats until no triangle crosses another that did not cross it at rest:
#   - where two body parts cross, each side's skin steps away from the other
#     part's bones (the forearm stays round and dents the chest);
#   - where a part folds through itself, the fold relaxes toward its
#     neighbours;
#   - joint skin keeps VOLUME_FLOOR of its rest distance from the joint's
#     bones, so the armpit does not collapse under the crossed arm.

CONTACT_POSES = [
    # name, aims (left; right mirrors x unless given), turns, driver joints.
    ("contact_sit", {"left": [("leg", (0.08, 0.0, 1.0)), ("knee", (0.0, -1.0, 0.05))]}, [], ("leg", "knee")),
    ("contact_squat", {"left": [("leg", (0.15, -0.2, 1.0)), ("knee", (0.05, -0.55, -0.85))]},
     [("spine_1", (1, 0, 0), 25)], ("leg", "knee")),
    ("contact_arms_crossed", {"left": [("arm", (-0.3, -0.25, 1.0)), ("elbow", (-1.0, 0.1, 0.15))],
                              "right": [("arm", (0.3, -0.3, 1.0)), ("elbow", (1.0, -0.05, 0.2))]},
     [], ("arm", "elbow")),
]
TRUNK = ("hips", "spine_1", "spine_2", "spine_3", "neck", "head")
# Bone segments each body part's skin wraps.
PART_BONES = {"torso": [("hips", "spine_1"), ("spine_1", "spine_2"), ("spine_2", "spine_3"), ("spine_3", "neck")],
              "head": [("neck", "head")], "thigh": [("leg", "knee")], "shin": [("knee", "foot")],
              "foot": [("foot", "toe_base")], "upper": [("arm", "elbow")], "fore": [("elbow", "hand")],
              "hand": [("hand", "hand_middle_1")], "clav": [("shoulder", "arm")]}
# Neighbouring parts meet at a joint: (parent, child) -> joint, parent ref,
# child ref. Where they cross, each side moves along the normal of the plane
# bisecting the two limbs, toward its own side, however deep the overlap.
HINGES = {("thigh", "shin"): ("knee", "leg", "foot"), ("shin", "foot"): ("foot", "knee", "toe_base"),
          ("torso", "thigh"): ("leg", "spine_2", "knee"), ("upper", "fore"): ("elbow", "arm", "hand"),
          ("clav", "upper"): ("arm", "shoulder", "elbow"),
          ("fore", "hand"): ("hand", "elbow", "hand_middle_1")}
FLOOR_REGIONS = {
    "shoulder": ("arm", 0.10, (("shoulder", "arm"), ("arm", "elbow"))),
    "elbow": ("elbow", 0.07, (("arm", "elbow"), ("elbow", "hand"))),
    "wrist": ("hand", 0.045, (("elbow", "hand"), ("hand", "hand_middle_1"))),
    "hip": ("leg", 0.12, (("hips", "spine_1"), ("leg", "knee"))),
    "knee": ("knee", 0.08, (("leg", "knee"), ("knee", "foot"))),
    "spine": ("spine_2", 0.14, (("hips", "spine_2"), ("spine_2", "neck"))),
}
# The chest may give way to a limb resting on it, but only this far.
SPINE_FLOOR = 0.95
VOLUME_FLOOR = 0.65
CONTACT_STEP = 0.0015  # metres a crossing vertex moves per pass
CONTACT_PASSES = 60
UNTANGLE_PASSES = 150
CONTACT_ROUNDS = 4   # contact solve and untangle alternate
FAIR_PASSES = 8


def _part(name: str) -> str:
    side, _, rest = name.partition("_")
    if side not in ("left", "right"):
        return "head" if name.startswith(("head", "jaw")) else "torso"
    for stem, part in (("leg", "thigh"), ("knee", "shin"), ("foot", "foot"), ("toe", "foot"),
                       ("arm", "upper"), ("elbow", "fore"), ("hand", "hand"), ("eye", "head"),
                       ("shoulder", "clav")):
        if rest.startswith(stem):
            return f"{side}_{part}"
    return "torso"


def _seg_point(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0)
    return a + t[:, None] * ab


def _apply_pose(rig, aims: dict, turns) -> None:
    _reset(rig)
    for joint, axis, degrees in turns:
        _rotate(rig, rig.pose.bones[joint], Matrix.Rotation(math.radians(degrees), 3, Vector(axis).normalized()))
    for side in ("left", "right"):
        for joint, d in aims.get(side) or [(j, (-v[0], v[1], v[2])) for j, v in aims["left"]]:
            pb = rig.pose.bones[f"{side}_{joint}"]
            _rotate(rig, pb, _limb(rig, pb.name).rotation_difference(Vector(d).normalized()).to_matrix())


def _drive_product(nat, rig, key, terms) -> None:
    """Key driver: product of swing ramps, one per (bone, direction, start, end)."""
    mesh = nat.data
    drv = key.driver_add("value").driver
    drv.type = "SCRIPTED"
    parts = []
    for i, (bone, direction, start, end) in enumerate(terms):
        angle_prop = f"gnm_swing_angle_{bone}"
        if angle_prop not in mesh:
            mesh[angle_prop] = 0.0
            _quat_driver(mesh, f'["{angle_prop}"]', rig, bone, f"2 * atan2({R}, qw * qw + qy * qy)")
        cos_prop = f"gnm_swing_cos_{key.name}_{i}"
        mesh[cos_prop] = 0.0
        kx, kz = (round(float(v), 6) for v in direction)
        _quat_driver(mesh, f'["{cos_prop}"]', rig, bone, f"({SX} * {kx} + {SZ} * {kz}) / max({R}, 1e-9)")
        for name, prop in ((f"a{i}", angle_prop), (f"c{i}", cos_prop)):
            var = drv.variables.new()
            var.name = name
            var.type = "SINGLE_PROP"
            var.targets[0].id_type = "MESH"
            var.targets[0].id = mesh
            var.targets[0].data_path = f'["{prop}"]'
        parts.append(f"clamp((a{i} * c{i} - {round(start, 5)}) / {round(end - start, 5)}, 0, 1)"
                     f" * clamp((c{i} - {CONE_COS}) / {1 - CONE_COS}, 0, 1)")
    drv.expression = " * ".join(parts)
    if not drv.is_simple_expression:
        raise RuntimeError(f"driver for {key.name} needs Python auto-run")


def add_contacts(rig, nat, hair: np.ndarray, table: list) -> dict:
    w, names = _weights(nat)
    mesh = nat.data
    n = len(mesh.vertices)
    rest = np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get("co", rest)
    rest = rest.reshape(-1, 3).astype(np.float64)
    to_arm = rig.matrix_world.inverted() @ nat.matrix_world
    a3 = np.array(to_arm.to_3x3())
    a3_inv = np.linalg.inv(a3)
    at = np.array(to_arm.translation)
    arm_rest = rest @ a3.T + at
    part = np.array([_part(names[i]) for i in np.argmax(w, 1)])
    head_cols = [i for i, nm in enumerate(names) if _part(nm) == "head"]
    movable = ~hair & (w[:, head_cols].sum(1) < 0.5)
    mesh.calc_loop_triangles()
    tri = np.empty(len(mesh.loop_triangles) * 3, np.int32)
    mesh.loop_triangles.foreach_get("vertices", tri)
    tri = tri.reshape(-1, 3)
    _, weld = np.unique(np.round(rest / 1e-6).astype(np.int64), axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    nw = int(weld.max()) + 1
    first = np.unique(weld, return_index=True)[1]
    edges = np.unique(np.sort(np.concatenate([weld[tri[:, [0, 1]]], weld[tri[:, [1, 2]]], weld[tri[:, [2, 0]]]]), 1), axis=0)
    deg = np.bincount(edges.reshape(-1), minlength=nw).astype(np.float64)
    count = np.bincount(weld, minlength=nw)[:, None]

    def weld_avg(d):
        acc = np.zeros((nw, 3))
        np.add.at(acc, weld, d)
        return (acc / count)[weld]

    def smooth(d):
        dw = weld_avg(d)[first]
        acc = np.zeros_like(dw)
        np.add.at(acc, edges[:, 0], dw[edges[:, 1]])
        np.add.at(acc, edges[:, 1], dw[edges[:, 0]])
        return (0.5 * dw + 0.5 * acc / np.maximum(deg, 1)[:, None])[weld]

    def bone(name, side, posed):
        full = name if name in ("hips", "spine_1", "spine_2", "spine_3") else f"{side}_{name}"
        return np.array(rig.pose.bones[full].head if posed else rig.data.bones[full].head_local)

    floors = []
    for side in ("left", "right"):
        for centre, radius, segs in FLOOR_REGIONS.values():
            if centre == "spine_2" and side == "right":
                continue
            full = [tuple(b if b in TRUNK else f"{side}_{b}" for b in sg) for sg in segs]
            stems = {b for sg in full for b in sg}
            cols = [i for i, nm in enumerate(names) if any(nm == st or nm.startswith(st + "_") for st in stems)]
            c = np.array(rig.data.bones[centre if centre in TRUNK else f"{side}_{centre}"].head_local)
            m = np.flatnonzero((np.linalg.norm(arm_rest - c, axis=1) < radius) & movable & (w[:, cols].sum(1) > 0.5))
            heads = [(np.array(rig.data.bones[x].head_local), np.array(rig.data.bones[y].head_local)) for x, y in full]
            d0 = np.min([np.linalg.norm(arm_rest[m] - _seg_point(arm_rest[m], x, y), axis=1) for x, y in heads], 0)
            floors.append((m, full, d0, SPINE_FLOOR if centre == "spine_2" else VOLUME_FLOOR,
                           centre != "spine_2"))

    def distances(arm, m, full):
        pts = np.stack([_seg_point(arm[m], np.array(rig.pose.bones[x].head), np.array(rig.pose.bones[y].head))
                        for x, y in full])
        dist = np.linalg.norm(arm[m][None] - pts, axis=2)
        k = np.argmin(dist, 0)
        return pts[k, np.arange(len(m))], dist[k, np.arange(len(m))]

    def floor(arm, keep):
        """Joint skin stays VOLUME_FLOOR of its rest distance from the
        joint's bones, and no thinner than before the contact solve."""
        for (m, full, d0, frac, hold), d_keep in zip(floors, keep):
            near, d = distances(arm, m, full)
            target = np.maximum(frac * d0, np.minimum(d_keep, d0)) if hold else frac * d0
            low = d < target
            out = (arm[m][low] - near[low]) / np.maximum(d[low, None], 1e-9)
            arm[m[low]] = near[low] + out * target[low][:, None]

    from mathutils.bvhtree import BVHTree

    def crossings(co):
        tree = BVHTree.FromPolygons(co.tolist(), tri.tolist(), all_triangles=True, epsilon=0.0)
        pairs = np.array(sorted(tree.overlap(tree)), dtype=np.int64).reshape(-1, 2)
        pairs = pairs[pairs[:, 0] < pairs[:, 1]]
        shared = (tri[pairs[:, 0]][:, :, None] == tri[pairs[:, 1]][:, None, :]).any((1, 2))
        pairs = pairs[~shared]
        gap = np.linalg.norm(co[tri[pairs[:, 0]]][:, :, None] - co[tri[pairs[:, 1]]][:, None, :], axis=3).min((1, 2))
        return {tuple(p) for p in pairs[gap >= 1e-6]}

    rest_pairs = crossings(arm_rest)
    tpart = part[tri[:, 0]]

    def split(p_name):
        return p_name.split("_", 1) if p_name.startswith(("left_", "right_")) else ("", p_name)

    def segments(p_name: str):
        side, kind = split(p_name)
        out = []
        for x_, y_ in PART_BONES[kind]:
            ends = [np.array(rig.pose.bones[e if e in TRUNK else f"{side}_{e}"].head) for e in (x_, y_)]
            out.append(ends)
        return out

    def apart(mine: str, other: str, plane: bool = False, ends: bool = False):
        """Direction from the other part's bones to mine at their closest
        approach: two limbs (or a limb and the torso) that cross are pushed
        apart along it, the same way however deep the overlap."""
        t = np.linspace(0.0, 1.0, 24)[:, None]
        best = None
        for a0, a1 in segments(mine):
            pa = a0 + t * (a1 - a0)
            for b0, b1 in segments(other):
                pb = b0 + t * (b1 - b0)
                d = np.linalg.norm(pa[:, None] - pb[None], axis=2)
                i, j = np.unravel_index(np.argmin(d), d.shape)
                if best is None or d[i, j] < best[0]:
                    best = (d[i, j], pa[i] - pb[j], np.cross(a1 - a0, b1 - b0), (pa[i] + pb[j]) / 2, pb[j])
        v = best[1] if best[0] > 1e-4 else best[2]
        v = v / max(np.linalg.norm(v), 1e-12)
        if ends:
            return v, best[3], best[4]
        return (v, best[3]) if plane else v

    radius = {}
    for p_name in np.unique(part):
        side, kind = split(p_name)
        if kind not in PART_BONES or kind in ("torso", "head"):
            continue
        sel = np.flatnonzero(movable & (part == p_name))
        segs = [[np.array(rig.data.bones[e if e in TRUNK else f"{side}_{e}"].head_local) for e in xy]
                for xy in PART_BONES[kind]]
        d = np.min([np.linalg.norm(arm_rest[sel] - _seg_point(arm_rest[sel], a0, a1), axis=1) for a0, a1 in segs], 0)
        radius[p_name] = float(np.percentile(d, 85))

    def hinge_dir(mine: str, other: str):
        (s1, k1), (s2, k2) = split(mine), split(other)
        side = s1 or s2
        if s1 and s2 and s1 != s2:
            return None
        for (pa, ch), (joint, pref, cref) in HINGES.items():
            if {k1, k2} == {pa, ch}:
                def head(b):
                    return np.array(rig.pose.bones[b if b in TRUNK else f"{side}_{b}"].head)
                j = head(joint)
                a = j - head(pref)
                b = head(cref) - j
                m = a / np.linalg.norm(a) + b / np.linalg.norm(b)
                m /= np.linalg.norm(m)
                return -m if k1 == pa else m
        return None

    report = {}
    for name, aims, turns, (j1, j2) in CONTACT_POSES:
        _apply_pose(rig, aims, turns)
        base = _evaluated(nat) @ a3.T + at
        mats = np.array([np.array((rig.pose.bones[nm].matrix @ rig.data.bones[nm].matrix_local.inverted()).to_3x3())
                         for nm in names])
        cur = base.copy()
        keep = [distances(base, f[0], f[1])[1] for f in floors]
        floor(cur, keep)
        start = len(crossings(cur) - rest_pairs)
        # Untangle: triangles that are flipped or squashed to under a fifth
        # of their rest area get their edges pulled back toward rest length,
        # and flipped ones also relax toward their neighbours.
        dom = np.argmax(w, 1)[tri[:, 0]]
        expected = np.einsum("tij,tj->ti", mats[dom], np.cross(arm_rest[tri[:, 1]] - arm_rest[tri[:, 0]],
                                                              arm_rest[tri[:, 2]] - arm_rest[tri[:, 0]]))
        rest_area = np.linalg.norm(expected, axis=1)
        rest_w = arm_rest[first]
        rest_len = np.linalg.norm(rest_w[edges[:, 0]] - rest_w[edges[:, 1]], axis=1)
        move_w = movable[first]
        tri_w = weld[tri]

        def tangled(co):
            nrm = np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]])
            area = np.linalg.norm(nrm, axis=1)
            flip = ((nrm * expected).sum(1) < 0) & (rest_area > 2e-8)
            return flip, (area < 0.2 * rest_area) & (rest_area > 2e-8)

        for _round in range(CONTACT_ROUNDS):
            for _ in range(CONTACT_PASSES):
                new = np.array(sorted(crossings(cur) - rest_pairs), dtype=np.int64).reshape(-1, 2)
                if not len(new):
                    break
                inc = np.zeros_like(cur)
                fold = np.zeros(n, bool)
                for pa, pb in ((0, 1), (1, 0)):
                    ta, tb = new[:, pa], new[:, pb]
                    same = tpart[ta] == tpart[tb]
                    fold[tri[ta[same]].reshape(-1)] = True
                    for other in np.unique(tpart[tb[~same]]):
                        sel = ta[~same & (tpart[tb] == other)]
                        vs = np.unique(tri[sel].reshape(-1))
                        vs = vs[movable[vs]]
                        for mine in np.unique(part[vs]):
                            vm = vs[part[vs] == mine]
                            m = hinge_dir(mine, other)
                            if mine == other:
                                continue
                            if m is not None:
                                inc[vm] += m * CONTACT_STEP
                            elif split(mine)[0] and split(other)[0] and split(mine)[0] != split(other)[0]:
                                # Two arms: each side's skin stops at the plane
                                # halfway between their bones, never past it.
                                nrm, mid = apart(mine, other, plane=True)
                                inc[vm] += np.outer(np.clip(0.001 - (cur[vm] - mid) @ nrm, 0.0, 0.004), nrm)
                            elif split(mine)[1] == "torso" and other in radius:
                                # The chest gives way to a limb resting on it:
                                # torso skin stops at the limb's rest radius.
                                nrm, _, at_limb = apart(mine, other, plane=True, ends=True)
                                face = at_limb + nrm * radius[other]
                                inc[vm] += np.outer(np.clip(0.001 - (cur[vm] - face) @ nrm, 0.0, 0.004), nrm)
                            else:
                                inc[vm] += apart(mine, other) * CONTACT_STEP
                # Folds relax toward the mean of their welded neighbours.
                cw = weld_avg(cur)[first]
                acc = np.zeros_like(cw)
                np.add.at(acc, edges[:, 0], cw[edges[:, 1]])
                np.add.at(acc, edges[:, 1], cw[edges[:, 0]])
                mean = (acc / np.maximum(deg, 1)[:, None])[weld]
                inc[fold] += 0.5 * (mean[fold] - cur[fold])
                inc[~movable] = 0
                cur = cur + smooth(weld_avg(inc))
                floor(cur, keep)
            for _ in range(UNTANGLE_PASSES * (4 if _round == CONTACT_ROUNDS - 1 else 1)):
                flip, squash = tangled(cur)
                if not (flip | squash).any():
                    break
                cw = weld_avg(cur)[first]
                region = np.zeros(nw, bool)
                region[tri_w[flip | squash].reshape(-1)] = True
                region[edges[region[edges[:, 0]] | region[edges[:, 1]]].reshape(-1)] = True
                e = edges[region[edges[:, 0]] & region[edges[:, 1]]]
                l0 = rest_len[region[edges[:, 0]] & region[edges[:, 1]]]
                v = cw[e[:, 0]] - cw[e[:, 1]]
                ln = np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
                corr = 0.5 * (ln - l0[:, None]) / ln * v
                acc = np.zeros_like(cw)
                cnt = np.zeros(nw)
                np.add.at(acc, e[:, 0], -corr)
                np.add.at(acc, e[:, 1], corr)
                np.add.at(cnt, e.reshape(-1), 1)
                step = acc / np.maximum(cnt, 1)[:, None]
                nb = np.zeros_like(cw)
                np.add.at(nb, edges[:, 0], cw[edges[:, 1]])
                np.add.at(nb, edges[:, 1], cw[edges[:, 0]])
                fv = np.zeros(nw, bool)
                fv[tri_w[flip].reshape(-1)] = True
                step[fv] += 0.5 * (nb[fv] / np.maximum(deg[fv], 1)[:, None] - cw[fv])
                step[~move_w] = 0
                cur = (cw + step)[weld]
                floor(cur, keep)
            if _round == CONTACT_ROUNDS - 2:
                # Before the last round, even out the displacement so pushed
                # skin forms a broad contact instead of craters.
                d = cur - base
                for _ in range(FAIR_PASSES):
                    d = smooth(d)
                    d[~movable] = 0
                cur = base + d
                floor(cur, keep)
        end = len(crossings(cur) - rest_pairs)
        flips = [int(tangled(base)[0].sum()), int(tangled(cur)[0].sum())]
        d_arm = weld_avg(cur - base)
        d_arm[~movable] = 0
        m_v = np.einsum("vj,jab->vab", w, mats)
        delta = np.linalg.solve(m_v, d_arm[..., None])[..., 0] @ a3_inv.T
        for side, sign in (("left", 1.0), ("right", -1.0)):
            piece = delta * (arm_rest[:, 0] * sign > 0)[:, None]
            terms = []
            for j in (j1, j2):
                sx, sz, angle = swing(tuple(rig.pose.bones[f"{side}_{j}"].rotation_quaternion))
                norm = math.hypot(sx, sz)
                # Ramp over the last 15% of the pose, so the squat's contact
                # stays off when seated and the seated one is already
                # baked in under the squat.
                terms.append((f"{side}_{j}", (sx / norm, sz / norm), 0.85 * angle, angle))
            key_name = f"corrective_{side}_{name}"
            key = nat.shape_key_add(name=key_name, from_mix=False)
            key.data.foreach_set("co", (rest + piece).astype(np.float32).reshape(-1))
            key.slider_max = 1.0
            _drive_product(nat, rig, key, terms)
            (b1, d1, s1, e1), (b2, d2, s2, e2) = terms
            table.append({"morph": key_name, "driver": b1, "direction": list(d1), "start": s1, "end": e1,
                          "and": [{"driver": b2, "direction": list(d2), "start": s2, "end": e2}]})
            report[key_name] = {"vertices": int((np.abs(piece).max(1) > 1e-5).sum()),
                                "maxMm": round(float(np.linalg.norm(piece, axis=1).max()) * 1000, 1),
                                "newCrossingsBeforeAfter": [start, end], "flipsBeforeAfter": flips}
        _reset(rig)
    return report
