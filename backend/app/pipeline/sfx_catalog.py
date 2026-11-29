"""Built-in sound effects and music (files under backend/assets).

DEFAULT_MUSIC_TRACK is mirrored in frontend/src/lib/scriptToVideo/sfxCatalog.ts
for the Studio preview; keep the id and path in sync.
"""

from __future__ import annotations

SFX_FILES: dict[str, str] = {
    "whoosh": "sfx/whoosh.mp3",
    "pop": "sfx/pop.mp3",
    "ding": "sfx/ding.mp3",
    "typewriter": "sfx/typewriter.mp3",
}

DEFAULT_MUSIC_TRACK = {
    "id": "soft-pad-loop",
    "label": "Soft ambient pad (placeholder)",
    "assetPath": "music/soft-pad-loop.mp3",
}

MIN_SFX_GAP_SECONDS = 3


def sfx_for_scene_kind(kind: str, is_hook: bool) -> str | None:
    """Which SFX, if any, a scene's visual kind should trigger at its start."""
    if is_hook or kind == "chapter-card":
        return "whoosh"
    if kind == "timeline":
        return "pop"
    if kind == "end-card":
        return "ding"
    return None
