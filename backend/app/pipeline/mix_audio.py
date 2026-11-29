"""Mixes voice + auto-placed SFX + optional background music."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .. import config
from ..media import resolve_upload_path
from .ffmpeg import js_round, num, run_ffmpeg
from .scene_plan import SceneDirective
from .sfx_catalog import DEFAULT_MUSIC_TRACK, MIN_SFX_GAP_SECONDS, SFX_FILES, sfx_for_scene_kind

SFX_VOLUME = 10 ** (-6 / 20)
MUSIC_VOLUME = 10 ** (-27 / 20)
MUSIC_FADE_SECONDS = 2


def _music_path(music: dict[str, Any]) -> Path | None:
    if music.get("mode") == "choose":
        return config.ASSETS_DIR / DEFAULT_MUSIC_TRACK["assetPath"]
    if music.get("mode") == "upload" and music.get("uploadedMusic"):
        return resolve_upload_path(music["uploadedMusic"]["publicPath"])
    return None


def _pick_sfx_cues(scenes: list[SceneDirective]) -> list[tuple[str, float]]:
    cues: list[tuple[str, float]] = []
    last = float("-inf")
    for i, scene in enumerate(scenes):
        sfx_id = sfx_for_scene_kind(scene.kind, i == 0)
        if not sfx_id or scene.start_seconds - last < MIN_SFX_GAP_SECONDS:
            continue
        cues.append((sfx_id, scene.start_seconds))
        last = scene.start_seconds
    return cues


def mix_audio(
    voice_wav: Path,
    scenes: list[SceneDirective],
    total_duration: float,
    sfx_enabled: bool,
    music: dict[str, Any],
    work_dir: Path,
) -> Path:
    """Voice keeps its own normalized loudness; SFX and music sit at fixed
    lower levels (an approximation of sidechain ducking)."""
    work_dir.mkdir(parents=True, exist_ok=True)
    out_path = work_dir / "mixed.wav"

    cues = _pick_sfx_cues(scenes) if sfx_enabled else []
    music_path = _music_path(music)

    if not cues and not music_path:
        run_ffmpeg(["-y", "-i", str(voice_wav), str(out_path)])
        return out_path

    inputs = ["-i", str(voice_wav)]
    parts = ["[0:a]anull[voice]"]
    labels = ["[voice]"]
    idx = 1

    for sfx_id, at in cues:
        inputs += ["-i", str(config.ASSETS_DIR / SFX_FILES[sfx_id])]
        delay_ms = js_round(at * 1000)
        parts.append(f"[{idx}:a]adelay={delay_ms}|{delay_ms},volume={num(SFX_VOLUME)}[sfx{idx}]")
        labels.append(f"[sfx{idx}]")
        idx += 1

    if music_path:
        inputs += ["-stream_loop", "-1", "-i", str(music_path)]
        fade_out = max(0.0, total_duration - MUSIC_FADE_SECONDS)
        parts.append(
            f"[{idx}:a]atrim=0:{num(total_duration)},afade=t=in:d={MUSIC_FADE_SECONDS},"
            f"afade=t=out:st={num(fade_out)}:d={MUSIC_FADE_SECONDS},volume={num(MUSIC_VOLUME)}[music]"
        )
        labels.append("[music]")
        idx += 1

    graph = f"{';'.join(parts)};{''.join(labels)}amix=inputs={len(labels)}:duration=first:dropout_transition=0:normalize=0[out]"
    run_ffmpeg(["-y", *inputs, "-filter_complex", graph, "-map", "[out]", str(out_path)])
    return out_path
