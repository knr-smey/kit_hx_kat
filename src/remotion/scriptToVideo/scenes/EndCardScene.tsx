import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BRAND } from "../brand";
import { KANTUMRUY_PRO_FONT_FAMILY } from "../fonts";
import type { ScriptSceneProps } from "./types";

export function EndCardScene({ visualText, format }: ScriptSceneProps) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 15], [0, 1], { extrapolateRight: "clamp" });
  const pulse = 1 + 0.03 * Math.sin(frame / 10);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.navy,
        alignItems: "center",
        justifyContent: "center",
        opacity,
      }}
    >
      <div
        style={{
          fontFamily: KANTUMRUY_PRO_FONT_FAMILY,
          fontWeight: 700,
          color: BRAND.white,
          fontSize: format === "short-9-16" ? 52 : 56,
          textAlign: "center",
          maxWidth: "75%",
          lineHeight: 1.4,
        }}
      >
        {visualText ?? "អរគុណសម្រាប់ការទស្សនា"}
      </div>
      <div
        style={{
          marginTop: 28,
          width: 96,
          height: 96,
          borderRadius: "50%",
          border: `4px solid ${BRAND.yellow}`,
          transform: `scale(${pulse})`,
        }}
      />
    </AbsoluteFill>
  );
}
