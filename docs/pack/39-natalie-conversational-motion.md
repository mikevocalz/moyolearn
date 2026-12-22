# Natalie — conversational motion intelligence

**Doc 39 · Moyo platform pack · Date:** Dec 22, 2026  
**Status:** Architecture and renderer-free retarget contract added; model-worker integration and live rig validation remain follow-up work.  
**Depends on:** PR #171, Natalie GNM Body v4 foundation.

## 1. Goal

Natalie should move like a person participating in a conversation. Motion must follow meaning, speech rhythm, turn-taking, and listening context. It must also know when to stay still.

The system covers:
- Speaking gestures that emphasize meaning and prosody.
- Listening reactions, nods, gaze breaks, and turn-yield behavior.
- Hand and finger articulation.
- Head, shoulder, torso, and root coordination.
- Gesture diversity across teaching, Q&A, storytelling, and casual conversation.
- Safe stillness during pauses and reduced-motion mode.

This is a motion-generation layer for the existing Natalie model. It does not create a replacement avatar or own the face bus.

## 2. Four-source research stack

| Source | Intended role | Verified terms | Moyo use |
|---|---|---|---|
| [StreamTalk](https://github.com/Xiangyue-Zhang/StreamTalk) | Primary streaming co-speech generator; long-horizon key-pose anchoring; separate hand/body/root branches | Code MIT; [checkpoint card](https://huggingface.co/X-Zhang/StreamTalk) declares MIT. README lists BEAT2, WavLM, and SMPL-X as external assets. BEAT2 HF card declares Apache-2.0. | Primary inference candidate after the exact WavLM and SMPL-X assets are audited. |
| [Gesture Generation from Trimodal Context](https://github.com/ai4r/Gesture-Generation-from-Trimodal-Context) | Text + audio + speaker-conditioned comparison baseline | ETRI AIR License and Service Agreement. Commercial use requires an ETRI Technology License Agreement; noncommercial use is under GPLv3. | Research comparison only; blocked from commercial use without the ETRI agreement. |
| [PATS](https://github.com/chahuja/pats) | Speaker/style diversity and pose/audio/transcript alignment | CC BY-NC 2.0 | Noncommercial research/evaluation only. Never mix into a commercial training corpus. |
| [Talking With Hands 16.2M](https://github.com/facebookresearch/TalkingWithHands32M) | Spontaneous dyadic body, hand, and finger motion | CC BY-NC 4.0. The archived GitHub release contains a subset of the full paper dataset. | Noncommercial research/evaluation only. |

The four sources stay visible in the source catalog, but all four are currently noncommercial-only. StreamTalk's official inference path requires SMPL-X model/software, whose license does not permit commercial products/services without separate authorization. Trimodal Context requires an ETRI commercial agreement; PATS and Talking With Hands are CC BY-NC. The runtime gate rejects all four in commercial mode. Do not remove or bypass that gate.

Primary references:
- [StreamTalk precomputed inference data](https://huggingface.co/datasets/X-Zhang/StreamTalk-Inference-Data) provides prediction-only NPZ archives for an offline retarget smoke test; its card explicitly retains BEAT2 and SMPL-X terms.
- StreamTalk README and model card: https://github.com/Xiangyue-Zhang/StreamTalk and https://huggingface.co/X-Zhang/StreamTalk
- BEAT2 model card: https://huggingface.co/datasets/H-Liu1997/BEAT2
- ETRI license: https://github.com/ai4r/Gesture-Generation-from-Trimodal-Context/blob/master/LICENSE.md
- PATS license: https://github.com/chahuja/pats/blob/master/README.md
- Talking With Hands license: https://github.com/facebookresearch/TalkingWithHands32M/blob/main/LICENSE

## 3. Architecture

The inference worker is separate from the mobile/web renderer:

1. Conversation context supplies speaker turn, transcript, audio timing/features, language, tutor intent, and approved lesson affect.
2. A provider adapter produces a timestamped motion chunk plus provider ID, checkpoint hash, skeleton name/order, rotation convention, coordinate frame, and units.
3. Source-space safety validates the complete chunk.
4. Retargeting maps semantic joint names and explicit coordinate bases into the GNM Body v4 64-control-joint pose.
5. Target-space safety validates the retargeted chunk.
6. The existing avatar frame pipeline samples the chunk on the speech/audio clock and composes it with authored idle/presence motion.
7. The existing face bus remains the only expression writer. Gesture inference never writes morph targets directly.

PyTorch, CUDA, model checkpoints, and dataset tooling must not enter Expo bundles. StreamTalk currently documents Python 3.9 / PyTorch 2.0 / CUDA 11.8. The GNM fitting/export toolchain requires Python 3.12+. Keep them in separate environments and exchange versioned interchange data.

## 4. GNM Body v4 retarget contract

The GNM Body v4 contract is 352 identity values, 383 expression values, 64 control joints, and 88 deformation joints. Motion generation targets the 64 bone-aligned control joints. The 88 deformation joints and twist helpers remain the GNM deformation layer.

Every provider requires a versioned retarget profile:
- Exact provider joint order.
- Exact target control-joint order from the exported GNM asset manifest.
- A semantic source-to-target mapping for every target control joint.
- A proper rotation-basis matrix per mapped joint.
- Source and target safety semantics (torso, shoulders, head, pitch axis/sign).
- Explicit root-translation basis and unit scale when translations are present.

Never map by array index, joint count, or guessed names. A profile mismatch is a rejected chunk, not an invitation to guess. Preserve the original provider track for diagnostics; do not mutate it in place.

The implementation now includes isolated StreamTalk and GNM retarget services, an authenticated gateway, a signed TTS-only motion route, a pure TypeScript payload parser, a one-writer GNM runtime driver, and an audio-clock motion player. It does not claim that a live GPU inference, Blender GLB calibration, or device render has been run in this PR.

## 5. Safety and child-facing behavior

Use the existing gesture vocabulary and structural gate. Permitted functions are attention, illustrative, and regulatory. Examples include backchannel nods, pre-speech anticipation, beats, turn-yield, thinking pauses, count-on-fingers, trace-shape, indicate-board, and open-palm-offer.

Reject reaching toward camera, lean-in intimacy, sustained staring, simulated affection, beckoning, attention-seeking waves, and disappointed/sulking gestures. Reject the whole chunk if any frame fails; do not splice around the bad frame. The GNM profile must include per-joint pitch axis/sign calibration for torso, neck, head, and shoulders. A Blender script generates front/side evidence renders and a calibration JSON bound to the exact GLB SHA-256. It writes verified=false by default; an explicit approval flag is allowed only after visual review. Fall back to the existing calm idle behavior.

Silence is a valid motion output. No motion model should fill every pause. Reduced motion remains a hard render policy.

## 6. Evaluation

Use pinned splits and checkpoint hashes. Report:
- FGD.
- Beat consistency / audio-motion alignment.
- Gesture diversity relative to ground truth.
- Semantic alignment with transcript spans.
- Joint velocity and acceleration/jerk.
- Root drift and long-horizon seam stability.
- Hand/finger articulation and settling.
- Listener-response and turn-transition timing.
- Stillness ratio and gesture density by scenario.

FGD alone is not a naturalness score. Every model comparison needs synchronized audio/video renders, deterministic fixtures, and human review. Use the Natalie motion evaluation skill.

## 7. Acceptance gates

- [ ] Exact four-source catalog and rights gate are present.
- [ ] No dataset, checkpoint, WavLM, or SMPL-X binary is committed to Git.
- [ ] StreamTalk worker environment is isolated from the GNM Python environment.
- [ ] Provider output carries complete provenance and timing metadata.
- [ ] Calibrated per-joint GNM safety semantics pass the pre-playback and post-retarget gesture gates.
- [ ] All 64 GNM control joints have explicit semantic mappings.
- [ ] Root translation units and basis are explicit.
- [ ] Audio-clock sampling does not introduce a second playback clock.
- [ ] Face bus remains the sole expression writer.
- [ ] Blender renders cover speaking, listening, hand gestures, silence, and long-horizon transitions.
- [ ] Phone/tablet/XR performance, fallback, and reduced-motion behavior are measured.
- [ ] Commercial mode remains blocked for any uncleared source or dependency.

## 8. Current implementation boundary

Implemented in this PR:
- Four-source catalog with a fail-closed commercial-use policy.
- StreamTalk Python 3.9/PyTorch 2.0/CUDA 11.8 research worker pinned to an upstream commit, with official checkpoint-manifest verification and per-request temporary files.
- Separate CPU-only Python 3.12 retarget worker using the exact 64-joint bone-aligned orientation matrices exported beside Natalie's GLB; it does not download a floating GNM model.
- Semantic SMPL-X-to-GNM mapping, including neutral terminal finger controls rather than guessed values.
- Authenticated internal gateway and server-generated TTS audio signing. The audio queue requests motion asynchronously; speech playback does not wait for inference.
- Typed TypeScript payload parser, research/commercial rights gate, per-joint safety semantics, GNM one-writer runtime driver, twist-helper support, deterministic idle/listening composition, audio-clock player, and a queue-to-avatar GNM motion bridge.
- Blender export of the exact 64/88 runtime manifest and a per-joint axis calibration/evidence-render script.
- Unit tests for rights, mapping, coordinate transforms, safety axes, runtime twist helpers, reduced motion, signed audio tokens, and malformed payloads.

Still required before the GNM motion can be displayed:
- Build the actual GNM Body v4 GLB and motion_runtime_manifest.json in Blender from the approved Natalie body source.
- Run verify_natalie_gnm_motion_axes.py, visually inspect the baseline and every per-joint render, and approve the calibration against the exact GLB SHA-256.
- Publish the GLB and matching manifest to the app asset host and switch the stage from the legacy SMPL-X body asset to GNM Body v4. The current stage exposes the audio-clock motion clip but still renders the legacy rig.
- Run a real GPU inference with locally authorized SMPL-X, BEAT2, and WavLM assets; no checkpoint or licensed asset is committed to Git.
- Run live Blender round-trip, web/native device renders, long-horizon seam tests, and device performance checks.

The four-source catalog is integrated, but Trimodal Context, PATS, and Talking With Hands remain research comparison/training sources. Their raw archives have not yet been normalized into a common GNM training corpus or used to fine-tune StreamTalk. Do not claim multi-dataset fine-tuning or live inference is complete.

Do not merge this PR until CI is green and the required asset/Blender acceptance evidence has been attached.
