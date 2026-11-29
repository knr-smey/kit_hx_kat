# KIT_HXkat (ខ្មែរ) 🎬⚡

> A motion-centric video studio and kinetic choreography engine tailored for the Khmer language. Automates script-driven typography, Bento UI callout animations, and 3D device staging with a strict high-contrast dark aesthetic.

The repo has two apps:

| Folder | What it is | Stack |
| :--- | :--- | :--- |
| [`frontend/`](frontend/) | The studio UI: the motion editor and the Script-to-Video page | Next.js 16, React 19, Tailwind, `@remotion/player` |
| [`backend/`](backend/) | The API and video pipeline: uploads, jobs, TTS, audio cleanup, whisper timing, mixing, rendering | Python 3.12 + FastAPI, ffmpeg, Node renderer (Remotion) |

The browser only talks to the frontend. Next.js rewrites `/api/*`, `/uploads/*` and `/renders/*` to the backend, so cookies stay same-origin and no CORS setup is needed.

```text
browser ──► frontend (Next.js :3000) ──rewrites──► backend (FastAPI :8000)
                                                     ├── ffmpeg            (clean, mix, thumbnail)
                                                     ├── edge-tts / Azure  (Khmer voice)
                                                     ├── whisper.cpp       (timing uploaded voice)
                                                     └── node renderer/    (Remotion → MP4)
```

Remotion only runs on Node, so `backend/renderer/` is a small Node package that the Python backend calls as a subprocess for the final render. It also uses Node's ICU-based `Intl.Segmenter` for Khmer word breaks in captions.

---

## 📦 Directory Structure

```text
kitandcut/
├── docker-compose.yml          # frontend + backend, production-like
├── frontend/                   # Next.js app
│   ├── src/app/                # pages (/, /script-to-video)
│   ├── src/components/         # editor + Script-to-Video UI
│   ├── src/lib/                # client-side logic (segmentation, pacing, types)
│   ├── src/remotion/           # editor compositions (previewed in the browser)
│   ├── public/                 # static assets (preview music)
│   ├── next.config.ts          # BACKEND_URL rewrites, standalone output
│   └── Dockerfile
└── backend/
    ├── app/
    │   ├── main.py             # FastAPI app, static /uploads + /renders
    │   ├── config.py           # all env settings
    │   ├── store.py            # file-backed job store
    │   ├── routes/             # /api/ai-generate, /api/script-to-video/*
    │   └── pipeline/           # parse → voice → timing → scenes → mix → render
    ├── renderer/               # Node: Remotion compositions + render.mjs + segment.mjs
    ├── assets/                 # fonts, sfx, music used by the pipeline
    ├── data/                   # runtime: jobs/, work/, uploads/, renders/ (git-ignored)
    ├── scripts/test_pipeline.py
    └── Dockerfile
```

---

## 🛠️ Local Development

You need Node 20+ and Python 3.11+. whisper.cpp is optional; it's only used for uploaded/recorded voice and "Transcribe for me".

**Backend** (terminal 1):

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
(cd renderer && npm install)
cp .env.example .env            # optional
uvicorn app.main:app --reload --port 8000
```

**Frontend** (terminal 2):

```bash
cd frontend
npm install
npm run dev                     # http://localhost:3000
```

Without a system ffmpeg, the backend uses the binary from `imageio-ffmpeg`.

Run the whole pipeline without the UI:

```bash
cd backend && python -m scripts.test_pipeline --estimate-only   # or without the flag for AI + uploaded voice
```

---

## 🚀 Deployment

### Option A: one server with Docker Compose

```bash
docker compose up --build -d    # frontend on :3000, backend internal on :8000
```

Put a reverse proxy (Caddy, Nginx, Traefik) with HTTPS in front of port 3000, and set `COOKIE_SECURE=true` for the backend. Jobs, uploads and renders persist in the `backend-data` volume.

### Option B: frontend and backend hosted separately

- **Backend**: any host that runs a Docker container with a persistent disk, e.g. Railway, Render, Fly.io or a VPS. Build `backend/Dockerfile` and mount a volume at `/data`. Rendering is CPU-heavy, so use at least 2 vCPU / 4 GB RAM. It can't run on serverless functions (long-running jobs, Chrome, ffmpeg).
- **Frontend**: Vercel, or any Node host using `frontend/Dockerfile`. Set `BACKEND_URL=https://your-backend.example.com` **at build time**, because the rewrites are compiled into the build.

### Environment variables

See [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example). The main ones:

| Variable | Where | Purpose |
| :--- | :--- | :--- |
| `BACKEND_URL` | frontend (build) | Backend address for the rewrites |
| `DATA_DIR` | backend | Jobs/uploads/renders storage (`/data` in Docker) |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | backend | Azure TTS; without them, free Edge voices are used |
| `OLLAMA_URL`, `OLLAMA_MODEL` | backend | Local LLM for title ideas and the AI generator |
| `WHISPER_CLI_PATH`, `WHISPER_MODEL_PATH` | backend | whisper.cpp for timing recorded voice |
| `MAX_CONCURRENT_JOBS` | backend | Renders that may run at once (default 1) |
| `COOKIE_SECURE` | backend | `true` behind HTTPS |

### Things to know before going public

- The job store is JSON files on disk and jobs run on threads inside the API process. Run **one** backend instance (one uvicorn worker). Scaling out needs a shared database and a job queue (e.g. Postgres + Redis/RQ).
- Users are anonymous (a cookie id) and there's no auth or rate limiting yet. Add both before opening this to the public internet.
- whisper.cpp isn't in the Docker image. Uploaded/recorded voice still works, with captions evenly timed instead of whisper-aligned. To enable it, add whisper.cpp and a model to the image and set the two `WHISPER_*` variables.

---

## 🧩 Core Capabilities

1. **Mathematical Pacing & Dynamic Sync:** Computes on-screen timing automatically from reading speed (WPM) or snaps layers directly to voiceover audio tracks.
2. **Khmer Script Tokenization:** Breaks sentences with native phrase boundary detection via `Intl.Segmenter('km')` and punctuation rules (`៕`, `ៗ`, `៖`, `៛`, `‹`, `›`, `«`, `»`, `!`, `?`).
3. **Motion Preset Library:** Instantly stacks spring-physics animations across typography, floating Bento cards, and 3D device mockups.
4. **Script-to-Video:** Paste a Khmer script with `[Visual: ...]` notes → voiceover (AI, uploaded, recorded, or a timing preview) → captions, scenes, SFX, music → MP4 + thumbnail + title ideas.

## 🎨 Motion Presets & Choreography

KIT_HXkat organizes animations into three distinct motion classes:

### 1. Kinetic Typography
* **Center Impact (Zoom Pop):** Elastic scale-up (`scale: 0.7 → 1.05 → 1.0`) with Khmer *Moul* or *Battambang* for key hooks.
* **Inverted Highlighter Sweep:** A high-contrast sweep background inverting text color to highlight critical nouns and figures.
* **Staggered Word Cascade:** Sequential downward drop with configurable micro-delays (`0.06s`–`0.12s` per Khmer word token).
* **Glyph Scramble:** Rapid pseudo-character cycling before locking into the target Khmer phrase for tech and cyber narratives.

### 2. Bento UI & Floating Callouts
* **Floating Z-Cards:** Notification and message bubbles floating on the side with natural spring entry (`stiffness: 120, damping: 14`).
* **Warning & Alert Badges:** Angled status stamps with glowing borders (e.g., account alerts, price tags, transaction confirmations).
* **Sticker Popups:** Automated domain keyword triggers (e.g., 🏛️ Heritage, 💳 Bakong/Finance, 💻 Computing).

### 3. 3D Device Staging
* **Isometric Phone Framing:** Tilted 3D device container showcasing application screens, chats, or transfer flows with smooth camera zooms and depth lighting.

---

