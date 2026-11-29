"""Resolving client-supplied public paths ("uploads/...") to files on disk."""

from __future__ import annotations

from pathlib import Path

from . import config


class MediaPathError(ValueError):
    pass


def resolve_upload_path(public_path: str) -> Path:
    """Maps an "uploads/..." public path to its file, refusing anything that
    would escape the uploads directory (e.g. "uploads/../jobs/x.json")."""
    if not isinstance(public_path, str) or not public_path.startswith("uploads/"):
        raise MediaPathError("Not an uploaded file.")
    candidate = (config.DATA_DIR / public_path).resolve()
    if not candidate.is_relative_to(config.UPLOADS_DIR.resolve()):
        raise MediaPathError("Not an uploaded file.")
    return candidate
