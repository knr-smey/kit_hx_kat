export interface CaptionChunk {
  text: string;
  wordCount: number;
}

const STRONG_BREAK_RE = /[។៕!?]/;
const SOFT_BREAK_RE = /[៖,،]/;

/**
 * Splits Khmer narration text into 2-4 word caption phrases.
 *
 * Uses `Intl.Segmenter('km', { granularity: 'word' })` so a break only ever
 * falls on a real word/phrase boundary — never inside a word or between a
 * consonant and its subscript/vowel, per the Khmer caption rule.
 */
export function splitCaptionPhrases(
  text: string,
  options: { minWords?: number; maxWords?: number } = {}
): CaptionChunk[] {
  const minWords = options.minWords ?? 2;
  const maxWords = options.maxWords ?? 4;

  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) {
    // Extremely defensive fallback; Node 20+/modern browsers always have Segmenter.
    return [{ text: text.trim(), wordCount: text.trim().split(/\s+/).length }];
  }

  const segmenter = new Intl.Segmenter("km", { granularity: "word" });
  const words: string[] = [];
  let trailingPunctForLastWord: string[] = [];

  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike) {
      words.push(segment);
      trailingPunctForLastWord.push("");
    } else if (words.length > 0) {
      // Attach punctuation/whitespace to the previous word so it influences
      // break decisions and isn't lost from the caption text.
      trailingPunctForLastWord[trailingPunctForLastWord.length - 1] += segment;
    }
  }

  const chunks: CaptionChunk[] = [];
  let current: string[] = [];

  const flush = () => {
    if (current.length === 0) return;
    chunks.push({
      text: current.join("").trim(),
      wordCount: current.filter((w) => w.trim().length > 0).length,
    });
    current = [];
  };

  for (let i = 0; i < words.length; i++) {
    current.push(words[i] + trailingPunctForLastWord[i]);
    const wordsInCurrent = current.length;
    const hasStrongBreak = STRONG_BREAK_RE.test(trailingPunctForLastWord[i]);
    const hasSoftBreak = SOFT_BREAK_RE.test(trailingPunctForLastWord[i]);

    const atMax = wordsInCurrent >= maxWords;
    const readyOnSoftBreak = hasSoftBreak && wordsInCurrent >= minWords;

    if (hasStrongBreak || atMax || readyOnSoftBreak) {
      flush();
    }
  }
  flush();

  return chunks.filter((c) => c.text.length > 0);
}
