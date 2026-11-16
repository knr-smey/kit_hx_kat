import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Job, JobProgress, JobResult, ScriptToVideoInput } from "./types";

const DATA_DIR = process.env.SCRIPT_TO_VIDEO_DATA_DIR
  ? path.resolve(process.env.SCRIPT_TO_VIDEO_DATA_DIR)
  : path.join(process.cwd(), "data");

export const JOBS_DIR = path.join(DATA_DIR, "jobs");
// Uploaded assets and final renders are served directly by Next.js, so they
// live under /public; DATA_DIR holds only job state and private scratch work.
export const PUBLIC_DIR = path.join(process.cwd(), "public");
export const UPLOADS_DIR = path.join(PUBLIC_DIR, "uploads");
export const RENDERS_DIR = path.join(DATA_DIR, "renders");

async function ensureDirs() {
  await mkdir(JOBS_DIR, { recursive: true });
  await mkdir(UPLOADS_DIR, { recursive: true });
  await mkdir(RENDERS_DIR, { recursive: true });
}

function jobPath(id: string): string {
  return path.join(JOBS_DIR, `${id}.json`);
}

async function writeJobFile(job: Job): Promise<void> {
  await ensureDirs();
  const file = jobPath(job.id);
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(job, null, 2), "utf8");
  await rename(tmp, file);
}

export async function createJob(userId: string, input: ScriptToVideoInput): Promise<Job> {
  const now = new Date().toISOString();
  const job: Job = {
    id: randomUUID(),
    userId,
    createdAt: now,
    updatedAt: now,
    input,
    progress: { stage: "queued", percent: 0, message: "Waiting to start…" },
  };
  await writeJobFile(job);
  return job;
}

export async function getJob(id: string): Promise<Job | null> {
  try {
    const raw = await readFile(jobPath(id), "utf8");
    return JSON.parse(raw) as Job;
  } catch {
    return null;
  }
}

/** Read-modify-write update, serialized per job by the caller (see queue.ts). */
export async function updateJob(
  id: string,
  updates: Partial<Pick<Job, "progress" | "result" | "error" | "mismatchWarning">>
): Promise<Job | null> {
  const job = await getJob(id);
  if (!job) return null;
  const updated: Job = {
    ...job,
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  await writeJobFile(updated);
  return updated;
}

export async function setJobProgress(id: string, progress: JobProgress): Promise<void> {
  await updateJob(id, { progress });
}

export async function setJobResult(id: string, result: JobResult): Promise<void> {
  await updateJob(id, {
    result,
    progress: { stage: "done", percent: 100, message: "Your video is ready." },
  });
}

export async function setJobError(id: string, message: string): Promise<void> {
  const job = await getJob(id);
  await updateJob(id, {
    error: message,
    progress: { stage: "error", percent: job?.progress.percent ?? 0, message },
  });
}

export async function listJobsForUser(userId: string): Promise<Job[]> {
  await ensureDirs();
  const files = await readdir(JOBS_DIR);
  const jobs: Job[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = await readFile(path.join(JOBS_DIR, file), "utf8");
      const job = JSON.parse(raw) as Job;
      if (job.userId === userId) jobs.push(job);
    } catch {
      // skip unreadable/corrupt job files
    }
  }
  return jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findActiveJobForUser(userId: string): Promise<Job | null> {
  const jobs = await listJobsForUser(userId);
  return jobs.find((j) => j.progress.stage !== "done" && j.progress.stage !== "error") ?? null;
}

/** Marks any job left mid-flight by a previous server process as interrupted. */
export async function recoverInterruptedJobs(): Promise<void> {
  await ensureDirs();
  const files = await readdir(JOBS_DIR);
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const id = file.replace(/\.json$/, "");
    const job = await getJob(id);
    if (!job) continue;
    const midFlight: JobProgress["stage"][] = ["voice", "clean", "timing", "scenes", "mix", "render"];
    if (midFlight.includes(job.progress.stage)) {
      await setJobError(
        id,
        "The server restarted while this video was rendering. Please try again."
      );
    }
  }
}

export async function deleteJobUploads(jobId: string): Promise<void> {
  await rm(path.join(UPLOADS_DIR, jobId), { recursive: true, force: true });
}
