"""Authenticated, non-persistent orchestrator for StreamTalk -> GNM retarget."""
from __future__ import annotations
import asyncio
import hmac
import os
from typing import Any
import httpx
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse

app = FastAPI(title="Natalie conversation motion gateway", version="1.0.0")
MAX_AUDIO_BYTES = int(os.getenv("MAX_AUDIO_BYTES", str(20 * 1024 * 1024)))

def require_gateway_auth(authorization: str | None) -> None:
    expected = os.getenv("MOTION_GATEWAY_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="motion gateway token is not configured")
    supplied = authorization.removeprefix("Bearer ").strip() if authorization else ""
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="unauthorized")

@app.get("/health")
async def health() -> dict[str, Any]:
    enabled = os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() == "true"
    base = {
        "service": "conversation-motion-gateway",
        "enabled": enabled,
        "useMode": os.getenv("NATALIE_MOTION_USE_MODE", "research"),
        "persistentAudioStorage": False,
    }
    if not enabled:
        return {**base, "status": "disabled", "readyForPlayback": False}
    streamtalk_url = os.getenv("STREAMTALK_WORKER_URL", "").rstrip("/")
    retarget_url = os.getenv("GNM_RETARGET_WORKER_URL", "").rstrip("/")
    if not streamtalk_url or not retarget_url:
        return {**base, "status": "degraded", "readyForPlayback": False, "reason": "worker URLs are not configured"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0)) as client:
            streamtalk_response, retarget_response = await asyncio.gather(
                client.get(streamtalk_url + "/health"),
                client.get(retarget_url + "/health"),
            )
        streamtalk_health = streamtalk_response.json() if streamtalk_response.is_success else {}
        retarget_health = retarget_response.json() if retarget_response.is_success else {}
        streamtalk_ready = bool(streamtalk_health.get("readyForInference"))
        calibration_approved = bool(retarget_health.get("calibrationApproved"))
        ready = streamtalk_ready and bool(retarget_health.get("enabled")) and calibration_approved
        return {
            **base,
            "status": "ok" if ready else "degraded",
            "streamtalkReady": streamtalk_ready,
            "gnmManifestLoaded": bool(retarget_health.get("enabled")),
            "calibrationApproved": calibration_approved,
            "readyForPlayback": ready,
            "targetGlbSha256": retarget_health.get("targetGlbSha256"),
        }
    except (httpx.HTTPError, ValueError):
        return {**base, "status": "degraded", "readyForPlayback": False, "reason": "worker health check failed"}

@app.post("/v1/natalie/motion/generate")
async def generate(
    audio: UploadFile = File(...),
    authorization: str | None = Header(default=None),
) -> JSONResponse:
    require_gateway_auth(authorization)
    if os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() != "true":
        raise HTTPException(status_code=503, detail="Natalie motion research gateway is disabled")
    if os.getenv("NATALIE_MOTION_USE_MODE", "research") != "research":
        raise HTTPException(status_code=403, detail="this provider stack is research-only")
    raw = await audio.read(MAX_AUDIO_BYTES + 1)
    if not raw or len(raw) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio is empty or exceeds the upload limit")
    streamtalk_url = os.getenv("STREAMTALK_WORKER_URL", "").rstrip("/")
    retarget_url = os.getenv("GNM_RETARGET_WORKER_URL", "").rstrip("/")
    if not streamtalk_url or not retarget_url:
        raise HTTPException(status_code=503, detail="motion worker URLs are not configured")
    timeout = httpx.Timeout(float(os.getenv("MOTION_GATEWAY_TIMEOUT_SECONDS", "1200")))
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            generated = await client.post(
                streamtalk_url + "/v1/motion/generate",
                files={"audio": (audio.filename or "learner-audio.wav", raw, audio.content_type or "audio/wav")},
            )
            if generated.status_code >= 400:
                raise HTTPException(status_code=generated.status_code, detail="StreamTalk worker rejected the request")
            raw_sequence = generated.json()
            retargeted = await client.post(
                retarget_url + "/v1/retarget/streamtalk",
                json=raw_sequence,
            )
            if retargeted.status_code >= 400:
                raise HTTPException(status_code=retargeted.status_code, detail="GNM retarget worker rejected the sequence")
            return JSONResponse(retargeted.json(), headers={"cache-control": "no-store"})
    except httpx.TimeoutException as error:
        raise HTTPException(status_code=504, detail="conversation motion generation timed out") from error
    except httpx.HTTPError as error:
        raise HTTPException(status_code=502, detail="conversation motion workers are unavailable") from error
