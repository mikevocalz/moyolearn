# Natalie — GNM Body v4 migration

**Doc 38 · Moyo platform pack · Date:** Dec 22, 2026  
**Status:** Selected architecture; implementation and asset fitting in progress.  
**Scope:** Natalie's next 3D model inside the existing Moyo repository.

This document supersedes the body/head foundation and seam architecture in doc 22 where it specifies a separate GNM Head plus SMPL-X body. It does not supersede doc 22's renderer, performance, safety, speech, presence, or asset-delivery constraints unless explicitly stated here.

## 1. Binding decision

Use **Google GNM Body v4** as Natalie's unified parametric foundation: body, head/face, hands, eyes, teeth/gums, tongue, identity, facial expression, and articulated pose all come from one model and one deformation system.

`nat-two.glb` is the Natalie reference asset, owned by Mike. It is not the final GNM topology and must not be overwritten. Its inspected structure is:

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

1. Preserve `nat-two.glb` as a read-only input.
2. Load GNM v4 BODY through the documented `gnm_numpy.GNM.from_remote(..., variant=GNMVariant.BODY)` API in an offline Python 3.12+ environment.
3. Inspect source GLB topology, rest transforms, skeleton, skin weights, materials, textures, morph targets, and animation clips.
4. Fit GNM Body identity to Natalie using robust surface/landmark correspondence. Record reference hashes, fit solver, objective weights, residuals, and fitted coefficient vector.
5. Transfer compatible appearance assets (hair, clothing, textures, accessories) to the unified GNM body without changing the fitted anatomical identity. GNM Body itself supplies textureless geometry; it does not supply Natalie's hair, clothes, or albedo.
6. Preserve GNM's 64-control / 88-deformation rig and 383 expression channels through export.
7. Retarget Walking and Running, then validate hand/finger, gaze, speech, and tutoring gestures.
8. Export a versioned GLB and companion manifest; re-import it in Blender and in the Moyo runtime.

## 5. Blender MCP is a required authoring and verification tool

Use a Blender MCP that runs code in a live or background Blender: DCC Buddy's `dcc-mcp-blender`, or the Blender Authors' `blender_mcp` (its `execute_blender_code_for_cli` tool runs `blender --background`). Never rely on an assumed or unverified server. Setup and verification are in `docs/runbooks/blender-mcp-setup.md`; project instructions are in `.agents/skills/blender-mcp/SKILL.md`.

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
- `nat-two.glb` is Mike's own asset (confirmed Dec 22, 2026). Renders and derived assets made from it can be committed and shipped.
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

## 9. Blender verification, Dec 22, 2026

Run through the Blender Authors' MCP (`execute_blender_code_for_cli`, Blender 5.2.3 LTS) against upstream google/GNM at `69a73d4e`, with the generic template identity (`--allow-template`). Natalie's fitted identity does not exist yet, so none of this is a fit result.

Reproduce:

```sh
python packages/avatar/tools/export_gnm_body_v4.py --out OUT/gnm_body_v4_template.npz \
  --reference-glb nat-two.glb --allow-template
python packages/avatar/tools/gnm_body_v4_fixtures.py --out OUT/gnm_body_v4_fixtures.npz
blender -b --factory-startup --python packages/avatar/tools/blender_gnm_body_v4.py -- \
  --pack OUT/gnm_body_v4_template.npz --fixtures OUT/gnm_body_v4_fixtures.npz \
  --reference nat-two.glb --out-dir OUT/blender-out
```

`blender_gnm_body_v4.py` builds the mesh (37,105 vertices, 37,000 quads, UDIM tiles 1001-1007, 53 semantic groups prefixed `gnm_region_`, 383 expression shape keys) and a 92-bone armature: the 64 control bones, the 24 twist helpers, and `{left,right}_{arm,leg}_untwisted`. The last four carry the deformation rows where a joint drives its own twist with fraction 0; their control bones do not deform. Each helper's twist is a driver computing GNM's `2 * atan2(v . a, w)` from the driver bone's local quaternion and the followed joint's bone axis, so it runs without Python auto-run.

Vertex error of the Blender rig against GNM's own evaluation (88-joint swing/twist LBS):

| Fixture | Inputs | Max | Mean |
|---|---|---:|---:|
| neutral | zero pose and expression | 0.000 mm | 0.0001 mm |
| expression | 3 components at +2.5 | 0.000 mm | 0.0001 mm |
| hands | 32 finger and elbow rotations | 0.001 mm | 0.0001 mm |
| extreme | deep knee/elbow bends, 1.2 rad forearm and 0.8 rad thigh twist | 0.012 mm | 0.0006 mm |

An earlier driver that read the twist about the driver bone's own axis (hand, foot) instead of the followed joint's axis (elbow, knee) missed by 17.3 mm on the extreme fixture. Keep the projection onto the followed axis.

GLB export and re-import: 92 joints with matching names, 383 morph targets with matching names, skin weight sums 1.0 ± 1.2e-7, all 7 UDIM tiles, rest positions within 0.0034 mm of the pack. glTF splits vertices along UV seams, so the GLB holds 38,984 vertices for the 37,105 source vertices. The GLB is 24.5 MB without morph normals. The runtime loader must map the four `_untwisted` joints back to their deformation rows.

The reference import confirmed section 1's figures for `nat-two.glb` (sha256 `d60d11a0…5893ca`): 57,469 vertices, 72,548 triangles, 28 joints, Walking and Running, an 8192² albedo. Its skeleton has no finger, eye or jaw joints, so retargeting covers body and limbs; fingers and face come only from GNM. The `Icosphere` that appears on import is the glTF importer's bone display shape, not part of the file.

Renders are in `docs/verification/natalie-gnm-body-v4/`: neutral beside the reference, face neutral and expression, hands, extreme front and side.

Still open from section 8: gate 2 (identity fit), gate 5 (retargeting), gate 6 (appearance transfer), and gates 9-10.

## 10. Natalie on the GNM rig, Dec 22, 2026

Natalie keeps her own mesh, UVs, baked material, hair and clothes from `nat-two.glb`. The GNM body is the rig and the face-expression source, not her visible surface. Three tools do this, in order:

1. `fit_gnm_body_v4_to_reference.py` fits the 352 Body identity values and a 64-joint pose to Nat's rest mesh (dumped from Blender as Y-up metres with per-vertex albedo). Skin is picked from her texture by HSV (hue 0.025-0.085, saturation 0.4-0.72, value 0.3-0.78), which separates face and hands from braids, sweater and jeans. GNM's head and hand skin is pulled onto that skin; the rest of GNM's skin is kept inside her clothes. 22 joints are matched by name (`JOINT_MAP`), never by index.
2. `transfer_gnm_rig_to_reference.py` gives each Nat vertex the 88-row skin weights of the closest point on the fitted GNM skin. Braids (head-bound in her original rig and over 15 mm off GNM's skin) stay rigid on `head`, as before. It inverts the fitted pose's LBS so her mesh sits in GNM's bind pose, and copies the 383 expression deltas onto her face where GNM's face, mouth and eye masks are, fading out 15-30 mm from GNM's surface.
3. `blender_build_natalie_gnm.py` builds the 92-bone rig at the fitted joint positions, binds her mesh, adds the 383 shape keys, renders and exports `natalie_gnm_body_v4.glb` (76 MB with all morph targets).

Fit result (`docs/verification/natalie-gnm-body-v4/natalie_identity_fit.json`, 1,200 Adam steps): neck, head, arm, elbow, wrist, knee, ankle and toe joints within 0.6-4.9 mm of Nat's; hips 53 mm, spine 22-53 mm, clavicles 37 mm, hip joints 16-17 mm, where the two rigs put joints in different places inside the torso. GNM skin to her face skin: 7.1 mm median; to her hands: 3.7 mm median. 2,795 face vertices carry expressions.

Known limits:
- Her mouth is one closed surface with no interior, so jaw-open and mouth-open expressions stretch the lips instead of parting them. Opening the lip seam and adding a mouth bag is the fix.
- GNM's eyeballs, teeth and tongue were left out. At the fitted identity they sit in front of her painted eyes and lips.
- Walking and Running are not retargeted yet.

Renders are in `docs/verification/natalie-gnm-body-v4/natalie_*.png`.

## 11. Braid dynamics, Dec 22, 2026

Each braid is a bone chain that swings, falls back and collides with her body. `blender_natalie_braids.py` builds it inside `blender_build_natalie_gnm.py` when the build gets `reference_dump` (the rest-mesh dump from `blender_dump_reference.py`); it runs after the armature modifier and before any render or export, and overrides the transfer step's braid weights. The contract is `BRAID-CONTRACT.md`; the runtime solver is `src/braids.ts`.

What it builds on her mesh:
- 93 chains, `braid_{ii}_0` … `braid_{ii}_{n}` with 3-8 segments of 5-8 cm (492 deforming bones), the root parented to `head`, plus a non-deforming leaf `braid_{ii}_tip` at each tip. The tips survive `export_def_bones=False`, so the extras list them last in `chains[].bones` and `chains[].tip` is not used.
- Weights: braid vertices carry only `head` and their own chain, at most two influences each. The first 1.5 cm below the root stays on `head`; below that, a linear blend between the two segments that bracket the vertex's arc length. 447 sweater and collar vertices that had been labelled hair take the nearest body vertex's top four weights.
- 20 capsule colliders fitted to her clothed surface (head, neck, the three spine bones in 5 cm rows front and back, shoulders, arms, forearms), radius = 95th-percentile distance + 4 mm, in bone-local space. They go in the armature node's extras as `natalieBraids` with stiffness 0.08, damping 0.12, gravity -9.81 and 2 substeps.
- Rest pose = settled pose. The source braids started up to 62 mm inside her sweater. The build runs the solver for 4 s with her body still and makes the hanging chains the bind pose: rest penetration drops to 3.0 mm.
- Chains keep apart. In each of the two push-out passes, joints at the same depth in different chains are pushed apart, half each, to at least the smaller of their bind-pose distance and the sum of the two braid radii. Most head-turn hair intersections were braid against braid.

The source needed surgery first. `nat-two.glb` welds braids into the sweater, collar and jeans, so 1,050 hair/body and braid/braid edges are split, and 4,109 hair faces painted with sweater colour get a hair texel. Under the braids there was no sweater at all: the braids were her back, and part of her chest under the front bundle. The build adds a panel there (1,149 cells on the back, 393 on the front, 1 cm quads) that sits 3 mm inside the sweater, samples one sweater swatch, takes skin from her neck above the collar, and copies the nearest body vertex's weights.

Verification (`docs/verification/natalie-gnm-body-v4/braids_report.json`, 4 s at 60 fps: head turn ±45°, bend forward and sideways 30°, arms up 75°, hip turn 70°):

| per frame | braids solved | braids rigid on head |
| --- | --- | --- |
| deepest joint inside a capsule | 3.9 mm max, 1.6 mm mean | 83.7 mm max, 13.8 mm mean |
| braid vertices inside her body | 2,218 max, 903 mean | 5,794 max, 1,027 mean |

The rest frame has 751 vertices inside; most are photogrammetry fragments in the braid layer. Same-depth joints of different chains fall short of their minimum distance by 9.0 mm at worst (1.9 mm mean per frame). The exported GLB was checked by parsing it and by re-importing it in Blender: 492 braid joints, 93 tips, extras with 93 chains and 20 colliders on `NatalieRig`, joint frames within 8e-7 of Blender's, weight sums 1.0.

Renders: `natalie_braids_rest_back.png`, `natalie_braids_turn_{a,b}_{front,side}.png` (hip turn), `natalie_braids_bend_side.png`, and `natalie_braids_worst_rigid.png` against `natalie_braids_worst_solved.png` at t = 0.5 s, the frame where rigid braids sink deepest into her back.

Known limits:
- The bake painted the braids' shadows onto her sweater, so dark streaks stay where the braids used to lie.
- Some body vertices from the transfer step carry five influences. Braid and panel vertices carry four or fewer.
- Small hair fragments that belonged to no clear braid ride on the nearest chain and can look like flakes when it swings.
