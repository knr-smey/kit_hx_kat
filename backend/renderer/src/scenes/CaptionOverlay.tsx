import { useCurrentFrame } from "remotion";
import { BRAND } from "../brand";
import { KANTUMRUY_PRO_FONT_FAMILY } from "../fonts";
import type { LocalCaption, ScriptSceneProps } from "./types";

export function CaptionOverlay({
  captions,
  format,
}: {
  captions: LocalCaption[];
  format: ScriptSceneProps["format"];
}) {
  const frame = useCurrentFrame();
  const active = captions.find((c) => frame >= c.startFrame && frame < c.endFrame);
  if (!active) return null;

  const isShort = format === "short-9-16";

  return (
    <div
      style={{
        position: "absolute",
        left: isShort ? 60 : 96,
        right: isShort ? 60 : 96,
        bottom: isShort ? 1920 - 1635 : 90,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: BRAND.navy,
          color: BRAND.white,
          fontFamily: KANTUMRUY_PRO_FONT_FAMILY,
          fontWeight: 700,
          fontSize: isShort ? 56 : 48,
          lineHeight: 1.3,
          padding: "14px 28px",
          borderRadius: 14,
          textAlign: "center",
          textShadow: `0 2px 6px ${BRAND.shadow}`,
          maxWidth: "90%",
        }}
      >
        {active.text}
      </div>
    </div>
  );
}
