"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, RotateCcw, Square } from "lucide-react";

type RecordStatus = "idle" | "recording" | "paused" | "stopped";

interface VoiceRecorderProps {
  script: string;
  disabled?: boolean;
  onRecorded: (file: File) => void;
}

function pickMimeType(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const type of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return "";
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VoiceRecorder({ script, disabled, onRecorded }: VoiceRecorderProps) {
  const [status, setStatus] = useState<RecordStatus>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => stopStream, [stopStream]);
  useEffect(() => stopTimer, [stopTimer]);

  const handleRecord = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        const ext = mimeType.includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `recording.${ext}`, { type: blob.type });
        onRecorded(file);
        stopStream();
      };
      recorder.start();
      recorderRef.current = recorder;
      setStatus("recording");
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);
    } catch {
      setError("Could not access your microphone. Please check your browser permissions.");
    }
  }, [onRecorded, stopStream]);

  const handlePauseResume = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (status === "recording") {
      recorder.pause();
      setStatus("paused");
      stopTimer();
    } else if (status === "paused") {
      recorder.resume();
      setStatus("recording");
      timerRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);
    }
  }, [status, stopTimer]);

  const handleStop = useCallback(() => {
    recorderRef.current?.stop();
    stopTimer();
    setStatus("stopped");
  }, [stopTimer]);

  const handleReRecord = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setStatus("idle");
    setElapsed(0);
  }, [previewUrl]);

  return (
    <div className="space-y-3">
      <div className="mac-scrollbar h-28 overflow-y-auto rounded-lg border border-border bg-surface p-3 text-sm leading-relaxed text-foreground/90">
        {script.trim() ? script : <span className="text-muted">Your script will appear here as a teleprompter while you record.</span>}
      </div>

      <div className="flex items-center gap-3">
        {status === "idle" && (
          <button
            type="button"
            disabled={disabled}
            onClick={handleRecord}
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-50"
          >
            <Mic className="h-4 w-4" /> Record
          </button>
        )}

        {(status === "recording" || status === "paused") && (
          <>
            <button
              type="button"
              onClick={handlePauseResume}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium"
            >
              {status === "recording" ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {status === "recording" ? "Pause" : "Resume"}
            </button>
            <button
              type="button"
              onClick={handleStop}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium"
            >
              <Square className="h-4 w-4" /> Stop
            </button>
            <span className="flex items-center gap-1.5 text-sm text-muted">
              <span className={`h-2 w-2 rounded-full ${status === "recording" ? "bg-red-500 animate-pulse" : "bg-muted"}`} />
              {formatElapsed(elapsed)}
            </span>
          </>
        )}

        {status === "stopped" && (
          <>
            {previewUrl && <audio controls src={previewUrl} className="h-8" />}
            <button
              type="button"
              onClick={handleReRecord}
              disabled={disabled}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" /> Re-record
            </button>
          </>
        )}
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
