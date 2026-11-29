"""Parses a Khmer script with `[Visual: ...]` stage directions into beats."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# re.ASCII keeps \b and \d ASCII-only, matching JavaScript regex semantics
# (otherwise Khmer letters count as word characters and Khmer digits as \d).
_A = re.ASCII
_VISUAL_LINE_RE = re.compile(r"^\s*\[\s*visual\s*:(.*)\]\s*$", re.I)
_INLINE_VISUAL_RE = re.compile(r"\[\s*visual\s*:[^\]]*\]", re.I)
_YEAR_RE = re.compile(r"\b(1[5-9]\d{2}|20\d{2})\b", _A)
_LABEL_RE = re.compile(r"^\s*(map|location|timeline|chapter\s*card|chapter|cta|end\s*card)\s*:\s*", re.I)
_KHMER_RE = re.compile(r"[ក-៿]")


@dataclass
class VisualNote:
    raw: str
    kind: str  # map | timeline | ken-burns-image | chapter-card | end-card | generic
    year: int | None = None


@dataclass
class ScriptBeat:
    index: int
    narration_text: str
    visual_notes: list[VisualNote] = field(default_factory=list)


@dataclass
class ParsedScript:
    beats: list[ScriptBeat]
    narration_only_text: str


def _classify_visual(text: str) -> tuple[str, int | None]:
    lower = text.lower()
    year_match = _YEAR_RE.search(text)
    year = int(year_match.group(1)) if year_match else None

    if re.search(r"cta|subscribe|follow|outro|end card|closing|ចូលរួម|តាមដាន", lower, re.I | _A):
        return "end-card", year
    if re.search(r"chapter|section|part\s*\d|ជំពូក", lower, re.I | _A):
        return "chapter-card", year
    if re.search(r"map|location|city|country|\bpin\b|ទីតាំង|ផែនទី", lower, re.I | _A):
        return "map", year
    if re.search(r"timeline|era|decade|ឆ្នាំ", lower, re.I | _A):
        return "timeline", year
    return "ken-burns-image", year


def _parse_visual_line(line: str) -> VisualNote | None:
    match = _VISUAL_LINE_RE.match(line)
    if not match:
        return None
    raw = match.group(1).strip()
    kind, year = _classify_visual(raw)
    return VisualNote(raw=raw, kind=kind, year=year)


def strip_visual_label(raw: str) -> str:
    """Strips a leading authoring label ("map:", "cta:", ...) — a production
    instruction for the editor, never copy shown to a viewer."""
    return _LABEL_RE.sub("", raw, count=1).strip()


def _strip_inline_visuals(line: str) -> str:
    return re.sub(r"\s{2,}", " ", _INLINE_VISUAL_RE.sub("", line)).strip()


def _normalize_escaped_brackets(text: str) -> str:
    """Markdown exports often escape brackets ("&#91;", "\\[", "\\]"), which
    would otherwise hide a [Visual: ...] note (and have it read aloud)."""
    return text.replace("&#91;", "[").replace("\\[", "[").replace("\\]", "]")


def _has_letter_or_digit(text: str) -> bool:
    return any(ch.isalpha() or ch.isnumeric() for ch in text)


def parse_script(raw_script: str) -> ParsedScript:
    """A beat is one contiguous line of narration, carrying every visual note
    immediately before or after it (either authoring order works)."""
    lines = [ln.strip() for ln in re.split(r"\r?\n", _normalize_escaped_brackets(raw_script))]
    lines = [ln for ln in lines if ln]

    beats: list[ScriptBeat] = []
    pending_before: list[VisualNote] = []
    last_beat: ScriptBeat | None = None

    for line in lines:
        # Markdown headings, bullets and bold metadata labels are never narration.
        if re.match(r"^#{1,6}\s", line) or re.match(r"^[-*]\s", line) or re.match(r"^\*\*[^*]+\*\*", line):
            continue

        visual = _parse_visual_line(line)
        if visual:
            (last_beat.visual_notes if last_beat else pending_before).append(visual)
            continue

        narration = _strip_inline_visuals(line)
        # Stray Markdown artifacts ("\", "---") aren't speakable narration.
        if not narration or not _has_letter_or_digit(narration):
            continue
        # Every real narration line is Khmer; English-only lines are reader-facing meta text.
        if not _KHMER_RE.search(narration):
            continue

        beat = ScriptBeat(index=len(beats), narration_text=narration, visual_notes=pending_before)
        pending_before = []
        beats.append(beat)
        last_beat = beat

    return ParsedScript(beats=beats, narration_only_text="\n".join(b.narration_text for b in beats))
