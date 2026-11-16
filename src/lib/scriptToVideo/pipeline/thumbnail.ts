import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";

const execFileAsync = promisify(execFile);

/** Grabs a frame ~20% into the video (but never later than 3s in) as the thumbnail. */
export async function extractThumbnail(
  videoPath: string,
  outPath: string,
  durationSeconds: number
): Promise<void> {
  const atSeconds = Math.min(durationSeconds * 0.2, 3);
  await execFileAsync(ffmpegPath as string, [
    "-y",
    "-ss",
    atSeconds.toFixed(2),
    "-i",
    videoPath,
    "-frames:v",
    "1",
    outPath,
  ]);
}
