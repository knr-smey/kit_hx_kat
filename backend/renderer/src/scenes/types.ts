import type { VideoFormat } from "@/lib/scriptToVideo/types";

export interface LocalCaption {
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface ScriptSceneProps {
  format: VideoFormat;
  width: number;
  height: number;
  durationInFrames: number;
  captions: LocalCaption[];
  year?: number;
  visualText?: string;
  /** public path (e.g. "uploads/<job>/image-0.jpg"), already resolved to staticFile() by the caller. */
  imageSrc?: string;
  isHook?: boolean;
}
