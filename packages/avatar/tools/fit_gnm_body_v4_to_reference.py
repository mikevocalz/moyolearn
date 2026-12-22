#!/usr/bin/env python3
"""Fit GNM Body v4 identity and pose to Natalie's reference mesh.

Input is the rest-pose dump of nat-two.glb that blender_dump_reference.py
writes (Y-up, metres, vertices, normals, per-vertex albedo, 28-joint skeleton).
Output is a 352-value Body identity plus the 64x3 bone-aligned pose that puts
GNM in Nat's rest pose, with fit residuals.

Objective (JAX, Adam):
- joints: the 21 semantically mapped GNM joints match Nat's joints;
- skin: GNM head, neck and hand vertices sit on Nat's skin surface
  (point-to-plane against the nearest Nat skin vertex, trimmed);
- clothes: every other GNM skin vertex stays inside Nat's clothed surface,
  with a weak pull toward it so the body does not shrink;
- priors: identity coefficients are in standard deviations (skeletal ones via
  `skeletal_pca_mapping`), so they get an L2 prior; pose gets a small one.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 identity fit natalie reference jax
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import jax
import jax.numpy as jnp
import numpy as np
from gnm.shape import gnm_jax, gnm_numpy, gnm_utils
from scipy.spatial import cKDTree

jax.config.update("jax_enable_x64", False)

# GNM joint -> Nat bone whose head sits at that joint.
JOINT_MAP = {
    "hips": "spine",
    "spine_1": "spine.001",
    "spine_2": "spine.002",
    "spine_3": "spine.003",
    "neck": "spine.004",
    "head": "spine.005",
    "left_shoulder": "shoulder.L",
    "left_arm": "upper_arm.L",
    "left_elbow": "forearm.L",
    "left_hand": "hand.L",
    "right_shoulder": "shoulder.R",
    "right_arm": "upper_arm.R",
    "right_elbow": "forearm.R",
    "right_hand": "hand.R",
    "left_leg": "thigh.L",
    "left_knee": "shin.L",
    "left_foot": "foot.L",
    "left_toe_base": "toe.L",
    "right_leg": "thigh.R",
    "right_knee": "shin.R",
    "right_foot": "foot.R",
    "right_toe_base": "toe.R",
}
# Joints whose placement inside the torso differs between rigs; trust less.
SOFT_JOINTS = {"hips", "spine_1", "spine_2", "spine_3", "left_shoulder", "right_shoulder"}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def skin_mask(albedo: np.ndarray) -> np.ndarray:
    """Skin texels of nat-two.glb measured in HSV: hue 0.04-0.07, saturation
    0.45-0.65, value 0.35-0.72 (face and hands). The sweater is hue ~0.10 at
    saturation ~0.96, hair has value under 0.12, the jeans hue ~0.63."""
    value = albedo.max(1)
    chroma = value - albedo.min(1)
    saturation = chroma / np.maximum(value, 1e-6)
    r, g, b = albedo[:, 0], albedo[:, 1], albedo[:, 2]
    hue = np.where(r >= value, ((g - b) / np.maximum(chroma, 1e-6)) / 6.0, 0.5) % 1.0
    return (hue > 0.025) & (hue < 0.085) & (saturation > 0.4) & (saturation < 0.72) & (value > 0.3) & (value < 0.78)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference-dump", type=Path, required=True)
    parser.add_argument("--reference-glb", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--steps", type=int, default=1500)
    args = parser.parse_args()

    ref = dict(np.load(args.reference_dump))
    ref_vertices = ref["vertices"].astype(np.float32)
    ref_normals = ref["normals"].astype(np.float32)
    ref_normals /= np.linalg.norm(ref_normals, axis=1, keepdims=True) + 1e-9
    bone_names = [str(n) for n in ref["bone_names"]]
    ref_skin = skin_mask(ref["albedo"])

    gnm_np = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4, variant=gnm_numpy.GNMVariant.BODY
    )
    gnm = gnm_jax.GNM.from_gnm(gnm_np)
    names = list(gnm_np.joint_names)
    regions = gnm_utils.region_to_component_indices_map(gnm_utils.BasisType.IDENTITY, gnm_np)
    skel_idx = np.asarray(regions["skel"])
    free_idx = np.concatenate([np.asarray(regions[r]) for r in ("body", "face", "hand")])
    mapping = jnp.asarray(gnm_np.skeletal_pca_mapping)

    groups = {str(n): w for n, w in zip(gnm_np.vertex_group_names, gnm_np.vertex_groups)}
    gnm_skin = groups["skin"] > 0.5
    exposed = gnm_skin & (
        (groups["head"] > 0.5)
        | (groups["left_hand"] > 0.5)
        | (groups["right_hand"] > 0.5)
    )
    covered = gnm_skin & ~exposed

    gnm_joint_ids = np.array([names.index(j) for j in JOINT_MAP])
    ref_joint_pos = np.array(
        [ref["bone_heads"][bone_names.index(b)] for b in JOINT_MAP.values()], np.float32
    )
    joint_weight = np.array([0.3 if j in SOFT_JOINTS else 1.0 for j in JOINT_MAP], np.float32)

    # Align heights for the initial translation: feet on the same floor.
    translation0 = np.zeros(3, np.float32)
    translation0[1] = ref_vertices[:, 1].min() - np.asarray(gnm_np.template_vertex_positions)[:, 1].min()

    def build(params):
        identity = jnp.zeros(gnm_np.identity_dim)
        identity = identity.at[skel_idx].set(params["z_skel"] @ mapping)
        identity = identity.at[free_idx].set(params["free"])
        return identity

    def evaluate(params):
        identity = build(params)
        vertices = gnm(identity=identity, rotations=params["rot"], translation=params["trans"])
        joints_bind = gnm.joint_positions_bind_pose(identity)
        transforms = gnm.joint_transforms_world(joints_bind, params["rot"], params["trans"])
        joints = transforms[:, :3, 3]
        return vertices, joints

    ref_tree_all = cKDTree(ref_vertices)
    ref_tree_skin = cKDTree(ref_vertices[ref_skin])
    skin_points = ref_vertices[ref_skin]
    skin_normals = ref_normals[ref_skin]

    def correspondences(vertices):
        v = np.asarray(vertices)
        d_skin, i_skin = ref_tree_skin.query(v[exposed])
        _, i_all = ref_tree_all.query(v[covered])
        return {
            "skin_p": jnp.asarray(skin_points[i_skin]),
            "skin_n": jnp.asarray(skin_normals[i_skin]),
            "skin_w": jnp.asarray((d_skin < 0.03).astype(np.float32)),
            "cloth_p": jnp.asarray(ref_vertices[i_all]),
            "cloth_n": jnp.asarray(ref_normals[i_all]),
        }

    def loss_fn(params, corr, stage):
        vertices, joints = evaluate(params)
        j_err = jnp.sum(joint_weight[:, None] * (joints[gnm_joint_ids] - ref_joint_pos) ** 2)
        ve = vertices[exposed]
        plane = jnp.sum((ve - corr["skin_p"]) * corr["skin_n"], -1)
        skin = jnp.sum(corr["skin_w"] * plane**2) / (jnp.sum(corr["skin_w"]) + 1.0)
        vc = vertices[covered]
        signed = jnp.sum((vc - corr["cloth_p"]) * corr["cloth_n"], -1)
        outside = jnp.mean(jnp.maximum(signed, 0.0) ** 2)
        inside = jnp.mean(jnp.maximum(-signed - 0.02, 0.0) ** 2)
        prior = 1e-4 * (jnp.sum(params["z_skel"] ** 2) + jnp.sum(params["free"] ** 2))
        pose_prior = 1e-3 * jnp.sum(params["rot"] ** 2)
        surface = stage * (300.0 * skin + 100.0 * outside + 10.0 * inside)
        total = 50.0 * j_err + surface + prior + pose_prior
        return total, {"joints": j_err, "skin": skin, "outside": outside, "inside": inside}

    params = {
        "z_skel": jnp.zeros(len(skel_idx)),
        "free": jnp.zeros(len(free_idx)),
        "rot": jnp.zeros((gnm_np.num_joints, 3)),
        "trans": jnp.asarray(translation0),
    }
    grad_fn = jax.jit(jax.value_and_grad(loss_fn, has_aux=True))

    # Adam by hand: keeps dependencies to what google/GNM[jax] installs.
    lr, b1, b2 = 0.01, 0.9, 0.999
    m = jax.tree.map(jnp.zeros_like, params)
    v = jax.tree.map(jnp.zeros_like, params)
    corr = correspondences(evaluate(params)[0])
    log = []
    for step in range(1, args.steps + 1):
        stage = 0.0 if step < args.steps // 4 else 1.0  # joints first, then surface
        if step % 25 == 0:
            corr = correspondences(evaluate(params)[0])
        (value, parts), grads = grad_fn(params, corr, stage)
        m = jax.tree.map(lambda a, g: b1 * a + (1 - b1) * g, m, grads)
        v = jax.tree.map(lambda a, g: b2 * a + (1 - b2) * g * g, v, grads)
        c1, c2 = 1 - b1**step, 1 - b2**step
        params = jax.tree.map(
            lambda p, a, s, c1=c1, c2=c2: p - lr * (a / c1) / (jnp.sqrt(s / c2) + 1e-8),
            params, m, v,
        )
        if step % 100 == 0 or step == args.steps:
            entry = {"step": step, "loss": float(value), **{k: float(x) for k, x in parts.items()}}
            log.append(entry)
            print(json.dumps(entry))

    vertices, joints = evaluate(params)
    vertices = np.asarray(vertices)
    identity = np.asarray(build(params), np.float32)
    d_face, _ = ref_tree_skin.query(vertices[exposed & (groups["head"] > 0.5)])
    d_hand, _ = ref_tree_skin.query(vertices[exposed & (groups["head"] <= 0.5)])
    joint_err = np.linalg.norm(np.asarray(joints)[gnm_joint_ids] - ref_joint_pos, axis=1)
    report = {
        "identity": identity.tolist(),
        "rotations": np.asarray(params["rot"], np.float32).tolist(),
        "translation": np.asarray(params["trans"], np.float32).tolist(),
        "fit": {
            "solver": f"adam lr={lr} steps={args.steps}, jax {jax.__version__}",
            "jointErrorMm": {j: round(float(e) * 1000, 1) for j, e in zip(JOINT_MAP, joint_err)},
            "faceSkinDistanceMm": {"median": round(float(np.median(d_face)) * 1000, 2), "p90": round(float(np.percentile(d_face, 90)) * 1000, 2)},
            "handSkinDistanceMm": {"median": round(float(np.median(d_hand)) * 1000, 2), "p90": round(float(np.percentile(d_hand, 90)) * 1000, 2)},
            "referenceSkinVertices": int(ref_skin.sum()),
            "heightM": round(float(vertices[:, 1].max() - vertices[:, 1].min()), 3),
            "referenceHeightM": round(float(ref_vertices[:, 1].max() - ref_vertices[:, 1].min()), 3),
            "log": log,
        },
        "reference": (
            {"filename": args.reference_glb.name, "sha256": sha256_file(args.reference_glb)}
            if args.reference_glb else None
        ),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report) + "\n", encoding="utf-8")
    np.save(args.out.with_suffix(".fitted_vertices.npy"), vertices.astype(np.float32))
    print(json.dumps({k: v for k, v in report["fit"].items() if k != "log"}, indent=2))


if __name__ == "__main__":
    main()
