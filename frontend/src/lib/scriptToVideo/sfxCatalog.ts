import type { VisualKind } from "./parseScript";

export type SfxId = "whoosh" | "pop" | "ding" | "typewriter";

export const SFX_FILES: Record<SfxId, string> = {
  whoosh: "sfx/whoosh.mp3",
  pop: "sfx/pop.mp3",
  ding: "sfx/ding.mp3",
  typewriter: "sfx/typewriter.mp3",
};

export const DEFAULT_MUSIC_TRACK = {
  id: "soft-pad-loop",
  label: "Soft ambient pad (placeholder)",
  publicPath: "music/soft-pad-loop.mp3",
};

export const MIN_SFX_GAP_SECONDS = 3;

/** Which SFX, if any, a scene's visual kind should trigger at its start. */
export function sfxForSceneKind(kind: VisualKind, isHook: boolean): SfxId | null {
  if (isHook || kind === "chapter-card") return "whoosh";
  if (kind === "timeline") return "pop";
  if (kind === "end-card") return "ding";
  return null;
}
