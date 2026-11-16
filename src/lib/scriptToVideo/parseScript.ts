export type VisualKind =
  | "map"
  | "timeline"
  | "ken-burns-image"
  | "chapter-card"
  | "end-card"
  | "generic";

export interface VisualNote {
  raw: string;
  kind: VisualKind;
  year?: number;
}

export interface ScriptBeat {
  index: number;
  /** Narration text for this beat, with no [Visual: ...] notes in it. */
  narrationText: string;
  visualNotes: VisualNote[];
}

export interface ParsedScript {
  beats: ScriptBeat[];
  /** Full narration with [Visual: ...] notes removed, one sentence per line, for TTS + captions. */
  narrationOnlyText: string;
}

const VISUAL_LINE_RE = /^\s*\[\s*visual\s*:(.*)\]\s*$/i;
const INLINE_VISUAL_RE = /\[\s*visual\s*:[^\]]*\]/gi;
const YEAR_RE = /\b(1[5-9]\d{2}|20\d{2})\b/;

function classifyVisual(text: string): { kind: VisualKind; year?: number } {
  const lower = text.toLowerCase();
  const yearMatch = text.match(YEAR_RE);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

  if (/cta|subscribe|follow|outro|end card|closing|ចូលរួម|តាមដាន/i.test(lower)) {
    return { kind: "end-card", year };
  }
  if (/chapter|section|part\s*\d|ជំពូក/i.test(lower)) {
    return { kind: "chapter-card", year };
  }
  if (/map|location|city|country|\bpin\b|ទីតាំង|ផែនទី/i.test(lower)) {
    return { kind: "map", year };
  }
  if (/timeline|era|decade|ឆ្នាំ/i.test(lower)) {
    return { kind: "timeline", year };
  }
  return { kind: "ken-burns-image", year };
}

function parseVisualLine(line: string): VisualNote | null {
  const match = line.match(VISUAL_LINE_RE);
  if (!match) return null;
  const raw = match[1].trim();
  const { kind, year } = classifyVisual(raw);
  return { raw, kind, year };
}

/**
 * Strips a leading authoring label ("map:", "chapter card:", "cta:", ...)
 * from a visual note, since that label is a production instruction for the
 * editor, never copy meant to be shown to a viewer.
 */
export function stripVisualLabel(raw: string): string {
  return raw.replace(/^\s*(map|location|timeline|chapter\s*card|chapter|cta|end\s*card)\s*:\s*/i, "").trim();
}

/** Strips any inline `[Visual: ...]` notes out of a line of narration text. */
function stripInlineVisuals(line: string): string {
  return line.replace(INLINE_VISUAL_RE, "").replace(/\s{2,}/g, " ").trim();
}

/**
 * Parses a raw Khmer script containing narration lines and `[Visual: ...]`
 * stage directions into beats. A beat is one contiguous chunk of narration
 * text, carrying every visual note that appears immediately before or after
 * it (so either authoring order — note-then-line or line-then-note — works).
 */
export function parseScript(rawScript: string): ParsedScript {
  const lines = rawScript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const beats: ScriptBeat[] = [];
  // Visual notes seen before the next narration line attach to it.
  let pendingVisualsBefore: VisualNote[] = [];
  // Once a beat exists, visual notes keep attaching to it (trailing notes)
  // until the next narration line starts a new beat.
  let lastBeat: ScriptBeat | null = null;

  for (const line of lines) {
    const visual = parseVisualLine(line);
    if (visual) {
      if (lastBeat) {
        lastBeat.visualNotes.push(visual);
      } else {
        pendingVisualsBefore.push(visual);
      }
      continue;
    }

    const narrationText = stripInlineVisuals(line);
    if (!narrationText) continue;

    const beat: ScriptBeat = {
      index: beats.length,
      narrationText,
      visualNotes: pendingVisualsBefore,
    };
    pendingVisualsBefore = [];
    beats.push(beat);
    lastBeat = beat;
  }

  const narrationOnlyText = beats.map((beat) => beat.narrationText).join("\n");

  return { beats, narrationOnlyText };
}
