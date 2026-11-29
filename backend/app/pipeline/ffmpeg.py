"""Thin helpers around the ffmpeg binary and WAV durations."""

from __future__ import annotations

import functools
import math
import re
import shutil
import subprocess
import wave
from pathlib import Path

from .. import config


@functools.cache
def ffmpeg_bin() -> str:
    if config.FFMPEG_PATH:
        return config.FFMPEG_PATH
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg  # bundled static build, for local dev without ffmpeg installed

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as err:  # pragma: no cover
        raise RuntimeError("ffmpeg not found. Install it or set FFMPEG_PATH.") from err


def run_ffmpeg(args: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    """Runs ffmpeg with `args` (without the binary). Raises on failure if `check`."""
    proc = subprocess.run(
        [ffmpeg_bin(), "-hide_banner", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if check and proc.returncode != 0:
        tail = "\n".join(proc.stderr.strip().splitlines()[-15:])
        raise RuntimeError(f"ffmpeg failed (exit {proc.returncode}):\n{tail}")
    return proc


_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")


def duration_seconds(path: str | Path) -> float:
    """Exact duration for PCM WAV files (everything this pipeline probes);
    falls back to parsing ffmpeg's header output for anything else."""
    try:
        with wave.open(str(path), "rb") as w:
            return w.getnframes() / float(w.getframerate())
    except (wave.Error, EOFError):
        pass
    proc = run_ffmpeg(["-i", str(path)], check=False)
    match = _DURATION_RE.search(proc.stderr)
    if not match:
        raise RuntimeError(f"Could not read the duration of {path}")
    h, m, s = match.groups()
    return int(h) * 3600 + int(m) * 60 + float(s)


def js_round(x: float) -> int:
    """Math.round semantics (half rounds up), not Python's banker's rounding."""
    return int(math.floor(x + 0.5))


def num(x: float) -> str:
    """Formats a number for an ffmpeg filter string (no exponent notation)."""
    text = f"{x:.6f}".rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"
