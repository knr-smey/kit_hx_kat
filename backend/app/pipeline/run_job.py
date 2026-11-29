"""Runs one Script-to-Video job: voice/clean → timing → scenes → mix → render."""

from __future__ import annotations

import logging
import threading
from pathlib import Path

from .. import config, store
from ..media import resolve_upload_path
from ..models import STAGE_ERROR_MESSAGES, Job
from .clean_audio import clean_voice_audio
from .extras import extract_thumbnail, generate_title_ideas
from .ffmpeg import js_round
from .mix_audio import mix_audio
from .parse_script import parse_script
from .render import render_video
from .scene_plan import ScenePlan, build_from_estimate, build_from_provided_audio, build_with_ai_voice

log = logging.getLogger(__name__)

_slots = threading.BoundedSemaphore(config.MAX_CONCURRENT_JOBS)


def _build_scene_plan(job: Job, work_dir: Path) -> ScenePlan:
    parsed = parse_script(job["input"]["script"])
    voice_source = job["input"]["voiceSource"]
    mode = voice_source["mode"]

    if mode == "ai":
        store.set_job_progress(job["id"], "voice", 10, "Generating the voiceover…")
        return build_with_ai_voice(parsed, voice_source["voice"], work_dir)

    if mode == "estimate":
        store.set_job_progress(job["id"], "voice", 10, "Timing a preview from your script (no voice yet)…")
        return build_from_estimate(parsed, work_dir)

    uploaded = voice_source.get("uploadedVoice")
    if not uploaded:
        raise ValueError("No voice file was provided for upload/record mode.")

    store.set_job_progress(job["id"], "clean", 10, "Cleaning up your voice recording…")
    cleaned = clean_voice_audio(
        resolve_upload_path(uploaded["publicPath"]),
        work_dir / "clean",
        job["input"]["format"],
        skip_cleanup=bool(voice_source.get("useOriginalAudio")),
    )

    store.set_job_progress(job["id"], "timing", 40, "Timing captions to your voice…")
    plan, warning = build_from_provided_audio(parsed, cleaned.cleaned_wav_path, work_dir / "timing")
    if warning:
        store.update_job(job["id"], mismatchWarning=warning)
    return plan


def run_script_to_video_job(job: Job) -> None:
    """Writes progress to the job store at each stage so the UI can poll it
    and survive a page refresh. Never raises; failures land on the job."""
    job_id = job["id"]
    work_dir = config.WORK_DIR / job_id
    out_dir = config.RENDERS_DIR / job_id
    try:
        work_dir.mkdir(parents=True, exist_ok=True)
        out_dir.mkdir(parents=True, exist_ok=True)

        plan = _build_scene_plan(job, work_dir)

        # The plan is already built; this stage shows a distinct step in the UI.
        store.set_job_progress(job_id, "scenes", 70, "Building the video scenes…")

        store.set_job_progress(job_id, "mix", 75, "Mixing in sound effects and music…")
        mixed = mix_audio(
            plan.voice_wav_path,
            plan.scenes,
            plan.total_duration_seconds,
            bool(job["input"]["sfxEnabled"]),
            job["input"]["music"],
            work_dir / "mix",
        )

        store.set_job_progress(job_id, "render", 80, "Rendering the final video…")
        video_path = out_dir / "video.mp4"
        render_video(
            plan,
            mixed,
            job["input"]["images"],
            job["input"]["format"],
            work_dir / "render",
            video_path,
            on_progress=lambda pct: store.set_job_progress(
                job_id, "render", 80 + js_round(pct * 0.15), "Rendering the final video…"
            ),
        )

        extract_thumbnail(video_path, out_dir / "thumbnail.jpg", plan.total_duration_seconds)
        titles = generate_title_ideas(parse_script(job["input"]["script"]).narration_only_text)

        store.update_job(
            job_id,
            result={
                "videoPublicPath": f"renders/{job_id}/video.mp4",
                "thumbnailPublicPath": f"renders/{job_id}/thumbnail.jpg",
                "titles": titles,
                "chapters": [{"timecodeSeconds": c.timecode_seconds, "title": c.title} for c in plan.chapters],
                "durationSeconds": plan.total_duration_seconds,
            },
            progress={"stage": "done", "percent": 100, "message": "Your video is ready."},
        )
    except Exception:  # noqa: BLE001
        log.exception("Script-to-Video job %s failed", job_id)
        latest = store.get_job(job_id)
        stage = latest["progress"]["stage"] if latest else "queued"
        message = STAGE_ERROR_MESSAGES.get(stage, "Something went wrong while making your video. Please try again.")
        store.set_job_error(job_id, message)


def start_job_in_background(job: Job) -> None:
    """Runs the job on a daemon thread, waiting for a free render slot."""

    def worker() -> None:
        with _slots:
            run_script_to_video_job(job)

    threading.Thread(target=worker, name=f"job-{job['id']}", daemon=True).start()
