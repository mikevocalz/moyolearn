"""Retarget nat-two.glb's Walking and Running clips onto Natalie's GNM rig.

nat-two.glb animates a 28-joint rig (spine..spine.005, shoulders, arms, legs,
toes). Natalie's GNM Body v4 rig (`NatalieRig`, 92 bones) has 64 control bones
and 28 driver-driven twist helpers. This tool:

1. Poses the GNM rig with the identity fit's 64-joint pose and translation
   (natalie_identity_fit.json). That pose puts GNM's joints on nat-two's rest
   joints (0.6-5 mm on limbs), so it is the rest offset for every mapped pair.
2. For each source frame, moves each of the 22 `JOINT_MAP` pairs by the source
   bone's world rotation delta from its rest:
       W_gnm(t) = W_src(t) * W_src_rest^-1 * W_gnm_fit
   and converts that to local quaternions down the GNM hierarchy. Local Euler
   values are never copied. Hips translation is the source root's world
   displacement scaled by the GNM/source leg-length ratio.
3. Fingers have no source joints; they get a relaxed curl on top of the fit
   pose. Eyes keep the fit pose. Only control bones are keyed: the twist
   helpers follow through their drivers.
4. Bakes each clip with `nla.bake` (visual keying) into actions named
   `Walking` and `Running`, sampled at the source's 30 fps, and measures foot
   contact, ground penetration and per-frame rotation jumps for source and
   retarget.
5. Drops the hips by a constant to put the lowest sole on the ground, then
   foot-locks planted frames with a two-bone leg IK plus a foot turn so the
   ankle and toe follow the source's planted track, and re-bakes.

Library use (blender_build_natalie_gnm.py with --fit):
    report = tool.add_clips_for_build(rig, nat, "nat-two.glb",
                                      "natalie_identity_fit.json", joint_names)

Headless (standalone, renders and GLB):
    blender -b --factory-startup --python blender_natalie_retarget.py -- \
      --blend natalie_gnm_body_v4.blend --reference nat-two.glb \
      --fit natalie_identity_fit.json --pack gnm_body_v4_template.npz \
      --out-dir OUT --renders-dir OUT

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie retarget walking running nla bake foot contact
"""

from __future__ import annotations

import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

# GNM control joint -> nat-two.glb bone. Same pairs as JOINT_MAP in
# fit_gnm_body_v4_to_reference.py; keep the two in sync.
JOINT_MAP = {
    "hips": "spine",
    "spine_1": "spine.001",
    "spine_2": "spine.002",
    "spine_3": "spine.003",
    "neck": "spine.004",
    "head": "spine.005",
    "left_shoulder": "shoulder.L",
    "left_arm": "upper_arm.L",
    "left_elbow": "forearm.L",
    "left_hand": "hand.L",
    "right_shoulder": "shoulder.R",
    "right_arm": "upper_arm.R",
    "right_elbow": "forearm.R",
    "right_hand": "hand.R",
    "left_leg": "thigh.L",
    "left_knee": "shin.L",
    "left_foot": "foot.L",
    "left_toe_base": "toe.L",
    "right_leg": "thigh.R",
    "right_knee": "shin.R",
    "right_foot": "foot.R",
    "right_toe_base": "toe.R",
}
CLIPS = ("Walking", "Running")
SOURCE_FPS = 30  # nat-two.glb samples both clips at 1/30 s.

# Relaxed hand: curl (radians) about GNM's local x, the axis the GNM hands
# fixture uses for a fist, per finger segment 1-3. Segment 4 is a tip joint.
RELAXED_CURL = {
    "thumb": (0.10, 0.15, 0.12),
    "index": (0.20, 0.30, 0.20),
    "middle": (0.25, 0.35, 0.22),
    "ring": (0.30, 0.40, 0.25),
    "pinky": (0.35, 0.45, 0.28),
}

CONTACT_HEIGHT_M = 0.03  # a foot is in contact when its sole is below 3 cm
FIX_THRESHOLD_M = 0.01


def gnm_axis_angle_to_blender(rotation) -> Quaternion:
    """GNM bone-aligned axis-angle (x, y, z=bone axis) -> Blender bone frame."""
    vector = Vector((float(rotation[0]), float(rotation[2]), float(-rotation[1])))
    angle = vector.length
    return Quaternion(vector.normalized(), angle) if angle > 1e-9 else Quaternion()


def hierarchy_order(rig, names):
    wanted = set(names)
    out = []

    def walk(bone):
        if bone.name in wanted:
            out.append(bone.name)
        for child in bone.children:
            walk(child)

    for bone in rig.data.bones:
        if bone.parent is None:
            walk(bone)
    return out


# ---------------------------------------------------------------- source rig


def import_source(path: str):
    """Import nat-two.glb at 30 fps so each source sample lands on a frame."""
    scene = bpy.context.scene
    old_fps, old_base = scene.render.fps, scene.render.fps_base
    scene.render.fps, scene.render.fps_base = SOURCE_FPS, 1.0
    before_objects, before_actions = set(bpy.data.objects), set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [o for o in bpy.data.objects if o not in before_objects]
    arm = next(o for o in imported if o.type == "ARMATURE")
    mesh = next(o for o in imported if o.type == "MESH" and o.parent is arm)
    for obj in imported:
        if obj not in (arm, mesh):
            bpy.data.objects.remove(obj, do_unlink=True)
    actions = {a.name: a for a in bpy.data.actions if a not in before_actions}
    ad = arm.animation_data
    for track in list(ad.nla_tracks):
        ad.nla_tracks.remove(track)
    ad.action = None
    arm.name, mesh.name = "SourceRig", "SourceNatalie"
    for clip, action in actions.items():
        # Free the clip names for the baked GNM actions.
        action.name = "Source" + clip
        action.use_fake_user = False
    scene.render.fps, scene.render.fps_base = old_fps, old_base
    return arm, mesh, actions


def set_action(obj, action) -> None:
    ad = obj.animation_data or obj.animation_data_create()
    ad.action = action
    if action is not None and getattr(ad, "action_slot", None) is None:
        slots = list(getattr(action, "slots", []))
        if slots:
            ad.action_slot = slots[0]


def action_frames(action) -> int:
    start, end = action.frame_range
    return int(round(end - start)) + 1


def sample_source(arm, action):
    """World matrices of every source bone, per frame."""
    set_action(arm, action)
    scene = bpy.context.scene
    start = int(round(action.frame_range[0]))
    frames = []
    for i in range(action_frames(action)):
        scene.frame_set(start + i)
        frames.append({pb.name: arm.matrix_world @ pb.matrix for pb in arm.pose.bones})
    return frames


def source_rest(arm):
    return {b.name: arm.matrix_world @ b.matrix_local for b in arm.data.bones}


# --------------------------------------------------------------- target pose


def apply_fit_pose(rig, fit, pack_names):
    """Fit pose plus a relaxed hand on the control bones; returns local quats."""
    local = {}
    for j, name in enumerate(pack_names):
        q = gnm_axis_angle_to_blender(fit["rotations"][j])
        parts = name.split("_")
        if len(parts) == 4 and parts[1] == "hand" and parts[2] in RELAXED_CURL:
            segment = int(parts[3])
            if segment <= 3:
                curl = RELAXED_CURL[parts[2]][segment - 1]
                q = q @ gnm_axis_angle_to_blender((curl, 0.0, 0.0))
        local[name] = q
        pb = rig.pose.bones[name]
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = q
        pb.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    # Translation is stored in GNM's Y-up frame, which is NatalieRig's
    # armature space (the object carries the Y-up -> Z-up rotation).
    offset = Vector(fit["translation"])
    return local, offset


def leg_length_world(points) -> float:
    return sum((points[i + 1] - points[i]).length for i in range(len(points) - 1))


def build_retarget_action(rig, name, src_frames, src_rest, fit_local, fit_matrix, fit_offset, ratio):
    """Key the control bones of `rig` from sampled source frames.

    `fit_matrix` holds each control bone's armature-space matrix in the fit
    pose (without the fit translation, which `fit_offset` carries).
    """
    names = hierarchy_order(rig, list(fit_local))
    bones = rig.data.bones
    rig_world = rig.matrix_world
    rig_rot_inv = rig_world.to_3x3().inverted()
    rel = {}
    for n in names:
        b = bones[n]
        rel[n] = (b.parent.matrix_local.inverted() @ b.matrix_local) if b.parent else b.matrix_local.copy()

    # Rest offset per mapped pair: W_src_rest^-1 * W_gnm_fit (world rotations).
    offsets = {}
    for g, s in JOINT_MAP.items():
        w_fit = rig_world.to_3x3() @ fit_matrix[g].to_3x3()
        offsets[g] = src_rest[s].to_3x3().inverted() @ w_fit

    root_src = JOINT_MAP["hips"]
    root_rest = src_rest[root_src].translation
    hips_fit = fit_matrix["hips"].translation + fit_offset

    action = bpy.data.actions.new(name + "_raw")
    set_action(rig, action)
    previous = {}
    for frame, pose in enumerate(src_frames):
        world = {}
        for n in names:
            b = bones[n]
            parent = world.get(b.parent.name) if b.parent else None
            if n == "hips":
                disp = rig_rot_inv @ (pose[root_src].translation - root_rest)
                head = hips_fit + ratio * disp
                base = Matrix.Translation(head)
            else:
                base = parent @ rel[n]
                head = base.translation
            if n in JOINT_MAP:
                rot = rig_rot_inv @ (pose[JOINT_MAP[n]].to_3x3() @ offsets[n])
                world[n] = Matrix.Translation(head) @ rot.to_4x4()
            else:
                world[n] = base @ fit_local[n].to_matrix().to_4x4()
        for n in names:
            b = bones[n]
            if b.parent:
                local = (world[b.parent.name] @ rel[n]).inverted() @ world[n]
            else:
                local = rel[n].inverted() @ world[n]
            q = local.to_quaternion().normalized()
            if n in previous:
                q.make_compatible(previous[n])
            previous[n] = q
            pb = rig.pose.bones[n]
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=n)
            if n == "hips":
                pb.location = local.translation
                pb.keyframe_insert("location", frame=frame, group=n)
    return action


# ------------------------------------------------------- pelvis correction


def pelvis_height_correction(rig, action, frames, drop_m):
    """Lower (or raise) the hips by a constant `drop_m` metres on every frame.

    A constant shift keeps the source's hip bob and stride; it only moves the
    planted sole onto the ground plane.
    """
    set_action(rig, action)
    scene = bpy.context.scene
    hips = rig.pose.bones["hips"]
    # hips.location lives in the hips bone's rest frame, under the rig's
    # object rotation.
    to_local = (rig.matrix_world.to_3x3() @ rig.data.bones["hips"].matrix_local.to_3x3()).inverted()
    shift = to_local @ Vector((0.0, 0.0, -drop_m))
    for f in range(frames):
        scene.frame_set(f)
        hips.location = hips.location + shift
        hips.keyframe_insert("location", frame=f, group="hips")


LOCK_VERTICAL_SPEED_M = 0.015  # planted: sole moves less than 1.5 cm/frame vertically
FOOT_CHAINS = {"left": ("left_leg", "left_knee", "left_foot"), "right": ("right_leg", "right_knee", "right_foot")}


def lock_weights(data, src_data):
    """Planted phases per side and their lock weights.

    A phase is a run of frames whose sole (in the retarget or the source) is
    within CONTACT_HEIGHT_M of the clip's floor and that holds at least one frame moving less than
    LOCK_VERTICAL_SPEED_M vertically, so a brief touch on the way through a
    swing is not locked. Phase frames get weight 1; the two frames after a
    phase get 2/3 and 1/3 so the foot eases back to its own swing in the air.
    Frames wrap: the clips loop."""
    masks, soles = contact_mask(data)
    src_masks = contact_mask(src_data)[0]
    weights = {}
    for side, own in masks.items():
        # Planted in either rig: the source's planted frames are where its
        # belt speed is measured.
        contact = own | src_masks[side]
        sole = soles[side]
        n = len(sole)
        still = np.abs(sole - np.roll(sole, 1)) < LOCK_VERTICAL_SPEED_M
        w = np.zeros(n)
        if contact.all():
            w[:] = 1.0
        elif contact.any():
            start = int(np.flatnonzero(~contact)[0])
            run = []
            for i in range(1, n + 1):
                f = (start + i) % n
                if contact[f]:
                    run.append(f)
                    continue
                if run and still[run].any():
                    w[run] = 1.0
                    for step, ease in ((1, 2 / 3), (2, 1 / 3)):
                        g = (run[-1] + step) % n
                        if not contact[g]:
                            w[g] = max(w[g], ease)
                run = []
        weights[side] = w
    return weights


def lock_targets(weights, data, src_data):
    """Per side and frame, the horizontal ankle and toe targets while planted
    (ankle x, y, toe x, y).

    Each planted phase is anchored at the retarget's own ankle on the phase's
    first frame and then moves exactly as the source ankle moves, so the lock
    removes slide without pulling the foot onto the source rig's joint."""
    targets = {}
    for side, w in weights.items():
        n = len(w)
        ret = np.hstack([data[side]["ankleXY"], data[side]["toeXY"]])
        src = np.hstack([src_data[side]["ankleXY"], src_data[side]["toeXY"]])
        start = int(np.flatnonzero(w == 0)[0]) if (w == 0).any() else 0
        side_targets = {}
        anchor = None
        for i in range(n):
            f = (start + i) % n
            if w[f] <= 0:
                anchor = None
                continue
            if anchor is None:
                anchor = ret[f] - src[f]
            side_targets[f] = src[f] + anchor
        targets[side] = side_targets
    return targets


def foot_lock(rig, action, frames, weights, targets):
    """Two-bone IK on GNM's leg so each planted ankle follows its horizontal
    target at its own height, then a turn of the foot about the ankle so the
    toe joint follows its target. Keys the leg, knee
    and foot control bones of `action`."""
    set_action(rig, action)
    scene = bpy.context.scene
    view_layer = bpy.context.view_layer
    world = rig.matrix_world
    to_arm = world.inverted()
    previous = {}
    for f in range(frames):
        for side, (thigh, shin, foot) in FOOT_CHAINS.items():
            w = float(weights[side][f])
            if w <= 0.0:
                continue
            scene.frame_set(f)
            pt, ps, pf = (rig.pose.bones[b] for b in (thigh, shin, foot))
            mt, ms, mf = pt.matrix.copy(), ps.matrix.copy(), pf.matrix.copy()
            h, k, a = mt.translation, ms.translation, mf.translation
            want = targets[side][f]
            a_world = world @ a
            t_world = Vector((float(want[0]), float(want[1]), a_world.z))
            toe_bone = rig.pose.bones[f"{side}_toe_base"]
            toe_world = world @ toe_bone.head
            toe_want = Vector((float(want[2]), float(want[3]), toe_world.z))
            t = to_arm @ (a_world.lerp(t_world, w))
            l1, l2 = (k - h).length, (a - k).length
            to_t = t - h
            d = min(max(to_t.length, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
            direction = to_t.normalized()
            t = h + direction * d
            normal = (k - h).cross(a - k)
            normal = (normal - direction * normal.dot(direction)).normalized()
            alpha = math.acos(max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
            side_axis = normal.cross(direction)
            candidates = [h + l1 * (math.cos(alpha) * direction + s * math.sin(alpha) * side_axis) for s in (1, -1)]
            k_new = min(candidates, key=lambda c: (c - k).length)
            r1 = (k - h).rotation_difference(k_new - h)
            r2 = (r1 @ (a - k)).rotation_difference(t - k_new)
            pt.matrix = Matrix.Translation(h) @ (r1.to_matrix() @ mt.to_3x3()).to_4x4()
            view_layer.update()
            ps.matrix = Matrix.Translation(k_new) @ ((r2 @ r1).to_matrix() @ ms.to_3x3()).to_4x4()
            view_layer.update()
            pf.matrix = Matrix.Translation(t) @ mf.to_3x3().to_4x4()
            view_layer.update()
            # Turn the foot about the ankle so the toe joint follows its own
            # horizontal target too, keeping the foot's length.
            ankle_w = world @ pf.head
            toe_now = world @ toe_bone.head - ankle_w
            toe_goal = toe_now.lerp(toe_want - ankle_w, w)
            horizontal = Vector((toe_goal.x, toe_goal.y, 0.0))
            vertical_sq = toe_now.length_squared - horizontal.length_squared
            if vertical_sq > 0.0:
                toe_goal = horizontal + Vector((0.0, 0.0, math.copysign(math.sqrt(vertical_sq), toe_now.z)))
                turn = (world.to_3x3().inverted() @ toe_now).rotation_difference(world.to_3x3().inverted() @ toe_goal)
                pf.matrix = Matrix.Translation(pf.matrix.translation) @ (turn.to_matrix() @ pf.matrix.to_3x3()).to_4x4()
                view_layer.update()
            for pb in (pt, ps, pf):
                q = pb.rotation_quaternion.copy()
                if pb.name in previous:
                    q.make_compatible(previous[pb.name])
                pb.rotation_quaternion = q
                previous[pb.name] = q
                pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
    return {side: int((w == 1.0).sum()) for side, w in weights.items()}


# -------------------------------------------------------------------- baking


def bake(rig, raw_action, name, frames, controls):
    set_action(rig, raw_action)
    scene = bpy.context.scene
    view_layer = bpy.context.view_layer
    for obj in view_layer.objects:
        obj.select_set(False)
    view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    wanted = set(controls)
    for pb in rig.pose.bones:
        flag = pb.name in wanted
        if hasattr(pb, "select"):
            pb.select = flag
        else:
            pb.bone.select = flag
    bpy.ops.nla.bake(
        frame_start=0, frame_end=frames - 1, step=1, only_selected=True,
        visual_keying=True, clear_constraints=False, clear_parents=False,
        use_current_action=False, clean_curves=False, bake_types={"POSE"},
        channel_types={"LOCATION", "ROTATION", "SCALE"},
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    baked = rig.animation_data.action
    baked.name = name
    bpy.data.actions.remove(raw_action)
    return baked


# ------------------------------------------------------------------- metrics


def foot_vertex_sets(nat, side):
    groups = {g.name: g.index for g in nat.vertex_groups}
    foot, toe = groups[f"{side}_foot"], groups[f"{side}_toe_base"]
    foot_ids, toe_ids = [], []
    for v in nat.data.vertices:
        for g in v.groups:
            if g.group == foot and g.weight > 0.2:
                foot_ids.append(v.index)
            elif g.group == toe and g.weight > 0.2:
                toe_ids.append(v.index)
    return np.array(foot_ids), np.array(toe_ids)


def world_vertices(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    co = np.empty(len(mesh.vertices) * 3, np.float64)
    mesh.vertices.foreach_get("co", co)
    evaluated.to_mesh_clear()
    mw = np.array(obj.matrix_world)
    return co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]


def measure(arm, mesh, action, joints, sets, controls=None):
    """Foot heights, joint tracks and per-frame rotation jumps for one clip.

    `joints` maps side -> (ankle bone, toe bone) on `arm`. `sets` maps side ->
    (heel vertex ids, toe vertex ids) on `mesh`, the same indices for both
    rigs because both meshes are nat-two's mesh.
    """
    set_action(arm, action)
    scene = bpy.context.scene
    n = action_frames(action)
    start = int(round(action.frame_range[0]))
    data = {side: {"heel": [], "toe": [], "ankleXY": [], "toeXY": []} for side in joints}
    quats = []
    names = controls or [pb.name for pb in arm.pose.bones]
    for i in range(n):
        scene.frame_set(start + i)
        verts = world_vertices(mesh)
        for side, (ankle, toe) in joints.items():
            heel_ids, toe_ids = sets[side]
            data[side]["heel"].append(float(verts[heel_ids, 2].min()))
            data[side]["toe"].append(float(verts[toe_ids, 2].min()))
            a = arm.matrix_world @ arm.pose.bones[ankle].head
            t = arm.matrix_world @ arm.pose.bones[toe].head
            data[side]["ankleXY"].append((a.x, a.y))
            data[side]["toeXY"].append((t.x, t.y))
        quats.append({nm: arm.pose.bones[nm].matrix_basis.to_quaternion() for nm in names})
    jump, jump_at = 0.0, None
    for i in range(1, n):
        for nm in names:
            angle = math.degrees(quats[i][nm].rotation_difference(quats[i - 1][nm]).angle)
            angle = min(angle, 360.0 - angle)
            if angle > jump:
                jump, jump_at = angle, (nm, i)
    loop = max(min(math.degrees(quats[0][nm].rotation_difference(quats[-1][nm]).angle),
                   360 - math.degrees(quats[0][nm].rotation_difference(quats[-1][nm]).angle)) for nm in names)
    return data, jump, jump_at, loop


def contact_mask(data):
    """Per side, frames whose sole is within CONTACT_HEIGHT_M of the clip's
    lowest sole. Relative to the clip's own floor, so nat-two's clips (which
    float 1.7-1.8 cm) and the grounded retarget count the same frames."""
    soles = {side: np.minimum(np.array(d["heel"]), np.array(d["toe"])) for side, d in data.items()}
    floor = min(float(v.min()) for v in soles.values())
    return {side: v < floor + CONTACT_HEIGHT_M for side, v in soles.items()}, soles


def contact_stats(data, ratio=1.0, reference=None):
    out = {}
    masks, soles = contact_mask(data)
    for side, d in data.items():
        heel, toe = np.array(d["heel"]), np.array(d["toe"])
        sole = soles[side]
        contact = masks[side]
        speeds = []
        rel = []
        # Belt speed is compared on the source's planted frames, so both rigs
        # are measured over the same frames.
        speed_mask = contact_mask(reference)[0][side] if reference is not None else contact
        for key in ("ankleXY", "toeXY"):
            xy = np.array(d[key])
            v = np.linalg.norm(np.diff(xy, axis=0), axis=1)
            both = contact[1:] & contact[:-1]
            on_source = speed_mask[1:] & speed_mask[:-1]
            speeds.append(float(v[on_source].max()) if on_source.any() else 0.0)
            if reference is not None:
                rxy = np.array(reference[side][key])
                dv = np.diff(xy, axis=0) - ratio * np.diff(rxy, axis=0)
                rel.append(float(np.linalg.norm(dv, axis=1)[both].max()) if both.any() else 0.0)
        out[side] = {
            "contactFrames": int(contact.sum()),
            "maxContactSpeedCmPerFrame": round(100 * max(speeds), 2),
            "minHeelCm": round(100 * float(heel.min()), 2),
            "minToeCm": round(100 * float(toe.min()), 2),
            "contact": contact.tolist(),
            "sole": sole.tolist(),
        }
        if reference is not None:
            out[side]["maxSlideVsSourceCmPerFrame"] = round(100 * max(rel), 2)
    return out


def summarize(stats):
    sides = [s for s in stats.values()]
    result = {
        "maxContactSpeedCmPerFrame": max(s["maxContactSpeedCmPerFrame"] for s in sides),
        "minFootHeightCm": min(min(s["minHeelCm"], s["minToeCm"]) for s in sides),
    }
    if "maxSlideVsSourceCmPerFrame" in sides[0]:
        result["maxSlideVsSourceCmPerFrame"] = max(s["maxSlideVsSourceCmPerFrame"] for s in sides)
    return result


GNM_HINGES = {
    "left_knee": ("left_leg", "left_knee", "left_foot", ("right_leg", "left_leg")),
    "right_knee": ("right_leg", "right_knee", "right_foot", ("right_leg", "left_leg")),
    "left_elbow": ("left_arm", "left_elbow", "left_hand", None),
    "right_elbow": ("right_arm", "right_elbow", "right_hand", None),
}
SRC_HINGES = {
    "left_knee": ("thigh.L", "shin.L", "foot.L", ("thigh.R", "thigh.L")),
    "right_knee": ("thigh.R", "shin.R", "foot.R", ("thigh.R", "thigh.L")),
    "left_elbow": ("upper_arm.L", "forearm.L", "hand.L", None),
    "right_elbow": ("upper_arm.R", "forearm.R", "hand.R", None),
}


def hinge_report(arm, action, hinges):
    """Knee pops and elbow flips.

    Knees: signed flexion in the pelvis's sagittal plane; a pop is a knee that
    bends backwards (below -5 degrees). Elbows: a flip is the bend plane's
    normal turning more than 90 degrees in one frame while the elbow is bent
    more than 15 degrees. Also reports the largest per-frame change of the
    bend angle.
    """
    set_action(arm, action)
    scene = bpy.context.scene
    n = action_frames(action)
    start = int(round(action.frame_range[0]))
    tracks = {k: [] for k in hinges}
    for i in range(n):
        scene.frame_set(start + i)
        for key, (a, b, c, pelvis) in hinges.items():
            pa, pb_, pc = (arm.matrix_world @ arm.pose.bones[x].head for x in (a, b, c))
            u, v = pb_ - pa, pc - pb_
            angle = math.degrees(u.angle(v))
            normal = u.cross(v)
            if pelvis:
                # Right hip -> left hip. With the character facing forward,
                # natural knee flexion (shin behind thigh) gives a bend-plane
                # normal along this axis.
                right, left = (arm.matrix_world @ arm.pose.bones[x].head for x in pelvis)
                angle *= 1.0 if normal.dot(left - right) >= 0 else -1.0
            tracks[key].append((angle, normal.normalized() if normal.length > 1e-6 else Vector()))
    out = {}
    for key, track in tracks.items():
        angles = [t[0] for t in track]
        steps = [abs(angles[i] - angles[i - 1]) for i in range(1, n)]
        flips = sum(1 for i in range(1, n) if abs(track[i][0]) > 15 and abs(track[i - 1][0]) > 15
                    and track[i][1].dot(track[i - 1][1]) < 0)
        out[key] = {"bendDegRange": [round(min(angles), 1), round(max(angles), 1)],
                    "maxBendStepDeg": round(max(steps), 1),
                    "planeFlips": flips,
                    "pops": sum(1 for a in angles if a < -5.0)}
    set_action(arm, None)
    return out


# ------------------------------------------------------------------- renders

FILMSTRIP = {"Walking": (0, 8, 16, 24), "Running": (0, 5, 10, 15)}
FRONT_FRAME = {"Walking": 8, "Running": 6}
FILE_STEM = {"Walking": "walk", "Running": "run"}


def _ortho_camera(name, location, target, scale):
    data = bpy.data.cameras.get(name) or bpy.data.cameras.new(name)
    data.type, data.ortho_scale = "ORTHO", scale
    obj = bpy.data.objects.get(name) or bpy.data.objects.new(name, data)
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (target - location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = obj
    return obj


def _label(text, location, rotation, size=0.07):
    curve = bpy.data.curves.new("Label", "FONT")
    curve.body, curve.size, curve.align_x = text, size, "CENTER"
    obj = bpy.data.objects.new("Label", curve)
    obj.location, obj.rotation_euler = location, rotation
    mat = bpy.data.materials.get("LabelWhite") or bpy.data.materials.new("LabelWhite")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    emit = nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = (1, 1, 1, 1)
    out = nodes.new("ShaderNodeOutputMaterial")
    mat.node_tree.links.new(emit.outputs[0], out.inputs[0])
    curve.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _ground():
    mesh = bpy.data.meshes.new("Ground")
    size = 3.0
    mesh.from_pydata([(-size, -size, 0), (size, -size, 0), (size, size, 0), (-size, size, 0)], [], [(0, 1, 2, 3)])
    obj = bpy.data.objects.new("Ground", mesh)
    mat = bpy.data.materials.new("GroundGrey")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.32, 0.32, 0.34, 1)
    bsdf.inputs["Roughness"].default_value = 0.9
    mesh.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _render(path, resolution):
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def _load_pixels(path):
    image = bpy.data.images.load(path)
    w, h = image.size
    pixels = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(h, w, 4)  # rows bottom-up


def _save_pixels(pixels, path):
    h, w = pixels.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    image.pixels.foreach_set(np.ascontiguousarray(pixels, np.float32).reshape(-1))
    image.filepath_raw, image.file_format = path, "PNG"
    image.save()
    bpy.data.images.remove(image)
    return path


def render_all(rig, nat, src_arm, src_mesh, src_actions, out_dir):
    """Side-view filmstrips (source above, retarget below) and a front view
    per clip, 900x900 EEVEE, on a ground plane at z = 0."""
    baked_actions = {clip: bpy.data.actions[clip] for clip in CLIPS}
    os.makedirs(out_dir, exist_ok=True)
    tmp = os.path.join(out_dir, "_cells")
    os.makedirs(tmp, exist_ok=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.film_transparent = False
    rig.hide_render = src_arm.hide_render = True
    ground = _ground()
    paths = {}
    for clip in CLIPS:
        set_action(rig, baked_actions[clip])
        set_action(src_arm, src_actions[clip])
        frames = FILMSTRIP[clip]
        cell_w, cell_h = 450, 900
        # Ten degrees above the horizon so the ground plane and shadows show.
        # The trailing leg reaches further back (+y) than the leading one.
        _ortho_camera("RetargetSide", Vector((4.0, 0.08, 1.65)), Vector((0.0, 0.08, 0.95)), 2.2)
        rows = []
        for who, mesh in (("source", src_mesh), ("retarget", nat)):
            cells = []
            for f in frames:
                scene.frame_set(f)
                src_mesh.hide_render, nat.hide_render = mesh is not src_mesh, mesh is not nat
                label = _label(f"{who} {clip} f{f}", Vector((1.0, 0.0, 1.97)), (math.pi / 2, 0, math.pi / 2), 0.065)
                cell = _render(os.path.join(tmp, f"{clip}_{who}_{f:02d}.png"), (cell_w, cell_h))
                bpy.data.objects.remove(label, do_unlink=True)
                cells.append(_load_pixels(cell))
            rows.append(np.concatenate(cells, axis=1))
        # Pixel rows run bottom-up: put the source strip on top.
        sheet = np.concatenate([rows[1], rows[0]], axis=0)
        h, w = sheet.shape[:2]
        sheet = sheet.reshape(h // 2, 2, w // 2, 2, 4).mean(axis=(1, 3))
        pad = np.zeros((900, 900, 4), np.float32)
        pad[..., 3] = 1.0
        pad[:, :] = sheet[0:1, 0:1]
        y0, x0 = (900 - sheet.shape[0]) // 2, (900 - sheet.shape[1]) // 2
        pad[y0:y0 + sheet.shape[0], x0:x0 + sheet.shape[1]] = sheet
        paths[f"{clip}Contact"] = _save_pixels(pad, os.path.join(out_dir, f"natalie_{FILE_STEM[clip]}_contact.png"))

        # Front view: source on the left of the frame, retarget on the right.
        f = FRONT_FRAME[clip]
        scene.frame_set(f)
        src_mesh.hide_render = nat.hide_render = False
        src_arm.location.x -= 0.5
        rig.location.x += 0.5
        _ortho_camera("RetargetFront", Vector((0.0, -4.0, 1.58)), Vector((0.0, 0.0, 0.88)), 2.1)
        labels = [_label(f"source f{f}", Vector((-0.5, -1.0, 1.85)), (math.pi / 2, 0, 0)),
                  _label(f"retarget f{f}", Vector((0.5, -1.0, 1.85)), (math.pi / 2, 0, 0))]
        scene.frame_set(f)
        paths[f"{clip}Front"] = _render(os.path.join(out_dir, f"natalie_{FILE_STEM[clip]}_front.png"), (900, 900))
        for label in labels:
            bpy.data.objects.remove(label, do_unlink=True)
        src_arm.location.x += 0.5
        rig.location.x -= 0.5
    set_action(rig, None)
    set_action(src_arm, None)
    bpy.data.objects.remove(ground, do_unlink=True)
    for name in ("RetargetSide", "RetargetFront"):
        if name in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    rig.hide_render = False
    for name in os.listdir(tmp):
        os.remove(os.path.join(tmp, name))
    os.rmdir(tmp)
    return {k: os.path.basename(v) for k, v in paths.items()}


# --------------------------------------------------------------------- entry


def add_walk_run(rig, nat, reference_glb, fit_json, joint_names, log=print):
    """Add baked `Walking` and `Running` actions to `rig`.

    `joint_names` is the pack's 64 control joints in pack order, the order of
    the fit's rotations. Returns (report, source armature, source mesh,
    source actions); the caller removes the source objects when done.
    """
    with open(fit_json, encoding="utf-8") as stream:
        fit = json.load(stream)
    order = [str(n) for n in joint_names]
    if len(fit["rotations"]) != len(order) or any(n not in rig.pose.bones for n in order):
        raise RuntimeError("fit rotations do not match the rig's control joints")
    set_action(rig, None)
    scene = bpy.context.scene
    scene.render.fps, scene.render.fps_base = SOURCE_FPS, 1.0

    src_arm, src_mesh, src_actions = import_source(reference_glb)
    rest = source_rest(src_arm)

    fit_local, fit_offset = apply_fit_pose(rig, fit, order)
    fit_matrix = {n: rig.pose.bones[n].matrix.copy() for n in order}
    rig_world = rig.matrix_world
    gnm_leg = np.mean([leg_length_world([rig_world @ rig.pose.bones[f"{s}_{j}"].head for j in ("leg", "knee", "foot")])
                       for s in ("left", "right")])
    src_leg = np.mean([leg_length_world([rest[f"{j}.{s}"].translation for j in ("thigh", "shin", "foot")])
                       for s in ("L", "R")])
    ratio = float(gnm_leg / src_leg)

    sets = {}
    for side in ("left", "right"):
        foot_ids, toe_ids = foot_vertex_sets(nat, side)
        sets[side] = (foot_ids, toe_ids)
    gnm_joints = {"left": ("left_foot", "left_toe_base"), "right": ("right_foot", "right_toe_base")}
    src_joints = {"left": ("foot.L", "toe.L"), "right": ("foot.R", "toe.R")}

    report = {"sourceFps": SOURCE_FPS, "legLengthRatio": round(ratio, 4),
              "fitTranslationArmatureSpace": [round(v, 4) for v in fit_offset],
              "boneMap": JOINT_MAP, "relaxedFingerCurlRad": RELAXED_CURL, "clips": {}}
    controls_in_order = hierarchy_order(rig, list(fit_local))
    set_action(src_arm, None)
    for pb in src_arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    rest_verts = world_vertices(src_mesh)
    rest_sole = float(min(rest_verts[np.concatenate(sets[s]), 2].min() for s in sets))
    report["sourceRestSoleCm"] = round(100 * rest_sole, 2)
    for clip in CLIPS:
        src_action = src_actions[clip]
        frames = action_frames(src_action)
        src_frames = sample_source(src_arm, src_action)
        src_data, src_jump, src_jump_at, src_loop = measure(src_arm, src_mesh, src_action, src_joints, sets,
                                                            [b.name for b in src_arm.data.bones])
        set_action(src_arm, None)

        raw = build_retarget_action(rig, clip, src_frames, rest, fit_local, fit_matrix, fit_offset, ratio)
        baked = bake(rig, raw, clip, frames, controls_in_order)
        data, jump, jump_at, loop = measure(rig, nat, baked, gnm_joints, sets, controls_in_order)
        src_stats = contact_stats(src_data)
        # In-place clips: the source's planted feet are the reference track,
        # unscaled (the leg ratio only scales the root's displacement).
        stats = contact_stats(data, 1.0, src_data)
        before = {"retarget": summarize(stats), "maxRotationJumpDeg": round(jump, 2),
                  "maxRotationJumpAt": list(jump_at) if jump_at else None, "loopErrorDeg": round(loop, 3)}
        fixes = []
        lowest = summarize(stats)["minFootHeightCm"] / 100.0 - rest_sole
        if abs(lowest) > FIX_THRESHOLD_M:
            # The lowest sole over the clip floats above (or sinks below) the
            # rest-pose sole height: shift the hips so it touches the ground.
            raw = baked.copy()
            raw.name = clip + "_raw"
            pelvis_height_correction(rig, raw, frames, lowest)
            bpy.data.actions.remove(baked)
            baked = bake(rig, raw, clip, frames, controls_in_order)
            data, jump, jump_at, loop = measure(rig, nat, baked, gnm_joints, sets, controls_in_order)
            stats = contact_stats(data, 1.0, src_data)
            fixes.append({"pelvisHeightCorrectionCm": round(-100 * lowest, 2)})
        # Foot lock: planted ankles follow the source ankle's horizontal track.
        raw = baked.copy()
        raw.name = clip + "_raw"
        weights = lock_weights(data, src_data)
        locked = foot_lock(rig, raw, frames, weights, lock_targets(weights, data, src_data))
        bpy.data.actions.remove(baked)
        baked = bake(rig, raw, clip, frames, controls_in_order)
        data, jump, jump_at, loop = measure(rig, nat, baked, gnm_joints, sets, controls_in_order)
        stats = contact_stats(data, 1.0, src_data)
        fixes.append({"footLockPlantedFrames": locked})
        final = summarize(stats)
        if final["maxSlideVsSourceCmPerFrame"] > 0.05 or final["minFootHeightCm"] < -0.1:
            raise RuntimeError(f"{clip}: foot lock left {final['maxSlideVsSourceCmPerFrame']} cm/frame slide, "
                               f"lowest sole {final['minFootHeightCm']} cm")
        hinges = hinge_report(rig, baked, GNM_HINGES)
        src_hinges = hinge_report(src_arm, src_action, SRC_HINGES)
        set_action(src_arm, None)
        baked.use_fake_user = True
        set_action(rig, None)
        report["clips"][clip] = {
            "frames": frames,
            "sourceFrames": frames,
            "seconds": round((frames - 1) / SOURCE_FPS, 4),
            "sourceLoops": src_loop < 0.5,
            "loops": loop < 0.5,
            "source": {**summarize(src_stats), "maxRotationJumpDeg": round(src_jump, 2),
                       "maxRotationJumpAt": list(src_jump_at) if src_jump_at else None,
                       "loopErrorDeg": round(src_loop, 3)},
            "retargetBeforeFixes": before,
            "retarget": {**summarize(stats), "maxRotationJumpDeg": round(jump, 2),
                         "maxRotationJumpAt": list(jump_at) if jump_at else None, "loopErrorDeg": round(loop, 3)},
            "fixes": fixes,
            "hinges": {"source": src_hinges, "retarget": hinges},
            "perSide": {s: {k: v for k, v in stats[s].items() if k not in ("contact", "sole")} for s in stats},
            "sourcePerSide": {s: {k: v for k, v in src_stats[s].items() if k not in ("contact", "sole")}
                              for s in src_stats},
        }
        log(clip, json.dumps(report["clips"][clip]["retarget"]))

    # Leave the rig in its bind pose with no active action.
    for pb in rig.pose.bones:
        if pb.name in fit_local:
            pb.rotation_quaternion = Quaternion()
            pb.location = (0.0, 0.0, 0.0)
    return report, src_arm, src_mesh, src_actions


def parse_args() -> dict:
    if "RETARGET_ARGS" in globals():
        return dict(globals()["RETARGET_ARGS"])
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return {k.lstrip("-").replace("-", "_"): v for k, v in zip(argv[::2], argv[1::2])}


def main() -> None:
    args = parse_args()
    started = time.time()
    out = args["out_dir"]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=args["blend"])
    rig, nat = bpy.data.objects["NatalieRig"], bpy.data.objects["Natalie"]
    joint_names = [str(n) for n in np.load(args["pack"])["joint_names"]]
    report, src_arm, src_mesh, src_actions = add_walk_run(rig, nat, args["reference"], args["fit"], joint_names)
    if args.get("renders_dir"):
        report["renders"] = render_all(rig, nat, src_arm, src_mesh, src_actions, args["renders_dir"])
    remove_source(src_arm, src_mesh, src_actions)
    export = args.get("export", "1") != "0"
    if export:
        expected = {clip: world_deltas(rig, bpy.data.actions[clip]) for clip in CLIPS}
        glb = os.path.join(out, "natalie_gnm_body_v4.glb")
        report["glb"] = export_glb(rig, nat, glb)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "natalie_gnm_body_v4_anim.blend"))
    if export:
        # Clears the scene: run last.
        report["glbReimport"] = verify_glb(glb, expected)
    report["seconds"] = round(time.time() - started, 1)
    with open(os.path.join(out, "retarget_report.json"), "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
    print("RETARGET_REPORT", json.dumps({k: v for k, v in report.items() if k != "boneMap"}))


def world_deltas(arm, action):
    """Per frame, each bone's world rotation relative to its rest and its
    world head. Rotation deltas do not depend on bone-axis conventions, so a
    re-imported glTF armature compares directly against the Blender rig."""
    set_action(arm, action)
    scene = bpy.context.scene
    rest = {b.name: (arm.matrix_world @ b.matrix_local).to_quaternion() for b in arm.data.bones}
    frames = []
    for f in range(action_frames(action)):
        scene.frame_set(f)
        frames.append({pb.name: ((arm.matrix_world @ pb.matrix).to_quaternion() @ rest[pb.name].inverted(),
                                 (arm.matrix_world @ pb.matrix).translation.copy()) for pb in arm.pose.bones})
    set_action(arm, None)
    return frames


def _angle(a, b):
    degrees = math.degrees(a.rotation_difference(b).angle)
    return min(degrees, 360.0 - degrees)


def verify_glb(path, expected):
    """Re-import the GLB into an empty scene and check both clips."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps, scene.render.fps_base = SOURCE_FPS, 1.0
    bpy.ops.import_scene.gltf(filepath=path)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    ad = arm.animation_data or arm.animation_data_create()
    for track in list(ad.nla_tracks):
        ad.nla_tracks.remove(track)
    result = {"joints": len(arm.data.bones), "animations": sorted(a.name for a in bpy.data.actions)}
    for clip, want in expected.items():
        action = bpy.data.actions[clip]
        got = world_deltas(arm, action)
        rot = max(_angle(got[f][n][0], want[f][n][0]) for f in range(len(want)) for n in want[f])
        pos = max((got[f][n][1] - want[f][n][1]).length for f in range(len(want)) for n in want[f])
        result[clip] = {
            "frames": len(got),
            "bonesCompared": len(want[0]),
            "maxRotationErrorDeg": round(rot, 4),
            "maxPositionErrorMm": round(1000 * pos, 4),
            "loopRotationDeg": round(max(_angle(got[0][n][0], got[-1][n][0]) for n in got[0]), 4),
            "loopPositionMm": round(1000 * max((got[0][n][1] - got[-1][n][1]).length for n in got[0]), 4),
        }
    return result


def stack_clips(rig) -> None:
    """One NLA track per clip, so glTF's NLA_TRACKS mode exports each track
    as an animation with the track's name."""
    ad = rig.animation_data or rig.animation_data_create()
    ad.action = None
    for track in list(ad.nla_tracks):
        ad.nla_tracks.remove(track)
    for clip in CLIPS:
        track = ad.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, 0, bpy.data.actions[clip])
        strip.name = clip


def remove_source(src_arm, src_mesh, src_actions) -> None:
    for obj in (src_mesh, src_arm):
        bpy.data.objects.remove(obj, do_unlink=True)
    for action in src_actions.values():
        bpy.data.actions.remove(action)


def add_clips_for_build(rig, nat, reference_glb, fit_json, joint_names):
    """Entry point for blender_build_natalie_gnm.py: bake both clips, drop the
    imported source rig and stack the clips for a glTF NLA_TRACKS export."""
    report, src_arm, src_mesh, src_actions = add_walk_run(rig, nat, reference_glb, fit_json, joint_names)
    remove_source(src_arm, src_mesh, src_actions)
    stack_clips(rig)
    return report


def export_glb(rig, nat, path):
    stack_clips(rig)
    for obj in bpy.data.objects:
        obj.select_set(obj in (rig, nat))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_animations=True,
        export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_frame_range=False,
        export_morph=True, export_morph_normal=False, export_morph_animation=False,
        export_skins=True, export_def_bones=False, export_all_influences=True, export_apply=False,
    )
    return {"file": os.path.basename(path), "bytes": os.path.getsize(path)}


if __name__ == "__main__" and not os.environ.get("GNM_BLENDER_LIBRARY"):
    main()
