import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import type { SceneDirective } from "./buildScenePlan";
import { DEFAULT_MUSIC_TRACK, MIN_SFX_GAP_SECONDS, SFX_FILES, sfxForSceneKind } from "../sfxCatalog";
import type { MusicConfig } from "../types";

const execFileAsync = promisify(execFile);

const dbToLinear = (db: number) => Math.pow(10, db / 20);
const SFX_VOLUME = dbToLinear(-6);
const MUSIC_VOLUME = dbToLinear(-27);
const MUSIC_FADE_SECONDS = 2;

export interface MixAudioOptions {
  voiceWavPath: string;
  scenes: SceneDirective[];
  totalDurationSeconds: number;
  sfxEnabled: boolean;
  music: MusicConfig;
  publicDir: string;
  workDir: string;
}

export interface MixAudioResult {
  mixedWavPath: string;
  sfxCuesPlaced: number;
}

function resolveMusicFilePath(music: MusicConfig, publicDir: string): string | null {
  if (music.mode === "choose") {
    return path.join(publicDir, DEFAULT_MUSIC_TRACK.publicPath);
  }
  if (music.mode === "upload" && music.uploadedMusic) {
    return path.join(publicDir, music.uploadedMusic.publicPath);
  }
  return null;
}

function pickSfxCues(scenes: SceneDirective[]): { sfxId: keyof typeof SFX_FILES; atSeconds: number }[] {
  const cues: { sfxId: keyof typeof SFX_FILES; atSeconds: number }[] = [];
  let lastCueSeconds = -Infinity;

  scenes.forEach((scene, i) => {
    const sfxId = sfxForSceneKind(scene.kind, i === 0);
    if (!sfxId) return;
    if (scene.startSeconds - lastCueSeconds < MIN_SFX_GAP_SECONDS) return;
    cues.push({ sfxId, atSeconds: scene.startSeconds });
    lastCueSeconds = scene.startSeconds;
  });

  return cues;
}

/**
 * Mixes the voice track with auto-placed SFX cues and optional background
 * music. Voice stays at its own normalized loudness (-14 LUFS from TTS or
 * cleanAudio.ts); SFX and music are added at fixed lower absolute levels
 * rather than true sidechain ducking, which is a reasonable approximation
 * for a v1 mix.
 */
export async function mixAudio(options: MixAudioOptions): Promise<MixAudioResult> {
  await mkdir(options.workDir, { recursive: true });
  const outPath = path.join(options.workDir, "mixed.wav");

  const sfxCues = options.sfxEnabled ? pickSfxCues(options.scenes) : [];
  const musicPath = resolveMusicFilePath(options.music, options.publicDir);

  if (sfxCues.length === 0 && !musicPath) {
    await execFileAsync(ffmpegPath as string, ["-y", "-i", options.voiceWavPath, outPath]);
    return { mixedWavPath: outPath, sfxCuesPlaced: 0 };
  }

  const inputs: string[] = ["-i", options.voiceWavPath];
  const filterParts: string[] = ["[0:a]anull[voice]"];
  const mixLabels: string[] = ["[voice]"];
  let inputIndex = 1;

  for (const cue of sfxCues) {
    inputs.push("-i", path.join(options.publicDir, SFX_FILES[cue.sfxId]));
    const delayMs = Math.round(cue.atSeconds * 1000);
    const label = `sfx${inputIndex}`;
    filterParts.push(`[${inputIndex}:a]adelay=${delayMs}|${delayMs},volume=${SFX_VOLUME}[${label}]`);
    mixLabels.push(`[${label}]`);
    inputIndex++;
  }

  if (musicPath) {
    inputs.push("-stream_loop", "-1", "-i", musicPath);
    const fadeOutStart = Math.max(0, options.totalDurationSeconds - MUSIC_FADE_SECONDS);
    filterParts.push(
      `[${inputIndex}:a]atrim=0:${options.totalDurationSeconds},afade=t=in:d=${MUSIC_FADE_SECONDS},afade=t=out:st=${fadeOutStart}:d=${MUSIC_FADE_SECONDS},volume=${MUSIC_VOLUME}[music]`
    );
    mixLabels.push("[music]");
    inputIndex++;
  }

  const filter = `${filterParts.join(";")};${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[out]`;

  await execFileAsync(ffmpegPath as string, [
    "-y",
    ...inputs,
    "-filter_complex",
    filter,
    "-map",
    "[out]",
    outPath,
  ]);

  return { mixedWavPath: outPath, sfxCuesPlaced: sfxCues.length };
}
