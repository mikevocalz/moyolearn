"""Build, verify, render and export GNM Body v4 in Blender.

Runs inside Blender 4.5+ (tested on 5.2.3), either through the Blender MCP
`execute_blender_code_for_cli` tool or headless:

  blender -b --factory-startup --python blender_gnm_body_v4.py -- \
    --pack gnm_body_v4_template.npz --fixtures gnm_body_v4_fixtures.npz \
    --reference nat-two.glb --out-dir /path/to/out

Inputs come from export_gnm_body_v4.py and gnm_body_v4_fixtures.py. The
script never writes to the reference GLB; every output goes to --out-dir.

What it does:
1. Builds the 37,105-vertex quad mesh with UDIM UVs (tiles 1001-1007), the 53
   GNM semantic vertex groups (prefixed `gnm_region_`), and all 383 expression
   shape keys.
2. Builds a 92-bone armature (88 deforming): 64 control bones with each
   bone's Y axis on GNM's bone axis, the 24 swing/twist helpers, and four
   `<name>_untwisted` bones for the self-driven rows (left/right arm and leg),
   whose control bones do not deform. Each twist bone's driver computes GNM's
   twist angle, 2*atan2(v . a, w), from the driver bone's local quaternion and
   the followed joint's bone axis a, scaled by `twist_fraction`, or
   `twist_fraction - 1` when a joint drives itself.
3. Poses the rig with each GNM fixture and measures vertex error against the
   vertices GNM itself produced.
4. Renders neutral (beside the reference), expression, hands and extreme-pose
   evidence with Workbench.
5. Exports a GLB, re-imports it into an empty scene and checks joints, skin
   weights, morph targets, UV tiles and rest positions.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 blender armature twist helpers render export
"""

from __future__ import annotations

import json
import hashlib
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.kdtree import KDTree

SELF_TWIST_SUFFIX = "_untwisted"
REGION_PREFIX = "gnm_region_"


def parse_args() -> dict[str, str]:
    if "GNM_ARGS" in globals():
        return dict(globals()["GNM_ARGS"])
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    args = {}
    for key, value in zip(argv[::2], argv[1::2]):
        args[key.lstrip("-").replace("-", "_")] = value
    return args


def strings(array: np.ndarray) -> list[str]:
    return [str(value) for value in array]


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def gnm_to_blender_bone_basis(orientation: np.ndarray) -> Matrix:
    """GNM bone-aligned frame (x, y, z=bone axis) -> Blender bone (x, y=bone, z)."""
    x, y, z = (Vector(orientation[:, i].tolist()) for i in range(3))
    return Matrix((x, z, -y)).transposed()


def gnm_rotation_to_blender(rotation: np.ndarray) -> Quaternion:
    """Bone-aligned axis-angle (rx, ry, rz) expressed in the Blender bone frame."""
    vector = Vector((float(rotation[0]), float(rotation[2]), float(-rotation[1])))
    angle = vector.length
    if angle < 1e-9:
        return Quaternion()
    return Quaternion(vector.normalized(), angle)


def deform_bone_names(pack: dict[str, np.ndarray]) -> list[str]:
    names = strings(pack["deformation_joint_names"])
    control = pack["deformation_control_joint_indices"]
    driver = pack["deformation_twist_driver_indices"]
    result = []
    for row, name in enumerate(names):
        self_driven = row < len(control) and driver[row] == control[row] == row
        result.append(name + SELF_TWIST_SUFFIX if self_driven else name)
    return result


def motion_runtime_manifest(pack: dict[str, np.ndarray]) -> dict:
    """Emit the exact control/deformation mapping consumed by the Three runtime."""
    names = strings(pack["joint_names"])
    orientations = pack["bone_aligned_template_joint_orientations"]
    control = pack["deformation_control_joint_indices"]
    driver = pack["deformation_twist_driver_indices"]
    fraction = pack["deformation_twist_fractions"]
    deformation_names = deform_bone_names(pack)
    axes = []
    scales = []
    for row in range(len(deformation_names)):
        k = int(driver[row])
        if k < 0:
            axes.append([0.0, 1.0, 0.0])
            scales.append(0.0)
            continue
        followed = int(control[row])
        # Same basis conversion as gnm_to_blender_bone_basis above.
        orientation = orientations[k]
        x, y, z = (Vector(orientation[:, i].tolist()) for i in range(3))
        basis = Matrix((x, z, -y)).transposed()
        axis_world = Vector(orientations[followed][:, 2].tolist())
        axis_local = basis.transposed() @ axis_world
        if axis_local.length < 1e-8:
            raise RuntimeError(f"twist driver axis is degenerate at deformation row {row}")
        axis_local.normalize()
        is_self = k == followed == row
        axes.append([float(axis_local.x), float(axis_local.y), float(axis_local.z)])
        scales.append(2.0 * (float(fraction[row]) - float(is_self)))
    if len(names) != 64 or len(deformation_names) != 88 or names[0] != "hips":
        raise RuntimeError("GNM motion runtime manifest does not match the 64/88 rig contract")
    return {
        "schemaVersion": 1,
        "version": "4.0",
        "variant": "BODY",
        "rotationFrame": "BONE_ALIGNED",
        "coordinateFrame": "gltf-y-up",
        "rootTranslationUnits": "meters",
        "rootJointName": "hips",
        "identityDim": int(len(pack["identity_names"])),
        "expressionDim": int(len(pack["expression_names"])),
        "boneAlignedTemplateJointOrientations": orientations.tolist(),
        "controlJointNames": names,
        "deformationBoneNames": deformation_names,
        "deformationControlJointIndices": [int(value) for value in control],
        "deformationTwistDriverIndices": [int(value) for value in driver],
        "deformationTwistDriverAxes": axes,
        "deformationTwistAngleScales": scales,
    }


def build_mesh(pack: dict[str, np.ndarray]) -> bpy.types.Object:
    vertices = pack["vertices"]
    quads = pack["quads"].astype(np.int64)
    mesh = bpy.data.meshes.new("GNMBodyV4")
    mesh.vertices.add(len(vertices))
    mesh.vertices.foreach_set("co", vertices.reshape(-1))
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set("vertex_index", quads.reshape(-1))
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4))
    mesh.polygons.foreach_set("loop_total", np.full(len(quads), 4))
    uv = mesh.uv_layers.new(name="UDIM")
    uv.data.foreach_set("uv", pack["quad_uvs_udim"].reshape(-1))
    mesh.update(calc_edges=True)
    mesh.validate(verbose=False)
    mesh.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))

    obj = bpy.data.objects.new("GNMBodyV4", mesh)
    bpy.context.scene.collection.objects.link(obj)

    for name, weights in zip(strings(pack["vertex_group_names"]), pack["vertex_groups"]):
        group = obj.vertex_groups.new(name=REGION_PREFIX + name)
        for value in np.unique(weights[weights > 0]):
            group.add(np.flatnonzero(weights == value).tolist(), float(value), "REPLACE")

    for name, weights in zip(deform_bone_names(pack), pack["deformation_skinning_weights"]):
        group = obj.vertex_groups.new(name=name)
        for index in np.flatnonzero(weights > 0):
            group.add([int(index)], float(weights[index]), "REPLACE")

    obj.shape_key_add(name="Basis", from_mix=False)
    flat = vertices.reshape(-1)
    for name, basis in zip(strings(pack["expression_names"]), pack["expression_basis"]):
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", flat + basis.reshape(-1))
        key.slider_min, key.slider_max = -5.0, 5.0
    return obj


def build_armature(pack: dict[str, np.ndarray]) -> bpy.types.Object:
    names = strings(pack["joint_names"])
    parents = pack["joint_parent_indices"]
    positions = pack["template_joint_positions"]
    orientations = pack["bone_aligned_template_joint_orientations"]
    rows = deform_bone_names(pack)
    control = pack["deformation_control_joint_indices"]
    driver = pack["deformation_twist_driver_indices"]
    fraction = pack["deformation_twist_fractions"]

    lengths = []
    for j in range(len(names)):
        children = [k for k in range(len(names)) if parents[k] == j]
        axis = orientations[j][:, 2]
        along = [float(np.dot(positions[k] - positions[j], axis)) for k in children]
        along = [d for d in along if d > 1e-4]
        lengths.append(max(along) if along else 0.0)
    for j, length in enumerate(lengths):
        if length == 0.0:
            lengths[j] = 0.5 * lengths[parents[j]] if parents[j] >= 0 else 0.1

    data = bpy.data.armatures.new("GNMBodyV4Rig")
    rig = bpy.data.objects.new("GNMBodyV4Rig", data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    edit = data.edit_bones

    def place(bone: bpy.types.EditBone, j: int) -> None:
        basis = gnm_to_blender_bone_basis(orientations[j])
        matrix = basis.to_4x4()
        matrix.translation = Vector(positions[j].tolist())
        bone.length = lengths[j]
        bone.matrix = matrix

    for j, name in enumerate(names):
        bone = edit.new(name)
        bone.head, bone.tail = (0, 0, 0), (0, lengths[j], 0)
        place(bone, j)
    for j, name in enumerate(names):
        if parents[j] >= 0:
            edit[name].parent = edit[names[parents[j]]]

    helpers = []
    for row, bone_name in enumerate(rows):
        if driver[row] < 0:
            continue
        c = int(control[row])
        bone = edit.new(bone_name)
        bone.head, bone.tail = (0, 0, 0), (0, lengths[c], 0)
        place(bone, c)
        bone.parent = edit[names[c]]
        is_self = int(driver[row]) == c
        helpers.append(
            (bone_name, names[int(driver[row])], float(fraction[row]) - float(is_self), c)
        )
    bpy.ops.object.mode_set(mode="OBJECT")

    deforming = set(rows)
    for bone in data.bones:
        bone.use_deform = bone.name in deforming

    index_of = {name: j for j, name in enumerate(names)}
    for bone_name, driver_name, scale, followed in helpers:
        # GNM twist: 2*atan2(v . a, w) for the driver's local rotation (w, v),
        # with a = the followed control joint's bone axis. Express a in the
        # driver bone's Blender frame so the driver reads exact quaternion parts.
        k = index_of[driver_name]
        axis_world = Vector(orientations[followed][:, 2].tolist())
        axis = gnm_to_blender_bone_basis(orientations[k]).transposed() @ axis_world
        pose_bone = rig.pose.bones[bone_name]
        pose_bone.rotation_mode = "XYZ"
        drv = pose_bone.driver_add("rotation_euler", 1).driver
        drv.type = "SCRIPTED"
        for component in "WXYZ":
            variable = drv.variables.new()
            variable.name = "q" + component.lower()
            variable.type = "TRANSFORMS"
            target = variable.targets[0]
            target.id = rig
            target.bone_target = driver_name
            target.transform_type = "ROT_" + component
            target.rotation_mode = "QUATERNION"
            target.transform_space = "LOCAL_SPACE"
        dot = " + ".join(f"{axis[i]!r} * q{c}" for i, c in enumerate("xyz"))
        drv.expression = f"{2.0 * scale!r} * atan2({dot}, qw)"
        if not drv.is_simple_expression:
            raise RuntimeError(f"driver for {bone_name} needs Python auto-run")

    for pose_bone in rig.pose.bones:
        if pose_bone.name in names:
            pose_bone.rotation_mode = "QUATERNION"
    rig["gnm_deformation_rows"] = rows
    rig["gnm_self_twist_suffix"] = SELF_TWIST_SUFFIX
    return rig


def apply_fixture(rig, body, names, rotations, expression) -> None:
    for j, name in enumerate(names):
        rig.pose.bones[name].rotation_quaternion = gnm_rotation_to_blender(rotations[j])
    keys = body.data.shape_keys.key_blocks
    for i, value in enumerate(expression):
        keys[i + 1].value = float(value)
    bpy.context.view_layer.update()
    # Drivers read the pose of the previous evaluation; settle twice.
    rig.update_tag(refresh={"OBJECT", "DATA"})
    bpy.context.view_layer.update()


def evaluated_vertices(body) -> np.ndarray:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = body.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    coords = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", coords)
    evaluated.to_mesh_clear()
    return coords.reshape(-1, 3)


def setup_render(resolution=(1200, 1200)) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = resolution
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "TEXTURE"
    shading.show_cavity = True
    shading.show_shadows = True
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")


def camera(name, target: Vector, distance: float, height: float, ortho: float):
    data = bpy.data.cameras.get(name) or bpy.data.cameras.new(name)
    data.type = "ORTHO"
    data.ortho_scale = ortho
    obj = bpy.data.objects.get(name) or bpy.data.objects.new(name, data)
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    obj.location = target + Vector((0.0, -distance, height))
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = obj
    return obj


def render(path: str) -> str:
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def import_reference(path: str) -> dict:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [o for o in bpy.data.objects if o not in before]
    for obj in imported:
        if obj.parent is None:
            obj.location.x += 1.0
    meshes = [o for o in imported if o.type == "MESH"]
    # The glTF importer adds an unparented Icosphere as its bone display shape.
    bone_shapes = [o.name for o in meshes if o.parent is None]
    for name in bone_shapes:
        bpy.data.objects[name].hide_render = True
    for obj in imported:
        if obj.animation_data:
            obj.animation_data.action = None
        if obj.type == "ARMATURE":
            for pose_bone in obj.pose.bones:
                pose_bone.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    return {
        "objects": [o.name for o in imported],
        "importerBoneShapes": bone_shapes,
        "skinnedMeshVertices": [len(o.data.vertices) for o in meshes if o.parent],
    }


def glb_roundtrip(
    path: str, pack: dict[str, np.ndarray], bone_names: list[str], deform_names: list[str]
) -> dict:
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    rigs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    # The glTF importer adds an unparented Icosphere as its bone display shape.
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent in rigs]
    if len(rigs) != 1 or len(meshes) != 1:
        raise RuntimeError(f"expected one rig and one mesh, got {len(rigs)}/{len(meshes)}")
    rig, body = rigs[0], meshes[0]
    mesh = body.data
    coords = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", coords)
    coords = coords.reshape(-1, 3)
    # glTF splits vertices along UV seams; match each source vertex by position.
    source = pack["vertices"]
    world = np.asarray(body.matrix_world)
    coords_world = coords @ world[:3, :3].T + world[:3, 3]
    # The rig and mesh re-import Z-up; convert back to GNM's Y-up frame.
    gnm_frame = np.stack([coords_world[:, 0], coords_world[:, 2], -coords_world[:, 1]], 1)
    tree = KDTree(len(source))
    for index, position in enumerate(source):
        tree.insert(position.tolist(), index)
    tree.balance()
    nearest = np.array([tree.find(position.tolist())[2] for position in gnm_frame])

    weight_sums = np.zeros(len(mesh.vertices))
    deform_groups = {g.index for g in body.vertex_groups if g.name in deform_names}
    for vertex in mesh.vertices:
        weight_sums[vertex.index] = sum(g.weight for g in vertex.groups if g.group in deform_groups)
    keys = mesh.shape_keys.key_blocks if mesh.shape_keys else []
    uv = mesh.uv_layers[0]
    uvs = np.empty(len(uv.data) * 2, dtype=np.float32)
    uv.data.foreach_get("uv", uvs)
    tiles = sorted({1001 + int(u) + 10 * int(v) for u, v in uvs.reshape(-1, 2)})
    return {
        "joints": len(rig.data.bones),
        "jointNamesMatch": sorted(b.name for b in rig.data.bones) == sorted(bone_names),
        "meshVerticesAfterSeamSplit": len(mesh.vertices),
        "maxRestOffsetFromSourceMm": round(float(nearest.max()) * 1000, 4),
        "weightSumMin": float(weight_sums.min()),
        "weightSumMax": float(weight_sums.max()),
        "morphTargets": max(0, len(keys) - 1),
        "morphNamesMatch": [k.name for k in keys[1:]] == strings(pack["expression_names"]),
        "udimTiles": tiles,
        "materials": len(mesh.materials),
    }


def main() -> None:
    args = parse_args()
    out = args["out_dir"]
    os.makedirs(out, exist_ok=True)
    started = time.time()
    pack = dict(np.load(args["pack"]))
    fixtures = dict(np.load(args["fixtures"]))
    names = strings(pack["joint_names"])
    bone_rows = deform_bone_names(pack)

    reset_scene()
    body = build_mesh(pack)
    rig = build_armature(pack)
    for obj in (body, rig):
        obj.rotation_euler = (math.pi / 2, 0.0, 0.0)  # GNM Y-up -> Blender Z-up
    body.parent = rig
    modifier = body.modifiers.new("Armature", "ARMATURE")
    modifier.object = rig
    body.rotation_euler = (0.0, 0.0, 0.0)
    report: dict = {
        "blender": bpy.app.version_string,
        "mesh": {
            "vertices": len(body.data.vertices),
            "quads": len(body.data.polygons),
            "shapeKeys": len(body.data.shape_keys.key_blocks) - 1,
            "regionGroups": sum(g.name.startswith(REGION_PREFIX) for g in body.vertex_groups),
            "deformGroups": sum(g.name in bone_rows for g in body.vertex_groups),
        },
        "rig": {
            "bones": len(rig.data.bones),
            "deformingBones": sum(b.use_deform for b in rig.data.bones),
            "controlJointsPresent": all(n in rig.data.bones for n in names),
            "twistDrivers": len(rig.animation_data.drivers) if rig.animation_data else 0,
        },
    }

    errors = {}
    for name in strings(fixtures["fixture_names"]):
        apply_fixture(rig, body, names, fixtures[f"{name}_rotations"], fixtures[f"{name}_expression"])
        delta = np.linalg.norm(evaluated_vertices(body) - fixtures[f"{name}_vertices"], axis=1)
        errors[name] = {
            "maxMm": round(float(delta.max()) * 1000, 3),
            "meanMm": round(float(delta.mean()) * 1000, 4),
            "p99Mm": round(float(np.percentile(delta, 99)) * 1000, 3),
        }
    report["fixtureErrorVsGnm"] = errors

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "gnm_body_v4_rig.blend"))

    renders = {}
    setup_render()
    if args.get("reference"):
        report["reference"] = import_reference(args["reference"])
    apply_fixture(rig, body, names, fixtures["neutral_rotations"], fixtures["neutral_expression"])
    camera("CamFull", Vector((0.5, 0, 0.85)), 6.0, 0.0, 2.4)
    renders["neutral_vs_reference"] = render(os.path.join(out, "render_neutral_vs_reference.png"))
    for obj in bpy.data.objects:
        if obj not in (body, rig) and obj.type in {"MESH", "ARMATURE"}:
            obj.hide_render = True

    camera("CamFace", Vector((0, 0, 1.6)), 3.0, 0.0, 0.32)
    renders["face_neutral"] = render(os.path.join(out, "render_face_neutral.png"))
    apply_fixture(rig, body, names, fixtures["expression_rotations"], fixtures["expression_expression"])
    renders["face_expression"] = render(os.path.join(out, "render_face_expression.png"))

    apply_fixture(rig, body, names, fixtures["hands_rotations"], fixtures["hands_expression"])
    camera("CamFull", Vector((0, 0, 0.9)), 6.0, 0.0, 2.0)
    renders["hands"] = render(os.path.join(out, "render_hands.png"))

    apply_fixture(rig, body, names, fixtures["extreme_rotations"], fixtures["extreme_expression"])
    camera("CamFull", Vector((0, 0, 0.8)), 6.0, 0.0, 2.0)
    renders["extreme_front"] = render(os.path.join(out, "render_extreme_front.png"))
    cam = camera("CamFull", Vector((0, 0, 0.8)), 6.0, 0.0, 2.0)
    cam.location = Vector((6.0, 0, 0.8))
    cam.rotation_euler = (Vector((0, 0, 0.8)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    renders["extreme_side"] = render(os.path.join(out, "render_extreme_side.png"))
    report["renders"] = renders

    apply_fixture(rig, body, names, fixtures["neutral_rotations"], fixtures["neutral_expression"])
    for obj in bpy.data.objects:
        obj.select_set(obj in (body, rig))
    bpy.context.view_layer.objects.active = rig
    glb = os.path.join(out, "gnm_body_v4_template.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format="GLB",
        use_selection=True,
        export_animations=False,
        export_morph=True,
        export_morph_normal=False,
        export_skins=True,
        export_def_bones=False,
        export_all_influences=True,
        export_apply=False,
    )
    report["glb"] = {"path": glb, "bytes": os.path.getsize(glb)}
    all_bones = [b.name for b in rig.data.bones]
    motion_manifest_path = os.path.join(out, "motion_runtime_manifest.json")
    motion_manifest = motion_runtime_manifest(pack)
    digest = hashlib.sha256()
    with open(glb, "rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    motion_manifest["glbSha256"] = digest.hexdigest()
    with open(motion_manifest_path, "w", encoding="utf-8") as stream:
        json.dump(motion_manifest, stream, indent=2)
    report["motionRuntimeManifest"] = motion_manifest_path

    report_path = os.path.join(out, "blender_report.json")
    with open(report_path, "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
    report["glbRoundtrip"] = glb_roundtrip(glb, pack, all_bones, bone_rows)
    report["seconds"] = round(time.time() - started, 1)

    with open(report_path, "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
    globals()["result"] = report
    print(json.dumps(report, indent=2))


# blender_build_natalie_gnm.py loads this file for its helpers.
if not os.environ.get("GNM_BLENDER_LIBRARY"):
    main()
