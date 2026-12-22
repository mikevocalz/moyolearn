# Natalie conversational-motion runbook

## Before running a provider

1. Read doc 39 and the three Natalie motion skills.
2. Check the source catalog for the requested use mode.
3. Record the exact source revision, model-card revision, checkpoint SHA-256, dataset split, and dependency versions.
4. Keep source datasets and checkpoints outside the Git repository.
5. Keep StreamTalk's Python 3.9 / PyTorch 2.0 / CUDA 11.8 environment separate from GNM's Python 3.12+ fitting/export environment.
6. Confirm the exact WavLM and SMPL-X assets and their terms before downloading them.

## StreamTalk candidate

Upstream project: https://github.com/Xiangyue-Zhang/StreamTalk  
Checkpoint repository: https://huggingface.co/X-Zhang/StreamTalk

The upstream README documents:
- Python 3.9 and PyTorch 2.0.
- CUDA 11.8 and a CUDA-capable NVIDIA GPU.
- WavLM Large audio features.
- BEAT2 motion database and train/test split.
- SMPL-X neutral model for forward kinematics and pose retrieval.
- Two official checkpoint files and a SHA-256 verification script.

Do not assume the checkpoint alone is a complete runnable package. Fetch only after the exact model card and each external asset's terms have been checked. Use the upstream `tools/verify_pretrained.py` before evaluating a checkpoint.

## Comparative sources

- Trimodal Context is a legacy Python/PyTorch implementation (README references PyTorch 1.3-era dependencies and Blender 2.79B rendering). Keep it in an isolated research environment; do not transplant its old Blender renderer into the Moyo Blender 5.x pipeline.
- PATS is a research dataset with CC BY-NC 2.0 terms.
- Talking With Hands is a research dataset with CC BY-NC 4.0 terms; the archived repository's released data is a subset of the paper dataset.

These sources can inform noncommercial experiments and evaluation. They are not commercial training inputs.

## Motion interchange

Every output chunk must declare:
- source ID and model version;
- checkpoint hash and dataset/split provenance;
- fps and frame count;
- exact joint names and order;
- axis-angle/radian convention and coordinate frame;
- root translation units and basis;
- audio start/end timestamps and conversation turn ID.

Run `prepareConversationMotion` with an explicit retarget profile. A missing joint, wrong order, non-finite value, invalid basis, or safety violation rejects the entire chunk. Do not patch a bad chunk in place.

## Blender verification

Use the existing DCC Buddy Blender MCP skill and the live host. Inspect the exact GNM asset, confirm the named control joints and rest transforms, apply the profile, render deterministic scenarios, and re-import the exported GLB. Save the .blend checkpoint and evidence. A static parser or a successful MCP package install is not proof of a live Blender validation.

## Required scenario set

1. Neutral idle with no speech.
2. Tutor explanation with semantic beats.
3. Count-on-fingers and trace-shape.
4. Learner speaking with subtle backchannel response.
5. Thinking pause and turn-yield.
6. Long utterance with multiple chunks and no seam drift.
7. Reduced-motion mode.
8. Malformed provider chunk rejected to calm idle.

Record the provider/checkpoint hash, retarget profile ID, safety result, metrics, and render paths for every scenario.
