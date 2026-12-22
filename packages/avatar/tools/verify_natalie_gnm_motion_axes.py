"""Generate per-joint forward-pitch calibration evidence for the exact Natalie GNM GLB.

Run inside Blender 4.5+ / 5.2+:
blender --background --python verify_natalie_gnm_motion_axes.py -- --glb ... --manifest ... --out-dir ...
Only pass --approve-after-visual-review after inspecting every generated render.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import bpy
from mathutils import Quaternion, Vector

ANGLE = 0.15
REQUIRED = {
    "spine_1": "head",
    "spine_2": "head",
    "spine_3": "head",
    "neck": "left_eye",
    "head": "left_eye",
    "left_shoulder": "left_hand",
    "right_shoulder": "right_hand",
}

def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()

def parse_args():
    argv = __import__("sys").argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--approve-after-visual-review", action="store_true")
    parser.add_argument("--reviewed-by", default="")
    return parser.parse_args(argv)

def world_head(armature, name: str) -> Vector:
    bone = armature.pose.bones.get(name)
    if bone is None:
        raise RuntimeError("missing target bone " + name)
    return armature.matrix_world @ bone.head

def make_camera_and_light(center: Vector):
    scene = bpy.context.scene
    camera_data = bpy.data.cameras.new("NatalieAxisCalibrationCamera")
    camera = bpy.data.objects.new("NatalieAxisCalibrationCamera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = center + Vector((0.0, -5.5, 1.4))
    target = center + Vector((0.0, 0.0, 1.0))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 3.0
    scene.camera = camera

    light_data = bpy.data.lights.new("NatalieAxisCalibrationKey", type="AREA")
    light = bpy.data.objects.new("NatalieAxisCalibrationKey", light_data)
    scene.collection.objects.link(light)
    light.location = center + Vector((3.0, -4.0, 4.0))
    light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()
    light_data.energy = 1200
    light_data.shape = "DISK"
    light_data.size = 5.0
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    return camera, target

def main():
    args = parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    if manifest.get("version") != "4.0" or manifest.get("rotationFrame") != "BONE_ALIGNED":
        raise RuntimeError("motion manifest is not GNM Body v4 bone-aligned")
    if not args.glb.is_file():
        raise RuntimeError("GLB file does not exist")
    glb_hash = sha256(args.glb)
    if manifest.get("glbSha256") != glb_hash:
        raise RuntimeError("motion manifest SHA-256 does not match the GLB being calibrated")

    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.import_scene.gltf(filepath=str(args.glb))
    control_names = manifest.get("controlJointNames", [])
    if len(control_names) != 64:
        raise RuntimeError("manifest must contain exactly 64 control joints")
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    armature = next((obj for obj in armatures if all(name in obj.pose.bones for name in control_names)), None)
    if armature is None:
        raise RuntimeError("no imported armature contains all 64 GNM control joints")

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    points = []
    for mesh in meshes:
        points.extend(mesh.matrix_world @ Vector(corner) for corner in mesh.bound_box)
    center = sum(points, Vector()) / len(points) if points else armature.matrix_world.translation.copy()
    camera, target = make_camera_and_light(center)
    side_data = bpy.data.cameras.new("NatalieAxisCalibrationSideCamera")
    side_camera = bpy.data.objects.new("NatalieAxisCalibrationSideCamera", side_data)
    bpy.context.scene.collection.objects.link(side_camera)
    side_camera.location = center + Vector((5.5, 0.0, 1.4))
    side_camera.rotation_euler = (target - side_camera.location).to_track_quat("-Z", "Y").to_euler()
    side_data.type = "ORTHO"
    side_data.ortho_scale = 3.0
    toward_camera = (camera.location - target).normalized()
    bpy.context.view_layer.update()

    # Neutral front and side baselines are the reference for every axis image.
    baseline_path = args.out_dir / "axis_baseline_front.png"
    bpy.context.scene.camera = camera
    bpy.context.scene.render.filepath = str(baseline_path)
    bpy.ops.render.render(write_still=True)
    baseline_side_path = args.out_dir / "axis_baseline_side.png"
    bpy.context.scene.camera = side_camera
    bpy.context.scene.render.filepath = str(baseline_side_path)
    bpy.ops.render.render(write_still=True)
    bpy.context.scene.camera = camera

    calibration = {}
    render_paths = [str(baseline_path), str(baseline_side_path)]
    gnm_axes = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
    for joint_name, target_name in REQUIRED.items():
        bone = armature.pose.bones.get(joint_name)
        if bone is None or armature.pose.bones.get(target_name) is None:
            raise RuntimeError("missing calibration bone pair " + joint_name + " -> " + target_name)
        original_mode = bone.rotation_mode
        original = bone.rotation_quaternion.copy()
        bone.rotation_mode = "QUATERNION"
        before = world_head(armature, target_name)
        projections = []
        for gnm_axis in gnm_axes:
            # This is the exact GNM-to-Blender local axis transform used by the
            # avatar runtime and the GNM Blender authoring script.
            blender_axis = Vector((gnm_axis.x, gnm_axis.z, -gnm_axis.y)).normalized()
            delta = Quaternion(blender_axis, ANGLE)
            bone.rotation_quaternion = original @ delta
            bpy.context.view_layer.update()
            after = world_head(armature, target_name)
            projections.append(float((after - before).dot(toward_camera)))
            bone.rotation_quaternion = original
            bpy.context.view_layer.update()

        axis_index = max(range(3), key=lambda index: abs(projections[index]))
        projection = projections[axis_index]
        if abs(projection) < 1e-4:
            raise RuntimeError("no measurable forward displacement for " + joint_name)
        sign = 1 if projection > 0 else -1
        gnm_axis = gnm_axes[axis_index]
        blender_axis = Vector((gnm_axis.x, gnm_axis.z, -gnm_axis.y)).normalized()
        bone.rotation_quaternion = original @ Quaternion(blender_axis, ANGLE * sign)
        bpy.context.view_layer.update()
        render_path = args.out_dir / ("axis_" + joint_name + "_front.png")
        bpy.context.scene.camera = camera
        bpy.context.scene.render.filepath = str(render_path)
        bpy.ops.render.render(write_still=True)
        render_paths.append(str(render_path))
        side_render_path = args.out_dir / ("axis_" + joint_name + "_side.png")
        bpy.context.scene.camera = side_camera
        bpy.context.scene.render.filepath = str(side_render_path)
        bpy.ops.render.render(write_still=True)
        render_paths.append(str(side_render_path))
        bpy.context.scene.camera = camera
        bone.rotation_quaternion = original
        bone.rotation_mode = original_mode
        bpy.context.view_layer.update()
        calibration[joint_name] = {
            "axis": axis_index,
            "sign": sign,
            "projectionByAxis": projections,
            "selectedForwardProjectionMeters": abs(projection),
            "targetLandmark": target_name,
        }

    approved = bool(args.approve_after_visual_review)
    if approved and not args.reviewed_by.strip():
        raise RuntimeError("--reviewed-by is required when approving a visual calibration")
    result = {
        "schemaVersion": 1,
        "glbSha256": glb_hash,
        "rotationFrame": "BONE_ALIGNED",
        "testedAngleRad": ANGLE,
        "jointPitch": calibration,
        "verified": approved,
        "requiresHumanReview": not approved,
        "reviewedBy": args.reviewed_by.strip() if approved else None,
        "cameraPosition": list(camera.location),
        "sideCameraPosition": list(side_camera.location),
        "towardCamera": list(toward_camera),
        "renders": render_paths,
        "approvalNote": (
            "Approved after visual review of every render." if approved else
            "Inspect axis_baseline.png and all axis_*.png renders. Re-run with "
            "--approve-after-visual-review --reviewed-by <reviewer> only after confirming "
            "the selected positive rotation is the intended forward/reach direction."
        ),
    }
    output = args.out_dir / "motion_axis_calibration.json"
    output.write_text(json.dumps(result, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({"calibration": str(output), "verified": approved, "glbSha256": glb_hash}, indent=2))

if __name__ == "__main__":
    main()
