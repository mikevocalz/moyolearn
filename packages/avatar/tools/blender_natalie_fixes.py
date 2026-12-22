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


def island_texels(mesh, width: int, height: int, gutter_px: int = 64) -> np.ndarray:
    """Island id per texel: each triangle is filled with a barycentric lattice
    finer than a texel, then ids grow gutter_px texels into the padding so
    filtering at island edges reads the island's own values."""
    _, loops, tri_island = mesh_islands(mesh)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    corners = uv.reshape(-1, 2)[loops] * np.array([width, height])
    longest = np.max(np.linalg.norm(corners - np.roll(corners, 1, axis=1), axis=2), axis=1)
    steps = np.clip(np.ceil(longest * 1.5).astype(int) + 1, 2, 400)
    ids = np.full((height, width), -1, np.int32)
    for s in np.unique(steps):
        sel = np.flatnonzero(steps == s)
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1))
        keep = (i + j) <= s
        a, b = i[keep] / s, j[keep] / s
        pts = (corners[sel, 0, None] * a[None, :, None] + corners[sel, 1, None] * b[None, :, None]
               + corners[sel, 2, None] * (1 - a - b)[None, :, None])
        x = np.clip(pts[..., 0].astype(int), 0, width - 1)
        y = np.clip(pts[..., 1].astype(int), 0, height - 1)
        ids[y, x] = np.repeat(tri_island[sel], pts.shape[1]).reshape(x.shape)
    grown = ids.copy()
    for _ in range(gutter_px):
        empty = grown < 0
        if not empty.any():
            break
        for axis, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(grown, shift, axis=axis)
            fill = empty & (near >= 0)
            grown[fill] = near[fill]
            empty &= ~fill
    return ids, grown


def _box(a: np.ndarray, r: int) -> np.ndarray:
    """Sum over a (2r+1)^2 window, zero outside, via cumulative sums."""
    for axis in (0, 1):
        c = np.cumsum(np.pad(a, [(r + 1, r) if ax == axis else (0, 0) for ax in range(a.ndim)]), axis=axis)
        n = a.shape[axis]
        a = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, np.arange(n), axis=axis)
    return a


def level_normal_map(nat, radius_px: int = 12) -> dict:
    """Keep only the fine detail of Nat's baked normal map.

    The source bake leans each UV island its own way (median 5 degrees, 10%
    of islands over 15) and ramps near island edges, so islands rendered as
    light and dark squares on her cheeks, chin and upper lip, and with smooth
    normals the edges show as lines. nat-two.glb shows the same squares in
    Blender; her base colour has none. Per island, the normal map is blurred
    over radius_px texels inside that island only, and every texel is
    rotated by the rotation that takes the blurred normal to straight out.
    Pores and creases finer than the radius stay as baked."""
    mat = nat.data.materials[0]
    node = next(n for n in mat.node_tree.nodes if n.bl_idname == "ShaderNodeNormalMap")
    image = node.inputs["Color"].links[0].from_node.image
    width, height = image.size
    px = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(height, width, 4)
    ids, grown = island_texels(nat.data, width, height)
    vec = px[..., :3] * 2.0 - 1.0
    out = vec.copy()
    before, after = [], []
    r = radius_px
    for island in range(int(grown.max()) + 1):
        ys, xs = np.nonzero(grown == island)
        if len(ys) == 0:
            continue
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        mask = (grown[y0:y1, x0:x1] == island).astype(np.float64)
        v = vec[y0:y1, x0:x1].astype(np.float64)
        low = _box(v * mask[..., None], r) / np.maximum(_box(mask, r), 1e-9)[..., None]
        low /= np.maximum(np.linalg.norm(low, axis=2, keepdims=True), 1e-12)
        axis = np.stack([low[..., 1], -low[..., 0], np.zeros(low.shape[:2])], -1)
        sin = np.linalg.norm(axis, axis=2, keepdims=True)
        axis /= np.maximum(sin, 1e-12)
        cos = low[..., 2:3]
        rot = v * cos + np.cross(axis, v) * sin + axis * np.sum(axis * v, axis=2, keepdims=True) * (1 - cos)
        rot /= np.maximum(np.linalg.norm(rot, axis=2, keepdims=True), 1e-12)
        sel = mask > 0
        out[y0:y1, x0:x1][sel] = rot[sel]
        core = ids[y0:y1, x0:x1] == island
        if core.sum() > 200:
            before.append(np.degrees(np.arccos(np.clip(low[core][:, 2], -1, 1))).mean())
            m = rot[core].mean(0)
            after.append(np.degrees(np.arccos(np.clip(m[2] / np.linalg.norm(m), -1, 1))))
    px[..., :3] = out * 0.5 + 0.5
    image.pixels.foreach_set(px.reshape(-1))
    image.pack()
    return {"image": image.name, "radiusPx": r, "islands": int(grown.max()) + 1,
            "meanLowFrequencyTiltDegP90": {"before": round(float(np.percentile(before, 90)), 2),
                                           "after": round(float(np.percentile(after, 90)), 2)}}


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


def apply(rig, nat, args: dict | None = None) -> dict:
    co = np.empty(len(nat.data.vertices) * 3, np.float32)
    nat.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    albedo = vertex_albedo(nat)
    report = {"influences": limit_influences(nat), "normals": weld_normals(nat),
              "normalMap": level_normal_map(nat)}
    report["expressionHair"] = stop_expressions_at_hair(nat, hair_mask(co, albedo), co)
    report["textures"] = shrink_textures(nat)
    report["twist"] = twist_table(rig)
    # Last: the hair step above uses bind-frame heights.
    shift = ground(rig, nat)
    report["ground"] = {"shiftM": round(shift, 5)}
    if args is not None and args.get("fit"):
        report["ground"]["clipFit"] = fit_for_clips(args["fit"], shift, args["out_dir"])
        args["fit"] = report["ground"]["clipFit"]["path"]
    bpy.context.view_layer.update()
    print("NATALIE_FIXES", json.dumps(report))
    return report
