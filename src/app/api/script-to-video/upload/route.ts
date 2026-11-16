import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { UPLOADS_DIR } from "@/lib/scriptToVideo/jobStore";
import type { UploadedAsset } from "@/lib/scriptToVideo/types";
import { getOrCreateUserId, persistUserIdCookie } from "@/lib/scriptToVideo/userId";

const LIMITS_BYTES: Record<UploadedAsset["kind"], number> = {
  voice: 200 * 1024 * 1024,
  music: 50 * 1024 * 1024,
  image: 15 * 1024 * 1024,
  sfx: 15 * 1024 * 1024,
};

const EXT_ALLOWLIST: Record<UploadedAsset["kind"], string[]> = {
  voice: [".mp3", ".m4a", ".wav", ".webm", ".ogg"],
  music: [".mp3", ".m4a", ".wav", ".ogg"],
  image: [".jpg", ".jpeg", ".png", ".webp"],
  sfx: [".mp3", ".wav"],
};

function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() || "file";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const { userId, isNew } = getOrCreateUserId(req);

  const form = await req.formData();
  const file = form.get("file");
  const kindRaw = form.get("kind");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file was provided." }, { status: 400 });
  }
  const kind = String(kindRaw) as UploadedAsset["kind"];
  if (!["voice", "music", "image", "sfx"].includes(kind)) {
    return NextResponse.json({ error: "Invalid upload kind." }, { status: 400 });
  }

  const safeName = sanitizeFileName(file.name || "upload");
  const ext = path.extname(safeName).toLowerCase();
  if (!EXT_ALLOWLIST[kind].includes(ext)) {
    return NextResponse.json(
      { error: `That file type isn't supported for ${kind}. Allowed: ${EXT_ALLOWLIST[kind].join(", ")}` },
      { status: 400 }
    );
  }
  if (file.size > LIMITS_BYTES[kind]) {
    const mb = Math.round(LIMITS_BYTES[kind] / (1024 * 1024));
    return NextResponse.json({ error: `That file is too large. Max size for ${kind} is ${mb}MB.` }, { status: 400 });
  }

  const draftId = randomUUID();
  const draftDir = path.join(UPLOADS_DIR, "drafts", draftId);
  await mkdir(draftDir, { recursive: true });
  const destPath = path.join(draftDir, safeName);
  const bytes = Buffer.from(await file.arrayBuffer());
  await writeFile(destPath, bytes);

  const asset: UploadedAsset = {
    publicPath: `uploads/drafts/${draftId}/${safeName}`,
    originalName: file.name || safeName,
    kind,
  };

  const res = NextResponse.json({ asset }, { status: 201 });
  if (isNew) persistUserIdCookie(res, userId);
  return res;
}
