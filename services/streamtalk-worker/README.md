# StreamTalk worker — research only

This is a pinned HTTP wrapper around the official StreamTalk inference script.
It does not vendor model weights, BEAT2 files, WavLM caches, or SMPL-X model
assets. It is disabled by default and refuses any use mode other than research.

## Important rights boundary

The StreamTalk repository and published checkpoint declare MIT, and the BEAT2
Hugging Face dataset card declares Apache-2.0. However, the official inference
script calls the SMPL-X model/software and uses the SMPL-X neutral model asset.
The SMPL-X model/software license grants noncommercial scientific research,
education, and artistic use; commercial products and services require separate
commercial authorization. The complete worker is therefore noncommercial-only.

SMPL-X model assets must be obtained directly by an authorized user under the
official terms. This service does not automate registration, download the
asset, or redistribute it. The BEAT2 audio/motion data and WavLM checkpoint
must also be obtained from their official sources and their exact revisions
recorded. PATS, Trimodal Context, and Talking With Hands are separate
noncommercial research sources and are not silently mixed into this worker.

## Pinned upstream

- Repository: https://github.com/Xiangyue-Zhang/StreamTalk
- Commit: eab85b9defa3dd18697de76198c996c7ac0f4d45
- Inference entry point: Scripts/FM/TestFixedExpressions_keyposes.py
- Official checkpoint verifier: tools/verify_pretrained.py
- Output: 30 fps, 55 SMPL-X joints, world-aligned global axis-angle in radians, root translation
  in meters. The worker validates the exact 55-joint order before returning.

The upstream script processes audio through overlapping 60-frame windows and
uses key-pose anchoring. This HTTP wrapper is request/batch oriented: it returns
a complete motion sequence after inference. Do not call it a zero-latency live
streaming API. Keep the model process and CUDA device isolated from Expo.

## Runtime setup

Download the pinned BEAT2 English snapshot:

    hf download H-Liu1997/BEAT2 --repo-type dataset \\
      --revision 8689ecb43513ba31964fd60e0ca69be02d3b0872 \\
      --include "beat_english_v2.0.0/**" \\
      --local-dir /secure/datasets/beat2

Mount `/secure/datasets/beat2/beat_english_v2.0.0` as
`BEAT2_DATA_DIR_HOST`.

Download the pinned WavLM Large model:

    hf download microsoft/wavlm-large --revision c1423ed --local-dir /secure/models/wavlm-large

Mount that directory read-only as `/models/wavlm`.

Download both official checkpoints into the mounted directory. The pinned
upstream code supplies the release manifest and verifier; the worker creates a
temporary verification directory with symlinks to the read-only mounted files.

    pip install "huggingface_hub==0.36.0"
    hf download X-Zhang/StreamTalk \\
      streamtalk_speaker2_combined_e0946_cfg3.pt \\
      streamtalk_speaker_all_e0940_cfg3.pt \\
      --local-dir /secure/models/streamtalk

The worker verifies both files against the pinned upstream
`checkpoints/pretrained/manifest.json` before the first inference. Set
`STREAMTALK_CHECKPOINT` to the all-speaker or speaker-2 file in that directory.

Build the image from this directory:

    docker build -t moyo/streamtalk-worker:research .

Run only on a GPU host with NVIDIA Container Toolkit. Mount the checkpoint,
BEAT2 dataset, split CSV, reference motion, and authorized SMPL-X neutral model
from local storage; never put them in the image or Git.

Required environment:
- NATALIE_MOTION_RESEARCH_ENABLED=true
- NATALIE_MOTION_USE_MODE=research
- STREAMTALK_CHECKPOINT_DIR=/models/streamtalk
- STREAMTALK_CHECKPOINT=/models/streamtalk/<official-checkpoint-file>
- BEAT2_DATA_DIR=/datasets/beat2 (H-Liu1997/BEAT2 English snapshot)
- BEAT2_REVISION=8689ecb43513ba31964fd60e0ca69be02d3b0872
- BEAT2_SPLIT_CSV=/datasets/beat2/train_test_split.csv
- SMPLX_MODEL_PATH=/licensed-assets/SMPLX_NEUTRAL_2020.npz
- STREAMTALK_REFERENCE_MOTION=/datasets/beat2/smplxflame_30/2_scott_0_1_1.npz
- STREAMTALK_REFERENCE_PID=<matching-BEAT2-speaker-id>
- WAVLM_MODEL_ID=/models/wavlm
- WAVLM_MODEL_REVISION=c1423ed

The reference speaker ID and example-motion filename must match. Select the
profile after listening to the reference voice and reviewing its motion style.
Do not infer learner identity, age, gender, or personality from audio. WavLM must be a local model directory with config.json; the worker refuses remote floating model IDs and records a hash of the directory contents plus the pinned revision.

On the first inference request, the worker reads the pinned upstream
`checkpoints/pretrained/manifest.json`, creates a temporary verification
directory with symlinks to both read-only mounted checkpoint files, and runs
the official `tools/verify_pretrained.py`. It checks that the selected
checkpoint is listed and records its SHA-256 in provenance. The manifest does
not need to be copied into the mounted checkpoint directory.

Optional:
- STREAMTALK_CFG_SCALE=3
- STREAMTALK_SEED=0
- MAX_AUDIO_SECONDS=30
- MAX_AUDIO_BYTES=20971520
- INFERENCE_TIMEOUT_SECONDS=1200

## API

- GET /health
- POST /v1/motion/generate with multipart field audio

The response is a raw SMPL-X sequence, not yet a GNM pose. Send it to the
Python 3.12 GNM retarget worker. That worker outputs a 64-joint GNM Body v4
sequence and a safety profile bound to the exact exported Natalie GLB hash.
The TypeScript gesture firewall refuses to play it until the per-joint Blender
axis calibration has been reviewed and approved.

No face expressions from StreamTalk are applied. Natalie's GNM 383-value face
space and speech visemes continue through the existing face bus, which remains
the only expression writer.
