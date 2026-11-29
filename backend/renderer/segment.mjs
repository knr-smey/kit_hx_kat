/**
 * Khmer word segmentation fallback for the Python backend when PyICU isn't
 * installed (e.g. local macOS dev). Uses the same ICU word-break rules via
 * Intl.Segmenter.
 *
 * stdin:  JSON array of strings
 * stdout: JSON array of arrays of { segment, isWordLike }
 */
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  const texts = JSON.parse(input);
  const segmenter = new Intl.Segmenter("km", { granularity: "word" });
  const out = texts.map((text) =>
    Array.from(segmenter.segment(text), ({ segment, isWordLike }) => ({ segment, isWordLike: Boolean(isWordLike) }))
  );
  process.stdout.write(JSON.stringify(out));
});
