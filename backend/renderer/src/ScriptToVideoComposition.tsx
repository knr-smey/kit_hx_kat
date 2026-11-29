import { useEffect, useState } from "react";
import { AbsoluteFill, Audio, continueRender, delayRender, Sequence, staticFile } from "remotion";
import type { VideoFormat } from "@/lib/scriptToVideo/types";
import { ensureScriptToVideoFontsLoaded } from "./fonts";
import { ChapterCardScene } from "./scenes/ChapterCardScene";
import { EndCardScene } from "./scenes/EndCardScene";
import { KenBurnsImageScene } from "./scenes/KenBurnsImageScene";
import { MapPinScene } from "./scenes/MapPinScene";
import { TimelineYearScene } from "./scenes/TimelineYearScene";
import type { LocalCaption } from "./scenes/types";

export interface RenderSceneSpec {
  kind: "map" | "timeline" | "ken-burns-image" | "chapter-card" | "end-card";
  startFrame: number;
  durationInFrames: number;
  year?: number;
  visualText?: string;
  /** staticFile()-relative path within the render's public dir, e.g. "images/0.jpg" */
  imageSrc?: string;
  captions: LocalCaption[];
}

export interface ScriptToVideoCompositionProps extends Record<string, unknown> {
  format: VideoFormat;
  width: number;
  height: number;
  scenes: RenderSceneSpec[];
  /** staticFile()-relative path within the render's public dir, e.g. "mixed.wav" */
  audioSrc?: string;
}

const SCENE_COMPONENTS = {
  map: MapPinScene,
  timeline: TimelineYearScene,
  "ken-burns-image": KenBurnsImageScene,
  "chapter-card": ChapterCardScene,
  "end-card": EndCardScene,
};

export function ScriptToVideoComposition({
  format,
  width,
  height,
  scenes,
  audioSrc,
}: ScriptToVideoCompositionProps) {
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    const handle = delayRender("Loading local Khmer/Latin fonts");
    ensureScriptToVideoFontsLoaded()
      .then(() => {
        setFontsReady(true);
        continueRender(handle);
      })
      .catch((err) => {
        console.error("Font loading failed:", err);
        continueRender(handle);
      });
  }, []);

  if (!fontsReady) {
    return <AbsoluteFill style={{ backgroundColor: "#0B1A33" }} />;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: "#0B1A33" }}>
      {audioSrc && <Audio src={staticFile(audioSrc)} />}
      {scenes.map((scene, i) => {
        const SceneComponent = SCENE_COMPONENTS[scene.kind];
        return (
          <Sequence key={i} from={scene.startFrame} durationInFrames={scene.durationInFrames}>
            <SceneComponent
              format={format}
              width={width}
              height={height}
              durationInFrames={scene.durationInFrames}
              captions={scene.captions}
              year={scene.year}
              visualText={scene.visualText}
              imageSrc={scene.imageSrc}
              isHook={i === 0}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
