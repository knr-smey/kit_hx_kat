export type VideoFormat = "long-16-9" | "short-9-16";

export const FORMAT_DIMENSIONS: Record<VideoFormat, { width: number; height: number }> = {
  "long-16-9": { width: 1920, height: 1080 },
  "short-9-16": { width: 1080, height: 1920 },
};

export type VoiceId = "km-KH-PisethNeural" | "km-KH-SreymomNeural";

export const VOICE_LABELS: Record<VoiceId, string> = {
  "km-KH-PisethNeural": "Khmer male (Piseth)",
  "km-KH-SreymomNeural": "Khmer female (Sreymom)",
};

export type JobStage =
  | "queued"
  | "voice"
  | "clean"
  | "timing"
  | "scenes"
  | "mix"
  | "render"
  | "done"
  | "error";

export interface JobProgress {
  stage: JobStage;
  /** 0-100 within the current stage */
  percent: number;
  message: string;
}

export interface UploadedAsset {
  /** path relative to the backend media root (served via the /uploads and /renders rewrites), e.g. "uploads/drafts/<id>/image.jpg" */
  publicPath: string;
  originalName: string;
  kind: "image" | "music" | "voice" | "sfx";
}

export type VoiceSourceMode = "ai" | "upload" | "record" | "estimate";

export interface VoiceSourceConfig {
  mode: VoiceSourceMode;
  /** AI mode only. */
  voice?: VoiceId;
  /** upload/record mode only: the raw voice file the user provided. */
  uploadedVoice?: UploadedAsset;
  /** upload/record mode only: skip ffmpeg cleanup and use the file as-is. */
  useOriginalAudio?: boolean;
}

export type MusicMode = "none" | "choose" | "upload";

export interface MusicConfig {
  mode: MusicMode;
  /** "choose" mode: id of a track in sfxCatalog.ts. */
  trackId?: string;
  /** "upload" mode. */
  uploadedMusic?: UploadedAsset;
}

export interface ScriptToVideoInput {
  script: string;
  format: VideoFormat;
  voiceSource: VoiceSourceConfig;
  images: UploadedAsset[];
  sfxEnabled: boolean;
  music: MusicConfig;
}

export interface TitleIdea {
  title: string;
}

export interface JobResult {
  videoPublicPath: string;
  thumbnailPublicPath: string;
  titles: string[];
  chapters: { timecodeSeconds: number; title: string }[];
  durationSeconds: number;
}

export interface Job {
  id: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
  input: ScriptToVideoInput;
  progress: JobProgress;
  result?: JobResult;
  error?: string;
  mismatchWarning?: ScriptAudioMismatchWarning;
}

/** Plain-language errors shown to the user, keyed by the stage that failed. */
export const STAGE_ERROR_MESSAGES: Record<Exclude<JobStage, "error" | "done">, string> = {
  queued: "Could not start the job. Please try again.",
  voice: "Could not generate the voiceover. Check that the voice service is configured correctly.",
  clean: "Could not clean up your uploaded or recorded audio. Try a different file.",
  timing: "Could not time the captions to the voiceover. The audio may be empty or too short.",
  scenes: "Could not build the video scenes from your script.",
  mix: "Could not mix in sound effects or music. Continuing without them may still work.",
  render: "Could not render the final video. Please try again, or shorten the script.",
};

/** A sentence-level mismatch found by comparing whisper's timed segment count
 * to the script's beat count, for uploaded/recorded voice. */
export interface ScriptAudioMismatchWarning {
  scriptBeatCount: number;
  detectedSegmentCount: number;
  message: string;
}
