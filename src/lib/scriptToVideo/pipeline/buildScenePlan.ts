import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { stripVisualLabel, type ParsedScript, type ScriptBeat, type VisualKind } from "../parseScript";
import { splitCaptionPhrases } from "../captions";
import type { ScriptAudioMismatchWarning, VoiceId } from "../types";
import { synthesizeVoice } from "./tts";
import { transcribeTimestamps, type WhisperSegment } from "./timing";

const execFileAsync = promisify(execFile);

export interface CaptionCue {
  text: string;
  startSeconds: number;
  endSeconds: number;
}

export interface SceneDirective {
  beatIndex: number;
  kind: VisualKind;
  visualRaw: string | undefined;
  year?: number;
  startSeconds: number;
  endSeconds: number;
  captions: CaptionCue[];
}

export interface ChapterMarker {
  timecodeSeconds: number;
  title: string;
}

export interface ScenePlan {
  scenes: SceneDirective[];
  chapters: ChapterMarker[];
  voiceWavPath: string;
  totalDurationSeconds: number;
  usedTtsFallback: boolean;
}

const BEAT_GAP_SECONDS = 0.3;

function chapterTitleFromVisual(raw: string, fallback: string): string {
  const match = raw.match(/chapter(?:\s*card)?\s*:?\s*(.+)/i);
  const title = match?.[1]?.trim();
  return title && title.length > 0 ? title : fallback.slice(0, 40);
}

function primarySceneKind(beat: ScriptBeat): { kind: VisualKind; year?: number; raw?: string } {
  if (beat.visualNotes.length === 0) {
    return { kind: "ken-burns-image" };
  }
  // End card and chapter card take priority over any other note on the beat.
  const endCard = beat.visualNotes.find((v) => v.kind === "end-card");
  if (endCard) {
    // The [Visual: CTA: ...] note is a production instruction, not viewer
    // copy — the actual Khmer CTA wording is the beat's own narration line.
    return { kind: "end-card", raw: beat.narrationText };
  }
  const chapter = beat.visualNotes.find((v) => v.kind === "chapter-card");
  if (chapter) {
    return { kind: "chapter-card", raw: chapterTitleFromVisual(chapter.raw, beat.narrationText), year: chapter.year };
  }
  const first = beat.visualNotes[0];
  return { kind: first.kind, year: first.year, raw: stripVisualLabel(first.raw) };
}

/** Distributes caption phrases evenly across a time span as a last resort. */
function evenlyTimedCaptions(phrasesText: string[], startSeconds: number, endSeconds: number): CaptionCue[] {
  const span = Math.max(0.01, endSeconds - startSeconds);
  const totalChars = phrasesText.reduce((sum, t) => sum + t.length, 0) || 1;
  let cursor = startSeconds;
  return phrasesText.map((text) => {
    const share = (text.length / totalChars) * span;
    const cue: CaptionCue = { text, startSeconds: cursor, endSeconds: cursor + share };
    cursor += share;
    return cue;
  });
}

function buildScenesFromBeatCaptions(
  beats: ScriptBeat[],
  captionsByBeat: CaptionCue[][]
): { scenes: SceneDirective[]; chapters: ChapterMarker[] } {
  const scenes: SceneDirective[] = [];
  const chapters: ChapterMarker[] = [];

  beats.forEach((beat, i) => {
    const captions = captionsByBeat[i];
    const startSeconds = captions[0]?.startSeconds ?? 0;
    const endSeconds = captions[captions.length - 1]?.endSeconds ?? startSeconds;
    const primary = primarySceneKind(beat);

    scenes.push({
      beatIndex: beat.index,
      kind: primary.kind,
      visualRaw: primary.raw,
      year: primary.year,
      startSeconds,
      endSeconds,
      captions,
    });

    if (primary.kind === "chapter-card") {
      chapters.push({
        timecodeSeconds: startSeconds,
        title: chapterTitleFromVisual(primary.raw ?? "", beat.narrationText),
      });
    }
  });

  return { scenes, chapters };
}

async function concatWavFiles(wavPaths: string[], gapSeconds: number, outPath: string): Promise<void> {
  const silenceFilters = wavPaths
    .map((_, i) => (i < wavPaths.length - 1 ? `[${i}:a]apad=pad_dur=${gapSeconds}[a${i}];` : `[${i}:a]anull[a${i}];`))
    .join("");
  const concatInputs = wavPaths.map((_, i) => `[a${i}]`).join("");
  const filter = `${silenceFilters}${concatInputs}concat=n=${wavPaths.length}:v=0:a=1[out]`;

  const args: string[] = ["-y"];
  for (const p of wavPaths) args.push("-i", p);
  args.push("-filter_complex", filter, "-map", "[out]", outPath);

  await execFileAsync(ffmpegPath as string, args);
}

async function probeDurationSeconds(filePath: string): Promise<number> {
  const ffprobe = ffprobeStatic.path;
  const { stdout } = await execFileAsync(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  return parseFloat(stdout.trim());
}

/**
 * Synthesizes narration per beat (so each beat's duration is exact, straight
 * from the TTS engine) and concatenates it into the final voice track.
 *
 * Caption phrase timing within each beat is distributed proportionally by
 * phrase length within that beat's known TTS duration — no whisper involved
 * at all. We already know the exact text and the exact duration here, so
 * running a transcription pass (whisper.cpp reloading and running its
 * multi-GB model, which can take tens of minutes on CPU-only hardware for a
 * long script) would buy very little timing precision for a lot of time.
 * whisper.cpp stays in use only for uploaded/recorded voice, where there's
 * no other way to know timing.
 */
export async function buildScenePlanWithAiVoice(
  parsed: ParsedScript,
  voice: VoiceId,
  workDir: string
): Promise<ScenePlan> {
  await mkdir(workDir, { recursive: true });

  const beatWavPaths: string[] = [];
  const captionsByBeat: CaptionCue[][] = [];
  let cursorSeconds = 0;
  let usedTtsFallback = false;

  for (const beat of parsed.beats) {
    const beatDir = path.join(workDir, `beat-${beat.index}`);
    const tts = await synthesizeVoice(beat.narrationText, voice, beatDir);
    usedTtsFallback = usedTtsFallback || tts.usedFallback;
    beatWavPaths.push(tts.wavPath);

    const startSeconds = cursorSeconds;
    const endSeconds = startSeconds + tts.durationSeconds;
    cursorSeconds = endSeconds + BEAT_GAP_SECONDS;

    const phrasesText = splitCaptionPhrases(beat.narrationText).map((p) => p.text);
    captionsByBeat.push(evenlyTimedCaptions(phrasesText, startSeconds, endSeconds));
  }

  const voiceWavPath = path.join(workDir, "voice.wav");
  if (beatWavPaths.length === 1) {
    await copyFile(beatWavPaths[0], voiceWavPath);
  } else {
    await concatWavFiles(beatWavPaths, BEAT_GAP_SECONDS, voiceWavPath);
  }

  const { scenes, chapters } = buildScenesFromBeatCaptions(parsed.beats, captionsByBeat);

  return {
    scenes,
    chapters,
    voiceWavPath,
    totalDurationSeconds: cursorSeconds - BEAT_GAP_SECONDS,
    usedTtsFallback,
  };
}

/** Roughly matches a calm Khmer storytelling pace (close to what the TTS
 * voices themselves produce at normal rate) — used only to build a timing
 * *preview* before any real voice exists. */
const ESTIMATED_WORDS_PER_SECOND = 2.5;
const MIN_BEAT_SECONDS = 1.2;

async function generateSilentWav(durationSeconds: number, outPath: string): Promise<void> {
  await execFileAsync(ffmpegPath as string, [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=channel_layout=mono:sample_rate=16000",
    "-t",
    durationSeconds.toFixed(3),
    outPath,
  ]);
}

/**
 * Builds a timing *preview* with no real voice at all — each beat's duration
 * is estimated from its word count at a calm storytelling pace, rather than
 * measured from TTS or a real recording. This lets a creator see (and hear
 * the SFX/music land on) the video's pacing before recording their own
 * voice to match it, instead of guessing blind. The follow-up "record to
 * match" step re-times everything to the real voice via
 * buildScenePlanFromProvidedAudio, same as any other uploaded/recorded take.
 */
export async function buildScenePlanFromEstimate(parsed: ParsedScript, workDir: string): Promise<ScenePlan> {
  await mkdir(workDir, { recursive: true });

  const captionsByBeat: CaptionCue[][] = [];
  let cursorSeconds = 0;

  for (const beat of parsed.beats) {
    const phrases = splitCaptionPhrases(beat.narrationText);
    const wordCount = phrases.reduce((sum, p) => sum + p.wordCount, 0) || 1;
    const durationSeconds = Math.max(MIN_BEAT_SECONDS, wordCount / ESTIMATED_WORDS_PER_SECOND);

    const startSeconds = cursorSeconds;
    const endSeconds = startSeconds + durationSeconds;
    cursorSeconds = endSeconds + BEAT_GAP_SECONDS;

    captionsByBeat.push(evenlyTimedCaptions(phrases.map((p) => p.text), startSeconds, endSeconds));
  }

  const totalDurationSeconds = Math.max(0.5, cursorSeconds - BEAT_GAP_SECONDS);
  const voiceWavPath = path.join(workDir, "voice.wav");
  await generateSilentWav(totalDurationSeconds, voiceWavPath);

  const { scenes, chapters } = buildScenesFromBeatCaptions(parsed.beats, captionsByBeat);

  return { scenes, chapters, voiceWavPath, totalDurationSeconds, usedTtsFallback: false };
}

/**
 * Times a single continuous user-provided recording (uploaded or recorded in
 * browser, already cleaned by cleanAudio.ts) against the script. There is no
 * per-beat audio here, so whisper.cpp runs once over the whole file and its
 * segments are matched *in order* to the script's flattened caption phrases
 * — whisper's timing, never its transcribed text. A beat's start/end is then
 * just the span of its own slice of aligned captions.
 */
export async function buildScenePlanFromProvidedAudio(
  parsed: ParsedScript,
  cleanedWavPath: string,
  workDir: string
): Promise<{ scenePlan: ScenePlan; mismatchWarning?: ScriptAudioMismatchWarning }> {
  await mkdir(workDir, { recursive: true });

  const totalDurationSeconds = await probeDurationSeconds(cleanedWavPath);

  const phrasesPerBeat = parsed.beats.map((beat) => splitCaptionPhrases(beat.narrationText).map((p) => p.text));
  const flatPhrases = phrasesPerBeat.flat();

  let segments: WhisperSegment[] = [];
  try {
    segments = await transcribeTimestamps(cleanedWavPath, workDir);
  } catch (err) {
    console.error("whisper timing failed for provided audio, using even timing:", err);
  }

  let flatCaptions: CaptionCue[];
  if (segments.length === flatPhrases.length && segments.length > 0) {
    flatCaptions = flatPhrases.map((text, i) => ({
      text,
      startSeconds: segments[i].startSeconds,
      endSeconds: segments[i].endSeconds,
    }));
  } else {
    flatCaptions = evenlyTimedCaptions(flatPhrases, 0, totalDurationSeconds);
  }

  const captionsByBeat: CaptionCue[][] = [];
  let cursor = 0;
  for (const phrases of phrasesPerBeat) {
    captionsByBeat.push(flatCaptions.slice(cursor, cursor + phrases.length));
    cursor += phrases.length;
  }

  const { scenes, chapters } = buildScenesFromBeatCaptions(parsed.beats, captionsByBeat);

  let mismatchWarning: ScriptAudioMismatchWarning | undefined;
  if (segments.length > 0 && segments.length !== parsed.beats.length) {
    mismatchWarning = {
      scriptBeatCount: parsed.beats.length,
      detectedSegmentCount: segments.length,
      message:
        segments.length > parsed.beats.length
          ? `Your recording seems to have more spoken lines (${segments.length}) than the script (${parsed.beats.length}). You may have added a sentence or repeated a take.`
          : `Your recording seems to have fewer spoken lines (${segments.length}) than the script (${parsed.beats.length}). You may have skipped a sentence.`,
    };
  }

  return {
    scenePlan: { scenes, chapters, voiceWavPath: cleanedWavPath, totalDurationSeconds, usedTtsFallback: false },
    mismatchWarning,
  };
}
