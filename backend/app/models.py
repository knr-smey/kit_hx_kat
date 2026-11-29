"""Shared constants and JSON shapes.

Jobs are stored and returned as plain camelCase dicts so the JSON matches
frontend/src/lib/scriptToVideo/types.ts exactly. Keep the two in sync.
"""

from __future__ import annotations

from typing import Any, Literal, TypedDict

VideoFormat = Literal["long-16-9", "short-9-16"]

FORMAT_DIMENSIONS: dict[str, dict[str, int]] = {
    "long-16-9": {"width": 1920, "height": 1080},
    "short-9-16": {"width": 1080, "height": 1920},
}

VOICE_LABELS: dict[str, str] = {
    "km-KH-PisethNeural": "Khmer male (Piseth)",
    "km-KH-SreymomNeural": "Khmer female (Sreymom)",
}

UPLOAD_KINDS = ("image", "music", "voice", "sfx")

MID_FLIGHT_STAGES = ("voice", "clean", "timing", "scenes", "mix", "render")

# Plain-language errors shown to the user, keyed by the stage that failed.
STAGE_ERROR_MESSAGES: dict[str, str] = {
    "queued": "Could not start the job. Please try again.",
    "voice": "Could not generate the voiceover. Check that the voice service is configured correctly.",
    "clean": "Could not clean up your uploaded or recorded audio. Try a different file.",
    "timing": "Could not time the captions to the voiceover. The audio may be empty or too short.",
    "scenes": "Could not build the video scenes from your script.",
    "mix": "Could not mix in sound effects or music. Continuing without them may still work.",
    "render": "Could not render the final video. Please try again, or shorten the script.",
}


class UploadedAsset(TypedDict):
    publicPath: str
    originalName: str
    kind: str


class JobProgress(TypedDict):
    stage: str
    percent: int
    message: str


# The full Job / ScriptToVideoInput shapes are documented in types.ts; they
# are passed around as dicts here.
Job = dict[str, Any]
ScriptToVideoInput = dict[str, Any]
