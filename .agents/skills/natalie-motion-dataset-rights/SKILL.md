---
name: natalie-motion-dataset-rights
description: Audit and enforce usage rights for every conversational-motion dataset, pretrained checkpoint, source repository, dependency, and derived asset used by Natalie. Use before downloading, training, fine-tuning, redistributing, or commercially deploying motion data or weights.
---

# Natalie motion data rights and provenance

## Required source-by-source audit

Treat these as separate assets. A permissive code license does not grant rights to a dataset, checkpoint, dependency, audio recording, face, performance, or derived artifact.

For each item record:
- Exact source URL and immutable revision or model-card revision.
- Asset kind: code, checkpoint, dataset, dependency, or derived output.
- License text and version, not only a Hugging Face badge.
- Training-data provenance where disclosed.
- Commercial-use permission, redistribution permission, modification permission, and attribution requirements.
- Model/runtime dependencies and their separate terms.
- Acquisition date, file hashes, and the reviewer.
- Whether the asset is allowed in research, internal prototyping, commercial training, and shipped inference.

## Current Natalie source decisions

- StreamTalk: repository code is MIT. The Hugging Face checkpoint card declares MIT. Its README identifies BEAT2, WavLM, and SMPL-X as external assets; each dependency must be tracked separately. BEAT2's Hugging Face dataset card declares Apache-2.0. SMPL-X model/software is licensed for noncommercial scientific research, education, and artistic use; commercial products/services require separate commercial authorization. Because the official inference path requires the SMPL-X neutral model asset, classify the complete StreamTalk runtime bundle as noncommercial-only, not review-required. Pin the exact WavLM checkpoint revision and retain its separate terms.
- Gesture Generation from Trimodal Context: its LICENSE.md is the ETRI AIR License and Service Agreement. It says noncommercial use is under GPLv3 and commercial use requires an ETRI Technology License Agreement. Do not use it in a commercial build without that agreement.
- PATS/PATS2: the repository declares CC BY-NC 2.0. Research/noncommercial only; do not use its recordings, poses, or derivatives to train or ship a commercial model.
- Talking With Hands 16.2M: the repository LICENSE is CC BY-NC 4.0. Research/noncommercial only; do not use its recordings, poses, or derivatives in a commercial training corpus.

## Fail-closed rules

- Unknown, missing, ambiguous, or conflicting terms mean `review-required`, never "probably okay".
- A license on a duplicate Hugging Face upload does not override the original rights holder's terms.
- Do not mix NC samples into a commercial training corpus and then export a single undifferentiated checkpoint.
- Do not claim that a model's output is automatically free of restrictions merely because the inference code is MIT.
- Do not commit downloaded datasets, model checkpoints, audio, faces, or caches to Git.
- Do not bypass gates with renamed files, repackaged archives, or a different training script.
- Keep source manifests, hashes, split definitions, and provenance attached to every training run and exported checkpoint.

## Release decision

Commercial mode accepts only assets whose complete chain of rights is explicitly cleared. A research-only asset may remain in a research experiment behind an explicit mode boundary, but must not flow into commercial training, checkpoint selection, evaluation baselines used as training targets, or release packaging.
