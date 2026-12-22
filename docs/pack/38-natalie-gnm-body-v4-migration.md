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
- Braids are rigid on the head, with no secondary motion.

Renders are in `docs/verification/natalie-gnm-body-v4/natalie_*.png`.

## 11. Walking and Running retarget, Dec 22, 2026

`packages/avatar/tools/blender_natalie_retarget.py` bakes nat-two.glb's `Walking` (32 frames) and `Running` (20 frames) clips onto `NatalieRig` and exports them as glTF animations with those names. nat-two.glb samples both clips at 30 fps, so the tool imports and bakes at 30 fps and every source sample lands on a whole frame.

How it maps the motion:

- The rest offset for each of the 22 `JOINT_MAP` pairs comes from the identity fit's 64-joint pose and translation, which puts GNM's limb joints within 0.6-4.9 mm of nat-two's rest joints (section 10). Per frame, each mapped GNM bone takes the source bone's world rotation change from its rest: `W_gnm(t) = W_src(t) * W_src_rest^-1 * W_gnm_fit`. The tool turns that into local quaternions down the GNM hierarchy and never copies local Euler values.
- The six spine joints map one to one (`spine`..`spine.005` onto `hips`..`head`), so the spine bend spreads over the same segments as the source.
- Hips translation is the source root's world displacement times the leg-length ratio, 1.0158 (GNM thigh plus shin in the fit pose over nat-two's).
- Fingers have no source joints. They get a relaxed curl about GNM's flexion axis on top of the fit pose (0.10-0.45 rad per segment, thumb least, pinky most). Eyes keep the fit pose.
- Only the 64 control bones are keyed. The 28 twist helpers follow through their drivers, and the glTF exporter samples them per frame.
- `nla.bake` with visual keying writes the final `Walking` and `Running` actions.

Foot contact is measured on the mesh: the lowest vertex weighted to each foot and toe bone, for nat-two's own rig and mesh and for the retarget, against the ground at z = 0 (nat-two's rest sole height is 0.0 cm). A foot is in contact when its sole is within 3 cm of the clip's lowest sole. Both clips walk in place, so a planted foot moves backwards at belt speed in the source too. Belt speed is the largest horizontal ankle or toe speed over the source's contact frames; slide is how far the retarget's ankle and toe steps differ from the source's on contact frames.

| Clip | Measure | Source | Retarget, raw | Retarget, fixed |
|---|---|---:|---:|---:|
| Walking | lowest sole (cm) | 1.84 | 2.08 | 0.07 |
| Walking | belt speed (cm/frame) | 6.31 | 6.42 | 6.31 |
| Walking | slide vs source (cm/frame) | 0 | 0.29 | 0.00 |
| Walking | largest per-frame joint rotation (deg) | 20.98 | 20.98 | 20.10 |
| Running | lowest sole (cm) | 1.69 | 1.48 | 0.00 |
| Running | belt speed (cm/frame) | 18.51 | 18.89 | 18.51 |
| Running | slide vs source (cm/frame) | 0 | 0.76 | 0.00 |
| Running | largest per-frame joint rotation (deg) | 38.19 | 38.19 | 38.71 |

Two fixes run, in this order, each followed by a fresh `nla.bake`:

1. Pelvis height. Both raw clips float more than 1 cm at their lowest frame (nat-two's own clips float 1.7-1.8 cm), so the hips drop by a constant 2.08 cm for Walking and 1.48 cm for Running. A constant drop keeps the hip bob and stride.
2. Foot lock. A planted phase is a run of frames where either rig's sole is in contact and at least one frame moves less than 1.5 cm vertically, so a toe brushing the floor mid-swing is not locked. On those frames a two-bone IK on `{side}_leg` and `{side}_knee` puts the ankle on a target that starts at the retarget's own ankle and then moves exactly as the source ankle moves, at the ankle's own height; the knee stays on the side of its current bend. The foot then turns about the ankle so `{side}_toe_base` follows the source toe the same way. The two frames after a phase blend back at 2/3 and 1/3. Walking locks 17 left and 20 right frames, Running 4 and 6. The lock keys only the leg, knee and foot control bones.

After both fixes the retarget's planted feet match the source's belt speed and step for step, and no sole goes below the ground. Running's largest per-frame rotation rises from 38.19 to 38.71 degrees, on `right_foot` at frame 16, the frame where the source has its own 38.19 degree step.

No knee pops or elbow flips, before or after the lock: knees never bend backwards (Walking 9-78 degrees, Running 5-150), no elbow bend plane turns over between frames, and knee and elbow bend ranges match the source within 0.5 degrees. Running has per-frame steps over 30 degrees (right foot 38.7, right knee 34.0) because a 0.63 s running stride sampled at 30 fps swings the leg that fast. They are in nat-two's clip at the same frames, move in one direction, and are kept.

The exported GLB has 92 joints and two animations, `Walking` (1.033 s) and `Running` (0.633 s), each animating all 92 joints. Re-imported into an empty scene, both clips play with 32 and 20 frames, match the Blender rig to 0.0084 mm and 0.0 degrees on every bone and frame, and loop: first and last frames agree to 0.002 mm. The GLB stays local (76.2 MB); it is not committed.

Reproduce, from the section 10 build output:

```sh
blender -b --factory-startup --python packages/avatar/tools/blender_natalie_retarget.py -- \
  --blend OUT/natalie_gnm_body_v4.blend --reference nat-two.glb \
  --fit natalie_identity_fit.json --pack OUT/gnm_body_v4_template.npz \
  --out-dir OUT/retarget --renders-dir docs/verification/natalie-gnm-body-v4
```

The build adds the clips itself when given the fit: pass `--fit natalie_identity_fit.json` to `blender_build_natalie_gnm.py` and its GLB carries both animations and its report a `clips` block.

Evidence in `docs/verification/natalie-gnm-body-v4/`: `retarget_report.json` (per-clip frame counts, foot heights, belt speed, slide, both fixes, rotation jumps, knee and elbow checks, the bone map and the GLB re-import), `natalie_walk_contact.png` and `natalie_run_contact.png` (side view, four frames, nat-two's rig on top and the retarget below, on a ground plane), and `natalie_walk_front.png` and `natalie_run_front.png` (one front frame each, source left, retarget right).

Open: in the bind pose with no clip playing, the rig sits 8.54 cm below nat-two's ground line, because the build does not apply the fit translation to the rest pose. Both clips include that translation, so her feet are on the ground while they play.
