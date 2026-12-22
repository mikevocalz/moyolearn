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
    rig["gnm_pose_correctives"] = json.dumps({
        "version": 1, "frame": "gltf", "swingPlane": "xz", "coneCos": CONE_COS, "correctives": table})
    return report
