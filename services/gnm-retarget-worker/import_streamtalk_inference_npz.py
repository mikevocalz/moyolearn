#!/usr/bin/env python3
"""Convert published StreamTalk prediction-only NPZ files into the worker contract.

The released NPZ stores local SMPL-X axis-angle. The live StreamTalk worker
requests global rotations (--local 1); this adapter performs the equivalent
local-to-global composition using the pinned upstream SMPL-X parent order.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from scipy.spatial.transform import Rotation

SMPLX_JOINTS = (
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
SMPLX_PARENTS = (
    -1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14,
    16, 17, 18, 19, 15, 15, 15, 20, 25, 26, 20, 28, 29, 20, 31,
    32, 20, 34, 35, 20, 37, 38, 21, 40, 41, 21, 43, 44, 21, 46,
    47, 21, 49, 50, 21, 52, 53,
)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def local_to_global(local_rotvecs: np.ndarray) -> np.ndarray:
    if local_rotvecs.ndim != 3 or local_rotvecs.shape[1:] != (55, 3):
        raise ValueError("local SMPL-X poses must have shape (frames,55,3)")
    if not np.isfinite(local_rotvecs).all():
        raise ValueError("local SMPL-X poses contain non-finite values")
    local = Rotation.from_rotvec(local_rotvecs.reshape(-1, 3)).as_matrix()
    local = local.reshape(local_rotvecs.shape[0], 55, 3, 3)
    global_matrices = np.empty_like(local)
    for index, parent in enumerate(SMPLX_PARENTS):
        if parent < 0:
            global_matrices[:, index] = local[:, index]
        else:
            global_matrices[:, index] = np.einsum(
                "fij,fjk->fik", global_matrices[:, parent], local[:, index]
            )
    return Rotation.from_matrix(global_matrices.reshape(-1, 3, 3)).as_rotvec().reshape(local_rotvecs.shape).astype(np.float32)


def convert_npz(
    input_path: Path,
    model_version: str,
    archive_name: str,
    checkpoint_sha256: str | None = None,
) -> dict[str, Any]:
    if not input_path.is_file():
        raise FileNotFoundError(input_path)
    if not model_version.strip():
        raise ValueError("model version is required")
    with np.load(input_path, allow_pickle=False) as motion:
        required = {"poses", "trans", "mocap_frame_rate", "model"}
        missing = required.difference(motion.files)
        if missing:
            raise ValueError(f"prediction NPZ is missing keys: {sorted(missing)}")
        poses = np.asarray(motion["poses"], dtype=np.float32)
        translations = np.asarray(motion["trans"], dtype=np.float32)
        fps = float(np.asarray(motion["mocap_frame_rate"]).reshape(()))
        model = str(np.asarray(motion["model"]).reshape(()))

    if model != "smplx2020":
        raise ValueError(f"expected smplx2020 prediction, got {model!r}")
    if poses.ndim != 2 or poses.shape[1] != 165 or poses.shape[0] < 1 or poses.shape[0] > 900:
        raise ValueError("published StreamTalk poses must have shape (1..900,165)")
    if translations.shape != (poses.shape[0], 3) or not np.isfinite(translations).all():
        raise ValueError("root translation array must be finite with shape (frames,3)")
    if fps != 30.0:
        raise ValueError("published StreamTalk predictions must be 30 FPS")

    global_poses = local_to_global(poses.reshape(-1, 55, 3))
    result: dict[str, Any] = {
        "schemaVersion": 1,
        "sourceId": "streamtalk",
        "modelVersion": model_version,
        "licenseMode": "research",
        "track": {
            "fps": 30,
            "rotationFrame": "SMPLX_GLOBAL",
            "coordinateFrame": "smplx-y-up",
            "rotationUnit": "radians",
            "joints": list(SMPLX_JOINTS),
            "frames": global_poses.reshape(-1, 165).tolist(),
        },
        "rootTranslations": translations.tolist(),
        "provenance": {
            "sourceArchive": archive_name,
            "npzFilename": input_path.name,
            "npzSha256": sha256_file(input_path),
            "sourceModel": model,
            "sourceRotationFrame": "SMPLX_LOCAL",
            "conversion": "SMPLX_PARENTS local-to-global",
            **({"checkpointSha256": checkpoint_sha256} if checkpoint_sha256 else {}),
        },
    }
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--model-version", required=True)
    parser.add_argument("--archive-name", default="X-Zhang/StreamTalk-Inference-Data")
    parser.add_argument("--checkpoint-sha256")
    args = parser.parse_args()
    payload = convert_npz(args.input, args.model_version, args.archive_name, args.checkpoint_sha256)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
