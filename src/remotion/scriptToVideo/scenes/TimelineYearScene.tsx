import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../brand";
import { KANTUMRUY_PRO_FONT_FAMILY, MONTSERRAT_FONT_FAMILY } from "../fonts";
import { CaptionOverlay } from "./CaptionOverlay";
import type { ScriptSceneProps } from "./types";

export function TimelineYearScene({ year, visualText, captions, format }: ScriptSceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const popScale = spring({ frame, fps, config: { damping: 10, stiffness: 120 } });
  const barProgress = interpolate(frame, [0, 40], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.navy, alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          width: "70%",
          height: 6,
          background: "rgba(255,255,255,0.15)",
          borderRadius: 3,
          position: "relative",
          marginBottom: 48,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            height: "100%",
            width: `${barProgress * 100}%`,
            background: BRAND.yellow,
            borderRadius: 3,
          }}
        />
      </div>
      {year && (
        <div
          style={{
            fontFamily: MONTSERRAT_FONT_FAMILY,
            fontWeight: 800,
            color: BRAND.yellow,
            fontSize: format === "short-9-16" ? 120 : 140,
            transform: `scale(${Math.min(popScale, 1.1)})`,
          }}
        >
          {year}
        </div>
      )}
      {visualText && (
        <div
          style={{
            marginTop: 24,
            fontFamily: KANTUMRUY_PRO_FONT_FAMILY,
            fontWeight: 700,
            color: BRAND.white,
            fontSize: format === "short-9-16" ? 44 : 40,
            textAlign: "center",
            maxWidth: "80%",
          }}
        >
          {visualText}
        </div>
      )}
      <CaptionOverlay captions={captions} format={format} />
    </AbsoluteFill>
  );
}
