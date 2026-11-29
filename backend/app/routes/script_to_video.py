"""/api/script-to-video/* — uploads, jobs, and draft transcription."""

from __future__ import annotations

import logging
import re
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile as StarletteUploadFile

from .. import config, store
from ..media import MediaPathError, resolve_upload_path
from ..models import FORMAT_DIMENSIONS, UPLOAD_KINDS, VOICE_LABELS
from ..pipeline.run_job import start_job_in_background
from ..pipeline.sfx_catalog import DEFAULT_MUSIC_TRACK
from ..pipeline.timing import transcribe_full_text
from ..user_id import get_or_create_user_id, get_user_id, persist_user_id_cookie

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/script-to-video")

_MB = 1024 * 1024
LIMITS_BYTES = {"voice": 200 * _MB, "music": 50 * _MB, "image": 15 * _MB, "sfx": 15 * _MB}
EXT_ALLOWLIST = {
    "voice": [".mp3", ".m4a", ".wav", ".webm", ".ogg"],
    "music": [".mp3", ".m4a", ".wav", ".ogg"],
    "image": [".jpg", ".jpeg", ".png", ".webp"],
    "sfx": [".mp3", ".wav"],
}


def _error(message: str, status: int, **extra: Any) -> JSONResponse:
    return JSONResponse({"error": message, **extra}, status_code=status)


def _with_cookie(response: JSONResponse, user_id: str, is_new: bool) -> JSONResponse:
    if is_new:
        persist_user_id_cookie(response, user_id)
    return response


def _sanitize_file_name(name: str) -> str:
    base = re.split(r"[/\\]", name)[-1] or "file"
    return re.sub(r"[^a-zA-Z0-9._-]", "_", base)[-120:] or "file"


def _is_asset(value: Any, kind: str) -> bool:
    if not isinstance(value, dict) or value.get("kind") != kind:
        return False
    try:
        resolve_upload_path(value.get("publicPath"))
    except MediaPathError:
        return False
    return True


def _validate_input(i: Any) -> str | None:
    if not isinstance(i, dict):
        return "Missing request body."
    if not isinstance(i.get("script"), str) or not i["script"].strip():
        return "Please write a script before making a video."
    if i.get("format") not in FORMAT_DIMENSIONS:
        return "Please choose a video format."
    vs = i.get("voiceSource")
    if not isinstance(vs, dict) or vs.get("mode") not in ("ai", "upload", "record", "estimate"):
        return "Please choose a voice source."
    if vs["mode"] == "ai" and vs.get("voice") not in VOICE_LABELS:
        return "Please choose a voice."
    if vs["mode"] in ("upload", "record") and not _is_asset(vs.get("uploadedVoice"), "voice"):
        return "Please upload or record a voice track first."
    images = i.get("images")
    if not isinstance(images, list) or not all(_is_asset(img, "image") for img in images):
        return "Invalid image list."
    if not isinstance(i.get("sfxEnabled"), bool):
        return "Invalid sound effects setting."
    music = i.get("music")
    if not isinstance(music, dict) or music.get("mode") not in ("none", "choose", "upload"):
        return "Invalid music setting."
    if music["mode"] == "choose" and music.get("trackId") != DEFAULT_MUSIC_TRACK["id"]:
        return "Unknown music track."
    if music["mode"] == "upload" and not _is_asset(music.get("uploadedMusic"), "music"):
        return "Please upload a music track first."
    return None


@router.post("/upload")
async def upload(request: Request) -> JSONResponse:
    user_id, is_new = get_or_create_user_id(request)
    form = await request.form()
    file = form.get("file")
    kind = str(form.get("kind"))

    if not isinstance(file, StarletteUploadFile):
        return _error("No file was provided.", 400)
    if kind not in UPLOAD_KINDS:
        return _error("Invalid upload kind.", 400)

    safe_name = _sanitize_file_name(file.filename or "upload")
    ext = Path(safe_name).suffix.lower()
    if ext not in EXT_ALLOWLIST[kind]:
        allowed = ", ".join(EXT_ALLOWLIST[kind])
        return _error(f"That file type isn't supported for {kind}. Allowed: {allowed}", 400)
    if file.size is not None and file.size > LIMITS_BYTES[kind]:
        return _error(f"That file is too large. Max size for {kind} is {LIMITS_BYTES[kind] // _MB}MB.", 400)

    draft_id = str(uuid.uuid4())
    draft_dir = config.UPLOADS_DIR / "drafts" / draft_id
    draft_dir.mkdir(parents=True, exist_ok=True)
    dest = draft_dir / safe_name
    written = 0
    with dest.open("wb") as out:
        while chunk := await file.read(1024 * 1024):
            written += len(chunk)
            if written > LIMITS_BYTES[kind]:
                out.close()
                dest.unlink(missing_ok=True)
                return _error(f"That file is too large. Max size for {kind} is {LIMITS_BYTES[kind] // _MB}MB.", 400)
            out.write(chunk)

    asset = {
        "publicPath": f"uploads/drafts/{draft_id}/{safe_name}",
        "originalName": file.filename or safe_name,
        "kind": kind,
    }
    return _with_cookie(JSONResponse({"asset": asset}, status_code=201), user_id, is_new)


@router.post("/jobs")
async def create_job(request: Request) -> JSONResponse:
    user_id, is_new = get_or_create_user_id(request)
    try:
        body = await request.json()
    except ValueError:
        return _error("Invalid request body.", 400)

    validation_error = _validate_input(body)
    if validation_error:
        return _error(validation_error, 400)

    existing = await run_in_threadpool(store.find_active_job_for_user, user_id)
    if existing:
        response = _error("You already have a video rendering. Please wait for it to finish.", 409, job=existing)
        return _with_cookie(response, user_id, is_new)

    job = await run_in_threadpool(store.create_job, user_id, body)
    start_job_in_background(job)
    return _with_cookie(JSONResponse({"job": job}, status_code=201), user_id, is_new)


@router.get("/jobs")
async def get_active_job(request: Request) -> JSONResponse:
    user_id = get_user_id(request)
    if not user_id:
        return JSONResponse({"activeJob": None})
    return JSONResponse({"activeJob": await run_in_threadpool(store.find_active_job_for_user, user_id)})


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, request: Request) -> JSONResponse:
    user_id = get_user_id(request)
    job = await run_in_threadpool(store.get_job, job_id)
    if not job or not user_id or job.get("userId") != user_id:
        return _error("Job not found.", 404)
    return JSONResponse({"job": job})


@router.post("/transcribe")
async def transcribe(request: Request) -> JSONResponse:
    if not get_user_id(request):
        return _error("Please upload or record a voice track first.", 400)
    try:
        body = await request.json()
    except ValueError:
        return _error("Invalid request body.", 400)

    try:
        input_path = resolve_upload_path(body.get("publicPath") if isinstance(body, dict) else None)
    except MediaPathError:
        return _error("No voice file to transcribe.", 400)

    try:
        work_dir = config.WORK_DIR / "transcribe-drafts" / str(uuid.uuid4())
        text = await run_in_threadpool(transcribe_full_text, input_path, work_dir)
        return JSONResponse({"text": text})
    except Exception:  # noqa: BLE001
        log.exception("Transcription failed")
        return _error("Could not transcribe that audio. Please type the script yourself.", 500)
