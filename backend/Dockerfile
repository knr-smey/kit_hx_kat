# Python API + Node/Remotion renderer + ffmpeg in one image.
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DATA_DIR=/data

# ffmpeg for audio work, Node 22 for Remotion, and the shared libraries
# Remotion's headless Chrome needs on Debian.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl gnupg ffmpeg \
        libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
        libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \
        libasound2 libpango-1.0-0 libcairo2 libexpat1 \
        libssl3 \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY renderer/package.json renderer/package-lock.json renderer/
RUN cd renderer && npm ci --omit=dev && node ensure-browser.mjs
COPY renderer/ renderer/

COPY assets/ assets/
COPY app/ app/
COPY scripts/ scripts/

RUN useradd --create-home --uid 1000 app && mkdir -p /data && chown -R app:app /data /app/renderer
USER app

VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

# One worker process: jobs run on in-process threads, and MAX_CONCURRENT_JOBS
# limits renders per process.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
