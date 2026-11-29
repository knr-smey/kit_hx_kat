import { NextRequest, NextResponse } from "next/server";
import { createJob, findActiveJobForUser } from "@/lib/scriptToVideo/jobStore";
import { runScriptToVideoJob } from "@/lib/scriptToVideo/pipeline/runJob";
import { FORMAT_DIMENSIONS, VOICE_LABELS, type ScriptToVideoInput } from "@/lib/scriptToVideo/types";
import { DEFAULT_MUSIC_TRACK } from "@/lib/scriptToVideo/sfxCatalog";
import { getOrCreateUserId, getUserId, persistUserIdCookie } from "@/lib/scriptToVideo/userId";

function validateInput(input: unknown): string | null {
  if (!input || typeof input !== "object") return "Missing request body.";
  const i = input as Partial<ScriptToVideoInput>;

  if (typeof i.script !== "string" || i.script.trim().length === 0) {
    return "Please write a script before making a video.";
  }
  if (!i.format || !(i.format in FORMAT_DIMENSIONS)) {
    return "Please choose a video format.";
  }
  if (!i.voiceSource || !["ai", "upload", "record", "estimate"].includes(i.voiceSource.mode)) {
    return "Please choose a voice source.";
  }
  if (i.voiceSource.mode === "ai") {
    if (!i.voiceSource.voice || !(i.voiceSource.voice in VOICE_LABELS)) {
      return "Please choose a voice.";
    }
  } else if (i.voiceSource.mode === "upload" || i.voiceSource.mode === "record") {
    if (!i.voiceSource.uploadedVoice || i.voiceSource.uploadedVoice.kind !== "voice") {
      return "Please upload or record a voice track first.";
    }
  }
  if (!Array.isArray(i.images) || i.images.some((img) => img.kind !== "image")) {
    return "Invalid image list.";
  }
  if (typeof i.sfxEnabled !== "boolean") {
    return "Invalid sound effects setting.";
  }
  if (!i.music || !["none", "choose", "upload"].includes(i.music.mode)) {
    return "Invalid music setting.";
  }
  if (i.music.mode === "choose" && i.music.trackId !== DEFAULT_MUSIC_TRACK.id) {
    return "Unknown music track.";
  }
  if (i.music.mode === "upload" && (!i.music.uploadedMusic || i.music.uploadedMusic.kind !== "music")) {
    return "Please upload a music track first.";
  }
  return null;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const { userId, isNew } = getOrCreateUserId(req);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const validationError = validateInput(body);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  const existingActive = await findActiveJobForUser(userId);
  if (existingActive) {
    const res = NextResponse.json(
      { error: "You already have a video rendering. Please wait for it to finish.", job: existingActive },
      { status: 409 }
    );
    if (isNew) persistUserIdCookie(res, userId);
    return res;
  }

  const job = await createJob(userId, body as ScriptToVideoInput);

  // Fire-and-forget: this is a long-lived Node server, not serverless, so the
  // job keeps running after the response is sent. runScriptToVideoJob already
  // catches its own errors and writes them to the job store.
  void runScriptToVideoJob(job).catch((err) => {
    console.error(`Unexpected error running job ${job.id}:`, err);
  });

  const res = NextResponse.json({ job }, { status: 201 });
  if (isNew) persistUserIdCookie(res, userId);
  return res;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const userId = getUserId(req);
  if (!userId) {
    return NextResponse.json({ activeJob: null });
  }
  const activeJob = await findActiveJobForUser(userId);
  return NextResponse.json({ activeJob });
}
