import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BRAND } from "../brand";
import { KANTUMRUY_PRO_FONT_FAMILY } from "../fonts";
import { CaptionOverlay } from "./CaptionOverlay";
import type { ScriptSceneProps } from "./types";

export function MapPinScene({ visualText, captions, format }: ScriptSceneProps) {
  const frame = useCurrentFrame();
  const pulse = interpolate(frame % 40, [0, 20, 40], [1, 1.4, 1]);
  const pinOpacity = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.navy }}>
      <AbsoluteFill
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
        }}
      />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: pinOpacity }}>
        <div style={{ position: "relative", width: 40, height: 40 }}>
          <div
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: BRAND.yellow,
              transform: `scale(${pulse})`,
              opacity: 0.35,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 8,
              borderRadius: "50%",
              background: BRAND.yellow,
            }}
          />
        </div>
        {visualText && (
          <div
            style={{
              marginTop: 32,
              fontFamily: KANTUMRUY_PRO_FONT_FAMILY,
              fontWeight: 700,
              color: BRAND.white,
              fontSize: format === "short-9-16" ? 44 : 40,
              textAlign: "center",
            }}
          >
            {visualText}
          </div>
        )}
      </AbsoluteFill>
      <CaptionOverlay captions={captions} format={format} />
    </AbsoluteFill>
  );
}
