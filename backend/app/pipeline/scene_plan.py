"""Builds the timed scene plan (scenes + captions + chapters + voice track)."""

from __future__ import annotations

import logging
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .captions import prefetch_segments, split_caption_phrases
from .ffmpeg import duration_seconds, num, run_ffmpeg
from .parse_script import ParsedScript, ScriptBeat, strip_visual_label
from .timing import WhisperSegment, transcribe_timestamps
from .tts import synthesize_voice

log = logging.getLogger(__name__)

BEAT_GAP_SECONDS = 0.3
# Roughly a calm Khmer storytelling pace — used only for the no-voice preview.
ESTIMATED_WORDS_PER_SECOND = 2.5
MIN_BEAT_SECONDS = 1.2


@dataclass
class CaptionCue:
    text: str
    start_seconds: float
    end_seconds: float


@dataclass
class SceneDirective:
    beat_index: int
    kind: str
    visual_raw: str | None
    year: int | None
    start_seconds: float
    end_seconds: float
    captions: list[CaptionCue] = field(default_factory=list)


@dataclass
class ChapterMarker:
    timecode_seconds: float
    title: str


@dataclass
class ScenePlan:
    scenes: list[SceneDirective]
    chapters: list[ChapterMarker]
    voice_wav_path: Path
    total_duration_seconds: float
    used_tts_fallback: bool


def _chapter_title_from_visual(raw: str, fallback: str) -> str:
    match = re.search(r"chapter(?:\s*card)?\s*:?\s*(.+)", raw, re.I)
    title = match.group(1).strip() if match else ""
    return title if title else fallback[:40]


def _primary_scene_kind(beat: ScriptBeat) -> tuple[str, int | None, str | None]:
    """(kind, year, raw) for the beat's main visual."""
    if not beat.visual_notes:
        return "ken-burns-image", None, None
    # End card and chapter card take priority over any other note on the beat.
    if any(v.kind == "end-card" for v in beat.visual_notes):
        # The CTA note is a production instruction; the viewer-facing Khmer
        # CTA wording is the beat's own narration.
        return "end-card", None, beat.narration_text
    chapter = next((v for v in beat.visual_notes if v.kind == "chapter-card"), None)
    if chapter:
        return "chapter-card", chapter.year, _chapter_title_from_visual(chapter.raw, beat.narration_text)
    first = beat.visual_notes[0]
    return first.kind, first.year, strip_visual_label(first.raw)


def _evenly_timed_captions(phrases: list[str], start: float, end: float) -> list[CaptionCue]:
    """Distributes phrases across a span proportionally to their length."""
    span = max(0.01, end - start)
    total_chars = sum(len(p) for p in phrases) or 1
    cursor = start
    cues: list[CaptionCue] = []
    for text in phrases:
        share = (len(text) / total_chars) * span
        cues.append(CaptionCue(text, cursor, cursor + share))
        cursor += share
    return cues


def _build_scenes(beats: list[ScriptBeat], captions_by_beat: list[list[CaptionCue]]):
    scenes: list[SceneDirective] = []
    chapters: list[ChapterMarker] = []
    for beat, captions in zip(beats, captions_by_beat):
        start = captions[0].start_seconds if captions else 0.0
        end = captions[-1].end_seconds if captions else start
        kind, year, raw = _primary_scene_kind(beat)
        scenes.append(SceneDirective(beat.index, kind, raw, year, start, end, captions))
        if kind == "chapter-card":
            chapters.append(ChapterMarker(start, _chapter_title_from_visual(raw or "", beat.narration_text)))
    return scenes, chapters


def _concat_wavs(wav_paths: list[Path], gap: float, out_path: Path) -> None:
    pads = "".join(
        f"[{i}:a]apad=pad_dur={num(gap)}[a{i}];" if i < len(wav_paths) - 1 else f"[{i}:a]anull[a{i}];"
        for i in range(len(wav_paths))
    )
    concat_inputs = "".join(f"[a{i}]" for i in range(len(wav_paths)))
    graph = f"{pads}{concat_inputs}concat=n={len(wav_paths)}:v=0:a=1[out]"
    args: list[str] = ["-y"]
    for p in wav_paths:
        args += ["-i", str(p)]
    args += ["-filter_complex", graph, "-map", "[out]", str(out_path)]
    run_ffmpeg(args)


def build_with_ai_voice(parsed: ParsedScript, voice: str, work_dir: Path) -> ScenePlan:
    """TTS per beat (so each beat's duration is exact), then concatenated.
    Caption timing inside a beat is proportional to phrase length — we know
    the exact text and duration, so whisper isn't needed here."""
    work_dir.mkdir(parents=True, exist_ok=True)
    prefetch_segments([b.narration_text for b in parsed.beats])

    beat_wavs: list[Path] = []
    captions_by_beat: list[list[CaptionCue]] = []
    cursor = 0.0
    used_fallback = False

    for beat in parsed.beats:
        tts = synthesize_voice(beat.narration_text, voice, work_dir / f"beat-{beat.index}")
        used_fallback = used_fallback or tts.used_fallback
        beat_wavs.append(tts.wav_path)
        start, end = cursor, cursor + tts.duration_seconds
        cursor = end + BEAT_GAP_SECONDS
        phrases = [p.text for p in split_caption_phrases(beat.narration_text)]
        captions_by_beat.append(_evenly_timed_captions(phrases, start, end))

    voice_wav = work_dir / "voice.wav"
    if len(beat_wavs) == 1:
        shutil.copyfile(beat_wavs[0], voice_wav)
    else:
        _concat_wavs(beat_wavs, BEAT_GAP_SECONDS, voice_wav)

    scenes, chapters = _build_scenes(parsed.beats, captions_by_beat)
    return ScenePlan(scenes, chapters, voice_wav, cursor - BEAT_GAP_SECONDS, used_fallback)


def build_from_estimate(parsed: ParsedScript, work_dir: Path) -> ScenePlan:
    """Timing *preview* with no voice: each beat's length is estimated from
    its word count, over a silent track, so a creator can see the pacing
    before recording their own voice to match it."""
    work_dir.mkdir(parents=True, exist_ok=True)
    prefetch_segments([b.narration_text for b in parsed.beats])

    captions_by_beat: list[list[CaptionCue]] = []
    cursor = 0.0
    for beat in parsed.beats:
        phrases = split_caption_phrases(beat.narration_text)
        word_count = sum(p.word_count for p in phrases) or 1
        duration = max(MIN_BEAT_SECONDS, word_count / ESTIMATED_WORDS_PER_SECOND)
        start, end = cursor, cursor + duration
        cursor = end + BEAT_GAP_SECONDS
        captions_by_beat.append(_evenly_timed_captions([p.text for p in phrases], start, end))

    total = max(0.5, cursor - BEAT_GAP_SECONDS)
    voice_wav = work_dir / "voice.wav"
    run_ffmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=channel_layout=mono:sample_rate=16000", "-t", f"{total:.3f}", str(voice_wav)])

    scenes, chapters = _build_scenes(parsed.beats, captions_by_beat)
    return ScenePlan(scenes, chapters, voice_wav, total, False)


def build_from_provided_audio(
    parsed: ParsedScript, cleaned_wav: Path, work_dir: Path
) -> tuple[ScenePlan, dict[str, Any] | None]:
    """Times one continuous user recording against the script: whisper runs
    over the whole file and its segments are matched *in order* to the
    script's caption phrases (whisper's timing, never its text)."""
    work_dir.mkdir(parents=True, exist_ok=True)
    total = duration_seconds(cleaned_wav)

    prefetch_segments([b.narration_text for b in parsed.beats])
    phrases_per_beat = [[p.text for p in split_caption_phrases(b.narration_text)] for b in parsed.beats]
    flat_phrases = [p for phrases in phrases_per_beat for p in phrases]

    segments: list[WhisperSegment] = []
    try:
        segments = transcribe_timestamps(cleaned_wav, work_dir)
    except Exception as err:  # noqa: BLE001
        log.error("whisper timing failed for provided audio, using even timing: %s", err)

    if segments and len(segments) == len(flat_phrases):
        flat = [CaptionCue(t, s.start_seconds, s.end_seconds) for t, s in zip(flat_phrases, segments)]
    else:
        flat = _evenly_timed_captions(flat_phrases, 0, total)

    captions_by_beat: list[list[CaptionCue]] = []
    cursor = 0
    for phrases in phrases_per_beat:
        captions_by_beat.append(flat[cursor : cursor + len(phrases)])
        cursor += len(phrases)

    scenes, chapters = _build_scenes(parsed.beats, captions_by_beat)

    warning: dict[str, Any] | None = None
    beat_count, seg_count = len(parsed.beats), len(segments)
    if seg_count and seg_count != beat_count:
        if seg_count > beat_count:
            message = (
                f"Your recording seems to have more spoken lines ({seg_count}) than the script ({beat_count}). "
                "You may have added a sentence or repeated a take."
            )
        else:
            message = (
                f"Your recording seems to have fewer spoken lines ({seg_count}) than the script ({beat_count}). "
                "You may have skipped a sentence."
            )
        warning = {"scriptBeatCount": beat_count, "detectedSegmentCount": seg_count, "message": message}

    return ScenePlan(scenes, chapters, cleaned_wav, total, False), warning
