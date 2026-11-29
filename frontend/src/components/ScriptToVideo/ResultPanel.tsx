"use client";

import { useState } from "react";
import { Check, Copy, Download, Mic, RotateCcw } from "lucide-react";
import type { Job } from "@/lib/scriptToVideo/types";

function formatTimecode(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => {});
      }}
      className="shrink-0 rounded-md p-1 text-muted hover:bg-white/5 hover:text-foreground cursor-pointer"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

interface ResultPanelProps {
  job: Job;
  onMakeAnother: () => void;
  onRecordToMatch: () => void;
}

export function ResultPanel({ job, onMakeAnother, onRecordToMatch }: ResultPanelProps) {
  const result = job.result;
  if (!result) return null;

  const isPortrait = job.input.format === "short-9-16";
  const isPreview = job.input.voiceSource.mode === "estimate";
  const chaptersText = result.chapters.map((c) => `${formatTimecode(c.timecodeSeconds)} ${c.title}`).join("\n");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {isPreview && (
        <div className="rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-foreground/90">
          <p className="mb-2">
            This is a timing preview — the pacing is estimated from your script, not a real voice. Watch it, then
            record or upload your voice to match, and the final video will be re-timed to your actual voice.
          </p>
          <button
            type="button"
            onClick={onRecordToMatch}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground cursor-pointer"
          >
            <Mic className="h-4 w-4" /> Record or upload voice to match
          </button>
        </div>
      )}

      {job.mismatchWarning && (
        <div className="rounded-xl border border-yellow-600/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
          {job.mismatchWarning.message}
        </div>
      )}

      <div className="flex justify-center">
        <video
          controls
          poster={`/${result.thumbnailPublicPath}`}
          src={`/${result.videoPublicPath}`}
          className={`rounded-2xl border border-border bg-black shadow-2xl shadow-black/40 ${
            isPortrait ? "aspect-9/16 h-[min(62vh,640px)]" : "aspect-video w-full"
          }`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <a
          href={`/${result.videoPublicPath}`}
          download
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground"
        >
          <Download className="h-4 w-4" /> Download MP4
        </a>
        <button
          type="button"
          onClick={onMakeAnother}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-4 py-2 text-sm font-medium hover:border-foreground/30 cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" /> Make another video
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-border/80 bg-surface/70 p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Title ideas</h3>
          <ul className="space-y-1.5 text-sm">
            {result.titles.map((title, i) => (
              <li
                key={i}
                className="flex items-start justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-3 py-2"
              >
                <span>{title}</span>
                <CopyButton text={title} />
              </li>
            ))}
          </ul>
        </div>

        {result.chapters.length > 0 && (
          <div className="rounded-2xl border border-border/80 bg-surface/70 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">YouTube chapters</h3>
              <CopyButton text={chaptersText} />
            </div>
            <pre className="whitespace-pre-wrap rounded-lg border border-border/70 bg-background/50 px-3 py-2 text-sm">
              {chaptersText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
