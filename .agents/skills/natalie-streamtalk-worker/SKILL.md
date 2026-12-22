---
name: natalie-streamtalk-worker
description: Build, operate, troubleshoot, or update Natalie's isolated StreamTalk inference worker, its checkpoint verification, audio request contract, and research-only deployment.
---

# Natalie StreamTalk inference worker

## Read first

1. docs/pack/39-natalie-conversational-motion.md
2. docs/runbooks/natalie-conversational-motion.md
3. docs/policies/natalie-motion-research-consent.md
4. .agents/skills/natalie-motion-dataset-rights/SKILL.md
5. .agents/skills/natalie-conversational-motion/SKILL.md

## Runtime split

- StreamTalk is pinned to commit eab85b9defa3dd18697de76198c996c7ac0f4d45.
- Its documented environment is Python 3.9, PyTorch 2.0, CUDA 11.8.
- GNM Body fitting/retargeting runs in a separate Python 3.12+ process.
- Never import StreamTalk/PyTorch into the Expo bundle or GNM worker.
- The HTTP worker is request/batch oriented. It returns a complete sequence after the upstream overlapping-window/key-pose inference completes. Do not call it a zero-latency real-time stream.
- The output contract is 30 fps, 55 SMPL-X local axis-angle joints, radians, and root translation in meters.

## Rights gate

The StreamTalk code and published checkpoint declare MIT. BEAT2 declares Apache-2.0. The official inference path also requires SMPL-X model/software assets whose terms are noncommercial research/education/artistic use; commercial products/services require separate authorization. The full worker is therefore noncommercial-only. Do not infer commercial permission from the code or checkpoint license.

Never auto-download, scrape, redistribute, or commit SMPL-X assets, BEAT2 recordings, WavLM weights, or StreamTalk checkpoints. Mount assets acquired directly under their terms. Verify the exact checkpoint directory with the upstream tools/verify_pretrained.py and its manifest.json before first inference. Record the selected checkpoint SHA-256 and WavLM revision.

## Request safety

- Accept audio only through the authenticated internal gateway.
- Cap request bytes and duration; normalize to 16 kHz mono WAV.
- Use a fixed, configured BEAT2 reference speaker/profile; do not infer identity, age, gender, or personality from the learner's voice.
- Serialize GPU inference unless a measured scheduler safely supports concurrency.
- Keep request files in a temporary directory and delete them after inference.
- Do not log audio bytes, transcripts, or raw motion payloads.
- Return provenance: source commit, checkpoint hash, audio hash, fps, reference speaker, cfg scale, seed, and frame count.
- Reject malformed shapes, wrong model tags, unexpected fps, non-finite values, and oversized sequences.

## Output and integration

The worker returns only raw SMPL-X motion. It does not own facial expression, lip sync, or the GNM face bus. Send the sequence to the separate GNM retarget worker. That worker maps semantic joints to the GNM Body v4 64-control order and keeps the ten extra terminal finger controls neutral.

The final retarget profile must be bound to the exact exported Natalie GLB. The TypeScript motion gate rejects the profile until a human has reviewed Blender axis-calibration renders and approved a matching GLB hash.

## Verification

- Verify checkpoint with the upstream SHA256 manifest.
- Test the 55-joint output schema and frame bounds.
- Test malformed audio, timeout, non-finite outputs, and missing assets.
- Confirm temp files are removed.
- Confirm commercial mode is rejected.
- Confirm StreamTalk and GNM Python environments remain separate.
- Do not claim a model run unless the actual GPU inference completed.
