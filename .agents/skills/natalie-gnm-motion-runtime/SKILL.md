---
name: natalie-gnm-motion-runtime
description: Integrate generated conversation motion into Natalie's GNM Body v4 64-control/88-deformation runtime, including twist helpers, audio-clock sampling, idle/listening composition, and Blender calibration.
---

# Natalie GNM Body v4 motion runtime

## Read first

1. docs/pack/38-natalie-gnm-body-v4-migration.md
2. docs/pack/39-natalie-conversational-motion.md
3. docs/runbooks/natalie-conversational-motion.md
4. .agents/skills/natalie-gnm-body-v4/SKILL.md
5. .agents/skills/blender-mcp/SKILL.md
6. .agents/skills/natalie-motion-evaluation/SKILL.md
7. .agents/skills/natalie-conversational-motion/SKILL.md

## Rig contract

- 64 bone-aligned control joints drive motion.
- 88 deformation bones are skinned: controls plus 24 swing/twist helpers.
- Use the exact joint order and twist metadata from motion_runtime_manifest.json emitted beside the GLB.
- The exporter computes helper axes and twist scales from the actual GNM deformation rig. Do not rebuild them from guessed names or indexes.
- Every control and deformation bone must resolve in the imported GLB. A missing bone is a hard error.
- GNM bone-aligned axis-angle (x,y,z) maps to Blender/glTF bone-local (x,z,-y), as used by blender_gnm_body_v4.py.
- Helper twist uses the exact 2*atan2 projection from the Blender authoring script. Do not approximate with Euler extraction.

## Ownership and sampling

- GNM Body v4 motion driver claims the shared neck/head writer token. The legacy SMPL-X body frame must not run alongside it.
- The render loop supplies time, frame ID, delta time, and tutor turn-taking cues. The motion player owns no timer and no second audio clock.
- Keep frame-local buffers imperative. Do not add React useState or a second app state store; Zustand remains the durable app-state source.
- The face bus remains the only writer for expression morphs and speech visemes. StreamTalk's face/expression output is ignored.
- Compose the existing deterministic IdleEngine layer for breathing, posture, gaze, nods, shoulders, wrists, and hand settling. Silence is valid; do not fill every pause.
- Reduced motion must submit a neutral pose and stop advancing the idle engine.
- Release restores rest quaternions, root position, and writer ownership.

## Calibration gate

The target pitch axis/sign must be verified against the exact exported GLB. The retarget worker emits safetySemanticsVerified=false until the calibration file is approved and its GLB SHA-256 matches the mounted asset. Never toggle the flag by hand in a request or by an environment variable.

Use the Blender axis-calibration script, inspect front/side renders, verify the intended forward pitch and shoulder/neck behavior, then approve the matching GLB hash. The TypeScript prepareConversationMotion function must reject unverified profiles.

## Acceptance

- 64 control and 88 deformation bones resolve exactly.
- Twist helper axis/scale metadata matches the Blender export.
- GNM frame and root translation units are explicit.
- Audio-clock sampling is deterministic and has no per-frame heap churn.
- No concurrent body/neck writer.
- No face morph writes outside the face bus.
- Speaking, listening, backchannel, pause, turn-yield, hand articulation, silence, reduced-motion, and long-horizon clips render correctly.
- Gesture firewall passes before and after retargeting.
- Run unit tests, typecheck, lint, Blender renders, GLB round-trip, and device performance checks. Report only evidence actually produced.
