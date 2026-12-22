"""CPU-side GNM Body v4 retarget service; separate from StreamTalk's Py3.9/CUDA env."""
from __future__ import annotations
import json
import os
from pathlib import Path
from typing import Any
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from retarget_streamtalk_to_gnm import load_safety_calibration, retarget_payload, validate_motion_manifest

app = FastAPI(title="Natalie GNM Body v4 retarget worker", version="1.0.0")
motion_manifest: dict[str, Any] | None = None

@app.on_event("startup")
async def load_model() -> None:
    global motion_manifest
    if os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() != "true":
        return
    manifest_path = os.getenv("GNM_MOTION_MANIFEST_PATH")
    glb_path = os.getenv("GNM_BODY_V4_GLB")
    if not manifest_path or not glb_path:
        raise RuntimeError("GNM_MOTION_MANIFEST_PATH and GNM_BODY_V4_GLB are required")
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    validate_motion_manifest(manifest, Path(glb_path))
    motion_manifest = manifest

@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "service": "gnm-retarget-worker",
        "enabled": motion_manifest is not None,
        "useMode": os.getenv("NATALIE_MOTION_USE_MODE", "research"),
        "targetRig": "gnm-body-v4",
        "researchOnly": True,
    }

@app.post("/v1/retarget/streamtalk")
async def retarget(request: Request) -> JSONResponse:
    if os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() != "true":
        raise HTTPException(status_code=503, detail="Natalie motion research worker is disabled")
    if os.getenv("NATALIE_MOTION_USE_MODE", "research") != "research":
        raise HTTPException(status_code=403, detail="StreamTalk/SMPL-X retargeting is research-only")
    if motion_manifest is None:
        raise HTTPException(status_code=503, detail="GNM Body v4 motion manifest is not loaded")
    try:
        raw = await request.json()
        calibration = os.getenv("GNM_SAFETY_CALIBRATION_PATH")
        glb = os.getenv("GNM_BODY_V4_GLB")
        result = retarget_payload(
            raw, motion_manifest,
            Path(calibration) if calibration else None,
            Path(glb) if glb else None,
        )
        return JSONResponse(result)
    except (ValueError, KeyError, TypeError, OSError, IndexError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
