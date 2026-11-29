"""Runtime configuration, all overridable through environment variables."""

from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _env_path(name: str, default: Path) -> Path:
    value = os.environ.get(name)
    return Path(value).expanduser().resolve() if value else default.resolve()


def _env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


# --- storage -----------------------------------------------------------------
# DATA_DIR holds everything the app writes. "uploads/..." and "renders/..."
# public paths stored in jobs resolve against it and are served over HTTP;
# jobs/ and work/ are private.
DATA_DIR = _env_path("DATA_DIR", _env_path("SCRIPT_TO_VIDEO_DATA_DIR", BACKEND_DIR / "data"))
JOBS_DIR = DATA_DIR / "jobs"
WORK_DIR = DATA_DIR / "work"
UPLOADS_DIR = DATA_DIR / "uploads"
RENDERS_DIR = DATA_DIR / "renders"

# Read-only assets bundled with the backend (fonts, sfx, music).
ASSETS_DIR = _env_path("ASSETS_DIR", BACKEND_DIR / "assets")

# --- external tools ----------------------------------------------------------
RENDERER_DIR = _env_path("RENDERER_DIR", BACKEND_DIR / "renderer")
NODE_BIN = os.environ.get("NODE_BIN", "node")
FFMPEG_PATH = os.environ.get("FFMPEG_PATH")  # falls back to PATH, then imageio-ffmpeg

WHISPER_CLI_PATH = os.environ.get("WHISPER_CLI_PATH") or str(Path.home() / ".local" / "bin" / "whisper-cli")
WHISPER_MODEL_PATH = os.environ.get("WHISPER_MODEL_PATH") or str(
    Path.home() / ".local" / "share" / "whisper-models" / "ggml-large-v3.bin"
)

AZURE_SPEECH_KEY = os.environ.get("AZURE_SPEECH_KEY")
AZURE_SPEECH_REGION = os.environ.get("AZURE_SPEECH_REGION")

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "llama3")

# --- http --------------------------------------------------------------------
# Only needed if a browser calls the backend directly instead of through the
# Next.js rewrites. Comma-separated list of origins.
CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
# Set to true when the site is served over HTTPS.
COOKIE_SECURE = _env_bool("COOKIE_SECURE", False)

# How many videos may render at the same time on this server. Rendering is
# CPU- and memory-heavy; extra jobs wait in the "queued" stage.
MAX_CONCURRENT_JOBS = max(1, int(os.environ.get("MAX_CONCURRENT_JOBS", "1")))


def ensure_dirs() -> None:
    for d in (JOBS_DIR, WORK_DIR, UPLOADS_DIR, RENDERS_DIR):
        d.mkdir(parents=True, exist_ok=True)
