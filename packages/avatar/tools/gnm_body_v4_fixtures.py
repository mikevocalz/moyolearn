#!/usr/bin/env python3
"""Evaluate GNM Body v4 ground-truth poses for Blender rig verification.

Writes one .npz with, per fixture, the bone-aligned control rotations, the
expression vector, and the vertices GNM itself produces (88-joint swing/twist
LBS). blender_gnm_body_v4.py poses its armature with the same inputs and
measures the vertex error against these arrays.

Requires Python 3.12+ and google/GNM (same environment as
export_gnm_body_v4.py).

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 fixtures blender rig verification ground truth
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from gnm.shape import gnm_numpy


def joint(gnm: gnm_numpy.GNM, name: str) -> int:
    return list(gnm.joint_names).index(name)


def fixtures(gnm: gnm_numpy.GNM) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    zero_rot = np.zeros((gnm.num_joints, 3), dtype=np.float32)
    zero_expr = np.zeros((gnm.expression_dim,), dtype=np.float32)
    names = list(gnm.expression_names)

    # Expression: the leading lower-face and both eye-region components, which
    # carry the most variance, at +2.5 sigma.
    expression = zero_expr.copy()
    for prefix in ("lower_face_region", "left_eye_region", "right_eye_region"):
        first = next(i for i, n in enumerate(names) if n.startswith(prefix))
        expression[first] = 2.5

    # Hands: curl every finger segment and the thumb about the bone-aligned
    # x axis (z is the bone axis), and raise the arms out of the A-pose.
    hands = zero_rot.copy()
    for side in ("left", "right"):
        for finger in ("index", "middle", "ring", "pinky"):
            for segment in (1, 2, 3):
                hands[joint(gnm, f"{side}_hand_{finger}_{segment}"), 0] = 1.1
        for segment in (1, 2, 3):
            hands[joint(gnm, f"{side}_hand_thumb_{segment}"), 0] = 0.5
        hands[joint(gnm, f"{side}_elbow"), 0] = -1.2

    # Extreme: deep knee and elbow bends plus 70 degrees of forearm and thigh
    # twist, which exercises every swing/twist helper row.
    extreme = zero_rot.copy()
    for side in ("left", "right"):
        extreme[joint(gnm, f"{side}_knee"), 0] = 2.3
        extreme[joint(gnm, f"{side}_leg"), 0] = -1.4
        extreme[joint(gnm, f"{side}_elbow"), 0] = -2.3
        extreme[joint(gnm, f"{side}_hand"), 2] = 1.2
        extreme[joint(gnm, f"{side}_arm"), 2] = 1.2
        extreme[joint(gnm, f"{side}_leg"), 2] = 0.8
        extreme[joint(gnm, f"{side}_foot"), 2] = 0.8
    extreme[joint(gnm, "spine_2"), 0] = 0.5

    return {
        "neutral": (zero_rot, zero_expr),
        "expression": (zero_rot, expression),
        "hands": (hands, zero_expr),
        "extreme": (extreme, zero_expr),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.BODY,
    )
    identity = np.zeros((gnm.identity_dim,), dtype=np.float32)
    translation = np.zeros((3,), dtype=np.float32)

    arrays: dict[str, np.ndarray] = {}
    summary = {}
    for name, (rotations, expression) in fixtures(gnm).items():
        vertices = np.asarray(
            gnm(
                identity=identity,
                expression=expression,
                rotations=rotations,
                translation=translation,
            ),
            dtype=np.float32,
        )
        if not np.isfinite(vertices).all():
            raise RuntimeError(f"fixture {name} produced non-finite vertices")
        arrays[f"{name}_rotations"] = rotations
        arrays[f"{name}_expression"] = expression
        arrays[f"{name}_vertices"] = vertices
        summary[name] = {
            "posedJoints": int(np.count_nonzero(np.abs(rotations).sum(-1))),
            "activeExpressions": int(np.count_nonzero(expression)),
        }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.out, fixture_names=np.asarray(list(summary)), **arrays)
    print(json.dumps({"out": str(args.out), "fixtures": summary}, indent=2))


if __name__ == "__main__":
    main()
