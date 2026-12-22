"""CPU-side GNM Body v4 retarget service; separate from StreamTalk's Py3.9/CUDA env."""
from __future__ import annotations
import json
import os
from pathlib import Path
from typing import Any
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from retarget_streamtalk_to_gnm import retarget_payload

app = FastAPI(title="Natalie GNM Body v4 retarget worker", version="1.0.0")
gnm_model: Any = None

@app.on_event("startup")
async def load_model() -> None:
    global gnm_model
    if os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() != "true":
        return
    from gnm.shape import gnm_numpy
    gnm_model = gnm_numpy.GNM.from_remote(
        version=gnm_numpy.GNMMajorVersion.V4,
        variant=gnm_numpy.GNMVariant.BODY,
    )

@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "service": "gnm-retarget-worker",
        "enabled": gnm_model is not None,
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
    if gnm_model is None:
        raise HTTPException(status_code=503, detail="GNM Body v4 model is not loaded")
    try:
        raw = await request.json()
        calibration = os.getenv("GNM_SAFETY_CALIBRATION_PATH")
        glb = os.getenv("GNM_BODY_V4_GLB")
        result = retarget_payload(
            raw, gnm_model,
            Path(calibration) if calibration else None,
            Path(glb) if glb else None,
        )
        return JSONResponse(result)
    except (ValueError, KeyError, TypeError, OSError, IndexError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
