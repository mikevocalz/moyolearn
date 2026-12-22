"""Research-only HTTP wrapper for the pinned StreamTalk inference entry point.

This service intentionally requires a locally authorized SMPL-X model asset and
BEAT2 files. It never downloads or redistributes those assets itself.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import subprocess
import tempfile
import shutil
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse

STREAMTALK_COMMIT = "eab85b9defa3dd18697de76198c996c7ac0f4d45"
MAX_AUDIO_BYTES = int(os.getenv("MAX_AUDIO_BYTES", str(20 * 1024 * 1024)))
MAX_AUDIO_SECONDS = float(os.getenv("MAX_AUDIO_SECONDS", "30"))
MAX_OUTPUT_FRAMES = int(os.getenv("MAX_OUTPUT_FRAMES", "900"))
FPS = 30
BEAT2_PINNED_REVISION = "8689ecb43513ba31964fd60e0ca69be02d3b0872"

# Exact 55-joint order used by Scripts/Common/SMPLX_Util.py and the
# StreamTalk 55*6+3 inference tensor.
SMPLX_JOINTS = (
    "pelvis", "left_hip", "right_hip", "spine1", "left_knee", "right_knee",
    "spine2", "left_ankle", "right_ankle", "spine3", "left_foot", "right_foot",
    "neck", "left_collar", "right_collar", "head", "left_shoulder",
    "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
    "jaw", "left_eye_smplhf", "right_eye_smplhf",
    "left_index1", "left_index2", "left_index3",
    "left_middle1", "left_middle2", "left_middle3",
    "left_pinky1", "left_pinky2", "left_pinky3",
    "left_ring1", "left_ring2", "left_ring3",
    "left_thumb1", "left_thumb2", "left_thumb3",
    "right_index1", "right_index2", "right_index3",
    "right_middle1", "right_middle2", "right_middle3",
    "right_pinky1", "right_pinky2", "right_pinky3",
    "right_ring1", "right_ring2", "right_ring3",
    "right_thumb1", "right_thumb2", "right_thumb3",
)

app = FastAPI(title="Natalie StreamTalk research worker", version="1.0.0")
gpu_lock = asyncio.Lock()
checkpoint_verified = False
verified_checkpoint_sha256: str | None = None
wavlm_model_sha256: str | None = None
beat2_split_sha256: str | None = None
reference_motion_sha256: str | None = None


def env_path(name: str) -> Path:
    value = os.getenv(name)
    if not value:
        raise RuntimeError("required environment variable is missing: " + name)
    return Path(value).expanduser().resolve()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def require_research_mode() -> None:
    if os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() != "true":
        raise HTTPException(status_code=503, detail="Natalie motion research worker is disabled")
    if os.getenv("NATALIE_MOTION_USE_MODE", "research") != "research":
        raise HTTPException(status_code=403, detail="StreamTalk/SMPL-X worker is research-only")


def run_checked(command: list[str], timeout: int = 900) -> str:
    result = subprocess.run(
        command, check=False, capture_output=True, text=True, timeout=timeout,
        env={**os.environ, "PYTHONUNBUFFERED": "1"},
    )
    if result.returncode:
        tail = (result.stdout + "\n" + result.stderr)[-6000:]
        raise RuntimeError("StreamTalk inference failed:\n" + tail)
    return result.stdout


def convert_audio(source: Path, target: Path) -> float:
    run_checked([
        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(source), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(target),
    ], timeout=90)
    probe = run_checked([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(target),
    ], timeout=30).strip()
    duration = float(probe)
    if not np.isfinite(duration) or duration <= 0 or duration > MAX_AUDIO_SECONDS:
        raise ValueError("audio duration must be between 0 and " + str(MAX_AUDIO_SECONDS) + " seconds")
    return duration


def configured_paths() -> dict[str, Path]:
    root = env_path("STREAMTALK_ROOT")
    checkpoint = env_path("STREAMTALK_CHECKPOINT")
    checkpoint_dir = env_path("STREAMTALK_CHECKPOINT_DIR")
    beat2 = env_path("BEAT2_DATA_DIR")
    split_csv = env_path("BEAT2_SPLIT_CSV")
    beat2_revision = os.getenv("BEAT2_REVISION", "").strip()
    if beat2_revision != BEAT2_PINNED_REVISION:
        raise RuntimeError(f"BEAT2_REVISION must be pinned to {BEAT2_PINNED_REVISION}")
    smplx_model = env_path("SMPLX_MODEL_PATH")
    example_motion = env_path("STREAMTALK_REFERENCE_MOTION")
    wavlm_model = env_path("WAVLM_MODEL_ID")
    wavlm_revision = os.getenv("WAVLM_MODEL_REVISION", "").strip()
    if not wavlm_revision or not 7 <= len(wavlm_revision) <= 40 or any(ch not in "0123456789abcdefABCDEF" for ch in wavlm_revision):
        raise RuntimeError("WAVLM_MODEL_REVISION must be a pinned Hugging Face commit SHA (7-40 hex characters)")
    if not (wavlm_model / "config.json").is_file():
        raise RuntimeError("WAVLM_MODEL_ID must point to a locally mounted model directory containing config.json")
    for path in (root, checkpoint, checkpoint_dir, beat2, split_csv, smplx_model, example_motion, wavlm_model):
        if not path.exists():
            raise RuntimeError("configured StreamTalk asset does not exist: " + str(path))
    script = root / "Scripts" / "FM" / "TestFixedExpressions_keyposes.py"
    verifier = root / "tools" / "verify_pretrained.py"
    if not checkpoint.is_relative_to(checkpoint_dir):
        raise RuntimeError("STREAMTALK_CHECKPOINT must be inside STREAMTALK_CHECKPOINT_DIR")
    manifest = root / "checkpoints" / "pretrained" / "manifest.json"
    if not manifest.is_file() or not verifier.is_file():
        raise RuntimeError("pinned upstream StreamTalk checkpoint manifest/verifier is missing")
    if not script.is_file():
        raise RuntimeError("pinned StreamTalk inference script is missing: " + str(script))
    return {
        "root": root, "checkpoint": checkpoint, "checkpoint_dir": checkpoint_dir,
        "verifier": verifier, "manifest": manifest, "beat2": beat2,
        "split_csv": split_csv, "smplx_model": smplx_model,
        "example_motion": example_motion, "wavlm_model": wavlm_model,
        "beat2_revision": beat2_revision,
        "wavlm_revision": wavlm_revision, "script": script,
    }


def checkpoint_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


@app.get("/health")
async def health() -> dict[str, Any]:
    enabled = os.getenv("NATALIE_MOTION_RESEARCH_ENABLED", "").lower() == "true"
    assets_ready = False
    if enabled:
        try:
            configured_paths()
            assets_ready = True
        except (RuntimeError, OSError, ValueError):
            assets_ready = False
    cuda_available = Path("/dev/nvidia0").exists() or Path("/dev/nvidiactl").exists()
    return {
        "service": "streamtalk-worker",
        "enabled": enabled,
        "assetsReady": assets_ready,
        "cudaDeviceAvailable": cuda_available,
        "readyForInference": enabled and assets_ready and cuda_available,
        "useMode": os.getenv("NATALIE_MOTION_USE_MODE", "research"),
        "upstreamCommit": STREAMTALK_COMMIT,
        "fps": FPS,
        "researchOnly": True,
    }


@app.post("/v1/motion/generate")
async def generate_motion(audio: UploadFile = File(...)) -> JSONResponse:
    require_research_mode()
    raw = await audio.read(MAX_AUDIO_BYTES + 1)
    if not raw or len(raw) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio is empty or exceeds the upload limit")

    try:
        paths = configured_paths()
        python = os.getenv("STREAMTALK_PYTHON", "python")
        reference_pid = os.getenv("STREAMTALK_REFERENCE_PID", "").strip()
        if not reference_pid:
            raise RuntimeError("STREAMTALK_REFERENCE_PID must select a reviewed BEAT2 reference speaker")
        if not paths["example_motion"].name.startswith(reference_pid):
            raise RuntimeError("STREAMTALK_REFERENCE_MOTION must belong to STREAMTALK_REFERENCE_PID")
        cfg_scale = float(os.getenv("STREAMTALK_CFG_SCALE", "3"))
        seed = int(os.getenv("STREAMTALK_SEED", "0"))
        if not 0 <= cfg_scale <= 7:
            raise ValueError("STREAMTALK_CFG_SCALE must be between 0 and 7")
        with tempfile.TemporaryDirectory(prefix="natalie-streamtalk-") as temp:
            temp_dir = Path(temp)
            uploaded = temp_dir / "input.audio"
            wav = temp_dir / "input-16k-mono.wav"
            output = temp_dir / "streamtalk-output.npz"
            uploaded.write_bytes(raw)
            duration = convert_audio(uploaded, wav)
            command = [
                python, str(paths["script"]), str(wav), str(paths["checkpoint"]),
                "--example_motion_npz", str(paths["example_motion"]),
                "--output_file", str(output),
                "--pid", reference_pid,
                "--wavlm_model", str(paths["wavlm_model"]),
                "--smplx_model", str(paths["smplx_model"]),
                "--retrieval_data_folder", str(paths["beat2"]),
                "--retrieval_csv_file", str(paths["split_csv"]),
                "--cfg_scale", str(cfg_scale),
                "--seed", str(seed),
                "--local", "1",
            ]
            async with gpu_lock:
                global checkpoint_verified, verified_checkpoint_sha256, wavlm_model_sha256, beat2_split_sha256, reference_motion_sha256
                if beat2_split_sha256 is None:
                    beat2_split_sha256 = checkpoint_sha256(paths["split_csv"])
                if reference_motion_sha256 is None:
                    reference_motion_sha256 = checkpoint_sha256(paths["example_motion"])
                if wavlm_model_sha256 is None:
                    digest = hashlib.sha256()
                    for file_path in sorted(paths["wavlm_model"].rglob("*")):
                        if file_path.is_file():
                            digest.update(file_path.relative_to(paths["wavlm_model"]).as_posix().encode("utf-8"))
                            with file_path.open("rb") as stream:
                                for block in iter(lambda: stream.read(1024 * 1024), b""):
                                    digest.update(block)
                    wavlm_model_sha256 = digest.hexdigest()
                if not checkpoint_verified:
                    manifest = json.loads(paths["manifest"].read_text(encoding="utf-8"))
                    artifact_names = {item.get("file") for item in manifest.get("artifacts", [])}
                    if paths["checkpoint"].name not in artifact_names:
                        raise RuntimeError("selected checkpoint is not covered by the official release manifest")
                    with tempfile.TemporaryDirectory(prefix="streamtalk-verify-") as verify_tmp:
                        verify_dir = Path(verify_tmp)
                        shutil.copy2(paths["manifest"], verify_dir / "manifest.json")
                        for artifact in manifest.get("artifacts", []):
                            filename = artifact.get("file")
                            if not isinstance(filename, str) or Path(filename).name != filename:
                                raise RuntimeError("official StreamTalk manifest contains an invalid artifact filename")
                            source = paths["checkpoint_dir"] / filename
                            if not source.is_file():
                                raise RuntimeError("missing official StreamTalk checkpoint artifact: " + str(source))
                            (verify_dir / filename).symlink_to(source)
                        run_checked([python, str(paths["verifier"]), "--weights-dir", str(verify_dir)], timeout=180)
                    verified_checkpoint_sha256 = checkpoint_sha256(paths["checkpoint"])
                    checkpoint_verified = True
                run_checked(command, timeout=int(os.getenv("INFERENCE_TIMEOUT_SECONDS", "1200")))
            if not output.is_file():
                raise RuntimeError("StreamTalk completed without writing its NPZ output")
            with np.load(output, allow_pickle=False) as result:
                poses = np.asarray(result["poses"], dtype=np.float32)
                translations = np.asarray(result["trans"], dtype=np.float32)
                fps_value = int(np.asarray(result["mocap_frame_rate"]).reshape(()))
                model_value = str(np.asarray(result["model"]).reshape(()))
            if poses.ndim != 2 or poses.shape[1] != 55 * 3:
                raise RuntimeError("unexpected StreamTalk pose shape: " + str(poses.shape))
            if translations.shape != (poses.shape[0], 3):
                raise RuntimeError("unexpected StreamTalk root translation shape")
            if poses.shape[0] < 1 or poses.shape[0] > MAX_OUTPUT_FRAMES:
                raise RuntimeError("StreamTalk output frame count exceeds configured limit")
            if fps_value != FPS or model_value != "smplx2020":
                raise RuntimeError("StreamTalk output model/fps does not match the pinned adapter")
            if not np.isfinite(poses).all() or not np.isfinite(translations).all():
                raise RuntimeError("StreamTalk produced non-finite motion values")

            checkpoint_hash = verified_checkpoint_sha256
            if checkpoint_hash is None:
                raise RuntimeError("StreamTalk checkpoint verification did not produce a SHA-256")
            payload = {
                "schemaVersion": 1,
                "sourceId": "streamtalk",
                "modelVersion": "streamtalk@" + STREAMTALK_COMMIT + ":" + checkpoint_hash,
                "sourceRig": "smplx2020",
                "licenseMode": "research",
                "track": {
                    "fps": FPS,
                    "rotationFrame": "SMPLX_GLOBAL",
                    "coordinateFrame": "smplx-y-up",
                    "rotationUnit": "radians",
                    "joints": list(SMPLX_JOINTS),
                    "frames": poses.reshape(-1, 55, 3).tolist(),
                },
                "rootTranslations": translations.tolist(),
                "provenance": {
                    "upstreamCommit": STREAMTALK_COMMIT,
                    "checkpointSha256": checkpoint_hash,
                    "audioSha256": sha256(raw),
                    "referenceSpeakerId": reference_pid,
                    "beat2Dataset": "H-Liu1997/BEAT2",
                    "beat2Revision": paths["beat2_revision"],
                    "beat2SplitSha256": beat2_split_sha256,
                    "referenceMotionSha256": reference_motion_sha256,
                    "wavlmRevision": paths["wavlm_revision"],
                    "wavlmModelSha256": wavlm_model_sha256,
                    "cfgScale": cfg_scale,
                    "seed": seed,
                    "audioDurationSeconds": duration,
                    "outputFrameCount": int(poses.shape[0]),
                    "upstreamModel": model_value,
                    "note": "Batch request; upstream model uses overlapping 60-frame windows and key-pose anchoring internally.",
                },
            }
            return JSONResponse(payload)
    except HTTPException:
        raise
    except subprocess.TimeoutExpired as error:
        raise HTTPException(status_code=504, detail="StreamTalk inference timed out") from error
    except (ValueError, RuntimeError, OSError, KeyError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
