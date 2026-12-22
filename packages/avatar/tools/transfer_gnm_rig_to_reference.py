#!/usr/bin/env python3
"""Put Natalie's own mesh on the fitted GNM Body v4 rig and expressions.

Nat keeps her geometry, UVs, hair, clothes and textures. From the fitted GNM
body (fit_gnm_body_v4_to_reference.py) she gets:
- 88 deformation-joint skin weights, interpolated from the closest point on
  the fitted GNM skin. Hair (vertices Nat's own rig binds to the head that
  sit over 15 mm off GNM's skin) stays rigid with GNM's `head` joint, as on
  her original rig;
- her mesh moved into GNM's bind pose by inverting the fitted pose's LBS, so
  GNM rotations drive her exactly as they drive GNM;
- the 383 GNM expression deltas on her face skin, interpolated from the
  closest GNM face point and faded out between 4 mm and 12 mm from it;

Output: one .npz that blender_build_natalie_gnm.py turns into a rigged scene.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie skin weight transfer expression transfer
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import trimesh
from gnm.shape import gnm_common, gnm_deformation_rig, gnm_numpy

NAT_HEAD_BONES = ("spine.005", "head_end", "headfront")
INNER_GROUPS = ("scleras", "irises", "pupils", "eyes", "teeth", "gums", "tongue",
                "upper_teeth_and_gums", "lower_teeth_and_gums", "mouth_sock")
FADE_START, FADE_END = 0.015, 0.03
HAIR_DISTANCE = 0.015
EXPRESSIVE_GROUPS = ("hockey_mask", "expression_basis_mouth_nose_ears",
                     "expression_basis_left_eye", "expression_basis_right_eye")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference-dump", type=Path, required=True)
    parser.add_argument("--fit", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    ref = dict(np.load(args.reference_dump))
    fit = json.loads(args.fit.read_text(encoding="utf-8"))
    gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4, variant=gnm_numpy.GNMVariant.BODY
    )
    rig = gnm.deformation_rig
    identity = np.asarray(fit["identity"], np.float32)
    rotations = np.asarray(fit["rotations"], np.float32)
    translation = np.asarray(fit["translation"], np.float32)

    bind_vertices = np.asarray(gnm(identity=identity), np.float32)
    joints = np.asarray(gnm.joint_positions_bind_pose(identity), np.float32)
    world_rot = gnm.bone_aligned_to_world_aligned_rotations(rotations)
    control = gnm_common.joint_transforms_world(
        joints=joints, rotations=world_rot, translation=translation,
        joint_parent_indices=gnm.joint_parent_indices,
    )
    deform = np.asarray(gnm_deformation_rig.deformation_joint_transforms_world(
        joint_transforms=control, rotations=world_rot,
        bone_aligned_template_joint_orientations=gnm.bone_aligned_template_joint_orientations,
        deformation_rig=rig,
    ), np.float64)
    deform_joints = joints[rig.control_joint_indices].astype(np.float64)
    r_world = deform[:, :3, :3]
    t_bind = deform[:, :3, 3] - np.einsum("dij,dj->di", r_world, deform_joints)
    weights_gnm = np.asarray(rig.skinning_weights, np.float64)  # (88, V)
    posed = np.einsum("dv,dij->vij", weights_gnm, r_world) @ bind_vertices[..., None]
    posed = posed[..., 0] + weights_gnm.T @ t_bind

    groups = {str(n): np.asarray(w) for n, w in zip(gnm.vertex_group_names, gnm.vertex_groups)}
    inner = np.zeros(len(bind_vertices), bool)
    for name in INNER_GROUPS:
        if name in groups:
            inner |= groups[name] > 0.5
    skin_faces = np.asarray(gnm.triangles)[~inner[np.asarray(gnm.triangles)].any(1)]
    surface = trimesh.Trimesh(posed, skin_faces, process=False)

    nat = ref["vertices"].astype(np.float64)
    closest, distance, tri_id = trimesh.proximity.closest_point(surface, nat)
    corners = skin_faces[tri_id]
    bary = trimesh.triangles.points_to_barycentric(posed[corners], closest)
    bary = np.clip(bary, 0, None)
    bary /= bary.sum(1, keepdims=True)

    weights = np.einsum("dvk,vk->dv", weights_gnm[:, corners], bary)  # (88, N)
    nat_bones = [str(n) for n in ref["group_names"]]
    head_share = sum(ref["weights"][nat_bones.index(b)] for b in NAT_HEAD_BONES if b in nat_bones)
    # Nat's rig binds her whole head, face included, to the head bones; hair is
    # the part of that which does not lie on GNM's skin.
    hair = (head_share > 0.5) & (distance > HAIR_DISTANCE)
    head_row = [str(n) for n in rig.joint_names].index("head")
    weights[:, hair] = 0.0
    weights[head_row, hair] = 1.0
    weights /= weights.sum(0, keepdims=True)

    # Invert the fitted pose: x = A v + b  =>  v = A^-1 (x - b).
    a = np.einsum("dn,dij->nij", weights, r_world)
    b = weights.T @ t_bind
    nat_bind = np.linalg.solve(a, (nat - b)[..., None])[..., 0]
    normals = np.einsum("nij,nj->ni", np.linalg.inv(a).transpose(0, 2, 1), ref["normals"])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)

    mask = np.max([groups[g] for g in EXPRESSIVE_GROUPS], axis=0)
    mask_at = np.einsum("vk,vk->v", mask[corners], bary)
    on_face = (mask_at > 0.01) & ~hair & (distance < FADE_END)
    fade = mask_at * np.clip((FADE_END - distance) / (FADE_END - FADE_START), 0.0, 1.0)
    face_idx = np.flatnonzero(on_face)
    basis = np.asarray(gnm.expression_basis, np.float32)  # (E, V, 3)
    expr = np.einsum("evkc,vk->evc", basis[:, corners[face_idx]], bary[face_idx])
    expr *= fade[face_idx][None, :, None]

    keep = 8
    order = np.argsort(-weights, axis=0)[:keep]
    top_w = np.take_along_axis(weights, order, 0)
    top_w /= top_w.sum(0, keepdims=True)


    args.out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        args.out,
        nat_bind_vertices=nat_bind.astype(np.float32),
        nat_bind_normals=normals.astype(np.float32),
        nat_weight_joints=order.T.astype(np.int16),
        nat_weight_values=top_w.T.astype(np.float32),
        nat_hair=hair,
        face_vertex_indices=face_idx.astype(np.int32),
        face_expression_deltas=expr.astype(np.float32),
        bind_joint_positions=joints,
    )
    report = {
        "natVertices": len(nat),
        "hairVertices": int(hair.sum()),
        "faceExpressionVertices": len(face_idx),
        "distanceToGnmSkinMm": {
            "median": round(float(np.median(distance)) * 1000, 1),
            "p95": round(float(np.percentile(distance, 95)) * 1000, 1),
        },
        "faceDistanceMm": round(float(np.median(distance[face_idx])) * 1000, 2) if len(face_idx) else None,
        "unposeMaxShiftM": round(float(np.linalg.norm(nat_bind - nat, axis=1).max()), 3),
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
