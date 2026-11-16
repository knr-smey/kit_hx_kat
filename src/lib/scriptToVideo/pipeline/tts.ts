import { mkdir } from "node:fs/promises";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { VoiceId } from "../types";

const execFileAsync = promisify(execFile);

export interface TtsResult {
  /** 16kHz mono WAV, ready for whisper.cpp and for muxing into the render. */
  wavPath: string;
  durationSeconds: number;
  usedFallback: boolean;
}

function hasAzureCredentials(): boolean {
  return Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
}

async function synthesizeWithAzure(text: string, voice: VoiceId, outFile: string): Promise<void> {
  const sdk = await import("microsoft-cognitiveservices-speech-sdk");
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    process.env.AZURE_SPEECH_KEY!,
    process.env.AZURE_SPEECH_REGION!
  );
  speechConfig.speechSynthesisVoiceName = voice;
  speechConfig.speechSynthesisOutputFormat =
    sdk.SpeechSynthesisOutputFormat.Riff24Khz16BitMonoPcm;

  const audioConfig = sdk.AudioConfig.fromAudioFileOutput(outFile);
  const synthesizer = new sdk.SpeechSynthesizer(speechConfig, audioConfig);

  await new Promise<void>((resolve, reject) => {
    synthesizer.speakTextAsync(
      text,
      (result) => {
        synthesizer.close();
        if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          resolve();
        } else {
          reject(new Error(`Azure speech synthesis failed: ${result.errorDetails ?? result.reason}`));
        }
      },
      (err) => {
        synthesizer.close();
        reject(new Error(String(err)));
      }
    );
  });
}

async function synthesizeWithEdgeFallbackOnce(
  text: string,
  voice: VoiceId,
  outFile: string
): Promise<void> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const outDir = path.dirname(outFile);
  const { audioFilePath } = await tts.toFile(outDir, text);
  // msedge-tts always writes "audio.<ext>" inside outDir; move it into place
  // by re-encoding to our target wav path in the caller's normalize step.
  await execFileAsync(ffmpegPath as string, ["-y", "-i", audioFilePath, outFile]);
}

/**
 * The Edge Read Aloud websocket occasionally closes early under rapid
 * successive calls (one per beat); retry a couple of times before giving up.
 */
async function synthesizeWithEdgeFallback(
  text: string,
  voice: VoiceId,
  outFile: string,
  attempts = 3
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await synthesizeWithEdgeFallbackOnce(text, voice, outFile);
      return;
    } catch (err) {
      lastError = err;
      console.error(`Edge Read Aloud attempt ${attempt}/${attempts} failed:`, err);
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }
  throw lastError;
}

async function probeDurationSeconds(wavPath: string): Promise<number> {
  const ffprobe = ffprobeStatic.path;
  const { stdout } = await execFileAsync(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    wavPath,
  ]);
  return parseFloat(stdout.trim());
}

/**
 * Synthesizes narration for the given Khmer text and voice, normalizing the
 * result to a 16kHz mono WAV (what whisper.cpp expects and what we mux into
 * the final render). Tries Azure Speech first; falls back to the Edge Read
 * Aloud API (same neural voice catalog) when no Azure key is configured or
 * Azure fails, for local development.
 */
export async function synthesizeVoice(
  text: string,
  voice: VoiceId,
  workDir: string
): Promise<TtsResult> {
  await mkdir(workDir, { recursive: true });
  const rawPath = path.join(workDir, "voice-raw");
  const wavPath = path.join(workDir, "voice.wav");

  let usedFallback = false;

  if (hasAzureCredentials()) {
    try {
      const rawWav = `${rawPath}.wav`;
      await synthesizeWithAzure(text, voice, rawWav);
      await execFileAsync(ffmpegPath as string, [
        "-y",
        "-i",
        rawWav,
        "-ar",
        "16000",
        "-ac",
        "1",
        wavPath,
      ]);
    } catch (err) {
      console.error("Azure TTS failed, falling back to Edge Read Aloud:", err);
      usedFallback = true;
    }
  } else {
    usedFallback = true;
  }

  if (usedFallback) {
    const rawOut = `${rawPath}.wav`;
    await synthesizeWithEdgeFallback(text, voice, rawOut);
    await execFileAsync(ffmpegPath as string, [
      "-y",
      "-i",
      rawOut,
      "-ar",
      "16000",
      "-ac",
      "1",
      wavPath,
    ]);
  }

  const durationSeconds = await probeDurationSeconds(wavPath);
  return { wavPath, durationSeconds, usedFallback };
}
