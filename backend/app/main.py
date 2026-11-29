"""FastAPI entry point. Run with: uvicorn app.main:app --reload"""

from __future__ import annotations

import logging
import shutil
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import config, store
from .routes import ai_generate, script_to_video

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("app")


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.ensure_dirs()
    store.recover_interrupted_jobs()
    if not shutil.which(config.NODE_BIN):
        log.warning("Node (%s) not found — captions and rendering will fail.", config.NODE_BIN)
    if not (config.RENDERER_DIR / "node_modules").is_dir():
        log.warning("Renderer dependencies missing — run `npm ci` in %s.", config.RENDERER_DIR)
    yield


app = FastAPI(title="Smey Motion API", lifespan=lifespan)

if config.CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(ai_generate.router)
app.include_router(script_to_video.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# Uploaded assets and finished renders, referenced by "uploads/..." and
# "renders/..." public paths in jobs.
config.ensure_dirs()
app.mount("/uploads", StaticFiles(directory=config.UPLOADS_DIR), name="uploads")
app.mount("/renders", StaticFiles(directory=config.RENDERS_DIR), name="renders")
