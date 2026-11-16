import { NextRequest, NextResponse } from "next/server";
import { getJob } from "@/lib/scriptToVideo/jobStore";
import { getUserId } from "@/lib/scriptToVideo/userId";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await params;
  const userId = getUserId(req);
  const job = await getJob(id);

  if (!job || !userId || job.userId !== userId) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  return NextResponse.json({ job });
}
