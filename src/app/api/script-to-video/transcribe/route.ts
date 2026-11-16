import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { PUBLIC_DIR, RENDERS_DIR } from "@/lib/scriptToVideo/jobStore";
import { transcribeFullText } from "@/lib/scriptToVideo/pipeline/timing";
import { getUserId } from "@/lib/scriptToVideo/userId";

export async function POST(req: NextRequest): Promise<NextResponse> {
  const userId = getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Please upload or record a voice track first." }, { status: 400 });
  }

  let body: { publicPath?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!body.publicPath || !body.publicPath.startsWith("uploads/")) {
    return NextResponse.json({ error: "No voice file to transcribe." }, { status: 400 });
  }

  try {
    const inputPath = path.join(PUBLIC_DIR, body.publicPath);
    const workDir = path.join(RENDERS_DIR, "transcribe-drafts", randomUUID());
    const text = await transcribeFullText(inputPath, workDir);
    return NextResponse.json({ text });
  } catch (err) {
    console.error("Transcription failed:", err);
    return NextResponse.json(
      { error: "Could not transcribe that audio. Please type the script yourself." },
      { status: 500 }
    );
  }
}
