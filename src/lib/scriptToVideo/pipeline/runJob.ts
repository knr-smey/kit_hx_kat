import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseScript } from "../parseScript";
import { PUBLIC_DIR, RENDERS_DIR, getJob, setJobError, setJobProgress, updateJob } from "../jobStore";
import type { Job, JobResult } from "../types";
import {
  buildScenePlanWithAiVoice,
  buildScenePlanFromProvidedAudio,
  buildScenePlanFromEstimate,
  type ScenePlan,
} from "./buildScenePlan";
import { cleanVoiceAudio } from "./cleanAudio";
import { mixAudio } from "./mixAudio";
import { renderVideo } from "./render";
import { extractThumbnail } from "./thumbnail";
import { generateTitleIdeas } from "./titleIdeas";

async function buildScenePlanForJob(
  job: Job,
  workDir: string
): Promise<ScenePlan> {
  const parsed = parseScript(job.input.script);
  const { voiceSource } = job.input;

  if (voiceSource.mode === "ai") {
    await setJobProgress(job.id, { stage: "voice", percent: 10, message: "Generating the voiceover…" });
    return buildScenePlanWithAiVoice(parsed, voiceSource.voice!, workDir);
  }

  if (voiceSource.mode === "estimate") {
    await setJobProgress(job.id, {
      stage: "voice",
      percent: 10,
      message: "Timing a preview from your script (no voice yet)…",
    });
    return buildScenePlanFromEstimate(parsed, workDir);
  }

  if (!voiceSource.uploadedVoice) {
    throw new Error("No voice file was provided for upload/record mode.");
  }

  await setJobProgress(job.id, { stage: "clean", percent: 10, message: "Cleaning up your voice recording…" });
  const rawPath = path.join(PUBLIC_DIR, voiceSource.uploadedVoice.publicPath);
  const cleaned = await cleanVoiceAudio(rawPath, path.join(workDir, "clean"), job.input.format, {
    skipCleanup: voiceSource.useOriginalAudio,
  });

  await setJobProgress(job.id, { stage: "timing", percent: 40, message: "Timing captions to your voice…" });
  const { scenePlan, mismatchWarning } = await buildScenePlanFromProvidedAudio(
    parsed,
    cleaned.cleanedWavPath,
    path.join(workDir, "timing")
  );
  if (mismatchWarning) {
    await updateJob(job.id, { mismatchWarning });
  }
  return scenePlan;
}

/**
 * Runs the full queued → voice/clean → timing → scenes → mix → render
 * pipeline for one job, writing progress to the job store at each stage so
 * the UI can poll it and survive a page refresh.
 */
export async function runScriptToVideoJob(job: Job): Promise<void> {
  const workDir = path.join(RENDERS_DIR, job.id, "work");
  const publicOutDir = path.join(PUBLIC_DIR, "renders", job.id);
  await mkdir(workDir, { recursive: true });
  await mkdir(publicOutDir, { recursive: true });

  try {
    const scenePlan = await buildScenePlanForJob(job, workDir);

    await setJobProgress(job.id, { stage: "scenes", percent: 70, message: "Building the video scenes…" });
    // Scene plan already built above; this stage exists mainly so the UI
    // shows a distinct step between timing and mixing/rendering.

    await setJobProgress(job.id, { stage: "mix", percent: 75, message: "Mixing in sound effects and music…" });
    const mix = await mixAudio({
      voiceWavPath: scenePlan.voiceWavPath,
      scenes: scenePlan.scenes,
      totalDurationSeconds: scenePlan.totalDurationSeconds,
      sfxEnabled: job.input.sfxEnabled,
      music: job.input.music,
      publicDir: PUBLIC_DIR,
      workDir: path.join(workDir, "mix"),
    });

    await setJobProgress(job.id, { stage: "render", percent: 80, message: "Rendering the final video…" });
    const outPath = path.join(publicOutDir, "video.mp4");
    await renderVideo({
      scenePlan,
      mixedAudioWavPath: mix.mixedWavPath,
      images: job.input.images,
      format: job.input.format,
      publicRoot: PUBLIC_DIR,
      workDir: path.join(workDir, "render"),
      outPath,
      onProgress: (percent) => {
        void setJobProgress(job.id, {
          stage: "render",
          percent: 80 + Math.round(percent * 0.15),
          message: "Rendering the final video…",
        });
      },
    });

    const thumbPath = path.join(publicOutDir, "thumbnail.jpg");
    await extractThumbnail(outPath, thumbPath, scenePlan.totalDurationSeconds);

    const parsed = parseScript(job.input.script);
    const titles = await generateTitleIdeas(parsed.narrationOnlyText);

    const result: JobResult = {
      videoPublicPath: `renders/${job.id}/video.mp4`,
      thumbnailPublicPath: `renders/${job.id}/thumbnail.jpg`,
      titles,
      chapters: scenePlan.chapters.map((c) => ({ timecodeSeconds: c.timecodeSeconds, title: c.title })),
      durationSeconds: scenePlan.totalDurationSeconds,
    };

    await updateJob(job.id, {
      result,
      progress: { stage: "done", percent: 100, message: "Your video is ready." },
    });
  } catch (err) {
    console.error(`Script-to-Video job ${job.id} failed:`, err);
    // Re-read from the store: `job.progress.stage` is a snapshot from when
    // this function was called (always "queued"), not live — setJobProgress
    // writes to disk, it never mutates this in-memory object.
    const latest = await getJob(job.id);
    const stage = latest?.progress.stage ?? job.progress.stage;
    const { STAGE_ERROR_MESSAGES } = await import("../types");
    const message =
      stage in STAGE_ERROR_MESSAGES
        ? STAGE_ERROR_MESSAGES[stage as keyof typeof STAGE_ERROR_MESSAGES]
        : "Something went wrong while making your video. Please try again.";
    await setJobError(job.id, message);
  }
}
