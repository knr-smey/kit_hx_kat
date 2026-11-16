import { execFile } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";

const execFileAsync = promisify(execFile);

export interface WhisperSegment {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

function defaultWhisperCliPath(): string {
  return path.join(os.homedir(), ".local", "bin", "whisper-cli");
}

function defaultWhisperModelPath(): string {
  return path.join(os.homedir(), ".local", "share", "whisper-models", "ggml-large-v3.bin");
}

interface WhisperJsonTranscriptionEntry {
  offsets: { from: number; to: number };
  text: string;
}

interface WhisperJsonOutput {
  transcription: WhisperJsonTranscriptionEntry[];
}

async function runWhisperCliOnce(wavPath: string, outPrefix: string): Promise<WhisperSegment[]> {
  const whisperCliPath = process.env.WHISPER_CLI_PATH || defaultWhisperCliPath();
  const modelPath = process.env.WHISPER_MODEL_PATH || defaultWhisperModelPath();

  await execFileAsync(whisperCliPath, [
    "-m",
    modelPath,
    "-f",
    wavPath,
    "-l",
    "km",
    "-oj",
    "-of",
    outPrefix,
    "-np",
    "-nt",
  ]);

  const raw = await readFile(`${outPrefix}.json`, "utf8");
  const parsed = JSON.parse(raw) as WhisperJsonOutput;

  return parsed.transcription
    .map((entry) => ({
      startSeconds: entry.offsets.from / 1000,
      endSeconds: entry.offsets.to / 1000,
      text: entry.text.trim(),
    }))
    .filter((segment) => segment.text.length > 0);
}

/**
 * Runs whisper.cpp on a 16kHz mono WAV file and returns segment-level
 * timestamps. We use whisper only for *timing* — the caption text always
 * comes from the original script, never from whisper's own transcription.
 *
 * whisper-cli's miniaudio decoder intermittently fails on a valid WAV
 * (observed: the exact same file failed, then succeeded, with no change),
 * so a transient failure gets one retry before the caller falls back to
 * even timing.
 */
export async function transcribeTimestamps(
  wavPath: string,
  workDir: string,
  attempts = 2
): Promise<WhisperSegment[]> {
  const outPrefix = path.join(workDir, "timing");
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await runWhisperCliOnce(wavPath, outPrefix);
    } catch (err) {
      lastError = err;
      console.error(`whisper-cli attempt ${attempt}/${attempts} failed:`, err);
    }
  }
  throw lastError;
}

/**
 * Transcribes an uploaded/recorded voice file's *actual words*, for the
 * "Transcribe for me" flow when the user didn't provide a script. This is
 * the only place whisper's transcribed text (rather than just its timing) is
 * ever used — the result is a draft the user reviews and corrects, never
 * fed directly into captions or rendering.
 */
export async function transcribeFullText(inputAudioPath: string, workDir: string): Promise<string> {
  await mkdir(workDir, { recursive: true });
  const wavPath = path.join(workDir, "transcribe-input.wav");
  await execFileAsync(ffmpegPath as string, ["-y", "-i", inputAudioPath, "-ar", "16000", "-ac", "1", wavPath]);

  const segments = await transcribeTimestamps(wavPath, workDir);
  return segments.map((s) => s.text).join(" ").replace(/\s{2,}/g, " ").trim();
}
