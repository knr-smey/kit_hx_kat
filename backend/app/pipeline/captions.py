"""Splits Khmer narration into 2-4 word caption phrases.

Word boundaries come from ICU's Khmer dictionary-based word breaker, so a
break never falls inside a word or between a consonant and its
subscript/vowel. ICU is reached through Node's Intl.Segmenter
(backend/renderer/segment.mjs) — Node is already required for rendering, and
this keeps segmentation identical on every platform without native Python
ICU bindings.
"""

from __future__ import annotations

import threading
import json
import re
import subprocess
from dataclasses import dataclass

from .. import config

_STRONG_BREAK_RE = re.compile(r"[។៕!?]")
_SOFT_BREAK_RE = re.compile(r"[៖,،]")


@dataclass
class CaptionChunk:
    text: str
    word_count: int


Segments = tuple[tuple[str, bool], ...]  # (segment, isWordLike)


def _segment_batch(texts: list[str]) -> list[Segments]:
    proc = subprocess.run(
        [config.NODE_BIN, str(config.RENDERER_DIR / "segment.mjs")],
        input=json.dumps(texts, ensure_ascii=False),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    result = json.loads(proc.stdout)
    return [tuple((s["segment"], bool(s["isWordLike"])) for s in segs) for segs in result]


_cache: dict[str, Segments] = {}
_cache_lock = threading.Lock()
_CACHE_MAX = 4096


def prefetch_segments(texts: list[str]) -> None:
    """Segments every uncached text in a single Node call."""
    with _cache_lock:
        missing = [t for t in dict.fromkeys(texts) if t not in _cache]
    if not missing:
        return
    results = _segment_batch(missing)
    with _cache_lock:
        if len(_cache) + len(missing) > _CACHE_MAX:
            _cache.clear()
        _cache.update(zip(missing, results))


def _segments_for(text: str) -> Segments:
    with _cache_lock:
        cached = _cache.get(text)
    if cached is not None:
        return cached
    prefetch_segments([text])
    with _cache_lock:
        return _cache.get(text) or _segment_batch([text])[0]


def split_caption_phrases(text: str, min_words: int = 2, max_words: int = 4) -> list[CaptionChunk]:
    words: list[str] = []
    trailing: list[str] = []

    for segment, is_word_like in _segments_for(text):
        if is_word_like:
            words.append(segment)
            trailing.append("")
        elif words:
            # Attach punctuation/whitespace to the previous word so it
            # influences break decisions and isn't lost from the caption.
            trailing[-1] += segment

    chunks: list[CaptionChunk] = []
    current: list[str] = []

    def flush() -> None:
        nonlocal current
        if not current:
            return
        chunks.append(CaptionChunk(text="".join(current).strip(), word_count=sum(1 for w in current if w.strip())))
        current = []

    for i, word in enumerate(words):
        current.append(word + trailing[i])
        has_strong = bool(_STRONG_BREAK_RE.search(trailing[i]))
        has_soft = bool(_SOFT_BREAK_RE.search(trailing[i]))
        if has_strong or len(current) >= max_words or (has_soft and len(current) >= min_words):
            flush()
    flush()

    return [c for c in chunks if c.text]
