"""Dump nat-two.glb's rest mesh and rig for the GNM fit and rig transfer.

Writes one .npz in glTF axes (Y up, metres), in Blender's import vertex order,
which is the order blender_build_natalie_gnm.py sees when it imports the
same file:
- vertices, normals: Mesh0 at rest (no armature deformation);
- albedo: the baked texture sampled at each vertex's UVs (mean over loops);
- bone_names, bone_heads: the 28-bone original rig;
- group_names, weights: her original skin weights, one dense row per group;
- triangles: the mesh triangulated, for connectivity (braid splitting).

  blender -b --factory-startup --python blender_dump_reference.py -- \
    --reference nat-two.glb --out natalie_reference_dump.npz

nat-two.glb is read, never written.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: natalie reference dump rest mesh skin weights albedo
"""

from __future__ import annotations

import sys

import bpy
import numpy as np


def y_up(points: np.ndarray) -> np.ndarray:
    return np.stack([points[:, 0], points[:, 2], -points[:, 1]], axis=1)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = {k.lstrip("-").replace("-", "_"): v for k, v in zip(argv[::2], argv[1::2])}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args["reference"])
    nat = next(o for o in bpy.data.objects
               if o.type == "MESH" and o.parent and o.parent.type == "ARMATURE")
    arm = nat.parent
    mesh = nat.data
    world = np.array(nat.matrix_world, np.float64)
    n = len(mesh.vertices)

    co = np.empty(n * 3, np.float64)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]
    normals = np.empty(n * 3, np.float64)
    mesh.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3) @ np.linalg.inv(world[:3, :3])

    loop_vert = np.empty(len(mesh.loops), np.int64)
    mesh.loops.foreach_get("vertex_index", loop_vert)
    uv = np.empty(len(mesh.loops) * 2, np.float64)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    image = next(node.image for node in nat.active_material.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image)
    w, h = image.size
    pixels = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(h, w, 4)[..., :3]
    px = np.clip((uv[:, 0] % 1.0) * w, 0, w - 1).astype(np.int64)
    py = np.clip((uv[:, 1] % 1.0) * h, 0, h - 1).astype(np.int64)
    albedo = np.zeros((n, 3))
    np.add.at(albedo, loop_vert, pixels[py, px])
    albedo /= np.maximum(np.bincount(loop_vert, minlength=n), 1)[:, None]

    group_names = [g.name for g in nat.vertex_groups]
    weights = np.zeros((len(group_names), n), np.float32)
    for v in mesh.vertices:
        for g in v.groups:
            weights[g.group, v.index] = g.weight

    mesh.calc_loop_triangles()
    tris = np.empty(len(mesh.loop_triangles) * 3, np.int32)
    mesh.loop_triangles.foreach_get("vertices", tris)

    arm_world = np.array(arm.matrix_world, np.float64)
    bone_names = [b.name for b in arm.data.bones]
    heads = np.array([b.head_local for b in arm.data.bones], np.float64)
    heads = heads @ arm_world[:3, :3].T + arm_world[:3, 3]

    np.savez_compressed(
        args["out"],
        vertices=y_up(co).astype(np.float32),
        normals=y_up(normals).astype(np.float32),
        albedo=albedo.astype(np.float32),
        bone_names=np.asarray(bone_names),
        bone_heads=y_up(heads).astype(np.float32),
        group_names=np.asarray(group_names),
        weights=weights,
        triangles=tris.reshape(-1, 3),
    )
    print(f"dumped {n} vertices, {len(bone_names)} bones, {len(group_names)} groups")


main()
