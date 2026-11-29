"""/api/ai-generate — turns a topic into 3-4 explainer scenes for the editor.

Tries the local Ollama model first (if enabled), then falls back to a
built-in topic knowledge base and a generic template.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .. import config

router = APIRouter(prefix="/api")

_KB_PATH = Path(__file__).resolve().parent.parent / "data" / "topic_knowledge_base.json"

_TOPIC_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("api", ("api", "endpoint", "rest", "អេសភីអាយ")),
    ("database", ("database", "sql", "data", "ទិន្នន័យ")),
    ("auth", ("auth", "security", "login", "jwt", "សុវត្ថិភាព")),
    ("cloud", ("cloud", "server", "cluster", "សឺវើរ")),
]


@cache
def _knowledge_base() -> dict[str, dict[str, list[dict[str, Any]]]]:
    return json.loads(_KB_PATH.read_text(encoding="utf-8"))


def _generic_scenes(topic: str, lang: str) -> list[dict[str, Any]]:
    if lang == "km":
        return [
            {
                "text": f"{topic} គឺជាប្រធានបទដ៏សំខាន់ និងមានឥទ្ធិពលក្នុងបច្ចេកវិទ្យា។",
                "layout": "node-connector",
                "nodes": ["Concept", topic[:15], "Architecture"],
                "durationSeconds": 2.2,
            },
            {
                "text": "វាដំណើរការតាមរយៈការតភ្ជាប់ និងផ្លាស់ប្តូរទិន្នន័យរវាងផ្នែកនីមួយៗយ៉ាងស៊ីសង្វាក់។",
                "layout": "node-connector",
                "nodes": ["Input / Request", "Processing Node", "Output / Result"],
                "durationSeconds": 2.0,
            },
            {
                "text": "លទ្ធផលត្រូវបានបង្ហាញ និងដំណើរការយ៉ាងមានប្រសិទ្ធភាពខ្ពស់៕",
                "layout": "center-impact",
                "durationSeconds": 1.8,
            },
        ]
    return [
        {
            "text": f"{topic} is a foundational concept in modern software architecture.",
            "layout": "node-connector",
            "nodes": ["Client Input", topic[:15], "Core Engine"],
            "durationSeconds": 2.2,
        },
        {
            "text": "It orchestrates data flow and connects distributed components seamlessly.",
            "layout": "node-connector",
            "nodes": ["Request Data", "Pipeline Logic", "Response Delivery"],
            "durationSeconds": 2.0,
        },
        {
            "text": "The end result delivers high performance, reliability, and scale.",
            "layout": "center-impact",
            "durationSeconds": 1.8,
        },
    ]


def _system_prompt(lang: str) -> str:
    language = "Khmer" if lang == "km" else "English"
    return f"""You are an expert kinetic motion typography video explainer director.
Given a topic, output a structured video script broken into 3 to 4 sequential scenes explaining the concept step-by-step.
Always respond in strictly valid JSON matching this schema:
{{
  "scenes": [
    {{
      "text": "sentence text (in {language})",
      "layout": "node-connector" | "center-impact" | "highlighter-sweep" | "word-cascade" | "cyber-scramble",
      "nodes": ["Node 1", "Node 2", "Node 3"],
      "durationSeconds": 1.8
    }}
  ]
}}
Output only the JSON. No markdown fences, no conversational prose."""


async def _try_ollama(prompt: str, lang: str) -> list[dict[str, Any]] | None:
    language = "Khmer" if lang == "km" else "English"
    try:
        async with httpx.AsyncClient(timeout=4.5) as client:
            response = await client.post(
                f"{config.OLLAMA_URL}/api/generate",
                json={
                    "model": config.OLLAMA_MODEL,
                    "prompt": f'Explain this topic clearly: "{prompt}". Language: {language}.',
                    "system": _system_prompt(lang),
                    "stream": False,
                    "format": "json",
                },
            )
        if not response.is_success:
            return None
        parsed = json.loads(response.json()["response"])
        scenes = parsed.get("scenes") if isinstance(parsed, dict) else None
        if not isinstance(scenes, list) or not scenes:
            return None
        return [
            {
                "text": s.get("text") or prompt,
                "layout": s.get("layout") or "node-connector",
                "nodes": s.get("nodes") or ["Client", "API", "Database"],
                "durationSeconds": s.get("durationSeconds") or 2.0,
            }
            for s in scenes
            if isinstance(s, dict)
        ] or None
    except Exception:  # noqa: BLE001 — Ollama not reachable; fall through
        return None


@router.post("/ai-generate")
async def ai_generate(request: Request) -> JSONResponse:
    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
        prompt = str(body.get("prompt") or "").strip()
        lang = "en" if body.get("language") == "en" else "km"
        source = body.get("source") or "auto"

        if not prompt:
            return JSONResponse({"success": False, "message": "Please provide a topic or prompt."}, status_code=400)

        if source in ("local-ollama", "auto"):
            scenes = await _try_ollama(prompt, lang)
            if scenes:
                return JSONResponse(
                    {
                        "success": True,
                        "source": f"Local AI ({config.OLLAMA_MODEL})",
                        "topic": prompt,
                        "scenes": scenes,
                        "script": "\n".join(s["text"] for s in scenes),
                    }
                )

        lower = prompt.lower()
        topic = next((t for t, words in _TOPIC_KEYWORDS if any(w in lower for w in words)), None)
        scenes = _knowledge_base()[topic][lang] if topic else _generic_scenes(prompt, lang)

        payload: dict[str, Any] = {
            "success": True,
            "source": "Smey-Motion AI Concept Engine",
            "topic": prompt,
            "scenes": scenes,
            "script": "\n".join(s["text"] for s in scenes),
        }
        if source == "local-ollama":
            payload["message"] = "Ollama was not reachable, used Smart Explainer Engine."
        return JSONResponse(payload)
    except Exception as err:  # noqa: BLE001
        return JSONResponse({"success": False, "message": str(err)}, status_code=500)
