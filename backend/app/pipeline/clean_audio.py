"""Cleans an uploaded/recorded voice: denoise, normalize to -14 LUFS, cut long pauses."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from .ffmpeg import duration_seconds, num, run_ffmpeg

SILENCE_NOISE_DB = -35
BREATH_SECONDS = 0.08  # how much of a trimmed pause to keep, so cuts don't feel abrupt


@dataclass
class CleanAudioResult:
    cleaned_wav_path: Path
    duration_seconds: float
    pauses_cut: int


def _silence_cut_threshold_seconds(video_format: str) -> float:
    return 0.5 if video_format == "long-16-9" else 0.3


def _detect_silences(path: Path, min_duration: float) -> list[tuple[float, float]]:
    proc = run_ffmpeg(
        ["-i", str(path), "-af", f"silencedetect=noise={SILENCE_NOISE_DB}dB:d={num(min_duration)}", "-f", "null", "-"],
        check=False,
    )
    intervals: list[tuple[float, float]] = []
    pending_start: float | None = None
    for line in proc.stderr.splitlines():
        start = re.search(r"silence_start:\s*([\d.]+)", line)
        end = re.search(r"silence_end:\s*([\d.]+)", line)
        if start:
            pending_start = float(start.group(1))
        if end and pending_start is not None:
            intervals.append((pending_start, float(end.group(1))))
            pending_start = None
    return intervals


def _keep_segments(total: float, silences: list[tuple[float, float]]) -> list[tuple[float, float]]:
    segments: list[tuple[float, float]] = []
    cursor = 0.0
    for start, end in silences:
        if start > cursor:
            segments.append((cursor, start))
        segments.append((start, min(start + BREATH_SECONDS, end)))
        cursor = end
    if cursor < total:
        segments.append((cursor, total))
    return [(s, e) for s, e in segments if e > s]


def _cut_silences(input_path: Path, silences: list[tuple[float, float]], total: float, out_path: Path) -> None:
    if not silences:
        run_ffmpeg(["-y", "-i", str(input_path), str(out_path)])
        return
    segments = _keep_segments(total, silences)
    trims = ";".join(
        f"[0:a]atrim=start={num(s)}:end={num(e)},asetpts=PTS-STARTPTS[a{i}]" for i, (s, e) in enumerate(segments)
    )
    concat_inputs = "".join(f"[a{i}]" for i in range(len(segments)))
    graph = f"{trims};{concat_inputs}concat=n={len(segments)}:v=0:a=1[out]"
    run_ffmpeg(["-y", "-i", str(input_path), "-filter_complex", graph, "-map", "[out]", str(out_path)])


def clean_voice_audio(input_path: Path, work_dir: Path, video_format: str, skip_cleanup: bool = False) -> CleanAudioResult:
    work_dir.mkdir(parents=True, exist_ok=True)
    cleaned = work_dir / "voice-cleaned.wav"

    if skip_cleanup:
        run_ffmpeg(["-y", "-i", str(input_path), "-ar", "16000", "-ac", "1", str(cleaned)])
        return CleanAudioResult(cleaned, duration_seconds(cleaned), 0)

    denoised = work_dir / "voice-denoised.wav"
    run_ffmpeg(
        ["-y", "-i", str(input_path), "-af", "afftdn,loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "16000", "-ac", "1", str(denoised)]
    )
    total = duration_seconds(denoised)
    silences = _detect_silences(denoised, _silence_cut_threshold_seconds(video_format))
    _cut_silences(denoised, silences, total, cleaned)
    return CleanAudioResult(cleaned, duration_seconds(cleaned), len(silences))
