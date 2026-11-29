"""File-backed job store: one JSON file per job in DATA_DIR/jobs."""

from __future__ import annotations

import json
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import config
from .models import MID_FLIGHT_STAGES, Job, ScriptToVideoInput

_JOB_ID_RE = re.compile(r"^[A-Za-z0-9-]{1,64}$")
# Progress updates come from worker threads; serialize read-modify-write.
_lock = threading.RLock()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _job_path(job_id: str) -> Path | None:
    if not _JOB_ID_RE.match(job_id):
        return None
    return config.JOBS_DIR / f"{job_id}.json"


def _write(job: Job) -> None:
    config.ensure_dirs()
    path = _job_path(job["id"])
    assert path is not None
    tmp = path.with_name(f"{path.name}.{uuid.uuid4()}.tmp")
    tmp.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def create_job(user_id: str, job_input: ScriptToVideoInput) -> Job:
    now = _now()
    job: Job = {
        "id": str(uuid.uuid4()),
        "userId": user_id,
        "createdAt": now,
        "updatedAt": now,
        "input": job_input,
        "progress": {"stage": "queued", "percent": 0, "message": "Waiting to start…"},
    }
    with _lock:
        _write(job)
    return job


def get_job(job_id: str) -> Job | None:
    path = _job_path(job_id)
    if path is None:
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def update_job(job_id: str, **updates: Any) -> Job | None:
    """Merges `updates` (progress / result / error / mismatchWarning) into the job."""
    with _lock:
        job = get_job(job_id)
        if job is None:
            return None
        job.update(updates)
        job["updatedAt"] = _now()
        _write(job)
        return job


def set_job_progress(job_id: str, stage: str, percent: int, message: str) -> None:
    update_job(job_id, progress={"stage": stage, "percent": percent, "message": message})


def set_job_error(job_id: str, message: str) -> None:
    with _lock:
        job = get_job(job_id)
        percent = job["progress"]["percent"] if job else 0
        update_job(job_id, error=message, progress={"stage": "error", "percent": percent, "message": message})


def _all_jobs() -> list[Job]:
    config.ensure_dirs()
    jobs: list[Job] = []
    for path in config.JOBS_DIR.glob("*.json"):
        try:
            jobs.append(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            continue  # skip unreadable/corrupt job files
    return jobs


def list_jobs_for_user(user_id: str) -> list[Job]:
    jobs = [j for j in _all_jobs() if j.get("userId") == user_id]
    return sorted(jobs, key=lambda j: j.get("createdAt", ""), reverse=True)


def find_active_job_for_user(user_id: str) -> Job | None:
    for job in list_jobs_for_user(user_id):
        if job["progress"]["stage"] not in ("done", "error"):
            return job
    return None


def recover_interrupted_jobs() -> None:
    """Fails any job a previous server process left queued or mid-flight."""
    for job in _all_jobs():
        stage = job.get("progress", {}).get("stage")
        if stage == "queued" or stage in MID_FLIGHT_STAGES:
            set_job_error(job["id"], "The server restarted while this video was rendering. Please try again.")
