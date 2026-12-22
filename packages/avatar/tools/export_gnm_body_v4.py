#!/usr/bin/env python3
"""Export the official GNM Body v4 model into Moyo's offline interchange pack.

This is an offline authoring artifact, never a mobile runtime download. A zero
identity is allowed only with --allow-template and is explicitly labelled as
the generic template, not as Natalie's fitted identity.

Requires Python 3.12+ and the current Google GNM repository/package:
  pip install -e ".[jax]"  # from google/GNM when gradient fitting is needed
  pip install -e .         # NumPy backend only

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 exporter numpy blender asset pipeline
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from gnm.shape import gnm_numpy, gnm_utils


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_identity(path: Path | None, allow_template: bool) -> tuple[np.ndarray, str]:
    if path is None:
        if not allow_template:
            raise SystemExit(
                "A fitted 352-value GNM Body identity is required. "
                "Use --identity-json, or explicitly pass --allow-template "
                "for a generic template export."
            )
        return np.zeros((352,), dtype=np.float32), "generic-template-not-natalie"

    payload = json.loads(path.read_text(encoding="utf-8"))
    values = payload.get("identity") if isinstance(payload, dict) else payload
    identity = np.asarray(values, dtype=np.float32)
    if identity.shape != (352,):
        raise SystemExit(
            f"identity vector must have shape (352,), received {identity.shape}; "
            "GNM Head's 253 identity values are not interchangeable."
        )
    if not np.isfinite(identity).all():
        raise SystemExit("identity vector contains non-finite values")
    return identity, "provided-352-value-body-identity"


def to_numpy(value: Any, dtype: np.dtype[Any] | type | None = None) -> np.ndarray:
    if hasattr(value, "detach"):
        value = value.detach().cpu().numpy()
    return np.asarray(value, dtype=dtype)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--identity-json", type=Path)
    parser.add_argument("--reference-glb", type=Path)
    parser.add_argument("--allow-template", action="store_true")
    args = parser.parse_args()

    identity, fit_status = read_identity(args.identity_json, args.allow_template)
    gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.BODY,
    )

    if gnm.identity_dim != 352 or gnm.expression_dim != 383:
        raise RuntimeError(
            "Loaded model is not the expected GNM Body v4 shape space: "
            f"identity={gnm.identity_dim}, expression={gnm.expression_dim}"
        )
    if gnm.num_joints != 64 or gnm.template_vertex_positions.shape[0] != 37105:
        raise RuntimeError(
            "Loaded model does not match the published GNM Body v4 topology/rig."
        )

    expression = np.zeros((gnm.expression_dim,), dtype=np.float32)
    rotations = np.zeros((gnm.num_joints, 3), dtype=np.float32)
    translation = np.zeros((3,), dtype=np.float32)
    vertices = to_numpy(
        gnm(
            identity=identity,
            expression=expression,
            rotations=rotations,
            translation=translation,
        ),
        np.float32,
    )

    rig = gnm.deformation_rig
    identity_regions = gnm_utils.region_to_component_indices_map(
        gnm_utils.BasisType.IDENTITY, gnm
    )

    arrays: dict[str, np.ndarray] = {
        "vertices": vertices,
        "triangles": to_numpy(gnm.triangles, np.uint32),
        "quads": to_numpy(gnm.quads, np.uint32),
        "template_joint_positions": to_numpy(gnm.template_joint_positions, np.float32),
        "joint_parent_indices": to_numpy(gnm.joint_parent_indices, np.int32),
        # Third column is each control joint's bone axis; the swing/twist
        # helpers twist about it, and Blender bone rolls are built from it.
        "bone_aligned_template_joint_orientations": to_numpy(
            gnm.bone_aligned_template_joint_orientations, np.float32
        ),
        "skinning_weights_control": to_numpy(gnm.skinning_weights, np.float32),
        "expression_basis": to_numpy(gnm.expression_basis, np.float32),
        "identity": identity,
        "expression_neutral": expression,
        "rotation_neutral": rotations,
        "translation_neutral": translation,
        "joint_names": np.asarray(gnm.joint_names, dtype=np.str_),
        "identity_names": np.asarray(gnm.identity_names, dtype=np.str_),
        "expression_names": np.asarray(gnm.expression_names, dtype=np.str_),
        "vertex_group_names": np.asarray(gnm.vertex_group_names, dtype=np.str_),
        "vertex_groups": to_numpy(gnm.vertex_groups, np.float32),
        "triangle_uvs_udim": to_numpy(gnm.triangle_uvs_udim, np.float32),
        "triangle_udim_tiles": to_numpy(gnm.triangle_udim_tiles, np.uint16),
        "quad_uvs_udim": to_numpy(gnm.quad_uvs_udim, np.float32),
        "quad_udim_tiles": to_numpy(gnm.quad_udim_tiles, np.uint16),
        "deformation_joint_names": np.asarray(rig.joint_names, dtype=np.str_),
        "deformation_skinning_weights": to_numpy(rig.skinning_weights, np.float32),
        "deformation_control_joint_indices": to_numpy(rig.control_joint_indices, np.int32),
        "deformation_twist_driver_indices": to_numpy(rig.twist_driver_indices, np.int32),
        "deformation_twist_fractions": to_numpy(rig.twist_fractions, np.float32),
    }

    if vertices.shape != (37105, 3):
        raise RuntimeError(f"unexpected evaluated vertex shape: {vertices.shape}")
    if arrays["expression_basis"].shape != (383, 37105, 3):
        raise RuntimeError(
            "unexpected expression basis shape: "
            f"{arrays['expression_basis'].shape}"
        )
    if arrays["deformation_skinning_weights"].shape != (88, 37105):
        raise RuntimeError(
            "unexpected deformation weights shape: "
            f"{arrays['deformation_skinning_weights'].shape}"
        )
    if arrays["deformation_joint_names"].shape != (88,):
        raise RuntimeError("expected exactly 88 deformation joint names")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.out, **arrays)

    region_manifest = {
        name: to_numpy(indices, np.int32).tolist()
        for name, indices in identity_regions.items()
    }
    reference = None
    if args.reference_glb:
        reference = {
            "filename": args.reference_glb.name,
            "sha256": sha256_file(args.reference_glb),
            "fitStatus": (
                "reference-hash-recorded; supplied identity not proven fitted "
                "to this reference"
                if args.identity_json
                else "reference-hash-recorded; generic template only"
            ),
        }

    manifest = {
        "schemaVersion": 1,
        "model": "google-gnm",
        "version": "4.0",
        "variant": "BODY",
        "fitStatus": fit_status,
        "reference": reference,
        "identityDim": 352,
        "expressionDim": 383,
        "controlJointCount": 64,
        "deformationJointCount": 88,
        "poseDofs": 195,
        "rotationFrame": "BONE_ALIGNED",
        "hasPoseCorrectives": getattr(gnm, "pose_correctives_regressor", None) is not None,
        "topology": {
            "vertices": int(vertices.shape[0]),
            "triangles": int(arrays["triangles"].shape[0]),
            "quads": int(arrays["quads"].shape[0]),
        },
        "identityRegions": region_manifest,
        "interchange": {
            "file": args.out.name,
            "sha256": sha256_file(args.out),
            "arrays": {
                name: {"shape": list(value.shape), "dtype": str(value.dtype)}
                for name, value in arrays.items()
            },
        },
        "license": "Apache-2.0",
        "upstream": "https://github.com/google/GNM",
    }
    manifest_path = args.out.with_suffix(".manifest.json")
    manifest_path.write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "interchange": str(args.out),
        "manifest": str(manifest_path),
        "fitStatus": fit_status,
        "vertices": int(vertices.shape[0]),
        "expressions": int(gnm.expression_dim),
        "controlJoints": int(gnm.num_joints),
        "deformationJoints": int(rig.num_deformation_joints),
    }, indent=2))


if __name__ == "__main__":
    main()
