---
name: natalie-gnm-body-v4
description: Implement and validate Natalie's unified Google GNM Body v4 character foundation in Moyo, including identity fitting, 64-joint controls, 88-joint deformation, facial expressions, asset export, and runtime integration.
---

# Natalie GNM Body v4

## Scope and source of truth

This skill applies only to Natalie in the Moyo repository. Read `docs/pack/38-natalie-gnm-body-v4-migration.md` and the existing `docs/pack/22-embodied-tutor-avatar-spec.md` before changing the avatar.

The selected foundation is Google's unified **GNM Body v4**, not the previous GNM Head + SMPL-X split. The uploaded `nat-two.glb` is Natalie's visual/animation reference and must remain unmodified. Never overwrite or silently replace existing Natalie assets.

## Verified GNM Body v4 contract

Use the current upstream implementation and docs, not copied dimensions from older notes:

- 37,105 vertices; 37,000 quads; 74,000 triangles.
- 352 identity dimensions: 61 skeletal scale, 100 body residual, 100 face, 80 teeth/gums, 8 hands, 3 eyeballs.
- 383 expression dimensions: 100 left eye, 100 right eye, 150 lower face, 32 tongue, 1 pupil.
- 64 bone-aligned control joints; 88 deformation joints (64 controls + 24 swing/twist helpers).
- 195 pose DoFs.
- GNM Body v4 is a preview without trained pose correctives. Extreme bends can show LBS volume loss or intersections; measure and document these.
- GNM Body expression space is compatible with GNM Head expression space. The identity spaces are NOT compatible. Never copy a 253-value GNM Head identity vector into GNM Body.

Official sources:
- https://github.com/google/GNM
- https://github.com/google/GNM/blob/main/gnm/shape/README_BODY.md
- https://google.github.io/GNM/body/

## Model loading and fitting

Use the documented API:

```python
from gnm.shape import gnm_numpy
gnm = gnm_numpy.GNM.from_remote(
    version=gnm_numpy.GNMMajorVersion.V4,
    variant=gnm_numpy.GNMVariant.BODY,
)
```

The current upstream package requires Python 3.12+. Use NumPy for deterministic offline fitting/export; use JAX only when gradient-based fitting is required and benchmarked.

Query `gnm_utils.region_to_component_indices_map(gnm_utils.BasisType.IDENTITY, gnm)` for semantic identity indices. Do not hardcode identity slice order in a fitter.

Use the 352-dimensional Body identity vector fitted against Natalie reference geometry and images. A neutral zero vector is only the generic template, never a valid claim of Natalie's fitted identity. Store the fitted vector with provenance, fit objective, reference asset hash, and solver version.

GNM Prediction currently documents GNM Head targets. Its 253-dimensional identity output is an initializer/reference only; it cannot be applied directly to Body identity. Refit Body identity using the Body model and a documented correspondence/landmark objective. The 383 expression vector can transfer directly after finite-value and shape validation.

## Rig and retargeting

- Preserve GNM's 64 control-joint order and bone-aligned rotation convention.
- Preserve the 88 deformation-joint names, control-joint indices, twist-driver indices, twist fractions, and 88-row skinning weights.
- Do not collapse to 64 joints for final deformation unless an explicit A/B test proves quality acceptable.
- Retarget the 28-joint `nat-two.glb` animation skeleton by semantic joint mapping, rest-pose alignment, and joint-frame conversion. Never map by array index.
- Preserve original Walking and Running clips as reference inputs; generate/validate retargeted clips independently.
- Verify rest-pose identity, joint hierarchy, weight sums, twist behavior, hand/finger motion, foot contact, and extreme-pose deformation.

## Blender build and rig verification

`packages/avatar/tools/blender_gnm_body_v4.py` builds the mesh, 383 shape keys and the 92-bone armature from the exporter's pack, poses it with `gnm_body_v4_fixtures.py` output, measures vertex error against GNM, renders evidence and round-trips a GLB. Any rig change must keep every fixture under 0.1 mm. Results are in doc 38 section 9.

## Blender MCP is required for asset authoring

Use the DCC Buddy Blender adapter (`dcc-mcp-blender`) with typed MCP operations. Confirm a live Blender host is registered before claiming scene inspection or asset authoring. See `docs/runbooks/blender-mcp-setup.md`.

Use Blender MCP for import, scene inspection, mesh/UV/material checks, rig creation, shape-key authoring, animation retargeting, rendering, and GLB export. Prefer typed tools. Use arbitrary Python execution only when no typed operation exists, with bounded scripts checked into the repository and reproducible inputs.

Never claim a Blender validation or rendered result unless a live Blender MCP call or a reproducible Blender background run actually completed.

## Runtime integration

Preserve the current Moyo separation:
- `packages/avatar` owns avatar asset contracts, rig evaluation, face/speech sampling, presence and renderer-facing behavior.
- MoyoAvatarRuntime coordinates pedagogy into face, gaze, head, body, hands, and speech.
- ElevenLabs remains the voice identity/provider.
- Student Model and all learner data remain separate from Natalie's character identity.

Follow repository state rules: Zustand for durable app state; no React `useState` for application state. Keep frame-local transient values in refs or the existing frame pipeline, not in Zustand.

Keep zero avatar bytes in app binaries. Use the existing asset manifest/capability manager and integrity checks. Record provenance and redistribution rights before committing any binary model assets. Do not commit the user-provided `nat-two.glb` to the public repository without explicit confirmation of redistribution rights.

## Required verification

Run and report:
1. GNM model load and version/variant assertion.
2. Shape-space dimension and finite-value tests.
3. Body identity fit report against `nat-two.glb`.
4. Expression parity tests for all 383 dimensions.
5. Control/deformation rig correspondence and skin-weight tests.
6. Blender MCP inspection and rendered neutral/expression/pose evidence.
7. GLB export/re-import validation.
8. Existing avatar unit tests, package typecheck, lint, and CI.
9. Phone/tablet/studio performance and fallback evidence.

No placeholder identity vector, guessed joint order, stub retargeter, fabricated API, or unverified completion claim.
