import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { BRAND } from "../brand";
import { CaptionOverlay } from "./CaptionOverlay";
import type { ScriptSceneProps } from "./types";

export function KenBurnsImageScene({ imageSrc, durationInFrames, captions, format }: ScriptSceneProps) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, durationInFrames], [1, 1.12], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.navy, overflow: "hidden" }}>
      {imageSrc ? (
        <Img
          src={imageSrc.startsWith("http") ? imageSrc : staticFile(imageSrc)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${scale})`,
          }}
        />
      ) : (
        <AbsoluteFill
          style={{
            background: `linear-gradient(135deg, ${BRAND.navy}, #16284d)`,
          }}
        />
      )}
      <CaptionOverlay captions={captions} format={format} />
    </AbsoluteFill>
  );
}
