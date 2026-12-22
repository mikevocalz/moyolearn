# Conversation motion gateway

This service orchestrates two isolated research services:
1. StreamTalk PyTorch/CUDA worker generates a 55-joint SMPL-X sequence.
2. GNM Python 3.12 worker retargets that sequence into the 64-joint GNM Body v4 contract.

The gateway is authenticated with a server-to-server bearer token, has a hard
audio upload limit, does not write audio to disk, and does not log request
bodies. The StreamTalk worker uses a temporary directory and removes it after
inference. Configure host-level logging and storage policies so audio is not
retained outside those request lifetimes.

Environment:
- NATALIE_MOTION_RESEARCH_ENABLED=true
- NATALIE_MOTION_USE_MODE=research
- MOTION_GATEWAY_TOKEN=<random server-to-server secret>
- STREAMTALK_WORKER_URL=http://streamtalk-worker:8080
- GNM_RETARGET_WORKER_URL=http://gnm-retarget-worker:8081
- MOTION_GATEWAY_TIMEOUT_SECONDS=1200
- MAX_AUDIO_BYTES=20971520

The gateway is disabled by default. All endpoints return no-store responses.
It does not make a research-only provider commercially permitted. The output
still carries the safety-calibration status and is rejected by the avatar
runtime until the exact GNM GLB axis calibration is approved.
