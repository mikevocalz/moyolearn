#!/usr/bin/env python3
"""Convert published StreamTalk prediction-only NPZ files into the worker contract.

The released NPZ and the live StreamTalk worker both expose local SMPL-X
axis-angle. This adapter preserves those local rotations and their explicit
joint order; the GNM retargeter converts each local rotation into the target
bone-aligned frame using the exact exported GNM orientation matrix.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np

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


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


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
    if checkpoint_sha256 and (
        len(checkpoint_sha256) != 64 or any(ch not in "0123456789abcdefABCDEF" for ch in checkpoint_sha256)
    ):
        raise ValueError("checkpoint SHA-256 must be 64 hexadecimal characters")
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
    if not np.isfinite(poses).all():
        raise ValueError("published StreamTalk poses contain non-finite values")
    if translations.shape != (poses.shape[0], 3) or not np.isfinite(translations).all():
        raise ValueError("root translation array must be finite with shape (frames,3)")
    if fps != 30.0:
        raise ValueError("published StreamTalk predictions must be 30 FPS")

    return {
        "schemaVersion": 1,
        "sourceId": "streamtalk",
        "modelVersion": model_version,
        "licenseMode": "research",
        "track": {
            "fps": 30,
            "rotationFrame": "SMPLX_LOCAL",
            "coordinateFrame": "smplx-y-up",
            "rotationUnit": "radians",
            "joints": list(SMPLX_JOINTS),
            "frames": poses.reshape(-1, 165).tolist(),
        },
        "rootTranslations": translations.tolist(),
        "provenance": {
            "sourceArchive": archive_name,
            "npzFilename": input_path.name,
            "npzSha256": sha256_file(input_path),
            "sourceModel": model,
            "sourceRotationFrame": "SMPLX_LOCAL",
            "conversion": "local-axis-angle pass-through; target GNM basis applied by retarget worker",
            **({"checkpointSha256": checkpoint_sha256} if checkpoint_sha256 else {}),
        },
    }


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
