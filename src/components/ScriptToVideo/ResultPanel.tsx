"use client";

import { Download, RotateCcw } from "lucide-react";
import type { Job } from "@/lib/scriptToVideo/types";

function formatTimecode(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

interface ResultPanelProps {
  job: Job;
  onMakeAnother: () => void;
}

export function ResultPanel({ job, onMakeAnother }: ResultPanelProps) {
  const result = job.result;
  if (!result) return null;

  const isPortrait = job.input.format === "short-9-16";

  return (
    <div className="space-y-6">
      {job.mismatchWarning && (
        <div className="rounded-lg border border-yellow-600/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
          {job.mismatchWarning.message}
        </div>
      )}

      <div className="flex flex-col gap-6 sm:flex-row">
        <video
          controls
          poster={`/${result.thumbnailPublicPath}`}
          src={`/${result.videoPublicPath}`}
          className={`rounded-xl border border-border bg-black ${isPortrait ? "aspect-9/16 w-full max-w-[280px]" : "aspect-video w-full max-w-md"}`}
        />

        <div className="flex-1 space-y-4">
          <a
            href={`/${result.videoPublicPath}`}
            download
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
          >
            <Download className="h-4 w-4" /> Download MP4
          </a>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-muted">Title ideas</h3>
            <ul className="space-y-1 text-sm">
              {result.titles.map((title, i) => (
                <li key={i} className="rounded-md border border-border bg-surface px-3 py-2">
                  {title}
                </li>
              ))}
            </ul>
          </div>

          {result.chapters.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-muted">YouTube chapters</h3>
              <pre className="whitespace-pre-wrap rounded-md border border-border bg-surface px-3 py-2 text-sm">
                {result.chapters.map((c) => `${formatTimecode(c.timecodeSeconds)} ${c.title}`).join("\n")}
              </pre>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onMakeAnother}
        className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-4 py-2 text-sm font-medium"
      >
        <RotateCcw className="h-4 w-4" /> Make another video
      </button>
    </div>
  );
}
