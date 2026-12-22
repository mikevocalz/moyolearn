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
- GNM's eyeballs are left out. At the fitted identity they sit in front of her painted eyes.
- Braids are rigid on the head, with no secondary motion.
- Walking and Running are not retargeted yet.

Renders are in `docs/verification/natalie-gnm-body-v4/natalie_*.png`.

## 11. Lip seam and mouth interior, Dec 22, 2026

Nat's mouth in `nat-two.glb` is one closed surface with the lips painted on, so GNM's jaw-open and mouth-open expressions stretched the paint. The build now opens it. `transfer_gnm_mouth_to_reference.py` exports GNM's mouth at the fitted identity (skin around the mouth split into an upper and a lower side, the mouth sock, teeth, gums, tongue, lip corners and lip line) and `blender_natalie_lip_seam.py` applies it inside `blender_build_natalie_gnm.py --mouth`:

1. Lip line. Her face around GNM's mouth is projected to the front at 0.2 mm and sampled from the baked texture. A dynamic-programming path follows the dark contact line between the lips, with a small pull toward the geometric crease. Corners are where the line's darkness against the lips fades to half its peak. The line runs 57.6 mm corner to corner (GNM's mouth: 43.5 mm). On her coarse mouth mesh the geometric crease sits a median 4.3 mm off the painted line, so texture decides. `natalie_lip_line.png` shows the traced line.
2. Seam. The corner triangles are poked, every edge the line crosses is split, the crossed triangles are cut along it, and the 13 seam edges are ripped with the corners left joined: 15 seam vertices, 12 split into upper/lower pairs. New vertices interpolate position, UV, skin weights and normal; seam vertices keep their old normal as a custom normal.
3. Expressions. The 105 face vertices around the mouth get their 383 deltas again. Vertices above the line read GNM's upper skin (upper lip and everything above GNM's lip line), vertices below read GNM's lower skin (lower lip, chin), after mapping her mouth onto GNM's corner to corner and lip line to lip line. The two sides of the seam follow different GNM surfaces, so they part.
4. Mouth bag. GNM's 752-triangle mouth sock goes behind her lips at 1.15 times the teeth's width, so its walls clear the molars, with its front widened to her corners. It is bridged to the new lip borders with 84 triangles: 836 faces on a second material slot, `MAT_Natalie_MouthInterior`. The material is a gradient from her lip-line colour through dark-pink cheek tissue to a deep red throat; until Dec 22 it ran to near black, which left black wedges at her mouth corners. The bag takes GNM's own sock deltas, so its floor drops with the jaw.
5. Teeth, gums and tongue. GNM's own meshes (3,813 vertices, 7,480 triangles) become `NatalieMouth`, skinned to `head` as in GNM. GNM's dentition is 43.5 mm wide at the lips and hers is 57.6 mm, so the set is scaled in x only: 1.25x at the incisors, tapering over 12-45 mm of depth to 0.86x at the molars. Height and depth keep GNM's size. The set sits at her lip line, 4 mm back, 1.5 mm inside her skin; 8 vertices still outside after that are moved 6 mm inside. The parts move differently:
   - Upper teeth and gums have no shape keys, so they stay rigid on `head`.
   - Lower teeth and gums get one rigid transform per expression key, a least-squares (Kabsch) fit to GNM's lower teeth motion in that key. The largest gap between the fit and GNM's per-vertex motion is 1.3 mm. GNM opens the jaw with expressions and has no jaw joint.
   - The tongue is narrowed to 0.9x so its edges sit inside the lower arch. Its dorsum is eased (tanh) into a band 1 to 3 mm below the lower incisor tips, so it fills the floor between the molar rows without rising over them; 32 vertices this put inside the incisors or the lingual gums are moved out to 0.5 mm clear. In jaw and lip keys it rides with the jaw transform, so it keeps that height relative to the lower teeth at any opening. Only GNM's 32 tongue keys deform it, and each tongue-key vertex's delta is scaled down until the key, from -2 to +2, keeps it out of the teeth and gums.
   - Penetration, tested on every tongue vertex for all 182 keys that move the mouth at -2 and +2 (nearest point on the teeth and gums, inside when it lies behind that surface, within 4 mm): 0 mm against the lower set, 0 mm against the upper set, 0 mm at rest (`tongue.maxPenetrationMm`). Four key values that raise the lower incisors above rest, pushing the jaw past shut and the lower teeth through the upper ones, are skipped and listed (`tongue.skippedJawPastShut`). The test checks vertices, not edges crossing a tooth.
   - Lower occlusal heights (`lowerTeethOcclusalHeights`): at rest every lower crown top is within -1.6 to +0.4 mm of the incisor tips. At "ah" the back molars stand 9 mm above the incisor tips in head space, because GNM opens the jaw as a pitch of about 11 degrees around a hinge 65 mm behind the incisors: the incisors drop 13 mm and the back molars 3 mm. The rigid fit reproduces that pitch with no roll (left and right rows match within 0.3 mm), and the 0.86x molar scale moves the rows only sideways. In the 35-degree "ah" shot, the far molar row seen across the open mouth is that tilted row. `natalie_mouth_ah_side_cutaway.png` shows the arch in profile at "ah" with her near cheek removed.
   - Colour darkens with depth to 30% at the molars, through a `MouthShade` colour attribute, so the back teeth read as being inside the mouth.

   For each mouth shot the build counts lower teeth and gum vertices outside her skin: rays out through both cheeks and down through the chin, with the bag left out of the test surface. The count is 0 in every shot (`lowerJawVerticesOutsideSkin` in the report). Before the x scale tapered below 1, up to 8 back-gum vertices came through her jaw in `jaw_open`.

Neutral check: the mouth close-up at rest before and after the seam differ by at most 41 of 255 in any channel inside the lip box (716 x 188 px), mean 1.0. The largest differences are single pixels along the seam line; 4% of the box changes by more than 8.

Expressions used for the renders, picked by what each does to GNM's own lips and teeth: `lower_face_region_000` at -1 drops GNM's lower teeth 3.6 mm and parts its lips 3.0 mm (jaw open); `lower_face_region_003` at -1 parts the lips 3.3 mm with the teeth still (mouth open); `lower_face_region_001` at -1 lifts the lip corners 2.8 mm and widens the mouth 6.3 mm (smile). Shots: jaw open `000` -3; open wide `000` -4 with `003` -2; smile `001` -2.5; "ah" `000` -2.5 with `003` -1, front and 35 degrees to the side.

Reproduce (GNM Python 3.12+ environment, then Blender 5.2):

```sh
python packages/avatar/tools/transfer_gnm_mouth_to_reference.py \
  --fit natalie_identity_fit.json --out natalie_mouth.npz
blender -b --factory-startup --python packages/avatar/tools/blender_build_natalie_gnm.py -- \
  --reference nat-two.glb --pack gnm_body_v4_template.npz \
  --transfer natalie_on_gnm.npz --mouth natalie_mouth.npz --out-dir OUT
```

The GLB re-imports with `Natalie` (2 materials, 383 morph targets) and `NatalieMouth` (3 materials, 182 morph targets), both skinned to `NatalieRig`. Figures are in `docs/verification/natalie-gnm-body-v4/lip_seam_report.json`; renders are `natalie_mouth_*.png` there.

Not fixed here: light and dark patches on her cheeks in the close-ups. They show at the same places in renders of the pre-seam build with the same expressions, so the seam did not cause them. They line up with her texture's UV island edges; that cause is not confirmed.
