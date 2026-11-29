/**
 * Renders the ScriptToVideo composition to an MP4.
 *
 * Usage: node render.mjs <request.json>
 *   request.json = { "inputProps": {...}, "publicDir": "/abs/dir", "outPath": "/abs/video.mp4" }
 *
 * publicDir is the per-render staging folder (fonts, images, mixed.wav) that
 * staticFile() resolves against. Progress is written to stdout as
 * "PROGRESS <0-100>" lines for the Python backend to parse.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

const here = path.dirname(fileURLToPath(import.meta.url));
const ENTRY_POINT = path.join(here, "src", "index.ts");
const COMPOSITION_ID = "ScriptToVideo";

async function main() {
  const requestPath = process.argv[2];
  if (!requestPath) throw new Error("Usage: node render.mjs <request.json>");
  const { inputProps, publicDir, outPath } = JSON.parse(await readFile(requestPath, "utf8"));

  const serveUrl = await bundle({ entryPoint: ENTRY_POINT, publicDir });
  const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || null;
  const concurrency = process.env.REMOTION_CONCURRENCY ? Number(process.env.REMOTION_CONCURRENCY) : null;

  const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps, browserExecutable });

  let lastPercent = -1;
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    outputLocation: outPath,
    inputProps,
    browserExecutable,
    concurrency,
    onProgress: ({ progress }) => {
      const percent = Math.round(progress * 100);
      if (percent !== lastPercent) {
        lastPercent = percent;
        process.stdout.write(`PROGRESS ${percent}\n`);
      }
    },
  });
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
