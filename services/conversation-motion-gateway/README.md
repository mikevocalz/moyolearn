# Conversation motion gateway

This service orchestrates two isolated research services:
1. StreamTalk PyTorch/CUDA worker generates a 55-joint SMPL-X sequence.
2. GNM Python 3.12 worker retargets that sequence into the 64-control-joint GNM Body v4 contract.

The gateway is authenticated with a server-to-server bearer token, has a hard
audio upload limit, does not write audio to disk, and does not log request
bodies. The StreamTalk worker uses a request-scoped temporary directory and
removes it after inference. Configure host-level logging and storage policies
so audio is not retained outside those request lifetimes.

## Three-service research deployment

Copy .env.example to a private .env file and fill in the official checkpoint,
BEAT2, authorized SMPL-X, final Natalie GNM GLB, calibration paths, and random
secrets. Do not commit the filled .env file.

Run from this directory:

    docker compose --profile research -f docker-compose.research.yml --env-file .env up --build -d

The compose profile starts:
- StreamTalk worker on the CUDA 11.8 GPU host.
- GNM retarget worker in a separate Python 3.12 container.
- Authenticated gateway on an internal-only Docker network.

The web app server must be connected to the same private network (or a private
service mesh) to reach the gateway. Do not publish port 8082 publicly. Set the
following on the Moyo web server, never as EXPO_PUBLIC variables:

- NATALIE_MOTION_RESEARCH_ENABLED=true
- NATALIE_MOTION_USE_MODE=research
- VOICE_MOTION_TOKEN_SECRET=<different random secret>
- MOTION_GATEWAY_URL=http://conversation-motion-gateway:8082
- MOTION_GATEWAY_TOKEN=<same server-to-server token as the gateway>

The gateway's MOTION_GATEWAY_TOKEN must be a long random secret. The
VOICE_MOTION_TOKEN_SECRET must be a separate random secret used only to sign
server-generated Natalie TTS audio. The browser/mobile client never receives
either secret.

## Request flow

The existing tutor voice route signs the exact generated Natalie TTS bytes
with a five-minute HMAC token. The audio queue starts the motion request
asynchronously after decoding the audio; it does not delay speech playback.
The API route verifies the signature and byte hash, then calls this gateway.
Arbitrary learner microphone audio cannot be substituted.

The gateway returns a GNM-retargeted sequence and a calibration profile. Its
`/health` endpoint reports `readyForPlayback` only when the StreamTalk worker
has its pinned assets and a CUDA device, the GNM manifest/GLB match, and the
per-joint calibration is approved. The retarget worker refuses HTTP requests
until calibration has `verified=true` and its GLB SHA-256 matches the exact
mounted Natalie GNM GLB. The avatar runtime also checks the sequence hash
against motion_runtime_manifest.json before playback.

This provider stack is noncommercial research-only because the official
StreamTalk inference path requires SMPL-X model/software assets under
noncommercial scientific research terms. It does not become commercially
permitted through the StreamTalk MIT code/checkpoint license or BEAT2
Apache-2.0 dataset card.
