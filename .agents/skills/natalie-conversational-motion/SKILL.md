---
name: natalie-conversational-motion
description: Design, integrate, retarget, and validate natural conversation-driven body, hand, head, and listener gestures for Natalie. Use when working on co-speech motion, gesture generation, StreamTalk, conversational motion providers, GNM Body v4 retargeting, or avatar social behavior.
---

# Natalie conversational motion

## Read first

1. `docs/pack/38-natalie-gnm-body-v4-migration.md`
2. `docs/pack/39-natalie-conversational-motion.md`
3. `docs/decisions/adr-113-body-motion-layer.md`
4. `.agents/skills/natalie-gnm-body-v4/SKILL.md`
5. `.agents/skills/blender-mcp/SKILL.md`
6. `.agents/skills/natalie-motion-dataset-rights/SKILL.md`
7. `.agents/skills/natalie-motion-evaluation/SKILL.md`
8. `.agents/skills/natalie-streamtalk-worker/SKILL.md`
9. `.agents/skills/natalie-gnm-motion-runtime/SKILL.md`

Natalie remains the existing Moyo character. Do not create a second avatar, replace her model, overwrite `nat-two.glb`, or build a disconnected demo character.

## Model responsibilities

- StreamTalk is the primary co-speech motion candidate. Its upstream inference processes overlapping windows with key-pose anchoring and part-aware hand/body/root branches. The current HTTP wrapper is batch/request oriented, not a zero-latency live stream.
- Gesture Generation from Trimodal Context is a comparative speech/text/speaker-conditioned baseline. Its repository is governed by ETRI's AIR License and Service Agreement; commercial use requires an ETRI technology license.
- PATS is a style-diversity research/evaluation source. Its dataset is CC BY-NC 2.0.
- Talking With Hands is a spontaneous dyadic hand/finger-motion research source. Its dataset is CC BY-NC 4.0.
- Keep all four source adapters represented in the catalog. Do not silently treat research-only sources as commercial training inputs.

## Runtime boundary

- Keep PyTorch, CUDA, model checkpoints, dataset readers, and GPU inference out of Expo/React Native bundles.
- Run inference in a separately versioned worker/process. StreamTalk uses Python 3.9, PyTorch 2.0, CUDA 11.8, WavLM, BEAT2, and SMPL-X. GNM fitting/retargeting uses a separate Python 3.12+ process. Do not force these incompatible environments into one interpreter.
- Exchange versioned, bounded motion chunks. Include provider ID, checkpoint hash, fps, joint names, coordinate convention, units, frame count, and model version.
- Keep audio-clock ownership in the existing speech/audio pipeline. Motion sampling must use supplied timestamps, not its own competing playback clock.
- Keep the face bus as the sole expression writer. Do not let a motion provider write morph targets directly. StreamTalk's expression output is ignored; Natalie's 383-value GNM expression space remains driven by the existing face bus.
- Keep durable app state in Zustand. Use refs or the existing imperative frame pipeline for per-frame transient data; do not introduce React useState for motion state.

## Retargeting

- Normalize by semantic joint names, rest-pose alignment, and explicit coordinate-basis transforms.
- Never map skeletons by array index, guessed joint order, or matching joint counts.
- Require a complete mapping for every target control joint and explicit source/target safety semantics.
- GNM Body v4 consumes 64 bone-aligned control joints; its 88-joint deformation rig remains an internal deformation contract. Do not feed 88-joint data as if it were the 64-control pose.
- Keep root translation in meters and rotations in radians. Record every conversion.
- Validate both the provider-space track and the retargeted GNM-space track with the existing gesture firewall. Reject the entire chunk on one invalid frame and fall back to the existing calm idle behavior.

## Conversational behavior

Support speaking and listening, not only speech playback:
- Content gestures: count on fingers, trace a shape, indicate the learning board, offer an open palm below shoulder height.
- Regulatory gestures: natural beats, turn yield, thinking pause.
- Attention gestures: subtle backchannel nods, pre-speech anticipation, gaze breaks.
- Stillness is a valid output. Never fill silence with motion.
- Do not infer emotional intensity from a child's voice to create pressure or simulated attachment. Use only approved lesson/tutor intent signals.
- Preserve reduced-motion, safety, and accessibility policies.

## Quality bar

A provider is not integrated because it returns an array. Require:
- Semantic alignment between gesture and spoken content.
- Beat timing against the audio clock.
- Long-session continuity without pose drift.
- Diverse but restrained gesture selection.
- Natural hand/finger articulation and believable settling.
- Listener reactions during learner turns.
- No reach toward camera, lean-in intimacy, prolonged stare, beckoning, simulated affection, or manipulative disappointment.
- Deterministic fixtures and rendered Blender evidence for neutral, speaking, listening, hands, turn-yield, and long-horizon cases.

Do not claim naturalness from FGD alone. Combine objective metrics, deterministic tests, visual review, and human evaluation.

## Completion rules

No placeholder provider, fake checkpoint, mock inference presented as real, unverified rig map, or license bypass. If a provider cannot run in the current environment, report the exact missing dependency and keep its adapter boundary testable. Never claim Blender validation without a live Blender MCP call or reproducible background render.
