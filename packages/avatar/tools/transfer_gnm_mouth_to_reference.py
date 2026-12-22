#!/usr/bin/env python3
"""GNM mouth data for Natalie's lip seam: per-side lip deltas, teeth and tongue.

Runs after transfer_gnm_rig_to_reference.py, in the same Python 3.12+ GNM
environment. blender_natalie_lip_seam.py consumes the output when it splits
her closed mouth surface along the painted lip line.

1. Side-specific expression deltas. transfer_gnm_rig_to_reference.py takes
   each face vertex's deltas from the closest point on GNM's skin. GNM's lips
   touch at rest, so both sides of Nat's new seam would land on the same GNM
   point and could never part. Here every Nat vertex in the mouth box gets
   two delta sets: one from GNM's upper surface (upper_lip, upper_lip_region
   and everything above GNM's lip line) and one from the lower surface
   (lower_lip, lower_lip_region, chin). Blender gives the upper copy of a
   seam vertex the first set and the lower copy the second.
2. GNM's teeth, gums and tongue at the fitted identity in GNM's bind pose,
   with their own 88-row skin weights (all `head`) and their own 383
   expression deltas. GNM opens the jaw through expressions, not a jaw joint,
   so the lower teeth move by these deltas. Blender places them in her mouth.
3. GNM mouth metrics (lip corners, lip front, lip line) so Blender can map
   GNM's mouth onto hers, plus upper and lower jaw anchor deltas for the
   mouth bag.

  python transfer_gnm_mouth_to_reference.py --fit natalie_identity_fit.json \
    --out natalie_mouth.npz

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie lip seam mouth teeth tongue expression transfer
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from gnm.shape import gnm_numpy

INNER_GROUPS = ("scleras", "irises", "pupils", "eyes", "teeth", "gums", "tongue",
                "upper_teeth_and_gums", "lower_teeth_and_gums", "mouth_sock")
MOUTH_PARTS = (("teeth", ("teeth",)), ("gums", ("gums", "upper_teeth_and_gums", "lower_teeth_and_gums")),
               ("tongue", ("tongue",)))
EXPRESSIVE_GROUPS = ("hockey_mask", "expression_basis_mouth_nose_ears",
                     "expression_basis_left_eye", "expression_basis_right_eye")
FADE_START, FADE_END = 0.015, 0.03
# GNM skin exported for the side lookups: a box around GNM's mouth.
REGION_HALF = np.array([0.07, 0.05, 0.07])
CORNER_MARGIN = 0.004


def boundary_loop(faces):
    """The single open edge loop of a pouch, in walking order."""
    count = {}
    for f in faces:
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
            key = (min(a, b), max(a, b))
            count[key] = count.get(key, 0) + 1
    nxt = {}
    for (a, b), n in count.items():
        if n == 1:
            nxt.setdefault(a, []).append(b)
            nxt.setdefault(b, []).append(a)
    start = min(nxt)
    loop, prev = [start], None
    while True:
        step = [v for v in nxt[loop[-1]] if v != prev]
        if step[0] == start:
            break
        prev = loop[-1]
        loop.append(step[0])
    if len(loop) != len(nxt):
        raise RuntimeError(f"mouth sock has {len(nxt)} open vertices, not one loop of {len(loop)}")
    return np.asarray(loop)


def lip_line(points_upper, points_lower):
    """GNM's lip contact height as a function of x, from its two lip rings."""
    xs = np.linspace(max(points_upper[:, 0].min(), points_lower[:, 0].min()),
                     min(points_upper[:, 0].max(), points_lower[:, 0].max()), 24)
    width = (xs[1] - xs[0]) * 1.5
    ys = []
    for x in xs:
        up = points_upper[np.abs(points_upper[:, 0] - x) < width, 1]
        lo = points_lower[np.abs(points_lower[:, 0] - x) < width, 1]
        ys.append(0.5 * (up.min() + lo.max()))
    return xs, np.asarray(ys)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--fit", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    fit = json.loads(args.fit.read_text(encoding="utf-8"))
    gnm = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4, variant=gnm_numpy.GNMVariant.BODY)
    # GNM's bind pose at the fitted identity: the frame Nat's bind mesh is in.
    bind = np.asarray(gnm(identity=np.asarray(fit["identity"], np.float32)), np.float64)
    skin_weights = np.asarray(gnm.deformation_rig.skinning_weights, np.float64)
    groups = {str(n): np.asarray(w) for n, w in zip(gnm.vertex_group_names, gnm.vertex_groups)}
    triangles = np.asarray(gnm.triangles)
    basis = np.asarray(gnm.expression_basis, np.float32)

    inner = np.zeros(len(bind), bool)
    for name in INNER_GROUPS:
        inner |= groups[name] > 0.5
    skin_faces = triangles[~inner[triangles].any(1)]

    # Upper and lower lip sides, split at GNM's lip line between its corners.
    upper_lip, lower_lip = groups["upper_lip"] > 0.5, groups["lower_lip"] > 0.5
    lips = upper_lip | lower_lip
    line_x, line_y = lip_line(bind[upper_lip], bind[lower_lip])
    corner_l = bind[lips][np.argmin(bind[lips, 0])]
    corner_r = bind[lips][np.argmax(bind[lips, 0])]
    in_span = (bind[:, 0] > corner_l[0] - CORNER_MARGIN) & (bind[:, 0] < corner_r[0] + CORNER_MARGIN)
    above = bind[:, 1] > np.interp(bind[:, 0], line_x, line_y)
    above[upper_lip | (groups["upper_lip_region"] > 0.5)] = True
    above[lower_lip | (groups["lower_lip_region"] > 0.5) | (groups["chin_region"] > 0.5)] = False
    allow_upper = ~in_span | above
    allow_lower = ~in_span | ~above
    upper_faces = skin_faces[allow_upper[skin_faces].all(1)]
    lower_faces = skin_faces[allow_lower[skin_faces].all(1)]

    # GNM's skin around the mouth, both sides, for Blender's closest-point
    # lookups on the split vertices. Nat's bind pose and GNM's bind pose share
    # one frame, and the head is rigid on `head` in both rigs, so bind-to-bind
    # lookups match the rest-to-posed lookups of transfer_gnm_rig_to_reference.
    center = 0.5 * (corner_l + corner_r)
    region = np.flatnonzero(np.all(np.abs(bind - center) < REGION_HALF, axis=1) & ~inner)
    remap = np.full(len(bind), -1)
    remap[region] = np.arange(len(region))

    def region_faces(faces):
        faces = faces[(remap[faces] >= 0).all(1)]
        return remap[faces]

    mask = np.max([groups[g] for g in EXPRESSIVE_GROUPS], axis=0)

    # Teeth, gums and tongue in GNM's bind pose at the fitted identity.
    part_of = np.full(len(bind), -1)
    for part, (_, names) in enumerate(MOUTH_PARTS):
        for name in names:
            part_of[(groups[name] > 0.5) & (part_of < 0)] = part
    mouth_vertices = np.flatnonzero(part_of >= 0)
    keep_faces = triangles[(part_of[triangles] >= 0).all(1)]
    inner_remap = np.full(len(bind), -1)
    inner_remap[mouth_vertices] = np.arange(len(mouth_vertices))
    face_parts = np.array([np.bincount(part_of[f], minlength=3).argmax() for f in keep_faces])
    order = np.argsort(-skin_weights[:, mouth_vertices], axis=0)[:8]
    top_w = np.take_along_axis(skin_weights[:, mouth_vertices], order, 0)
    top_w /= top_w.sum(0, keepdims=True)
    inner_deltas = basis[:, mouth_vertices]
    moving = np.abs(inner_deltas).max(axis=(1, 2)) > 1e-6

    lower_teeth = groups["lower_teeth_and_gums"] > 0.5
    upper_teeth = groups["upper_teeth_and_gums"] > 0.5
    # Rigid bodies for Blender: 0 upper teeth and gums (never move in GNM's
    # basis), 1 lower teeth and gums (move with the jaw), 2 tongue (deforms).
    body = np.select([upper_teeth[mouth_vertices], lower_teeth[mouth_vertices]], [0, 1], 2)
    lip_front = np.max(bind[lips, 2])

    # GNM's mouth sock: the pouch behind its lips that holds teeth and tongue.
    # Blender bridges Nat's new lip borders to its open front loop.
    sock = groups["mouth_sock"] > 0.5
    sock_faces = triangles[sock[triangles].all(1)]
    sock_vertices = np.unique(sock_faces)
    sock_remap = np.full(len(bind), -1)
    sock_remap[sock_vertices] = np.arange(len(sock_vertices))
    sock_loop = sock_remap[boundary_loop(sock_faces)]

    args.out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        args.out,
        region_vertices=bind[region].astype(np.float32),
        region_upper_faces=region_faces(upper_faces).astype(np.int32),
        region_lower_faces=region_faces(lower_faces).astype(np.int32),
        region_mask=mask[region].astype(np.float32),
        region_deltas=basis[:, region].astype(np.float32),
        inner_vertices=bind[mouth_vertices].astype(np.float32),
        inner_triangles=inner_remap[keep_faces].astype(np.int32),
        inner_face_parts=face_parts.astype(np.int8),
        inner_part_names=np.array([p for p, _ in MOUTH_PARTS]),
        inner_weight_joints=order.T.astype(np.int16),
        inner_weight_values=top_w.T.astype(np.float32),
        inner_deltas=inner_deltas.astype(np.float32),
        inner_moving_expressions=moving,
        inner_vertex_bodies=body.astype(np.int8),
        jaw_upper_deltas=basis[:, upper_teeth].mean(1).astype(np.float32),
        jaw_lower_deltas=basis[:, lower_teeth].mean(1).astype(np.float32),
        gnm_lip_corners=np.stack([corner_l, corner_r]).astype(np.float32),
        gnm_lip_front_z=np.float32(lip_front),
        gnm_lip_line=np.stack([line_x, line_y], 1).astype(np.float32),
        sock_vertices=bind[sock_vertices].astype(np.float32),
        sock_triangles=sock_remap[sock_faces].astype(np.int32),
        sock_loop=sock_loop.astype(np.int32),
        sock_deltas=basis[:, sock_vertices].astype(np.float32),
    )
    report = {
        "regionVertices": len(region),
        "regionUpperFaces": int(len(region_faces(upper_faces))),
        "regionLowerFaces": int(len(region_faces(lower_faces))),
        "innerVertices": len(mouth_vertices),
        "innerTriangles": len(keep_faces),
        "innerPartTriangles": {p: int((face_parts == i).sum()) for i, (p, _) in enumerate(MOUTH_PARTS)},
        "innerMovingExpressions": int(moving.sum()),
        "innerBodyVertices": {n: int((body == i).sum()) for i, n in enumerate(("upper", "lower", "tongue"))},
        "sockVertices": len(sock_vertices),
        "sockTriangles": len(sock_faces),
        "sockOpenLoop": len(sock_loop),
        "gnmMouthWidthMm": round(float(corner_r[0] - corner_l[0]) * 1000, 1),
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
