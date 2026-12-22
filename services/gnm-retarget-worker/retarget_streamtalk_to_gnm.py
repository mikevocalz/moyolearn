"""Convert StreamTalk's 55-joint SMPL-X pose into GNM Body v4's 64 bone-aligned joints."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
from typing import Any
import numpy as np
from scipy.spatial.transform import Rotation

SMPLX_PARENTS = (
    -1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14,
    16, 17, 18, 19, 15, 15, 15, 20, 25, 26, 20, 28, 29, 20, 31,
    32, 20, 34, 35, 20, 37, 38, 21, 40, 41, 21, 43, 44, 21, 46,
    47, 21, 49, 50, 21, 52, 53,
)
STREAMTALK_JOINTS = (
    "pelvis", "left_hip", "right_hip", "spine1", "left_knee", "right_knee",
    "spine2", "left_ankle", "right_ankle", "spine3", "left_foot", "right_foot",
    "neck", "left_collar", "right_collar", "head", "left_shoulder",
    "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
    "jaw", "left_eye_smplhf", "right_eye_smplhf",
    "left_index1", "left_index2", "left_index3",
    "left_middle1", "left_middle2", "left_middle3",
    "left_pinky1", "left_pinky2", "left_pinky3",
    "left_ring1", "left_ring2", "left_ring3",
    "left_thumb1", "left_thumb2", "left_thumb3",
    "right_index1", "right_index2", "right_index3",
    "right_middle1", "right_middle2", "right_middle3",
    "right_pinky1", "right_pinky2", "right_pinky3",
    "right_ring1", "right_ring2", "right_ring3",
    "right_thumb1", "right_thumb2", "right_thumb3",
)
BASE_MAP = {
    "hips": "pelvis", "spine_1": "spine1", "spine_2": "spine2",
    "spine_3": "spine3", "neck": "neck", "head": "head",
    "left_eye": "left_eye_smplhf", "right_eye": "right_eye_smplhf",
    "left_shoulder": "left_collar", "left_arm": "left_shoulder",
    "left_elbow": "left_elbow", "left_hand": "left_wrist",
    "right_shoulder": "right_collar", "right_arm": "right_shoulder",
    "right_elbow": "right_elbow", "right_hand": "right_wrist",
    "left_leg": "left_hip", "left_knee": "left_knee",
    "left_foot": "left_ankle", "left_toe_base": "left_foot",
    "right_leg": "right_hip", "right_knee": "right_knee",
    "right_foot": "right_ankle", "right_toe_base": "right_foot",
}
FINGERS = ("thumb", "index", "middle", "ring", "pinky")
IDENTITY_BASIS = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]

def target_to_source_map(target_names: list[str]) -> list[str | None]:
    expected = set(BASE_MAP)
    for side in ("left", "right"):
        for finger in FINGERS:
            for segment in range(1, 5):
                expected.add(f"{side}_hand_{finger}_{segment}")
    if len(target_names) != 64 or set(target_names) != expected:
        missing = sorted(expected - set(target_names))
        extra = sorted(set(target_names) - expected)
        raise ValueError(f"GNM Body v4 joint manifest mismatch; missing={missing}, extra={extra}")
    mapping: list[str | None] = []
    for name in target_names:
        if name in BASE_MAP:
            mapping.append(BASE_MAP[name])
            continue
        side, _, finger, segment = name.split("_")
        source_name = f"{side}_{finger}{segment}"
        mapping.append(source_name if int(segment) <= 3 else None)
    return mapping

def validate_rotations(orientations: np.ndarray) -> None:
    if orientations.shape != (64, 3, 3) or not np.isfinite(orientations).all():
        raise ValueError("GNM bone-aligned template orientations must have shape (64,3,3)")
    identity = np.eye(3, dtype=np.float64)
    for index, matrix in enumerate(orientations):
        if not np.allclose(matrix.T @ matrix, identity, atol=1e-3):
            raise ValueError(f"GNM bone orientation {index} is not orthonormal")
        if abs(float(np.linalg.det(matrix)) - 1.0) > 1e-3:
            raise ValueError(f"GNM bone orientation {index} is not a proper rotation")

def validate_motion_manifest(manifest: dict[str, Any], glb_path: Path | None = None):
    if manifest.get("schemaVersion") != 1 or manifest.get("version") != "4.0" or manifest.get("variant") != "BODY":
        raise ValueError("motion manifest is not GNM Body v4")
    if manifest.get("rotationFrame") != "BONE_ALIGNED" or manifest.get("coordinateFrame") != "gltf-y-up":
        raise ValueError("motion manifest has an unsupported coordinate/rotation frame")
    if manifest.get("rootTranslationUnits") != "meters" or manifest.get("rootJointName") != "hips":
        raise ValueError("motion manifest root translation contract is invalid")
    if manifest.get("identityDim") != 352 or manifest.get("expressionDim") != 383:
        raise ValueError("motion manifest identity/expression dimensions do not match GNM Body v4")
    target_names = manifest.get("controlJointNames")
    if not isinstance(target_names, list) or len(target_names) != 64 or len(set(target_names)) != 64:
        raise ValueError("motion manifest must contain 64 unique control joint names")
    deformation_names = manifest.get("deformationBoneNames")
    if not isinstance(deformation_names, list) or len(deformation_names) != 88 or len(set(deformation_names)) != 88:
        raise ValueError("motion manifest must contain 88 unique deformation bone names")
    digest = manifest.get("glbSha256")
    if not isinstance(digest, str) or len(digest) != 64 or any(ch not in "0123456789abcdefABCDEF" for ch in digest):
        raise ValueError("motion manifest must contain the exported GLB SHA-256")
    if glb_path is not None:
        if not glb_path.is_file() or file_sha256(glb_path) != digest:
            raise ValueError("motion manifest SHA-256 does not match the mounted GNM GLB")
    orientations = np.asarray(manifest.get("boneAlignedTemplateJointOrientations"), dtype=np.float64)
    validate_rotations(orientations)
    target_to_source_map(target_names)
    return target_names, orientations


def retarget_rotations(source_frames, source_joint_names, target_joint_names, bone_orientations):
    if source_joint_names != list(STREAMTALK_JOINTS):
        raise ValueError("StreamTalk joint order differs from the pinned 55-joint SMPL-X adapter")
    if source_frames.ndim != 3 or source_frames.shape[1:] != (55, 3):
        raise ValueError("StreamTalk pose frames must have shape (frames,55,3)")
    if not np.isfinite(source_frames).all():
        raise ValueError("StreamTalk pose frames contain non-finite values")
    validate_rotations(bone_orientations)
    source_index = {name: index for index, name in enumerate(source_joint_names)}
    mapping = target_to_source_map(target_joint_names)
    local_matrices = Rotation.from_rotvec(source_frames.reshape(-1, 3)).as_matrix()
    local_matrices = local_matrices.reshape(source_frames.shape[0], 55, 3, 3)
    global_matrices = np.empty_like(local_matrices)
    for joint_index, parent_index in enumerate(SMPLX_PARENTS):
        if parent_index < 0:
            global_matrices[:, joint_index] = local_matrices[:, joint_index]
        else:
            global_matrices[:, joint_index] = np.einsum(
                "fij,fjk->fik",
                global_matrices[:, parent_index],
                local_matrices[:, joint_index],
            )
    result = np.zeros((source_frames.shape[0], 64, 3), dtype=np.float32)
    for target_index, source_name in enumerate(mapping):
        if source_name is None:
            continue
        if source_name not in source_index:
            raise ValueError(f"retarget profile references unknown SMPL-X joint {source_name}")
        source_global = global_matrices[:, source_index[source_name]]
        basis = bone_orientations[target_index].astype(np.float64)
        # StreamTalk outputs SMPL-X local rotations. Reconstruct world/global
        # rotations with the upstream SMPLX_PARENTS chain before converting to
        # GNM's bone-aligned target frame.
        target_matrix = np.einsum("ij,fjk,kl->fil", basis.T, source_global, basis)
        result[:, target_index, :] = Rotation.from_matrix(target_matrix).as_rotvec().astype(np.float32)
    return result

def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()

def load_safety_calibration(path: Path | None, glb_path: Path | None) -> dict[str, Any]:
    fallback = {"verified": False, "pitchAxis": 0, "pitchSign": 1, "jointPitch": {},
                "reason": "No approved per-joint axis calibration bound to the exact exported GLB."}
    if path is None or glb_path is None or not path.is_file() or not glb_path.is_file():
        return fallback
    calibration = json.loads(path.read_text(encoding="utf-8"))
    digest = file_sha256(glb_path)
    required = {"spine_1", "spine_2", "spine_3", "left_shoulder", "right_shoulder"}
    joint_pitch = calibration.get("jointPitch")
    if calibration.get("schemaVersion") != 1 or calibration.get("rotationFrame") != "BONE_ALIGNED":
        return fallback
    if calibration.get("verified") is not True or calibration.get("glbSha256") != digest or not str(calibration.get("reviewedBy", "")).strip():
        return fallback
    if not isinstance(joint_pitch, dict) or not required.issubset(joint_pitch):
        return fallback
    normalized = {}
    for name in required:
        item = joint_pitch.get(name)
        if not isinstance(item, dict) or item.get("axis") not in (0, 1, 2) or item.get("sign") not in (-1, 1):
            return fallback
        normalized[name] = {"axis": int(item["axis"]), "sign": int(item["sign"])}
    return {"verified": True, "pitchAxis": 0, "pitchSign": 1,
            "jointPitch": normalized, "glbSha256": digest,
            "reviewedBy": calibration.get("reviewedBy", "manual-review")}

def retarget_payload(raw: dict[str, Any], motion_manifest: dict[str, Any],
                     calibration_path: Path | None = None,
                     glb_path: Path | None = None) -> dict[str, Any]:
    if raw.get("schemaVersion") != 1 or raw.get("sourceId") != "streamtalk":
        raise ValueError("input is not a supported StreamTalk sequence")
    if raw.get("licenseMode") != "research":
        raise ValueError("StreamTalk/SMPL-X sequence must be marked research-only")
    track = raw.get("track")
    if not isinstance(track, dict):
        raise ValueError("StreamTalk sequence is missing its track")
    source_joint_names = track.get("joints")
    frames = np.asarray(track.get("frames"), dtype=np.float32)
    fps = int(track.get("fps", 0))
    translations = np.asarray(raw.get("rootTranslations"), dtype=np.float32)
    if not isinstance(source_joint_names, list) or any(not isinstance(name, str) for name in source_joint_names):
        raise ValueError("StreamTalk track must include the pinned 55-joint name order")
    if frames.ndim != 3 or frames.shape[1:] != (55, 3) or frames.shape[0] < 1 or frames.shape[0] > 900:
        raise ValueError("StreamTalk frames must have shape (1..900,55,3)")
    if not np.isfinite(frames).all():
        raise ValueError("StreamTalk frames contain non-finite values")
    if not isinstance(raw.get("modelVersion"), str) or not raw["modelVersion"].strip():
        raise ValueError("StreamTalk model/checkpoint provenance is required")
    if fps != 30:
        raise ValueError("StreamTalk fps must be 30")
    if track.get("rotationFrame") != "SMPLX_LOCAL" or track.get("coordinateFrame") != "smplx-y-up" or track.get("rotationUnit") != "radians":
        raise ValueError("StreamTalk source track must declare SMPL-X local axis-angle radians in Y-up coordinates")
    if translations.shape != (frames.shape[0], 3) or not np.isfinite(translations).all():
        raise ValueError("StreamTalk root translations must be finite (frames,3) meters")
    target_names, orientations = validate_motion_manifest(motion_manifest, glb_path)
    mapped = retarget_rotations(frames, list(source_joint_names), target_names, orientations)
    calibration = load_safety_calibration(calibration_path, glb_path)
    safety = {
        "torsoJoints": ["spine_1", "spine_2", "spine_3"],
        "shoulderJoints": ["left_shoulder", "right_shoulder"],
        "headJoints": ["neck", "head"],
        "pitchAxis": calibration["pitchAxis"],
        "pitchSign": calibration["pitchSign"],
        "jointPitch": calibration["jointPitch"],
    }
    profile = {
        "id": "streamtalk-smplx2020-to-gnm-body-v4-v1",
        "sourceRig": "gnm-body-v4-bone-aligned",
        "targetRig": "gnm-body-v4",
        "sourceJointOrder": target_names,
        "targetJointOrder": target_names,
        "joints": [{"sourceJoint": name, "targetJoint": name,
                    "rotationBasis": IDENTITY_BASIS} for name in target_names],
        "sourceSafety": safety,
        "targetSafety": safety,
        "safetySemanticsVerified": calibration["verified"],
        "targetGlbSha256": calibration.get("glbSha256") if calibration["verified"] else None,
        "rootTranslationBasis": IDENTITY_BASIS,
        "rootTranslationScale": 1.0,
    }
    return {
        "schemaVersion": 1,
        "profile": profile,
        "sequence": {
            "sourceId": "streamtalk",
            "modelVersion": str(raw.get("modelVersion", "streamtalk-unknown")),
            "track": {"fps": fps, "joints": target_names, "frames": mapped.tolist()},
            "rootTranslations": translations.tolist(),
        },
        "provenance": raw.get("provenance", {}),
        "retarget": {
            "sourceRig": "smplx2020", "targetRig": "gnm-body-v4",
            "sourceJointCount": 55, "targetControlJointCount": 64,
            "neutralTerminalFingerJoints": 10,
            "coordinateTransform": "R_gnm_bone = B.T @ R_smplx_global @ B; R_smplx_global reconstructed from SMPLX_PARENTS",
            "sourceRotationFrame": "SMPLX_LOCAL",
            "targetRotationFrame": "GNM_BONE_ALIGNED",
            "rootTranslationFrame": "SMPLX_Y_UP_METERS_TO_GNM_Y_UP_METERS",
            "safetySemanticsVerified": calibration["verified"],
            "safetyCalibration": calibration,
            "gnmManifestGlbSha256": motion_manifest["glbSha256"],
        },
    }

def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-json", type=Path, required=True)
    parser.add_argument("--output-json", type=Path, required=True)
    parser.add_argument("--motion-manifest", type=Path, required=True)
    parser.add_argument("--safety-calibration", type=Path)
    parser.add_argument("--body-glb", type=Path, required=True)
    args = parser.parse_args()
    raw = json.loads(args.input_json.read_text(encoding="utf-8"))
    motion_manifest = json.loads(args.motion_manifest.read_text(encoding="utf-8"))
    result = retarget_payload(raw, motion_manifest, args.safety_calibration, args.body_glb)
    args.output_json.parent.mkdir(parents=True, exist_ok=True)
    args.output_json.write_text(json.dumps(result, allow_nan=False), encoding="utf-8")

if __name__ == "__main__":
    main()
