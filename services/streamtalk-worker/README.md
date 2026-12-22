# StreamTalk worker — research only

This is a pinned HTTP wrapper around the official StreamTalk inference script.
It does not vendor model weights, BEAT2 files, WavLM caches, or SMPL-X model
assets. It is disabled by default and refuses any use mode other than research.

## Important rights boundary

The StreamTalk repository and published checkpoint declare MIT, and the BEAT2
Hugging Face dataset card declares Apache-2.0. However, the official inference
script calls the SMPL-X model/software and uses the SMPL-X neutral model asset.
The SMPL-X model/software license grants noncommercial scientific research,
education, and artistic use; commercial products and services require a
separate commercial license. Do not use this worker in a commercial Moyo
deployment without that separate authorization.

SMPL-X model assets must be obtained directly by an authorized user under the
official terms. This service does not automate registration, download the
asset, or redistribute it. The BEAT2 audio/motion data and WavLM checkpoint
must also be obtained from their official sources and their exact revisions
recorded. PATS, Trimodal Context, and Talking With Hands are separate
noncommercial research sources and are not silently mixed into this worker.

## Pinned upstream

- StreamTalk repository: https://github.com/Xiangyue-Zhang/StreamTalk
- Commit: `eab85b9defa3dd18697de76198c996c7ac0f4d45`
- Inference entry point: `Scripts/FM/TestFixedExpressions_keyposes.py`
- Official checkpoint verifier: `tools/verify_pretrained.py`
- Output: 30 fps, 55 SMPL-X joints, local axis-angle in radians, root translation
  in meters. The worker validates the exact 55-joint order before returning.

The upstream script processes audio through overlapping 60-frame windows and
uses key-pose anchoring. This HTTP wrapper is request/batch oriented: it returns
a complete motion sequence after inference. Do not call it a zero-latency live
streaming API. Keep the model process and CUDA device isolated from Expo.

## Runtime setup

Build the image from this directory:

```bash
docker build -t moyo/streamtalk-worker:research .
```

Run only on a GPU host with NVIDIA Container Toolkit. Mount the checkpoint,
BEAT2 dataset, split CSV, reference motion, and authorized SMPL-X neutral model
from local storage; never put them in the image or Git.

Required environment:
- `NATALIE_MOTION_RESEARCH_ENABLED=true`
- `NATALIE_MOTION_USE_MODE=research`
- `STREAMTALK_CHECKPOINT=/models/streamtalk/checkpoint.pt`
- `BEAT2_DATA_DIR=/datasets/beat2`
- `BEAT2_SPLIT_CSV=/datasets/beat2/train_test_split.csv`
- `SMPLX_MODEL_PATH=/licensed-assets/SMPLX_NEUTRAL_2020.npz`
- `STREAMTALK_REFERENCE_MOTION=/datasets/beat2/2_scott_0_1_1.npz`

Optional:
- `STREAMTALK_REFERENCE_PID=2_scott_0`
- `WAVLM_MODEL_ID=microsoft/wavlm-large`
- `STREAMTALK_CFG_SCALE=3`
- `STREAMTALK_SEED=0`
- `MAX_AUDIO_SECONDS=30`
- `INFERENCE_TIMEOUT_SECONDS=1200`

The official `verify_pretrained.py` expects the release `manifest.json` beside
the downloaded checkpoint files. Run it before setting the worker live. Record
the checkpoint SHA-256 in the generated provenance.

## API

- `GET /health`
- `POST /v1/motion/generate` with multipart field `audio`

The response is a raw SMPL-X sequence, not yet a GNM pose. Send it to the
Python 3.12 GNM retarget worker. That worker outputs a 64-joint GNM Body v4
sequence and an explicitly unverified safety profile. The TypeScript gesture
firewall refuses to play it until the target pitch axis/sign have been
calibrated against the exact exported Natalie GLB.

No face expressions from StreamTalk are applied. Natalie’s GNM 383-value face
space and speech visemes continue through the existing face bus, which remains
the only expression writer.
