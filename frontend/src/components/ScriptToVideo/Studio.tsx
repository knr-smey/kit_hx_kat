"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  PlayCircle,
  Sparkles,
  Upload,
  Video,
  Wand2,
  X,
} from "lucide-react";
import { VoiceRecorder } from "./VoiceRecorder";
import { ResultPanel } from "./ResultPanel";
import { ErrorText, FileButton, Segmented, StepCard, Toggle } from "./StudioUI";
import { DEFAULT_MUSIC_TRACK } from "@/lib/scriptToVideo/sfxCatalog";
import {
  VOICE_LABELS,
  type Job,
  type MusicMode,
  type ScriptToVideoInput,
  type UploadedAsset,
  type VideoFormat,
  type VoiceId,
  type VoiceSourceConfig,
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

  // Always starts as "ai" on both server and client — the server has no
  // localStorage, so reading the saved preference during the initial render
  // (even just on the client) would disagree with the server-rendered HTML
  // and fail hydration. The saved preference is applied after mount instead
  // (see effect below), once there's no SSR output left to match.
  const [voiceSourceMode, setVoiceSourceMode] = useState<VoiceSourceMode>("ai");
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
  const [isPreviewing, setIsPreviewing] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Client-only: restore the saved voice-source preference now that there's
  // no server-rendered HTML left to mismatch against.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_VOICE_SOURCE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating from storage unavailable during SSR, not a derivable value
      if (saved === "ai" || saved === "upload" || saved === "record") setVoiceSourceMode(saved);
    } catch {
      // localStorage unavailable; ignore.
    }
  }, []);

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

  const submitJob = useCallback(
    async (voiceSource: VoiceSourceConfig) => {
      const input: ScriptToVideoInput = {
        script,
        format,
        voiceSource,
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
    },
    [script, format, images, sfxEnabled, musicMode, uploadedMusic]
  );

  const handleSubmit = useCallback(async () => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await submitJob(
        voiceSourceMode === "ai"
          ? { mode: "ai", voice: aiVoice }
          : { mode: voiceSourceMode, uploadedVoice: uploadedVoice!, useOriginalAudio }
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not start the job.");
    } finally {
      setIsSubmitting(false);
    }
  }, [submitJob, voiceSourceMode, aiVoice, uploadedVoice, useOriginalAudio]);

  const handlePreview = useCallback(async () => {
    setSubmitError(null);
    setIsPreviewing(true);
    try {
      await submitJob({ mode: "estimate" });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not start the preview.");
    } finally {
      setIsPreviewing(false);
    }
  }, [submitJob]);

  const handleMakeAnother = useCallback(() => {
    setJob(null);
    setSubmitError(null);
  }, []);

  const handleRecordToMatch = useCallback(() => {
    setJob(null);
    setSubmitError(null);
    setVoiceSourceMode("record");
  }, []);

  const jobActive = isJobActive(job);
  const jobDone = job?.progress.stage === "done" && !!job.result;
  const jobFailed = job?.progress.stage === "error";
  const isPortrait = format === "short-9-16";
  const scriptLines = script.split("\n").filter((l) => l.trim().length > 0).length;

  const checklist: { label: string; ok: boolean; optional?: boolean }[] = [
    { label: "Script written", ok: script.trim().length > 0 },
    {
      label: voiceSourceMode === "ai" ? `AI voice: ${VOICE_LABELS[aiVoice]}` : "Voice recording added",
      ok: voiceSourceMode === "ai" || uploadedVoice !== null,
    },
    { label: images.length > 0 ? `${images.length} image${images.length > 1 ? "s" : ""}` : "No images", ok: images.length > 0, optional: true },
    {
      label: musicMode === "none" ? "No music" : musicMode === "choose" ? "Library music" : uploadedMusic ? "Your music" : "Music file needed",
      ok: musicMode !== "upload" || uploadedMusic !== null,
      optional: musicMode === "none",
    },
  ];

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-border/80 bg-[#111114] px-5">
        <div className="flex items-center gap-2.5">
          <Wand2 className="h-4 w-4 text-accent" />
          <h1 className="text-sm font-semibold">Script to Video</h1>
          <span className="hidden text-xs text-muted md:inline">
            Write a Khmer script with [Visual: …] notes, pick a voice, and render.
          </span>
        </div>
        {jobActive && (
          <span className="flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent">
            <Loader2 className="h-3 w-3 animate-spin" /> Rendering {job?.progress.percent ?? 0}%
          </span>
        )}
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(380px,480px)_minmax(0,1fr)] lg:overflow-hidden">
        {/* LEFT: inputs */}
        <div className="flex min-h-0 flex-col border-border/80 lg:border-r">
          <fieldset
            disabled={jobActive}
            className="mac-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-4 disabled:opacity-60"
          >
            <StepCard
              step={1}
              title="Script"
              hint="One idea per line. Add [Visual: …] to describe a shot."
              aside={<span className="shrink-0 text-[11px] text-muted">{scriptLines} lines</span>}
            >
              <textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                rows={12}
                placeholder={"សូមសរសេរស្គ្រីបខ្មែររបស់អ្នកនៅទីនេះ...\n[Visual: archival photo of ...]"}
                className="mac-scrollbar w-full resize-y rounded-xl border border-border bg-background/60 p-3 text-sm leading-relaxed outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
              />
              {transcribeError && <ErrorText>{transcribeError}</ErrorText>}
            </StepCard>

            <StepCard step={2} title="Format">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "short-9-16", label: "Short", sub: "9:16 · 1080×1920", shape: "h-7 w-4" },
                    { value: "long-16-9", label: "Long", sub: "16:9 · 1920×1080", shape: "h-4 w-7" },
                  ] as const
                ).map((opt) => {
                  const active = format === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFormat(opt.value)}
                      aria-pressed={active}
                      className={`flex items-center gap-3 rounded-xl border p-3 text-left transition cursor-pointer ${
                        active ? "border-accent bg-accent/10" : "border-border bg-background/40 hover:border-foreground/30"
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center">
                        <span className={`${opt.shape} rounded-[3px] border-2 ${active ? "border-accent" : "border-muted"}`} />
                      </span>
                      <span>
                        <span className={`block text-sm font-medium ${active ? "text-accent" : ""}`}>{opt.label}</span>
                        <span className="block text-[11px] text-muted">{opt.sub}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </StepCard>

            <StepCard step={3} title="Voice">
              <Segmented<VoiceSourceMode>
                value={voiceSourceMode}
                onChange={setVoiceSourceMode}
                options={[
                  { value: "ai", label: "AI voice", icon: Sparkles },
                  { value: "upload", label: "Upload", icon: Upload },
                  { value: "record", label: "Record", icon: Mic },
                ]}
              />

              <div className="mt-3 space-y-2">
                {voiceSourceMode === "ai" &&
                  (Object.keys(VOICE_LABELS) as VoiceId[]).map((voice) => {
                    const active = aiVoice === voice;
                    return (
                      <button
                        key={voice}
                        type="button"
                        onClick={() => setAiVoice(voice)}
                        aria-pressed={active}
                        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition cursor-pointer ${
                          active ? "border-accent bg-accent/10" : "border-border bg-background/40 hover:border-foreground/30"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                            active ? "border-accent" : "border-muted"
                          }`}
                        >
                          {active && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                        </span>
                        {VOICE_LABELS[voice]}
                      </button>
                    );
                  })}

                {voiceSourceMode === "upload" && (
                  <>
                    <FileButton
                      icon={Upload}
                      label={voiceUploadBusy ? "Uploading…" : uploadedVoice ? "Replace audio file" : "Choose audio file"}
                      accept="audio/*,.m4a"
                      disabled={voiceUploadBusy}
                      onFiles={(files) => files?.[0] && handleVoiceFileSelected(files[0])}
                    />
                    {uploadedVoice && <audio controls src={`/${uploadedVoice.publicPath}`} className="h-9 w-full" />}
                    {voiceUploadError && <ErrorText>{voiceUploadError}</ErrorText>}
                  </>
                )}

                {voiceSourceMode === "record" && (
                  <VoiceRecorder script={script} disabled={voiceUploadBusy} onRecorded={(file) => handleVoiceFileSelected(file)} />
                )}

                {voiceSourceMode !== "ai" && uploadedVoice && (
                  <div className="space-y-3 rounded-xl border border-border/70 bg-background/40 p-3">
                    <Toggle
                      checked={useOriginalAudio}
                      onChange={setUseOriginalAudio}
                      label="Use original audio"
                      description="Skip noise cleanup"
                    />
                    {script.trim().length === 0 && (
                      <button
                        type="button"
                        onClick={handleTranscribeForMe}
                        disabled={transcribing}
                        className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm font-medium hover:border-foreground/30 disabled:opacity-50 cursor-pointer"
                      >
                        {transcribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        Transcribe into script
                      </button>
                    )}
                  </div>
                )}
              </div>
            </StepCard>

            <StepCard step={4} title="Images" hint="Optional. Use public-domain images or ones you have rights to.">
              <FileButton icon={ImageIcon} label="Add images" accept="image/*" multiple onFiles={handleImageFiles} />
              {imageUploadError && <ErrorText>{imageUploadError}</ErrorText>}
              {images.length > 0 && (
                <div className="mt-3 grid grid-cols-5 gap-2">
                  {images.map((img, i) => (
                    <div key={img.publicPath} className="group relative aspect-square">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/${img.publicPath}`} alt="" className="h-full w-full rounded-lg border border-border object-cover" />
                      <button
                        type="button"
                        title="Remove image"
                        onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-surface-raised p-0.5 opacity-0 transition group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </StepCard>

            <StepCard step={5} title="Sound">
              <div className="space-y-3">
                <Toggle
                  checked={sfxEnabled}
                  onChange={setSfxEnabled}
                  label="Sound effects"
                  description="Whoosh, pop, ding, typewriter"
                />
                <div className="h-px bg-border/60" />
                <div>
                  <p className="mb-2 text-xs font-medium text-muted">Background music</p>
                  <Segmented<MusicMode>
                    value={musicMode}
                    onChange={setMusicMode}
                    options={[
                      { value: "none", label: "None" },
                      { value: "choose", label: "Library", icon: Music },
                      { value: "upload", label: "My own", icon: Upload },
                    ]}
                  />
                </div>

                {musicMode === "choose" && (
                  <div className="space-y-1.5 rounded-xl border border-border/70 bg-background/40 p-3">
                    <p className="text-sm text-foreground/90">{DEFAULT_MUSIC_TRACK.label}</p>
                    <audio controls src={`/${DEFAULT_MUSIC_TRACK.publicPath}`} className="h-9 w-full" />
                  </div>
                )}

                {musicMode === "upload" && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted">
                      Only upload music you have the rights to use. Avoid TikTok sounds, movie scores, or popular songs.
                    </p>
                    <FileButton
                      icon={Upload}
                      label={uploadedMusic ? "Replace track" : "Choose audio file"}
                      accept="audio/*"
                      onFiles={(files) => handleMusicFile(files?.[0] ?? null)}
                    />
                    {uploadedMusic && <audio controls src={`/${uploadedMusic.publicPath}`} className="h-9 w-full" />}
                    {musicUploadError && <ErrorText>{musicUploadError}</ErrorText>}
                  </div>
                )}
              </div>
            </StepCard>
          </fieldset>

          {/* Sticky action bar */}
          <div className="shrink-0 space-y-2 border-t border-border/80 bg-[#111114] p-4">
            {submitError && <p className="text-xs text-red-400">{submitError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePreview}
                disabled={script.trim().length === 0 || isPreviewing || isSubmitting || jobActive}
                title="See the video's pacing with an estimated reading speed, before recording your own voice to match it"
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-3 py-2.5 text-sm font-medium hover:border-foreground/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isPreviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                Preview timing
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="flex flex-[1.4] items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-lg shadow-accent/20 hover:brightness-110 disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting || jobActive ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                {jobActive ? "Rendering…" : "Make video"}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT: preview */}
        <div className="mac-scrollbar min-h-0 overflow-y-auto bg-[#0e0e11] p-6">
          {jobDone && job ? (
            <ResultPanel job={job} onMakeAnother={handleMakeAnother} onRecordToMatch={handleRecordToMatch} />
          ) : (
            <div className="flex min-h-full flex-col items-center justify-center gap-5">
              <div
                className={`relative flex items-center justify-center overflow-hidden rounded-2xl border border-border/80 bg-[radial-gradient(ellipse_at_top,rgba(241,89,31,0.10),transparent_60%),#141418] shadow-2xl shadow-black/40 ${
                  isPortrait ? "aspect-9/16 h-[min(62vh,640px)]" : "aspect-video w-full max-w-3xl"
                }`}
              >
                {jobFailed ? (
                  <div className="max-w-xs space-y-3 p-6 text-center">
                    <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
                    <p className="font-medium">Something went wrong</p>
                    <p className="text-sm text-foreground/80">{job?.error}</p>
                    <button
                      type="button"
                      onClick={handleMakeAnother}
                      className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground cursor-pointer"
                    >
                      Try again
                    </button>
                  </div>
                ) : jobActive ? (
                  <div className="w-full max-w-xs space-y-3 p-6 text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-accent" />
                    <p className="font-medium">
                      {job?.input.voiceSource.mode === "estimate" ? "Making your timing preview…" : "Making your video…"}
                    </p>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                      <div
                        className="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${job?.progress.percent ?? 0}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted">{job?.progress.message}</p>
                    <p className="text-[11px] text-muted/80">You can refresh — progress is saved.</p>
                  </div>
                ) : (
                  <div className="space-y-2 p-6 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent/10">
                      <Video className="h-5 w-5 text-accent" />
                    </div>
                    <p className="text-sm font-medium">Your video will appear here</p>
                    <p className="text-xs text-muted">{isPortrait ? "Short · 9:16" : "Long · 16:9"}</p>
                  </div>
                )}
              </div>

              {!jobActive && !jobFailed && (
                <ul className="flex flex-wrap justify-center gap-2">
                  {checklist.map((item) => (
                    <li
                      key={item.label}
                      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                        item.ok
                          ? "border-green-500/30 bg-green-500/10 text-green-300"
                          : item.optional
                            ? "border-border bg-surface text-muted"
                            : "border-yellow-500/30 bg-yellow-500/10 text-yellow-200"
                      }`}
                    >
                      {item.ok ? <CheckCircle2 className="h-3 w-3" /> : <Circle className="h-3 w-3" />}
                      {item.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
