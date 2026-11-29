"""whisper.cpp timing for uploaded/recorded voice."""

from __future__ import annotations

import json
import logging
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from .. import config
from .ffmpeg import run_ffmpeg

log = logging.getLogger(__name__)


@dataclass
class WhisperSegment:
    start_seconds: float
    end_seconds: float
    text: str


def _run_whisper_once(wav_path: Path, out_prefix: Path) -> list[WhisperSegment]:
    proc = subprocess.run(
        [
            config.WHISPER_CLI_PATH,
            "-m", config.WHISPER_MODEL_PATH,
            "-f", str(wav_path),
            "-l", "km",
            "-oj",
            "-of", str(out_prefix),
            "-np",
            "-nt",
        ],
        capture_output=True,
        text=True,
        errors="replace",
    )
    if proc.returncode != 0:
        raise RuntimeError(f"whisper-cli failed (exit {proc.returncode}): {proc.stderr[-2000:]}")

    data = json.loads(Path(f"{out_prefix}.json").read_text(encoding="utf-8"))
    segments = [
        WhisperSegment(
            start_seconds=entry["offsets"]["from"] / 1000,
            end_seconds=entry["offsets"]["to"] / 1000,
            text=entry["text"].strip(),
        )
        for entry in data.get("transcription", [])
    ]
    return [s for s in segments if s.text]


def transcribe_timestamps(wav_path: Path, work_dir: Path, attempts: int = 2) -> list[WhisperSegment]:
    """Segment-level timestamps for a 16kHz mono WAV. Only the *timing* is
    used for captions; caption text always comes from the script.

    whisper-cli's decoder intermittently fails on a valid WAV, so a transient
    failure gets one retry before the caller falls back to even timing."""
    work_dir.mkdir(parents=True, exist_ok=True)
    out_prefix = work_dir / "timing"
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            return _run_whisper_once(wav_path, out_prefix)
        except Exception as err:  # noqa: BLE001
            last_error = err
            log.error("whisper-cli attempt %d/%d failed: %s", attempt, attempts, err)
    assert last_error is not None
    raise last_error


def transcribe_full_text(input_audio_path: Path, work_dir: Path) -> str:
    """Draft transcript for the "Transcribe for me" flow — the only place
    whisper's text (not just its timing) is used, and the user reviews it."""
    work_dir.mkdir(parents=True, exist_ok=True)
    wav_path = work_dir / "transcribe-input.wav"
    run_ffmpeg(["-y", "-i", str(input_audio_path), "-ar", "16000", "-ac", "1", str(wav_path)])
    segments = transcribe_timestamps(wav_path, work_dir)
    return re.sub(r"\s{2,}", " ", " ".join(s.text for s in segments)).strip()
