# Natalie — GNM Body v4 migration

**Doc 38 · Moyo platform pack · Date:** Dec 22, 2026  
**Status:** Selected architecture; implementation and asset fitting in progress.  
**Scope:** Natalie's next 3D model inside the existing Moyo repository.

This document supersedes the body/head foundation and seam architecture in doc 22 where it specifies a separate GNM Head plus SMPL-X body. It does not supersede doc 22's renderer, performance, safety, speech, presence, or asset-delivery constraints unless explicitly stated here.

## 1. Binding decision

Use **Google GNM Body v4** as Natalie's unified parametric foundation: body, head/face, hands, eyes, teeth/gums, tongue, identity, facial expression, and articulated pose all come from one model and one deformation system.

The uploaded `nat-two.glb` is the Natalie reference asset. It is not the final GNM topology and must not be overwritten. Its inspected structure is:

- 57,469 mesh vertices and 72,548 triangles.
- One skinned mesh.
- One 28-joint skeleton.
- Two animation clips: Walking and Running.
- Approximately 1.70 m bounding-box height.

Use this GLB to fit Natalie's appearance and proportions and to supply source animation examples. Retarget its animations to GNM's skeleton by semantic joint correspondence, rest-pose transforms, and coordinate-frame conversion. Do not map the 28 joints to GNM joints by array index.

## 2. Current upstream GNM Body v4 contract

Source of truth:
- https://github.com/google/GNM
- https://github.com/google/GNM/blob/main/gnm/shape/README_BODY.md
- https://google.github.io/GNM/body/

GNM Body v4 is a preview, with the following documented structure:

| Area | Dimensions |
|---|---:|
| Mesh vertices | 37,105 |
| Quads | 37,000 |
| Triangles | 74,000 |
| Identity | 352 |
| Facial expression | 383 |
| Control joints | 64 |
| Deformation joints | 88 |
| Pose DoFs | 195 |

Identity regions are 61 skeletal scale modes, 100 residual body modes, 100 face modes, 80 teeth/gum modes, 8 hand modes, and 3 eyeball modes. Query semantic component indices from `gnm_utils.region_to_component_indices_map`; do not bake assumptions about the coefficient ordering into the fitter.

The 383 expression dimensions are 100 left-eye, 100 right-eye, 150 lower-face, 32 tongue, and 1 pupil component. This expression space is compatible with GNM Head and may be reused after dimension and finite-value validation.

**Identity compatibility is not direct.** GNM Head's 253 identity dimensions cannot be copied into GNM Body's 352 dimensions. GNM Body's 100 face modes are residuals relative to its own skeletal and body identity bases. Natalie must be fitted against GNM Body itself.

The 64 control joints use bone-aligned local axis-angle rotations. The 88-joint deformation rig adds 24 procedural swing/twist helpers. Preserve the rig's exact joint names, control indices, twist-driver indices, twist fractions, and 88-row skinning weights.

The current preview has no trained pose correctives. It uses linear blend skinning with the 88-joint rig. Extreme bends may lose volume or self-intersect. Measure this and add project-owned corrective handling only where validated; keep the integration ready for upstream pose-corrective data without changing the public runtime contract.

## 3. GNM Prediction boundary

The current GNM Prediction documentation targets GNM Head. GLR predicts 729 dense facial landmarks; GMR predicts GNM Head identity (253), expression (383), rotations, and translation. These outputs are useful for facial initialization and expression estimation, but the 253 identity vector is not a GNM Body identity vector.

Use the shared 383 expression dimensions directly when appropriate. For body identity, fit GNM Body's 352-dimensional space using the new body model and a documented objective based on Natalie reference geometry, landmarks, and proportions. Do not label the neutral zero vector as Natalie's identity.

Prediction source: https://github.com/google/GNM/blob/main/gnm/prediction/README.md

## 4. Asset and fitting pipeline

1. Preserve `nat-two.glb` as a read-only input. Do not commit it to the public repository until redistribution rights are confirmed.
2. Load GNM v4 BODY through the documented `gnm_numpy.GNM.from_remote(..., variant=GNMVariant.BODY)` API in an offline Python 3.12+ environment.
3. Inspect source GLB topology, rest transforms, skeleton, skin weights, materials, textures, morph targets, and animation clips.
4. Fit GNM Body identity to Natalie using robust surface/landmark correspondence. Record reference hashes, fit solver, objective weights, residuals, and fitted coefficient vector.
5. Transfer compatible appearance assets (hair, clothing, textures, accessories) to the unified GNM body without changing the fitted anatomical identity. GNM Body itself supplies textureless geometry; it does not supply Natalie's hair, clothes, or albedo.
6. Preserve GNM's 64-control / 88-deformation rig and 383 expression channels through export.
7. Retarget Walking and Running, then validate hand/finger, gaze, speech, and tutoring gestures.
8. Export a versioned GLB and companion manifest; re-import it in Blender and in the Moyo runtime.

## 5. Blender MCP is a required authoring and verification tool

Use DCC Buddy's `dcc-mcp-blender` adapter, not an assumed or unverified Blender server. Setup and verification are in `docs/runbooks/blender-mcp-setup.md`; project instructions are in `.agents/skills/blender-mcp/SKILL.md`.

Blender MCP must be used for scene inspection, rig and animation authoring, visual QA, rendering, export, and re-import verification. A file parser is not a substitute for live Blender validation.

Blender 4.5+ is required by the current adapter. GNM itself requires Python 3.12+; use Blender 5.2+ with a compatible bundled Python where possible, or keep GNM fitting/export in a separate Python 3.12+ environment and pass reproducible interchange artifacts into Blender.

## 6. Moyo runtime integration

Retain the existing `packages/avatar` renderer and the current face bus, speech sampler, idle engine, safety gate, and stage. Replace the old head/body seam only after the unified GNM Body asset and loader are validated.

The new runtime contract must support:
- 352 fitted identity parameters, stored as versioned asset data and not recomputed on device.
- 383 facial expression parameters.
- 64 control-joint pose inputs in GNM bone-aligned frame.
- 88-joint deformation weights and swing/twist mapping.
- GNM Body geometry and UDIM mapping.
- Existing voice and speech timing.
- Existing AI pedagogical intent mapped to facial expression, gaze, head, body, hands, and gestures.

Do not put the entire GNM fitting stack or full model weights into the mobile app binary. Keep zero avatar bytes in the app binary and use the existing capability manager, integrity checks, and tiered asset delivery.

Keep Student Model and learner data separate from Natalie's character identity.

## 7. Asset rights and provenance

- Google GNM is Apache-2.0; preserve its license and attribution when redistributing derived model data.
- `nat-two.glb` was user-provided. Do not publish or redistribute it until the user's rights to do so are confirmed.
- Existing Natalie assets retain their existing rights records.
- Record every generated asset's source, license, permitted embedding/distribution/modification, acquisition date, evidence, and reviewer in the asset ledger.
- Never commit large GNM checkpoints or downloaded caches.

## 8. Acceptance gates

A migration is complete only when:

1. GNM Body v4 loads from the official model API and its version/variant are recorded.
2. Natalie's fitted 352-dimensional Body identity is saved with reproducible provenance and fit metrics.
3. All 383 expression channels are addressable and tested.
4. The 64 control joints and 88 deformation joints match the official rig metadata.
5. The 28-joint source animations are retargeted and visually validated.
6. Hair, clothing, textures, and existing Natalie appearance are preserved or explicitly accounted for.
7. Blender MCP renders neutral, expression, hand, and extreme-pose evidence.
8. The exported GLB re-imports with its skeleton, skinning, morph targets, UVs, materials, and animation intact.
9. Existing Moyo avatar, speech, presence, and safety tests remain green.
10. Phone/tablet/studio performance and fallback behavior are measured.

No stubs, guessed identity coefficients, index-based joint mapping, or completion claims based only on successful model download.
