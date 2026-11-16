"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Image as ImageIcon, Loader2, Music, Sparkles, Upload, Video, X } from "lucide-react";
import { VoiceRecorder } from "./VoiceRecorder";
import { ResultPanel } from "./ResultPanel";
import { DEFAULT_MUSIC_TRACK } from "@/lib/scriptToVideo/sfxCatalog";
import {
  VOICE_LABELS,
  type Job,
  type MusicMode,
  type ScriptToVideoInput,
  type UploadedAsset,
  type VideoFormat,
  type VoiceId,
  type VoiceSourceMode,
} from "@/lib/scriptToVideo/types";

const LAST_VOICE_SOURCE_KEY = "stv_last_voice_source";
const POLL_INTERVAL_MS = 2000;

async function uploadAsset(file: File, kind: UploadedAsset["kind"]): Promise<UploadedAsset> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  const res = await fetch("/api/script-to-video/upload", { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Upload failed.");
  return data.asset as UploadedAsset;
}

function isJobActive(job: Job | null): boolean {
  return !!job && job.progress.stage !== "done" && job.progress.stage !== "error";
}

export function Studio() {
  const [script, setScript] = useState("");
  const [format, setFormat] = useState<VideoFormat>("short-9-16");

  const [voiceSourceMode, setVoiceSourceMode] = useState<VoiceSourceMode>(() => {
    if (typeof window === "undefined") return "ai";
    try {
      const saved = localStorage.getItem(LAST_VOICE_SOURCE_KEY);
      if (saved === "ai" || saved === "upload" || saved === "record") return saved;
    } catch {
      // localStorage unavailable; ignore.
    }
    return "ai";
  });
  const [aiVoice, setAiVoice] = useState<VoiceId>("km-KH-SreymomNeural");
  const [uploadedVoice, setUploadedVoice] = useState<UploadedAsset | null>(null);
  const [useOriginalAudio, setUseOriginalAudio] = useState(false);
  const [voiceUploadBusy, setVoiceUploadBusy] = useState(false);
  const [voiceUploadError, setVoiceUploadError] = useState<string | null>(null);

  const [transcribing, setTranscribing] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);

  const [images, setImages] = useState<UploadedAsset[]>([]);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);

  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [musicMode, setMusicMode] = useState<MusicMode>("none");
  const [uploadedMusic, setUploadedMusic] = useState<UploadedAsset | null>(null);
  const [musicUploadError, setMusicUploadError] = useState<string | null>(null);

  const [job, setJob] = useState<Job | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Resume any job still running server-side, so progress survives a page refresh.
  useEffect(() => {
    fetch("/api/script-to-video/jobs")
      .then((res) => res.json())
      .then((data) => {
        if (data.activeJob) setJob(data.activeJob);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_VOICE_SOURCE_KEY, voiceSourceMode);
    } catch {
      // ignore
    }
  }, [voiceSourceMode]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  useEffect(() => {
    if (!isJobActive(job)) {
      stopPolling();
      return;
    }
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/script-to-video/jobs/${job!.id}`);
        if (!res.ok) return;
        const data = await res.json();
        setJob(data.job);
      } catch {
        // transient network error; keep polling
      }
    }, POLL_INTERVAL_MS);
    return stopPolling;
  }, [job, stopPolling]);

  const handleVoiceFileSelected = useCallback(async (file: File) => {
    setVoiceUploadError(null);
    setVoiceUploadBusy(true);
    try {
      const asset = await uploadAsset(file, "voice");
      setUploadedVoice(asset);
    } catch (err) {
      setVoiceUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setVoiceUploadBusy(false);
    }
  }, []);

  const handleTranscribeForMe = useCallback(async () => {
    if (!uploadedVoice) return;
    setTranscribeError(null);
    setTranscribing(true);
    try {
      const res = await fetch("/api/script-to-video/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicPath: uploadedVoice.publicPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transcription failed.");
      setScript(data.text);
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setTranscribing(false);
    }
  }, [uploadedVoice]);

  const handleImageFiles = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImageUploadError(null);
    try {
      const uploaded = await Promise.all(Array.from(files).map((f) => uploadAsset(f, "image")));
      setImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setImageUploadError(err instanceof Error ? err.message : "Upload failed.");
    }
  }, []);

  const handleMusicFile = useCallback(async (file: File | null) => {
    if (!file) return;
    setMusicUploadError(null);
    try {
      const asset = await uploadAsset(file, "music");
      setUploadedMusic(asset);
    } catch (err) {
      setMusicUploadError(err instanceof Error ? err.message : "Upload failed.");
    }
  }, []);

  const canSubmit =
    script.trim().length > 0 &&
    (voiceSourceMode === "ai" || uploadedVoice !== null) &&
    (musicMode !== "upload" || uploadedMusic !== null) &&
    !isSubmitting &&
    !isJobActive(job);

  const handleSubmit = useCallback(async () => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const input: ScriptToVideoInput = {
        script,
        format,
        voiceSource:
          voiceSourceMode === "ai"
            ? { mode: "ai", voice: aiVoice }
            : { mode: voiceSourceMode, uploadedVoice: uploadedVoice!, useOriginalAudio },
        images,
        sfxEnabled,
        music:
          musicMode === "none"
            ? { mode: "none" }
            : musicMode === "choose"
              ? { mode: "choose", trackId: DEFAULT_MUSIC_TRACK.id }
              : { mode: "upload", uploadedMusic: uploadedMusic! },
      };

      const res = await fetch("/api/script-to-video/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (res.status === 409 && data.job) {
        setJob(data.job);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Could not start the job.");
      setJob(data.job);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not start the job.");
    } finally {
      setIsSubmitting(false);
    }
  }, [script, format, voiceSourceMode, aiVoice, uploadedVoice, useOriginalAudio, images, sfxEnabled, musicMode, uploadedMusic]);

  const handleMakeAnother = useCallback(() => {
    setJob(null);
    setSubmitError(null);
  }, []);

  if (job?.progress.stage === "done" && job.result) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <ResultPanel job={job} onMakeAnother={handleMakeAnother} />
      </div>
    );
  }

  if (isJobActive(job) || job?.progress.stage === "error") {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <div className="rounded-xl border border-border bg-surface p-6">
          {job?.progress.stage === "error" ? (
            <>
              <div className="mb-3 flex items-center gap-2 text-red-400">
                <AlertTriangle className="h-5 w-5" />
                <span className="font-medium">Something went wrong</span>
              </div>
              <p className="mb-4 text-sm text-foreground/90">{job.error}</p>
              <button
                type="button"
                onClick={handleMakeAnother}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
              >
                Try again
              </button>
            </>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-accent" />
                <span className="font-medium">Making your video…</span>
              </div>
              <div className="mb-2 h-2 w-full overflow-hidden rounded-full bg-surface-raised">
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{ width: `${job?.progress.percent ?? 0}%` }}
                />
              </div>
              <p className="text-sm text-muted">{job?.progress.message}</p>
              <p className="mt-4 text-xs text-muted">You can refresh this page — progress will still be here.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <div>
        <h1 className="text-xl font-semibold">Script to Video</h1>
        <p className="text-sm text-muted">Write a Khmer script with [Visual: ...] notes, pick a voice, and render a video.</p>
      </div>

      {/* Script */}
      <section className="space-y-2">
        <label className="text-sm font-medium">Script</label>
        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={10}
          placeholder={"សូមសរសេរស្គ្រីបខ្មែររបស់អ្នកនៅទីនេះ...\n[Visual: archival photo of ...]"}
          className="mac-scrollbar w-full resize-y rounded-lg border border-border bg-surface p-3 text-sm leading-relaxed outline-none focus:border-accent"
        />
        {transcribeError && <p className="text-sm text-red-400">{transcribeError}</p>}
      </section>

      {/* Format */}
      <section className="space-y-2">
        <label className="text-sm font-medium">Format</label>
        <div className="flex gap-2">
          {(["long-16-9", "short-9-16"] as VideoFormat[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFormat(f)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                format === f ? "border-accent bg-accent/10 text-accent" : "border-border bg-surface text-foreground/80"
              }`}
            >
              {f === "long-16-9" ? "Long (1920×1080)" : "Short (1080×1920)"}
            </button>
          ))}
        </div>
      </section>

      {/* Voice source */}
      <section className="space-y-3">
        <label className="text-sm font-medium">Voice</label>
        <div className="flex gap-2">
          {(["ai", "upload", "record"] as VoiceSourceMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setVoiceSourceMode(mode)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                voiceSourceMode === mode ? "border-accent bg-accent/10 text-accent" : "border-border bg-surface text-foreground/80"
              }`}
            >
              {mode === "ai" ? "AI voice" : mode === "upload" ? "Upload a recording" : "Record in browser"}
            </button>
          ))}
        </div>

        {voiceSourceMode === "ai" && (
          <div className="flex gap-2">
            {(Object.keys(VOICE_LABELS) as VoiceId[]).map((voice) => (
              <button
                key={voice}
                type="button"
                onClick={() => setAiVoice(voice)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  aiVoice === voice ? "border-accent bg-accent/10 text-accent" : "border-border bg-surface text-foreground/80"
                }`}
              >
                {VOICE_LABELS[voice]}
              </button>
            ))}
          </div>
        )}

        {voiceSourceMode === "upload" && (
          <div className="space-y-2">
            <label className="flex w-fit items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium">
              <Upload className="h-4 w-4" />
              {voiceUploadBusy ? "Uploading…" : uploadedVoice ? "Replace file" : "Choose audio file"}
              <input
                type="file"
                accept="audio/*,.m4a"
                className="hidden"
                disabled={voiceUploadBusy}
                onChange={(e) => e.target.files?.[0] && handleVoiceFileSelected(e.target.files[0])}
              />
            </label>
            {uploadedVoice && (
              <audio controls src={`/${uploadedVoice.publicPath}`} className="h-8 w-full max-w-sm" />
            )}
            {voiceUploadError && <p className="text-sm text-red-400">{voiceUploadError}</p>}
          </div>
        )}

        {voiceSourceMode === "record" && (
          <VoiceRecorder script={script} disabled={voiceUploadBusy} onRecorded={(file) => handleVoiceFileSelected(file)} />
        )}

        {voiceSourceMode !== "ai" && uploadedVoice && (
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                type="checkbox"
                checked={useOriginalAudio}
                onChange={(e) => setUseOriginalAudio(e.target.checked)}
              />
              Use original audio (skip noise cleanup)
            </label>
            {script.trim().length === 0 && (
              <button
                type="button"
                onClick={handleTranscribeForMe}
                disabled={transcribing}
                className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              >
                {transcribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Transcribe for me
              </button>
            )}
          </div>
        )}
      </section>

      {/* Images */}
      <section className="space-y-2">
        <label className="text-sm font-medium">Images (optional)</label>
        <p className="text-xs text-muted">Only use public-domain images or ones you have the rights to use.</p>
        <label className="flex w-fit items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium">
          <ImageIcon className="h-4 w-4" /> Add images
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleImageFiles(e.target.files)}
          />
        </label>
        {imageUploadError && <p className="text-sm text-red-400">{imageUploadError}</p>}
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {images.map((img, i) => (
              <div key={img.publicPath} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/${img.publicPath}`} alt="" className="h-16 w-16 rounded-md border border-border object-cover" />
                <button
                  type="button"
                  onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute -right-1 -top-1 rounded-full bg-surface-raised p-0.5 border border-border"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SFX + music */}
      <section className="space-y-3">
        <label className="text-sm font-medium">Sound</label>
        <label className="flex items-center gap-2 text-sm text-foreground/80">
          <input type="checkbox" checked={sfxEnabled} onChange={(e) => setSfxEnabled(e.target.checked)} />
          Sound effects (whoosh, pop, ding, typewriter)
        </label>

        <div className="flex gap-2">
          {(["none", "choose", "upload"] as MusicMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setMusicMode(mode)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium ${
                musicMode === mode ? "border-accent bg-accent/10 text-accent" : "border-border bg-surface text-foreground/80"
              }`}
            >
              <Music className="h-4 w-4" />
              {mode === "none" ? "No music" : mode === "choose" ? "Use library track" : "Upload my own"}
            </button>
          ))}
        </div>

        {musicMode === "choose" && (
          <div className="flex items-center gap-2 text-sm text-foreground/80">
            {DEFAULT_MUSIC_TRACK.label}
            <audio controls src={`/${DEFAULT_MUSIC_TRACK.publicPath}`} className="h-8" />
          </div>
        )}

        {musicMode === "upload" && (
          <div className="space-y-2">
            <p className="text-xs text-muted">
              Only upload music you have the rights to use. Avoid TikTok sounds, movie scores, or popular songs.
            </p>
            <label className="flex w-fit items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium">
              <Upload className="h-4 w-4" />
              {uploadedMusic ? "Replace track" : "Choose audio file"}
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleMusicFile(e.target.files[0])}
              />
            </label>
            {uploadedMusic && <audio controls src={`/${uploadedMusic.publicPath}`} className="h-8 w-full max-w-sm" />}
            {musicUploadError && <p className="text-sm text-red-400">{musicUploadError}</p>}
          </div>
        )}
      </section>

      {submitError && <p className="text-sm text-red-400">{submitError}</p>}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={!canSubmit}
        className="flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground disabled:opacity-50"
      >
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
        Make video
      </button>
    </div>
  );
}
