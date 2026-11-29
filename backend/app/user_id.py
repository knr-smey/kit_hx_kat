"""Anonymous per-browser user id, kept in an httpOnly cookie."""

from __future__ import annotations

import uuid

from fastapi import Request, Response

from . import config

COOKIE_NAME = "stv_uid"
ONE_YEAR_SECONDS = 60 * 60 * 24 * 365


def get_user_id(request: Request) -> str | None:
    return request.cookies.get(COOKIE_NAME) or None


def get_or_create_user_id(request: Request) -> tuple[str, bool]:
    existing = get_user_id(request)
    if existing:
        return existing, False
    return str(uuid.uuid4()), True


def persist_user_id_cookie(response: Response, user_id: str) -> None:
    response.set_cookie(
        COOKIE_NAME,
        user_id,
        httponly=True,
        samesite="lax",
        secure=config.COOKIE_SECURE,
        max_age=ONE_YEAR_SECONDS,
        path="/",
    )
