"""Renders the final MP4 by handing a scene spec to the Node/Remotion renderer."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .. import config
from ..media import resolve_upload_path
from ..models import FORMAT_DIMENSIONS
from .ffmpeg import js_round
from .scene_plan import ScenePlan

FPS = 30

_KIND_TO_RENDER_KIND = {
    "map": "map",
    "timeline": "timeline",
    "ken-burns-image": "ken-burns-image",
    "chapter-card": "chapter-card",
    "end-card": "end-card",
    "generic": "ken-burns-image",
}

_FONTS = ("KantumruyPro-Variable.ttf", "Montserrat-Variable.ttf")


def _stage_assets(mixed_wav: Path, images: list[dict[str, Any]], stage_dir: Path) -> list[str]:
    """Copies fonts, images and the mixed audio into the render's public dir
    so staticFile() can resolve them."""
    (stage_dir / "fonts").mkdir(parents=True, exist_ok=True)
    (stage_dir / "images").mkdir(parents=True, exist_ok=True)
    for font in _FONTS:
        shutil.copyfile(config.ASSETS_DIR / "fonts" / font, stage_dir / "fonts" / font)
    shutil.copyfile(mixed_wav, stage_dir / "mixed.wav")

    image_paths: list[str] = []
    for i, image in enumerate(images):
        src = resolve_upload_path(image["publicPath"])
        dest = f"images/{i}{src.suffix or '.jpg'}"
        shutil.copyfile(src, stage_dir / dest)
        image_paths.append(dest)
    return image_paths


def _scene_specs(plan: ScenePlan, image_paths: list[str]) -> list[dict[str, Any]]:
    specs: list[dict[str, Any]] = []
    next_image = 0
    for scene in plan.scenes:
        kind = _KIND_TO_RENDER_KIND[scene.kind]
        image_src = None
        if kind == "ken-burns-image" and image_paths:
            image_src = image_paths[next_image % len(image_paths)]
            next_image += 1
        spec: dict[str, Any] = {
            "kind": kind,
            "startFrame": js_round(scene.start_seconds * FPS),
            "durationInFrames": max(1, js_round((scene.end_seconds - scene.start_seconds) * FPS)),
            "year": scene.year,
            "visualText": scene.visual_raw,
            "imageSrc": image_src,
            "captions": [
                {
                    "text": c.text,
                    "startFrame": js_round((c.start_seconds - scene.start_seconds) * FPS),
                    "endFrame": js_round((c.end_seconds - scene.start_seconds) * FPS),
                }
                for c in scene.captions
            ],
        }
        specs.append({k: v for k, v in spec.items() if v is not None})
    return specs


def render_video(
    plan: ScenePlan,
    mixed_wav: Path,
    images: list[dict[str, Any]],
    video_format: str,
    work_dir: Path,
    out_path: Path,
    on_progress: Callable[[int], None] | None = None,
) -> None:
    stage_dir = work_dir / "public"
    image_paths = _stage_assets(mixed_wav, images, stage_dir)
    dims = FORMAT_DIMENSIONS[video_format]
    request = {
        "inputProps": {
            "format": video_format,
            "width": dims["width"],
            "height": dims["height"],
            "scenes": _scene_specs(plan, image_paths),
            "audioSrc": "mixed.wav",
        },
        "publicDir": str(stage_dir),
        "outPath": str(out_path),
    }
    request_path = work_dir / "render-request.json"
    request_path.write_text(json.dumps(request, ensure_ascii=False), encoding="utf-8")

    with tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace") as stderr_file:
        proc = subprocess.Popen(
            [config.NODE_BIN, str(config.RENDERER_DIR / "render.mjs"), str(request_path)],
            cwd=config.RENDERER_DIR,
            stdout=subprocess.PIPE,
            stderr=stderr_file,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        assert proc.stdout is not None
        for line in proc.stdout:
            if line.startswith("PROGRESS ") and on_progress:
                try:
                    on_progress(int(line.split()[1]))
                except (IndexError, ValueError):
                    pass
        code = proc.wait()
        if code != 0:
            stderr_file.seek(0)
            tail = stderr_file.read()[-4000:]
            raise RuntimeError(f"Remotion render failed (exit {code}):\n{tail}")
