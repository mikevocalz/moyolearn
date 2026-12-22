# Natalie conversational-motion runbook

## 1. Read the required skills

- .agents/skills/natalie-conversational-motion/SKILL.md
- .agents/skills/natalie-motion-dataset-rights/SKILL.md
- .agents/skills/natalie-streamtalk-worker/SKILL.md
- .agents/skills/natalie-gnm-motion-runtime/SKILL.md
- .agents/skills/natalie-motion-evaluation/SKILL.md
- .agents/skills/natalie-gnm-body-v4/SKILL.md
- .agents/skills/blender-mcp/SKILL.md
- .agents/skills/no-ai-slop/SKILL.md

## 2. Research-only rights gate

The complete StreamTalk worker is noncommercial-only because the official
inference path requires SMPL-X model/software assets under noncommercial
scientific research terms. StreamTalk code/checkpoint MIT and BEAT2 Apache-2.0
do not override that dependency license.

Trimodal Context requires an ETRI commercial agreement. PATS is CC BY-NC 2.0.
Talking With Hands is CC BY-NC 4.0. Keep all four sources in research mode;
the runtime rejects commercial mode. Do not put source archives, audio,
checkpoints, WavLM weights, or SMPL-X assets in Git.

## 3. StreamTalk worker (Python 3.9 / PyTorch 2.0 / CUDA 11.8)

Pinned upstream:
- https://github.com/Xiangyue-Zhang/StreamTalk
- Commit: eab85b9defa3dd18697de76198c996c7ac0f4d45
- Entry point: Scripts/FM/TestFixedExpressions_keyposes.py

Download the pinned BEAT2 English snapshot:

    hf download H-Liu1997/BEAT2 --repo-type dataset \\
      --revision 8689ecb43513ba31964fd60e0ca69be02d3b0872 \\
      --include "beat_english_v2.0.0/**" \\
      --local-dir /secure/datasets/beat2

Mount the resulting `beat_english_v2.0.0` directory as
`BEAT2_DATA_DIR_HOST`.

Download the pinned WavLM Large model:

    hf download microsoft/wavlm-large --revision c1423ed --local-dir /secure/models/wavlm-large

Mount it read-only as `/models/wavlm`.

Download both official StreamTalk checkpoints:

    hf download X-Zhang/StreamTalk \\
      streamtalk_speaker2_combined_e0946_cfg3.pt \\
      streamtalk_speaker_all_e0940_cfg3.pt \\
      --local-dir /secure/models/streamtalk

The pinned StreamTalk code supplies the release `manifest.json` and official
verifier. The worker creates a temporary verification directory with symlinks
to both read-only checkpoint files and verifies both before first inference.
The selected checkpoint is the all-speaker model in the example configuration.

Build the worker image from `services/streamtalk-worker`. Run it only on a GPU
host with NVIDIA Container Toolkit. Mount locally acquired assets under their
official terms. The service is disabled unless both research environment flags
are set.

Required variables:
- NATALIE_MOTION_RESEARCH_ENABLED=true
- NATALIE_MOTION_USE_MODE=research
- STREAMTALK_CHECKPOINT_DIR=/models/streamtalk
- STREAMTALK_CHECKPOINT=/models/streamtalk/streamtalk_speaker_all_e0940_cfg3.pt
- BEAT2_DATA_DIR=/datasets/beat2
- BEAT2_REVISION=8689ecb43513ba31964fd60e0ca69be02d3b0872
- BEAT2_SPLIT_CSV=/datasets/beat2/train_test_split.csv
- SMPLX_MODEL_PATH=/licensed-assets/SMPLX_NEUTRAL_2020.npz
- STREAMTALK_REFERENCE_MOTION=/datasets/beat2/smplxflame_30/2_scott_0_1_1.npz
- STREAMTALK_REFERENCE_PID=2_scott_0
- WAVLM_MODEL_ID=/models/wavlm
- WAVLM_MODEL_REVISION=c1423ed

The worker records checkpoint, BEAT2 split, reference-motion, and WavLM
content hashes in provenance. The reference speaker ID and motion filename
must match. Select the profile only after reviewing the reference voice and
motion style. Never infer learner identity or personality from voice.

The worker accepts POST /v1/motion/generate with multipart field audio. It
normalizes to 16 kHz mono WAV, limits input size/duration, serializes GPU
inference, requests StreamTalk's local joint rotations (`--local 0`),
validates 30 fps and the exact 55-joint SMPL-X order, and deletes its temporary
directory after the request. The endpoint is batch/request oriented; it is not
a zero-latency live streaming API.

## 4. Fast offline smoke test

Before provisioning the GPU worker, use the published prediction-only
StreamTalk archive to validate the retargeter and the final GNM rig. The
archive contains local SMPL-X pose arrays and translations; it does not contain
audio, ground truth, WavLM, or model weights. The dataset card is marked
`other` and says BEAT2 and SMPL-X terms remain applicable. Research mode only.

    wget https://huggingface.co/datasets/X-Zhang/StreamTalk-Inference-Data/resolve/main/streamtalk_speaker2_e0946_cfg3_npz.tar.gz
    echo "859cb968c04804a797e3f8eb17aeba1f91bda29305f970564c9be481e41fa452  streamtalk_speaker2_e0946_cfg3_npz.tar.gz" | sha256sum -c -
    tar -xzf streamtalk_speaker2_e0946_cfg3_npz.tar.gz

    python services/gnm-retarget-worker/import_streamtalk_inference_npz.py \\
      --input <extracted>/res_2_scott_0_1_1.npz \\
      --output /tmp/natalie-motion-input.json \\
      --model-version streamtalk-e0946-cfg3 \\
      --archive-name streamtalk-speaker2-e0946-cfg3 \\
      --checkpoint-sha256 07065d52e333cc48960e4e8fad5c0331f6b9e482f14aa1b78cb721904da5b075

The adapter converts the NPZ's local SMPL-X axis-angle to local axis-angle rotations unchanged; the GNM worker applies the target bone basis. Retarget the JSON against the
final GLB/manifest and approved calibration using the GNM worker CLI. This
validates motion conversion without running a GPU model, but it does not
generate gestures for new audio or grant additional rights to the predictions.

## 5. GNM retarget worker (Python 3.12+)

Build services/gnm-retarget-worker separately. The Blender build
(blender_build_natalie_gnm.py) emits motion_runtime_manifest.json beside the
final GLB. That manifest carries the exact 64 joint names/order, 88 deformation
names, 64 bone-aligned template orientation matrices, twist helper metadata,
identity/expression dimensions, coordinate frame, and final GLB SHA-256.

The CPU-only retarget worker consumes this exact manifest; it does not
re-download a floating GNM model. At startup it recomputes the mounted GLB
hash and refuses to start if it differs from the manifest.

The retargeter:
- Validates the exact StreamTalk 55-joint order and the exact GNM GLB manifest.
- Maps pelvis/spine/neck/head/eyes/limbs/hands/fingers by semantic names.
- Maps three SMPL-X finger joints to the first three GNM controls and keeps the
  ten extra terminal finger controls neutral.
- Converts each local rotation using R_gnm_bone = B.T @ R_smplx_local @ B.
- Preserves root translation in meters with the explicit Y-up basis.
- Emits the target track, retarget profile, and source/checkpoint provenance.

The worker returns safetySemanticsVerified=false unless it receives a
calibration file whose verified flag is true and whose GLB SHA-256 matches the
exact mounted GNM GLB. It does not trust an environment flag as proof.

## 6. Gateway and app path

The internal conversation-motion gateway calls the StreamTalk worker and then
the GNM retarget worker. It requires a server-to-server bearer token and is
disabled by default.

The existing tutor voice route signs the exact generated Natalie TTS bytes
with a short-lived HMAC token when research mode is enabled. The client starts
POST /api/tutor/avatar-motion asynchronously after decoding the TTS audio.
The motion request is bound to the exact audio bytes and expiry; arbitrary
learner microphone audio cannot be substituted. Motion inference never blocks
the voice response or the start of playback.

The audio queue exposes sampleMotion() alongside its existing face/speech
samplers. It resolves motion against the same playback clock. The avatar stage
receives that clip through its props contract, but the currently shipped stage
still renders the legacy SMPL-X asset. Switch the stage only after the GNM GLB
and manifest have been built, published, and validated.

## 7. Build and calibrate the GNM GLB in Blender

1. Run the existing Natalie GNM Body v4 build using the approved body source
   and the Blender MCP skill.
2. Ensure the build outputs both natalie_gnm_body_v4.glb and
   motion_runtime_manifest.json. The manifest is emitted from the same GNM
   deformation pack and contains the exact 64 control names, 88 deformation
   bone names, control indices, twist-driver indices, axes, and angle scales.
3. The builder writes motion_runtime_manifest.json with the final GLB hash and the exact bone-aligned orientation matrices used for retargeting. Import the exported GLB and manifest in Blender 4.5+ / 5.2+ and run:

   blender --background --python packages/avatar/tools/verify_natalie_gnm_motion_axes.py -- --glb <path-to-glb> --manifest <path-to-motion_runtime_manifest.json> --out-dir <calibration-output>

4. Inspect axis_baseline.png and all axis_spine_*.png / axis_*_shoulder.png
   renders. The script tests each GNM local axis, applies the exact runtime
   basis conversion, measures the head/hand landmark displacement toward the
   camera, and saves one selected positive-forward render per safety joint.
5. If the images show the intended forward torso lean and shoulder reach,
   explicitly approve the visual review:

   blender --background --python packages/avatar/tools/verify_natalie_gnm_motion_axes.py -- --glb <path-to-glb> --manifest <path-to-motion_runtime_manifest.json> --out-dir <calibration-output> --approve-after-visual-review --reviewed-by <reviewer>

6. Mount the approved motion_axis_calibration.json and the exact matching GLB
   in the GNM worker. The service recomputes the GLB hash and rejects a
   calibration bound to any other asset.

Never set safetySemanticsVerified=true by editing a request, changing an
environment variable, or copying a calibration from another GLB.

## 8. Runtime and animation clock

The TypeScript body runtime:
- Validates all 64 control and 88 deformation bone names.
- Claims the shared neck/head writer token; the old body frame must not run at
  the same time.
- Applies bone-aligned rotations with the same GNM-to-Blender local mapping.
- Drives all swing/twist helpers from the exported axis/scale manifest.
- Samples the clip on the caller's audio/render clock; it owns no timer.
- Composes the existing deterministic IdleEngine for breathing, posture,
  gaze, listening nods, shoulders, wrists, and restrained hand settling.
- Applies root translation in meters.
- Restores the rest pose and releases writer ownership on teardown.
- Never writes facial morphs; the existing face bus remains the only writer.
- Sends a neutral pose in reduced-motion mode.

The player must receive the exact manifest control-joint order. A missing,
reordered, non-finite, unsafe, commercially disallowed, or uncalibrated clip
must be rejected before playback. Fall back to calm idle.

## 9. Evaluation scenarios

Run the same pinned audio/seed fixtures for:
1. Neutral idle with no speech.
2. Tutor explanation with semantic beats.
3. Count-on-fingers and trace-shape.
4. Learner turn with subtle listener backchannel.
5. Thinking pause and turn-yield.
6. Long utterance with multiple chunks and no seam drift.
7. Reduced-motion mode.
8. Malformed provider chunk rejected to calm idle.
9. Commercial mode rejected for every current source.
10. Wrong GLB hash rejects safety calibration.

Record provider/checkpoint hash, reference speaker, retarget profile ID, exact
GLB hash, safety result, FGD, beat alignment, diversity, joint velocity/jerk,
root drift, hand articulation, stillness ratio, render paths, and device tier.

FGD alone is not a naturalness score. Include synchronized human review.
Do not claim inference, Blender, or physical-device validation unless the
actual run completed and its evidence is attached.
