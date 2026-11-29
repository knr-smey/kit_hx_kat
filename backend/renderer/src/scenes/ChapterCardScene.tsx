import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BRAND } from "../brand";
import { KANTUMRUY_PRO_FONT_FAMILY } from "../fonts";
import { CaptionOverlay } from "./CaptionOverlay";
import type { ScriptSceneProps } from "./types";

export function ChapterCardScene({ visualText, captions, format }: ScriptSceneProps) {
  const frame = useCurrentFrame();
  const barWidth = interpolate(frame, [0, 20], [0, 120], { extrapolateRight: "clamp" });
  const opacity = interpolate(frame, [0, 15], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.navy,
        alignItems: "center",
        justifyContent: "center",
        opacity,
      }}
    >
      <div style={{ width: barWidth, height: 8, background: BRAND.yellow, marginBottom: 32, borderRadius: 4 }} />
      <div
        style={{
          fontFamily: KANTUMRUY_PRO_FONT_FAMILY,
          fontWeight: 700,
          color: BRAND.white,
          fontSize: format === "short-9-16" ? 58 : 64,
          textAlign: "center",
          maxWidth: "80%",
        }}
      >
        {visualText ?? ""}
      </div>
      <CaptionOverlay captions={captions} format={format} />
    </AbsoluteFill>
  );
}
