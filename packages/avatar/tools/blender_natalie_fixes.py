"""Corrections applied to Natalie on the GNM Body v4 rig, after binding.

blender_build_natalie_gnm.py calls apply() once Nat is bound to the rig and
before it renders or exports. Each step fixes a defect measured by
natalie_defect_sweep.py; docs/verification/natalie-gnm-body-v4/defects_report.json
lists the numbers before and after.

1. Four influences per vertex. The transfer keeps eight; three.js reads only
   JOINTS_0/WEIGHTS_0, so a fifth weight in JOINTS_1 is dropped at runtime and
   the vertex's weights stop summing to 1.
2. Smooth normals across UV seams. Nat's mesh is 1,711 UV islands with
   37,603 vertices duplicated along their seams. The build cleared her custom
   normals, so Blender computed normals per island and each seam showed as
   a shading break, the jaw included. Coincident vertices now share one
   normal. (The transfer's unposed normals are no fix: on the face they sit
   14 degrees off the bind geometry at the median.)
2b. Normal map without island lean. The source bake tilts each UV island its
   own way, which rendered as light and dark squares on her cheeks, chin and
   upper lip (nat-two.glb shows them too). level_normal_map() keeps the
   detail finer than 12 texels and drops the rest, island by island.
3. Expressions stop at the hair. The transfer's hair test (head-bound and over
   15 mm off GNM's skin) misses hairline braids and cornrows close to the
   scalp, so brow and jaw keys dragged them. Deltas are zero on dark hair
   islands and fade in over 8 mm of skin around them.
4. Texture budget. The base colour was an 8192 px PNG (50 MB, 256 MB of GPU
   memory uncompressed, above the 4096 px limit of many phone GPUs). It is
   resized to 4096 px; the build exports JPEG.
5. Ground contact. With no clip playing Natalie stood in GNM's bind pose
   with her soles 11.26 cm under the floor: the build never applied the
   fit's translation (8.54 cm up), and unposing the fit's leg rotations
   drops her feet another 2.72 cm. Bones, mesh and shape keys move up by
   the measured sole height so the bind-pose sole sits at z = 0. The
   Walking/Running retarget (blender_natalie_retarget.py) adds the fit's
   translation to the hips itself, so the build hands it a copy of the fit
   whose translation has this shift taken off; the clips' hips stay where
   they were and are not raised twice.
6. Twist helpers for the runtime. Blender drives the 24 twist helpers and the
   four `_untwisted` bones with drivers that glTF cannot carry. The driver
   table goes on the rig as `gnm_twist_helpers` (exported as glTF extras) and
   src/gnm/body-v4-contract.ts evaluates it in three.js.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie fixes weights normals expression hair ground texture twist
"""

from __future__ import annotations

import json
import os
import re

import bpy
import numpy as np
from mathutils import Vector

MAX_INFLUENCES = 4
HAIR_FADE_M = 0.008
TEXTURE_MAX_PX = 4096


def hair_mask(co: np.ndarray, albedo: np.ndarray) -> np.ndarray:
    """Hair vertices on the head, per vertex: dark texels (max channel under
    0.15; her skin texels are 0.3 and up) above the chin line (y > 1.38 m in
    GNM's bind frame), except the face front (z >= 0.075 m, y <= 1.54 m) where
    brows, lashes and painted irises are dark too. UV islands mix skin and
    hair (one island holds the right half of her face and the braids beside
    it), so the test cannot be per island."""
    value = albedo.max(1)
    front = (co[:, 2] >= 0.075) & (co[:, 1] <= 1.54)
    return (value < 0.15) & (co[:, 1] > 1.38) & ~front


def limit_influences(nat) -> dict:
    n = len(nat.data.vertices)
    before = max(len(v.groups) for v in nat.data.vertices)
    dropped = np.zeros(n)
    for v in nat.data.vertices:
        ws = sorted((g.weight for g in v.groups), reverse=True)
        dropped[v.index] = sum(ws[MAX_INFLUENCES:]) / max(sum(ws), 1e-12)
    bpy.context.view_layer.objects.active = nat
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj is nat)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=MAX_INFLUENCES)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    after = max(len(v.groups) for v in nat.data.vertices)
    return {"maxInfluencesBefore": before, "maxInfluencesAfter": after,
            "maxMassMoved": round(float(dropped.max()), 5)}


def weld_normals(nat, max_angle_deg: float = 60.0) -> dict:
    """Share one normal across vertices that the UV split left at the same
    position. Blender computes normals per UV island, so each seam showed as
    a shading break. Hard edges the source meant to keep (coincident vertices
    whose normals differ by more than max_angle_deg) stay split."""
    mesh = nat.data
    n = len(mesh.vertices)
    co = np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    normals = np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3).astype(np.float64)
    key = np.round(co.reshape(-1, 3) / 1e-6).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    total = np.zeros((weld.max() + 1, 3))
    np.add.at(total, weld, normals)
    mean = total[weld] / np.maximum(np.linalg.norm(total[weld], axis=1, keepdims=True), 1e-12)
    share = np.einsum("ij,ij->i", mean, normals) > np.cos(np.radians(max_angle_deg))
    shared = np.where(share[:, None], mean, normals)
    counts = np.bincount(weld)
    seam = counts[weld] > 1
    mesh.normals_split_custom_set_from_vertices(shared.tolist())
    mesh.update()
    return {"seamVertices": int(seam.sum()), "welded": int((seam & share).sum()),
            "keptHard": int((seam & ~share).sum()), "maxAngleDeg": max_angle_deg}


def stop_expressions_at_hair(nat, hair: np.ndarray, co: np.ndarray) -> dict:
    keys = nat.data.shape_keys.key_blocks
    if not hair.any():
        return {"hairVertices": 0}
    from mathutils.kdtree import KDTree
    tree = KDTree(int(hair.sum()))
    for i, p in zip(np.flatnonzero(hair), co[hair]):
        tree.insert(p.tolist(), int(i))
    tree.balance()
    basis = np.empty(len(co) * 3, np.float32)
    keys[0].data.foreach_get("co", basis)
    basis = basis.reshape(-1, 3)
    moved = np.zeros(len(co), bool)
    for k in keys[1:]:
        c = np.empty(len(co) * 3, np.float32)
        k.data.foreach_get("co", c)
        moved |= np.abs(c.reshape(-1, 3) - basis).max(1) > 0
    gain = np.ones(len(co), np.float32)
    for i in np.flatnonzero(moved):
        _, _, dist = tree.find(co[i].tolist())
        gain[i] = 0.0 if hair[i] else min(dist / HAIR_FADE_M, 1.0)
    touched = np.flatnonzero(moved & (gain < 1.0))
    for k in keys[1:]:
        c = np.empty(len(co) * 3, np.float32)
        k.data.foreach_get("co", c)
        c = c.reshape(-1, 3)
        c[touched] = basis[touched] + (c[touched] - basis[touched]) * gain[touched, None]
        k.data.foreach_set("co", c.reshape(-1))
    return {"hairVertices": int(hair.sum()), "attenuatedVertices": int(len(touched)),
            "zeroedHairVertices": int((moved & hair).sum())}


def hold_painted_eyes(rig, nat, co: np.ndarray, sclera_share: float = 0.1) -> dict:
    """Keep the painted iris and sclera still under eye and brow keys.

    Nat's eyes are painted on two or three 10-12 mm triangles each; GNM's eye
    keys moved those vertices and dragged the painted iris up to 5.5 mm at
    slider 2.5. Triangles within 20 mm of each eye joint whose base colour is
    over 10% sclera (bright, unsaturated), and vertices in front of the eye
    within 7 mm of its axis (the iris), hold still in every eye-region key
    and in `pupils`; their one-ring neighbours get half. The
    lid and brow skin around them keeps its motion."""
    mesh = nat.data
    image = next(n for n in mesh.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED") \
        .inputs["Base Color"].links[0].from_node.image
    width, height = image.size
    px = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(height, width, 4)[..., :3]
    tri, loops, _ = mesh_islands(mesh)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    to_arm = np.array((rig.matrix_world.inverted() @ nat.matrix_world).to_3x3())
    arm_co = co @ to_arm.T
    a, b = np.meshgrid(np.linspace(0, 1, 9), np.linspace(0, 1, 9))
    keep = a + b <= 1
    a, b = a[keep], b[keep]
    held = np.zeros(len(co), bool)
    for side in ("left", "right"):
        eye = np.array(rig.data.bones[side + "_eye"].head_local)
        centre = arm_co[tri].mean(1)
        near = np.flatnonzero((np.linalg.norm(centre - eye, axis=1) < 0.02) & (centre[:, 2] > eye[2] - 0.004))
        for t in near:
            p = uv[loops[t]] * [width, height]
            q = p[0] * a[:, None] + p[1] * b[:, None] + p[2] * (1 - a - b)[:, None]
            c = px[np.clip(q[:, 1].astype(int), 0, height - 1), np.clip(q[:, 0].astype(int), 0, width - 1)]
            if ((c.min(1) > 0.45) & (c.max(1) - c.min(1) < 0.15)).mean() > sclera_share:
                held[tri[t]] = True
        # The iris itself is dark, so its vertices are found by place: in
        # front of the eye joint, within 7 mm of its axis.
        rel = arm_co - eye
        held |= (np.hypot(rel[:, 0], rel[:, 1]) < 0.007) & (rel[:, 2] > 0.0) & (rel[:, 2] < 0.025)
    # Coincident seam copies hold together.
    key = np.round(co / 1e-6).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    held = np.isin(weld, weld[held])
    ring = np.zeros(len(co), bool)
    ring[tri[held[tri].any(1)].reshape(-1)] = True
    ring = np.isin(weld, weld[ring]) & ~held
    gain = np.ones(len(co), np.float32)
    gain[ring] = 0.5
    gain[held] = 0.0
    keys = mesh.shape_keys.key_blocks
    basis = np.empty(len(co) * 3, np.float32)
    keys[0].data.foreach_get("co", basis)
    basis = basis.reshape(-1, 3)
    changed = 0
    for k in keys[1:]:
        if "_eye_region_" not in k.name and k.name != "pupils":
            continue
        c = np.empty(len(co) * 3, np.float32)
        k.data.foreach_get("co", c)
        c = c.reshape(-1, 3)
        c = basis + (c - basis) * gain[:, None]
        k.data.foreach_set("co", c.reshape(-1))
        changed += 1
    return {"heldVertices": int(held.sum()), "halfVertices": int(ring.sum()), "keys": changed}


def mesh_islands(mesh) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Connected components of the triangle mesh. glTF split Nat at every UV
    seam, so these are her UV islands. Returns (triangle vertex ids, triangle
    loop ids, island id per triangle)."""
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    tri = np.empty(count * 3, np.int32)
    mesh.loop_triangles.foreach_get("vertices", tri)
    loops = np.empty(count * 3, np.int32)
    mesh.loop_triangles.foreach_get("loops", loops)
    tri, loops = tri.reshape(-1, 3), loops.reshape(-1, 3)
    label = np.arange(len(mesh.vertices))
    edges = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]]])
    while True:
        low = np.minimum(label[edges[:, 0]], label[edges[:, 1]])
        new = label.copy()
        np.minimum.at(new, edges[:, 0], low)
        np.minimum.at(new, edges[:, 1], low)
        new = new[new]
        if (new == label).all():
            break
        label = new
    _, island = np.unique(label, return_inverse=True)
    return tri, loops, island.reshape(-1)[tri[:, 0]]


def _loop_frames(mesh) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per-loop normal, tangent and bitangent sign (MikkTSpace, as Blender's
    and three.js's normal-map shading use)."""
    mesh.calc_tangents()
    n = len(mesh.loops)
    nor, tan, sign = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32), np.empty(n, np.float32)
    mesh.loops.foreach_get("normal", nor)
    mesh.loops.foreach_get("tangent", tan)
    mesh.loops.foreach_get("bitangent_sign", sign)
    mesh.free_tangents()
    return nor.reshape(-1, 3), tan.reshape(-1, 3), sign


def _texel_triangles(mesh, width: int, height: int):
    """For each covered texel: its triangle and barycentric weights, from a
    lattice finer than a texel (the last sample to land on a texel wins)."""
    tri, loops, _ = mesh_islands(mesh)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    corners = uv.reshape(-1, 2)[loops] * np.array([width, height])
    longest = np.max(np.linalg.norm(corners - np.roll(corners, 1, axis=1), axis=2), axis=1)
    steps = np.clip(np.ceil(longest * 1.5).astype(int) + 1, 2, 400)
    owner = np.full(height * width, -1, np.int32)
    bary = np.zeros((height * width, 2), np.float32)
    for s in np.unique(steps):
        sel = np.flatnonzero(steps == s)
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1))
        keep = (i + j) <= s
        a, b = i[keep] / s, j[keep] / s
        pts = (corners[sel, 0, None] * a[None, :, None] + corners[sel, 1, None] * b[None, :, None]
               + corners[sel, 2, None] * (1 - a - b)[None, :, None])
        x = np.clip(pts[..., 0].astype(int), 0, width - 1)
        y = np.clip(pts[..., 1].astype(int), 0, height - 1)
        flat = (y * width + x).reshape(-1)
        owner[flat] = np.repeat(sel, len(a))
        bary[flat] = np.stack([np.tile(a, len(sel)), np.tile(b, len(sel))], 1)
    return tri, loops, owner, bary


def level_normal_map(nat, source_frames, smooth_passes: int = 2) -> dict:
    """Re-express Nat's normal map against her welded normals, without the
    lean each UV island of the source bake carries.

    The bake was made against per-island normals and leans each island its
    own way, so islands rendered as light and dark squares on her cheeks,
    chin and upper lip (nat-two.glb shows them too) and, once the normals
    were welded, as lines along island borders. Every texel is decoded to a
    world-space normal with the frames the bake was made for
    (source_frames: per-island normals), the low-frequency part of that
    normal field is measured per vertex and averaged across UV seams, and a
    rotation per vertex takes it onto the welded normal. The rotation is
    interpolated across each triangle, so detail inside a triangle stays as
    baked, and the result is re-encoded against the welded frames."""
    mesh = nat.data
    node = next(n for n in mesh.materials[0].node_tree.nodes if n.bl_idname == "ShaderNodeNormalMap")
    image = node.inputs["Color"].links[0].from_node.image
    width, height = image.size
    px = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    tri, loops, owner, bary = _texel_triangles(mesh, width, height)
    covered = np.flatnonzero(owner >= 0)
    t = owner[covered]
    w = np.empty((len(covered), 3), np.float32)
    w[:, :2] = bary[covered]
    w[:, 2] = 1.0 - w[:, 0] - w[:, 1]
    lp = loops[t]

    def frame(frames):
        nor, tan, sign = frames
        n = np.einsum("tk,tkc->tc", w, nor[lp])
        tg = np.einsum("tk,tkc->tc", w, tan[lp])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        tg -= np.sum(tg * n, axis=1, keepdims=True) * n
        tg /= np.maximum(np.linalg.norm(tg, axis=1, keepdims=True), 1e-12)
        bt = np.cross(n, tg) * sign[lp[:, 0], None]
        return n, tg, bt

    m = px[covered, :3] * 2.0 - 1.0
    n_s, t_s, b_s = frame(source_frames)
    world = t_s * m[:, :1] + b_s * m[:, 1:2] + n_s * m[:, 2:3]
    world /= np.maximum(np.linalg.norm(world, axis=1, keepdims=True), 1e-12)
    del n_s, t_s, b_s
    # Low-frequency normal per vertex: barycentric-weighted mean of its texels,
    # shared across seam copies, then smoothed over the welded mesh.
    nv = len(mesh.vertices)
    co = np.empty(nv * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    _, weld = np.unique(np.round(co.reshape(-1, 3) / 1e-6).astype(np.int64), axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    k = int(weld.max()) + 1
    low = np.zeros((k, 3))
    vt = weld[tri[t]]
    for c in range(3):
        np.add.at(low, vt[:, c], world * w[:, c:c + 1])
    edges = np.unique(np.sort(np.concatenate([weld[tri[:, [0, 1]]], weld[tri[:, [1, 2]]], weld[tri[:, [2, 0]]]]), axis=1), axis=0)
    for _ in range(smooth_passes):
        acc = low.copy()
        np.add.at(acc, edges[:, 0], low[edges[:, 1]])
        np.add.at(acc, edges[:, 1], low[edges[:, 0]])
        low = acc
    low /= np.maximum(np.linalg.norm(low, axis=1, keepdims=True), 1e-12)
    vnor = np.empty(nv * 3, np.float32)
    mesh.vertices.foreach_get("normal", vnor)
    target = np.zeros((k, 3))
    np.add.at(target, weld, vnor.reshape(-1, 3))
    target /= np.maximum(np.linalg.norm(target, axis=1, keepdims=True), 1e-12)
    # Rotation vector per welded vertex taking low onto target.
    axis = np.cross(low, target)
    sin = np.linalg.norm(axis, axis=1, keepdims=True)
    angle = np.arctan2(sin, np.sum(low * target, axis=1, keepdims=True))
    rotvec = axis / np.maximum(sin, 1e-12) * angle
    rv = np.einsum("tk,tkc->tc", w, rotvec[vt])
    ang = np.linalg.norm(rv, axis=1, keepdims=True)
    ax = rv / np.maximum(ang, 1e-12)
    cos, sn = np.cos(ang), np.sin(ang)
    world = world * cos + np.cross(ax, world) * sn + ax * np.sum(ax * world, axis=1, keepdims=True) * (1 - cos)
    n_w, t_w, b_w = frame(_loop_frames(mesh))
    out = np.stack([np.sum(world * t_w, 1), np.sum(world * b_w, 1), np.sum(world * n_w, 1)], 1)
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)
    before = np.degrees(angle[:, 0])
    px[covered, :3] = out * 0.5 + 0.5
    # Padding: copy the nearest covered texel outward so filtering at
    # island borders reads the island's own corrected values.
    grid = px.reshape(height, width, 4)
    filled = (owner >= 0).reshape(height, width)
    for _ in range(16):
        if filled.all():
            break
        for axis_, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(filled, shift, axis=axis_)
            take = near & ~filled
            grid[take] = np.roll(grid, shift, axis=axis_)[take]
            filled |= take
    image.pixels.foreach_set(grid.reshape(-1))
    image.pack()
    return {"image": image.name, "coveredTexels": int(len(covered)),
            "vertexLowFrequencyTiltDeg": {"p50": round(float(np.percentile(before, 50)), 2),
                                          "p90": round(float(np.percentile(before, 90)), 2),
                                          "max": round(float(before.max()), 2)}}


def shrink_textures(nat) -> dict:
    out = []
    for mat in nat.data.materials:
        for node in mat.node_tree.nodes:
            image = getattr(node, "image", None)
            if node.type != "TEX_IMAGE" or image is None:
                continue
            w, h = image.size
            if max(w, h) > TEXTURE_MAX_PX:
                scale = TEXTURE_MAX_PX / max(w, h)
                image.scale(int(w * scale), int(h * scale))
                image.pack()
            out.append({"image": image.name, "from": [w, h], "to": list(image.size)})
    return {"images": out}


DRIVER_RE = re.compile(
    r"^\s*(?P<scale>[-+0-9.e]+)\s*\*\s*atan2\(\s*(?P<ax>[-+0-9.e]+)\s*\*\s*qx\s*\+\s*(?P<ay>[-+0-9.e]+)"
    r"\s*\*\s*qy\s*\+\s*(?P<az>[-+0-9.e]+)\s*\*\s*qz\s*,\s*qw\s*\)\s*$")


def ground(rig, nat) -> float:
    """Raise bones, mesh and shape keys so the lowest foot vertex in the bind
    pose sits at height 0 (armature +Y, world +Z). Returns the shift in m."""
    groups = {g.name: g.index for g in nat.vertex_groups}
    feet = {groups[n] for n in ("left_foot", "right_foot", "left_toe_base", "right_toe_base")}
    ids = [v.index for v in nat.data.vertices if any(g.group in feet and g.weight > 0.2 for g in v.groups)]
    co = np.empty(len(nat.data.vertices) * 3, np.float32)
    nat.data.vertices.foreach_get("co", co)
    shift = -float(co.reshape(-1, 3)[ids, 1].min())
    delta = np.array([0.0, shift, 0.0], np.float32)
    for key in nat.data.shape_keys.key_blocks:
        k = np.empty(len(co), np.float32)
        key.data.foreach_get("co", k)
        key.data.foreach_set("co", (k.reshape(-1, 3) + delta).reshape(-1))
    nat.data.vertices.foreach_set("co", (co.reshape(-1, 3) + delta).reshape(-1))
    nat.data.update()
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in rig.data.edit_bones:
        bone.head.y += shift
        bone.tail.y += shift
    bpy.ops.object.mode_set(mode="OBJECT")
    rig["gnm_ground_offset_m"] = shift
    return shift


def fit_for_clips(fit_path: str, shift: float, out_dir: str) -> dict:
    """Copy of the identity fit for the retarget with the ground shift taken
    off its translation, so hips = bind head + translation stays unchanged."""
    with open(fit_path, encoding="utf-8") as fh:
        fit = json.load(fh)
    original = list(fit["translation"])
    fit["translation"] = [original[0], original[1] - shift, original[2]]
    path = os.path.join(out_dir, "natalie_identity_fit.grounded.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(fit, fh)
    return {"path": path, "translation": original, "clipTranslation": fit["translation"]}


def twist_table(rig) -> dict:
    """Read every helper driver back into data glTF can carry."""
    helpers = []
    for fc in rig.animation_data.drivers:
        m = re.match(r'pose\.bones\["(.+)"\]\.rotation_euler', fc.data_path)
        if not m or fc.array_index != 1:
            continue
        drv = fc.driver
        parsed = DRIVER_RE.match(drv.expression)
        if not parsed:
            raise RuntimeError(f"unexpected twist driver on {m.group(1)}: {drv.expression}")
        ax, ay, az = (float(parsed.group(k)) for k in ("ax", "ay", "az"))
        helpers.append({
            "bone": m.group(1),
            "driver": drv.variables[0].targets[0].bone_target,
            # glTF joints keep Blender's bone-local frame (checked by
            # verify_gnm_twist_three.mjs), so the axis needs no conversion.
            "axis": [ax, ay, az],
            # angle = factor * atan2(axis . q.xyz, q.w), as in the driver.
            "factor": float(parsed.group("scale")),
        })
    helpers.sort(key=lambda h: h["bone"])
    # The helper turns about its own bone axis, local Y.
    rig["gnm_twist_helpers"] = json.dumps(
        {"version": 1, "frame": "gltf", "rotationAxis": [0.0, 1.0, 0.0], "helpers": helpers})
    return {"helpers": len(helpers), "untwisted": sorted(h["bone"] for h in helpers if h["bone"].endswith("_untwisted"))}


def vertex_albedo(nat, size: int = 1024) -> np.ndarray:
    """Per-vertex base colour, sampled from a small copy of the texture at
    each vertex's UVs (averaged over its corners)."""
    mat = nat.data.materials[0]
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    image = bsdf.inputs["Base Color"].links[0].from_node.image
    small = image.copy()
    small.scale(size, size)
    px = np.empty(size * size * 4, np.float32)
    small.pixels.foreach_get(px)
    bpy.data.images.remove(small)
    px = px.reshape(size, size, 4)[..., :3]
    mesh = nat.data
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) % 1.0
    loop_v = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", loop_v)
    xi = np.clip((uv[:, 0] * size).astype(int), 0, size - 1)
    yi = np.clip((uv[:, 1] * size).astype(int), 0, size - 1)
    colour = np.zeros((len(mesh.vertices), 3))
    count = np.zeros(len(mesh.vertices))
    np.add.at(colour, loop_v, px[yi, xi])
    np.add.at(count, loop_v, 1)
    return colour / np.maximum(count, 1)[:, None]


def smooth_jaw(rig, nat, albedo: np.ndarray, co: np.ndarray) -> dict:
    """Split the jaw and chin band once so the silhouette follows a curve.

    Nat's lower face is 10-12 mm triangles, so her jaw outline in
    three-quarter view showed its polygons. Every edge with both ends on
    skin in the band (below the mouth corners to under the chin, ear to
    ear, lips excluded so the lip-seam step sees her original mouth) gets a
    midpoint. The midpoint sits on the cubic Hermite curve between the two
    ends using their welded normals, so both copies of a UV-seam edge land
    on the same point and no crack opens. UVs, weights and every shape key
    are interpolated by BMesh; the curve offset is added to every key."""
    import bmesh
    to_arm = np.array((rig.matrix_world.inverted() @ nat.matrix_world).to_3x3())
    arm = co @ to_arm.T
    eye = (np.array(rig.data.bones["left_eye"].head_local) + np.array(rig.data.bones["right_eye"].head_local)) / 2
    rel = arm - eye
    skin = albedo.max(1) > 0.15
    mouth = (np.abs(rel[:, 0]) < 0.032) & (rel[:, 1] > -0.088) & (rel[:, 1] < -0.045)
    band = (skin & (rel[:, 1] < -0.05) & (rel[:, 1] > -0.16) & (np.abs(rel[:, 0]) < 0.085)
            & (rel[:, 2] > -0.11) & ~mouth)
    mesh = nat.data
    normals = np.empty(len(co) * 3, np.float32)
    mesh.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3).astype(np.float64)
    key = np.round(co / 1e-6).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True)
    weld = weld.reshape(-1)
    total = np.zeros((weld.max() + 1, 3))
    np.add.at(total, weld, normals)
    wn = total[weld] / np.maximum(np.linalg.norm(total[weld], axis=1, keepdims=True), 1e-12)
    n0 = len(co)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    edges = [e for e in bm.edges if band[e.verts[0].index] and band[e.verts[1].index]]
    # Hermite midpoint offset; symmetric in the two ends, so it does not
    # depend on edge direction or on which seam copy the edge belongs to.
    offsets = {}
    for e in edges:
        i, j = e.verts[0].index, e.verts[1].index
        d = co[j] - co[i]
        off = ((d - (d @ wn[i]) * wn[i]) - (d - (d @ wn[j]) * wn[j])) / 8.0
        offsets[tuple(np.round((co[i] + co[j]) / 2 / 1e-6).astype(np.int64))] = off
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
    shape_layers = list(bm.verts.layers.shape.values())
    bm.verts.ensure_lookup_table()
    moved = 0
    for v in bm.verts[n0:]:
        off = offsets.get(tuple(np.round(np.array(v.co) / 1e-6).astype(np.int64)))
        if off is None:
            continue
        off = Vector(off)
        v.co += off
        for layer in shape_layers:
            v[layer] += off
        moved += 1
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    limit_influences(nat)
    weld_normals(nat)
    return {"bandVertices": int(band.sum()), "splitEdges": len(edges), "newVertices": len(mesh.vertices) - n0,
            "curvedVertices": moved, "originalVertices": n0}


def _sibling(name: str):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, os.path.join(os.path.dirname(__file__), name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def apply(rig, nat, args: dict | None = None) -> dict:
    co = np.empty(len(nat.data.vertices) * 3, np.float32)
    nat.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    albedo = vertex_albedo(nat)
    influences = limit_influences(nat)
    source_frames = _loop_frames(nat.data)  # per-island normals the bake was made for
    report = {"influences": influences, "normals": weld_normals(nat)}
    report["normalMap"] = level_normal_map(nat, source_frames)
    report["expressionHair"] = stop_expressions_at_hair(nat, hair_mask(co, albedo), co)
    report["paintedEyes"] = hold_painted_eyes(rig, nat, co)
    # Braids and dark hair keep their own (braid lane) motion.
    report["correctives"] = _sibling("blender_natalie_correctives").add(rig, nat, albedo.max(1) < 0.15)
    report["textures"] = shrink_textures(nat)
    report["twist"] = twist_table(rig)
    bpy.context.view_layer.update()
    print("NATALIE_FIXES", json.dumps(report))
    return report


def finish(rig, nat, args: dict | None = None) -> dict:
    """Steps that change topology or placement. The build runs these after
    every step that reads Nat's original vertices in the bind frame (the
    lip seam among them) and before the Walking/Running retarget."""
    co = np.empty(len(nat.data.vertices) * 3, np.float32)
    nat.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    report = {"jaw": smooth_jaw(rig, nat, vertex_albedo(nat), co)}
    shift = ground(rig, nat)
    report["ground"] = {"shiftM": round(shift, 5)}
    if args is not None and args.get("fit"):
        report["ground"]["clipFit"] = fit_for_clips(args["fit"], shift, args["out_dir"])
        args["fit"] = report["ground"]["clipFit"]["path"]
    bpy.context.view_layer.update()
    print("NATALIE_FINISH", json.dumps(report))
    return report
