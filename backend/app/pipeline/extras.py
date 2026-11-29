"""Thumbnail extraction and YouTube title ideas."""

from __future__ import annotations

import json
from pathlib import Path

import httpx

from .. import config
from .ffmpeg import run_ffmpeg


def extract_thumbnail(video_path: Path, out_path: Path, duration: float) -> None:
    """A frame ~20% into the video, but never later than 3s in."""
    at = min(duration * 0.2, 3)
    run_ffmpeg(["-y", "-ss", f"{at:.2f}", "-i", str(video_path), "-frames:v", "1", str(out_path)])


def _fallback_titles(narration: str) -> list[str]:
    first = (narration.split("\n")[0] if narration else "").strip() or "ប្រវត្តិដ៏គួរឱ្យចាប់អារម្មណ៍"
    hook = f"{first[:57]}..." if len(first) > 60 else first
    return [hook, f"{hook} (ត្រូវដឹង!)", f"រឿងពិតអំពី {hook}"]


def generate_title_ideas(narration: str) -> list[str]:
    """Three Khmer title ideas from the local Ollama model, or a template fallback."""
    try:
        response = httpx.post(
            f"{config.OLLAMA_URL}/api/generate",
            json={
                "model": config.OLLAMA_MODEL,
                "prompt": (
                    f"Script:\n{narration}\n\nWrite 3 short, punchy Khmer YouTube titles for this video. "
                    "Output strictly as a JSON array of 3 strings, nothing else."
                ),
                "stream": False,
                "format": "json",
            },
            timeout=4.5,
        )
        if response.is_success:
            parsed = json.loads(response.json()["response"])
            if isinstance(parsed, list) and len(parsed) >= 3 and all(isinstance(t, str) for t in parsed):
                return parsed[:3]
    except Exception:  # noqa: BLE001 — Ollama not reachable; use the fallback
        pass
    return _fallback_titles(narration)
