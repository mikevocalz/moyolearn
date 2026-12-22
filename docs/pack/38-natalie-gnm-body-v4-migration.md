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
- Walking and Running are not retargeted yet.

Renders are in `docs/verification/natalie-gnm-body-v4/natalie_*.png`.

## 11. Defect sweep, Dec 22, 2026

`tools/natalie_defect_sweep.py` measures the build in Blender: skin weights, a 17-pose battery (arms up, forward and crossed, deep squat, sit, torso twist ±60°, head up/down/left/right, wrist flex and extend, forearm, upper-arm and thigh twist, fist), self-intersections, collapsed and flipped triangles, thickness at each joint, face keys, mesh topology and a GLB re-import. `tools/blender_natalie_fixes.py` holds the fixes; the build calls `apply()` right after binding. Every number is in `docs/verification/natalie-gnm-body-v4/defects_report.json`, with before/after renders named `natalie_fix_<topic>_{before,after}.png`.

Fixed:
- Four influences per vertex. 414 vertices had a fifth, which went to `JOINTS_1`/`WEIGHTS_1`, where three.js does not read it; the GLB now has `JOINTS_0`/`WEIGHTS_0` only and every vertex sums to 1.
- Normals across UV seams. The build cleared Nat's custom normals, so each of her 1,711 UV islands shaded on its own (18,330 seam pairs over 10°, now 1,787 kept as hard edges). This was the light/dark break along her jaw in three-quarter view.
- Squares on her cheeks, chin and upper lip. The source normal map leans each UV island its own way (nat-two.glb shows the same squares). The base colour is clean. Per island, the build keeps normal-map detail finer than 12 texels and drops the lean (90th-percentile island tilt 17.7° to 6.3°).
- Expressions no longer drag the hairline: 356 hair vertices moved up to 2.7 mm at slider 2.5, now 4 vertices and 1.3 mm. Left/right eye-key balance went from 0.77 to 0.93.
- GLB size 76.1 MB to 11.4 MB: base colour 8192 to 4096 px, images exported as JPEG. All 383 morph targets stay.
- Ground contact. With no clip playing her soles were 11.26 cm under the floor; now 0.00 cm. The build passes the Walking/Running retarget a copy of the fit with that shift removed from its translation, so the clips still bottom out at 0.00 cm.
- Twist helpers at runtime. glTF drops Blender drivers, so the 24 twist helpers and four `_untwisted` joints stayed at rest in three.js. The driver table now ships in the rig's glTF extras as `gnm_twist_helpers`, and `parseGNMTwistTable`/`solveGNMTwistHelpers` in `src/gnm/body-v4-contract.ts` evaluate it. `tools/verify_gnm_twist_three.mjs` poses GNM's extreme fixture in three.js: 0.01 mm from Blender with the helpers, 99 mm without.

Tried and not kept: moving the hips, spine_3 or clavicles (the fit's 37-53 mm joint errors are naming differences, and every offset made sitting and squatting worse), moving the shoulder pivot (fewer arm-forward intersections, but the upper arm collapsed under twist), and smoothing weights at the joints (no gain at elbows, hips or knees).

- Volume at shoulders, hips and knees. `tools/blender_natalie_correctives.py` adds 16 corrective shape keys (shoulder up, forward and across; elbow; hip flex; knee bend and a deep-knee in-between; wrist flex; both sides). Each one is dual-quaternion skinning minus linear skinning at its target pose, moved back to rest space and masked to the joint's own skin. Blender drives them from the joint's swing angle with twist removed; the table ships in rig extras as `gnm_pose_correctives`, and `solveGNMPoseCorrectives` in `src/gnm/body-v4-contract.ts` sets the morph weights at runtime. Knee thickness in the deep squat goes from 0.52 to 0.89 of rest, hip in the sit from 0.45 to 0.59, shoulder with arms up from 0.51 to 0.70. The three.js check now applies the correctives too and still matches Blender's twist helpers within 0.03 mm.
- Painted iris under eye keys. Her eyes are painted on two or three 10-12 mm triangles each, so GNM's eye keys dragged the iris 5.1-5.5 mm. The build now holds the sclera triangles and the iris still in every eye key and gives the ring around them half the motion: 0.0 mm at slider 2.5. Separate eyeball meshes were rejected because her lashes and lid liner are painted on those same triangles, and a projected eyeball would show the iris twice.
- Jaw silhouette. `smooth_jaw()` splits the 1,082 edges of the jaw and chin band once and puts each midpoint on the curve its welded end normals describe, so both copies of a UV-seam edge land together. UVs, weights and every shape key are interpolated. It runs in `finish()`, after the lip-seam step reads her original vertices.
- Cheek line. The normal map is now decoded to world space with the per-island frames it was baked against, each vertex's low-frequency normal is rotated onto the welded normal, and the result is re-encoded against the welded frames. Both sides of an island border get the same rotation, which removed the last line.

Contact keys. The volume keys pushed restored calf into thigh and thigh into belly (squat 1,489 to 1,929 new crossing triangle pairs, sit 651 to 937) and left the shoulder at 0.08 of rest thickness with the arms crossed. Six more keys (sit, squat and arms crossed, each side) fix that. Each is solved once in pose space until no new crossings remain: parts that meet at a joint separate along the plane bisecting the two limbs, the chest gives way to a resting arm down to 95% of its depth, joint skin keeps at least 65% of its rest distance from its bones, and flipped or squashed triangles relax back toward their rest edge lengths. A contact key is driven by the product of two joints' swing ramps; table rows carry the second ramp in an `and` list, which `solveGNMPoseCorrectives` multiplies in. Against no correctives at all: squat 51 crossings (was 1,489), 98 flipped (339), 3 collapsed (88); sit 66 (651), 23 (357), 0 (89); arms crossed 634 (1,291), 15 collapsed (20), shoulder 0.64/0.65 of rest (0.15/0.12). Arms crossed still has 169 flipped triangles against 128, in the chest skin folded under the left armpit. Renders: `natalie_fix_contacts_{before,after}.png`. Braid weights and head-turn hair intersections belong to the braid lane and are listed in the report.

The 18 avatar test files that fail locally fail on `Cannot find package 'three'` because the clone has no `node_modules`; CI's build, typecheck, lint and test job passes on #171. The red `verify` check on #171 is the npm freshness gate (`react-native-gesture-handler@3.5.0` is not latest), unrelated to the avatar.
