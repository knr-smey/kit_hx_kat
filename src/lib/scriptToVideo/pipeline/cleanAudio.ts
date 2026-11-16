import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import type { VideoFormat } from "../types";

const execFileAsync = promisify(execFile);

const SILENCE_NOISE_DB = -35;
/** How much of a trimmed-down pause to leave, so cuts don't feel abrupt. */
const BREATH_SECONDS = 0.08;

export interface CleanAudioResult {
  cleanedWavPath: string;
  durationSeconds: number;
  pausesCut: number;
}

function silenceCutThresholdSeconds(format: VideoFormat): number {
  return format === "long-16-9" ? 0.5 : 0.3;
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

interface SilenceInterval {
  start: number;
  end: number;
}

async function detectSilences(filePath: string, minDurationSeconds: number): Promise<SilenceInterval[]> {
  const { stderr } = await execFileAsync(
    ffmpegPath as string,
    [
      "-i",
      filePath,
      "-af",
      `silencedetect=noise=${SILENCE_NOISE_DB}dB:d=${minDurationSeconds}`,
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 1024 * 1024 * 16 }
  ).catch((err) => ({ stderr: err.stderr as string, stdout: "" }));

  const intervals: SilenceInterval[] = [];
  let pendingStart: number | null = null;
  for (const line of stderr.split("\n")) {
    const startMatch = line.match(/silence_start:\s*([\d.]+)/);
    const endMatch = line.match(/silence_end:\s*([\d.]+)/);
    if (startMatch) pendingStart = parseFloat(startMatch[1]);
    if (endMatch && pendingStart !== null) {
      intervals.push({ start: pendingStart, end: parseFloat(endMatch[1]) });
      pendingStart = null;
    }
  }
  return intervals;
}

function buildKeepSegments(
  durationSeconds: number,
  silences: SilenceInterval[]
): { start: number; end: number }[] {
  const segments: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const silence of silences) {
    if (silence.start > cursor) {
      segments.push({ start: cursor, end: silence.start });
    }
    const breathEnd = Math.min(silence.start + BREATH_SECONDS, silence.end);
    segments.push({ start: silence.start, end: breathEnd });
    cursor = silence.end;
  }
  if (cursor < durationSeconds) {
    segments.push({ start: cursor, end: durationSeconds });
  }
  return segments.filter((seg) => seg.end > seg.start);
}

async function cutSilences(
  inputPath: string,
  silences: SilenceInterval[],
  durationSeconds: number,
  outPath: string
): Promise<void> {
  if (silences.length === 0) {
    await execFileAsync(ffmpegPath as string, ["-y", "-i", inputPath, outPath]);
    return;
  }

  const segments = buildKeepSegments(durationSeconds, silences);
  const trims = segments
    .map((seg, i) => `[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[a${i}]`)
    .join(";");
  const concatInputs = segments.map((_, i) => `[a${i}]`).join("");
  const filter = `${trims};${concatInputs}concat=n=${segments.length}:v=0:a=1[out]`;

  await execFileAsync(ffmpegPath as string, [
    "-y",
    "-i",
    inputPath,
    "-filter_complex",
    filter,
    "-map",
    "[out]",
    outPath,
  ]);
}

/**
 * Cleans an uploaded or recorded voice track: denoise (afftdn), normalize to
 * -14 LUFS (loudnorm), then cut pauses longer than the format's threshold
 * down to a short breath, same as the manual RAKSMXY edit workflow.
 */
export async function cleanVoiceAudio(
  inputPath: string,
  workDir: string,
  format: VideoFormat,
  options: { skipCleanup?: boolean } = {}
): Promise<CleanAudioResult> {
  await mkdir(workDir, { recursive: true });

  if (options.skipCleanup) {
    const passthroughPath = path.join(workDir, "voice-cleaned.wav");
    await execFileAsync(ffmpegPath as string, [
      "-y",
      "-i",
      inputPath,
      "-ar",
      "16000",
      "-ac",
      "1",
      passthroughPath,
    ]);
    return {
      cleanedWavPath: passthroughPath,
      durationSeconds: await probeDurationSeconds(passthroughPath),
      pausesCut: 0,
    };
  }

  const denoisedPath = path.join(workDir, "voice-denoised.wav");
  await execFileAsync(ffmpegPath as string, [
    "-y",
    "-i",
    inputPath,
    "-af",
    "afftdn,loudnorm=I=-14:TP=-1.5:LRA=11",
    "-ar",
    "16000",
    "-ac",
    "1",
    denoisedPath,
  ]);

  const cleanedWavPath = path.join(workDir, "voice-cleaned.wav");
  const minSilence = silenceCutThresholdSeconds(format);
  const durationSeconds = await probeDurationSeconds(denoisedPath);
  const silences = await detectSilences(denoisedPath, minSilence);
  await cutSilences(denoisedPath, silences, durationSeconds, cleanedWavPath);

  const finalDurationSeconds = await probeDurationSeconds(cleanedWavPath);

  return {
    cleanedWavPath,
    durationSeconds: finalDurationSeconds,
    pausesCut: silences.length,
  };
}
