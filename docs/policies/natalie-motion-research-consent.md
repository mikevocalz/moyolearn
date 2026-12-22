# Natalie conversation-motion research processing

**Feature flag:** NATALIE_MOTION_RESEARCH_ENABLED  
**Required mode:** research  
**Default:** disabled

The motion endpoint accepts only audio bytes produced by the authenticated
Natalie TTS route. It does not accept learner microphone audio or arbitrary
client uploads. The voice route signs the exact generated audio bytes with a
short-lived HMAC token; the motion route verifies that signature, byte hash,
and expiry before forwarding the audio to the internal gateway.

## What happens

- Natalie generates a tutor utterance through the existing voice provider.
- When the research flag is enabled, the server returns a five-minute,
  audio-bound motion token with the generated audio.
- The client starts motion generation asynchronously while audio playback
  proceeds. Motion inference never blocks the voice response or audio start.
- The internal gateway forwards the signed TTS audio to the self-hosted
  StreamTalk research worker and the GNM Body v4 retarget worker.
- StreamTalk produces body/hand motion; GNM retargets it to the 64-control
  joint order. The response includes checkpoint and source provenance.
- The service does not train or fine-tune on the submitted audio.
- The voice route, motion route, and gateway do not persist the audio.
  StreamTalk uses a request-scoped temporary directory and removes it after
  inference.
- The avatar runtime refuses playback until the exact exported GNM GLB has
  passed Blender per-joint axis calibration and the matching GLB SHA-256 is
  approved.

## Operator responsibilities

Keep worker hosts private, disable request-body logging, configure temporary
storage, secure the gateway and token secrets, and review cloud-provider
retention/backup behavior. A no-store HTTP response does not prove that
infrastructure logs or backups retain nothing.

The official StreamTalk inference path requires SMPL-X model/software assets
under noncommercial scientific research terms. This feature is research-only.
It is not commercially permitted by the MIT StreamTalk code/checkpoint license
or the Apache-2.0 BEAT2 dataset card. Commercial products/services require
separate SMPL-X authorization and a complete review of every model, checkpoint,
dataset, and runtime dependency.

Do not enable this path for production or real learner data. The input is
Natalie's generated TTS audio only, but the model and dataset stack remains
noncommercial research-only.
