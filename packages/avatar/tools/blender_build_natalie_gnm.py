"""Build Natalie on the GNM Body v4 rig in Blender, render it, export a GLB.

Inputs: nat-two.glb, the exporter pack (export_gnm_body_v4.py) and the
transfer output (transfer_gnm_rig_to_reference.py). Nat keeps her mesh, UVs,
material, hair and clothes; she gets the 92-bone GNM rig (88 deforming), all
383 GNM expressions as shape keys on her face. GNM's eyeballs, teeth and
tongue are left out: at the fitted identity they sit in front of Nat's painted
eyes and lips. nat-two.glb is read, never written.

  blender -b --factory-startup --python blender_build_natalie_gnm.py -- \
    --reference nat-two.glb --pack gnm_body_v4_template.npz \
    --transfer natalie_on_gnm.npz --out-dir OUT

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie blender build render glb
"""

from __future__ import annotations

import importlib.util
import json
import hashlib
import math
import os
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(
    globals().get("GNM_TOOLS_FILE") or globals().get("__file__") or "."))


def load_helpers():
    os.environ["GNM_BLENDER_LIBRARY"] = "1"
    spec = importlib.util.spec_from_file_location(
        "blender_gnm_body_v4", os.path.join(HERE, "blender_gnm_body_v4.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def add_shape_keys(obj, names, deltas_by_key, base):
    obj.shape_key_add(name="Basis", from_mix=False)
    flat = base.reshape(-1)
    for i, name in enumerate(names):
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", flat + deltas_by_key(i).reshape(-1))
        key.slider_min, key.slider_max = -5.0, 5.0


def build_natalie(h, args, pack, tr):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=args["reference"])
    imported = [o for o in bpy.data.objects if o not in before]
    nat = next(o for o in imported if o.type == "MESH" and o.parent and o.parent.type == "ARMATURE")
    for obj in imported:
        if obj is not nat:
            bpy.data.objects.remove(obj, do_unlink=True)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    nat.parent = None
    nat.matrix_world = Matrix.Identity(4)
    nat.modifiers.clear()
    nat.vertex_groups.clear()
    nat.name = nat.data.name = "Natalie"
    mesh = nat.data
    mesh.vertices.foreach_set("co", tr["nat_bind_vertices"].reshape(-1))
    if mesh.has_custom_normals:
        bpy.context.view_layer.objects.active = nat
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), bool))
    mesh.update()

    rows = h.deform_bone_names(pack)
    groups = [nat.vertex_groups.new(name=n) for n in rows]
    joints, values = tr["nat_weight_joints"], tr["nat_weight_values"]
    for v in range(len(joints)):
        for j, w in zip(joints[v], values[v]):
            if w > 1e-4:
                groups[int(j)].add([v], float(w), "REPLACE")

    base = tr["nat_bind_vertices"]
    face = tr["face_vertex_indices"]
    deltas = tr["face_expression_deltas"]

    def nat_delta(i):
        d = np.zeros_like(base)
        d[face] = deltas[i]
        return d

    add_shape_keys(nat, h.strings(pack["expression_names"]), nat_delta, base)
    return nat


def setup_eevee():
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = scene.render.resolution_y = 1200
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.2, 0.2, 0.22, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
    for name, rot, energy in (("Key", (55, 0, 35), 4.0), ("Fill", (65, 0, -50), 1.5), ("Rim", (110, 0, 180), 2.5)):
        light = bpy.data.lights.new(name, "SUN")
        light.energy = energy
        obj = bpy.data.objects.new(name, light)
        obj.rotation_euler = [math.radians(a) for a in rot]
        scene.collection.objects.link(obj)
    scene.view_settings.view_transform = "AgX"


def set_expression(objs, values):
    for obj in objs:
        keys = obj.data.shape_keys.key_blocks
        for k in keys[1:]:
            k.value = 0.0
        for name, value in values.items():
            keys[name].value = value


def main() -> None:
    args = dict(globals().get("NAT_ARGS") or {})
    out = args["out_dir"]
    os.makedirs(out, exist_ok=True)
    started = time.time()
    h = load_helpers()
    pack = dict(np.load(args["pack"]))
    tr = dict(np.load(args["transfer"]))
    pack["template_joint_positions"] = tr["bind_joint_positions"]
    names = h.strings(pack["joint_names"])
    expr_names = h.strings(pack["expression_names"])

    h.reset_scene()
    rig = h.build_armature(pack)
    rig.name = rig.data.name = "NatalieRig"
    rig.rotation_euler = (math.pi / 2, 0.0, 0.0)
    nat = build_natalie(h, args, pack, tr)
    for obj in (nat,):
        obj.parent = rig
        modifier = obj.modifiers.new("Armature", "ARMATURE")
        modifier.object = rig
    rig.data.display_type = "STICK"
    rig.show_in_front = True
    bpy.context.view_layer.update()

    setup_eevee()
    renders = {}
    h.camera("Cam", Vector((0, 0, 0.88)), 6.0, 0.0, 2.0)
    rig.hide_render = True
    renders["neutral"] = h.render(os.path.join(out, "natalie_neutral.png"))

    h.camera("Cam", Vector((0, 0, 1.56)), 3.0, 0.0, 0.34)
    first = {p: next(n for n in expr_names if n.startswith(p)) for p in ("lower_face_region", "left_eye_region", "right_eye_region")}
    lower = [n for n in expr_names if n.startswith("lower_face_region")]
    shots = {
        "face_neutral": {},
        "face_lower_000_pos": {lower[0]: 2.5},
        "face_lower_000_neg": {lower[0]: -2.5},
        "face_lower_001_pos": {lower[1]: 2.5},
        "face_eyes_000_pos": {first["left_eye_region"]: 2.5, first["right_eye_region"]: 2.5},
    }
    for label, values in shots.items():
        set_expression((nat,), values)
        renders[label] = h.render(os.path.join(out, f"natalie_{label}.png"))
    set_expression((nat,), {})

    fixtures = dict(np.load(args["fixtures"])) if args.get("fixtures") else None
    if fixtures is not None:
        h.camera("Cam", Vector((0, 0, 0.88)), 6.0, 0.0, 2.0)
        for label in ("hands", "extreme"):
            h.apply_fixture(rig, nat, names, fixtures[f"{label}_rotations"], np.zeros(len(expr_names)))
            renders[f"pose_{label}"] = h.render(os.path.join(out, f"natalie_pose_{label}.png"))
        h.apply_fixture(rig, nat, names, np.zeros((len(names), 3)), np.zeros(len(expr_names)))

    rig.hide_render = False
    for cam in [o for o in bpy.data.objects if o.type == "CAMERA"]:
        cam.hide_viewport = False
    blend = os.path.join(out, "natalie_gnm_body_v4.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend)

    for obj in bpy.data.objects:
        obj.select_set(obj in (rig, nat))
    bpy.context.view_layer.objects.active = rig
    glb = os.path.join(out, "natalie_gnm_body_v4.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb, export_format="GLB", use_selection=True, export_animations=False,
        export_morph=True, export_morph_normal=False, export_skins=True,
        export_def_bones=False, export_all_influences=True, export_apply=False,
    )
    motion_manifest = h.motion_runtime_manifest(pack)
    digest = hashlib.sha256()
    with open(glb, "rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    motion_manifest["glbSha256"] = digest.hexdigest()
    motion_manifest_path = os.path.join(out, "motion_runtime_manifest.json")
    with open(motion_manifest_path, "w", encoding="utf-8") as stream:
        json.dump(motion_manifest, stream, indent=2)

    report = {
        "blend": blend,
        "motionRuntimeManifest": motion_manifest_path,
        "glb": {"path": glb, "bytes": os.path.getsize(glb)},
        "natalie": {"vertices": len(nat.data.vertices), "shapeKeys": len(nat.data.shape_keys.key_blocks) - 1,
                     "deformGroups": len(nat.vertex_groups), "materials": [m.name for m in nat.data.materials]},
        "rigBones": len(rig.data.bones),
        "renders": renders,
        "seconds": round(time.time() - started, 1),
    }
    with open(os.path.join(out, "natalie_report.json"), "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
    globals()["result"] = report


main()
