import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { RenderSceneSpec, ScriptToVideoCompositionProps } from "@/remotion/scriptToVideo/ScriptToVideoComposition";
import type { VisualKind } from "../parseScript";
import { FORMAT_DIMENSIONS, type UploadedAsset, type VideoFormat } from "../types";
import type { ScenePlan } from "./buildScenePlan";

const FPS = 30;
const ENTRY_POINT = path.join(process.cwd(), "src", "remotion", "scriptToVideo", "index.ts");

const KIND_TO_RENDER_KIND: Record<VisualKind, RenderSceneSpec["kind"]> = {
  map: "map",
  timeline: "timeline",
  "ken-burns-image": "ken-burns-image",
  "chapter-card": "chapter-card",
  "end-card": "end-card",
  generic: "ken-burns-image",
};

export interface RenderVideoOptions {
  scenePlan: ScenePlan;
  mixedAudioWavPath: string;
  images: UploadedAsset[];
  format: VideoFormat;
  publicRoot: string;
  workDir: string;
  outPath: string;
  onProgress?: (percent: number) => void;
}

/** Stages assets into a per-render public dir so staticFile() can resolve
 * local fonts, uploaded images, and the mixed audio during rendering. */
async function stageRenderAssets(options: RenderVideoOptions): Promise<{ imagePaths: string[] }> {
  await mkdir(path.join(options.workDir, "fonts"), { recursive: true });
  await mkdir(path.join(options.workDir, "images"), { recursive: true });

  await copyFile(
    path.join(options.publicRoot, "fonts", "KantumruyPro-Variable.ttf"),
    path.join(options.workDir, "fonts", "KantumruyPro-Variable.ttf")
  );
  await copyFile(
    path.join(options.publicRoot, "fonts", "Montserrat-Variable.ttf"),
    path.join(options.workDir, "fonts", "Montserrat-Variable.ttf")
  );
  await copyFile(options.mixedAudioWavPath, path.join(options.workDir, "mixed.wav"));

  const imagePaths: string[] = [];
  for (let i = 0; i < options.images.length; i++) {
    const ext = path.extname(options.images[i].publicPath) || ".jpg";
    const dest = `images/${i}${ext}`;
    await copyFile(
      path.join(options.publicRoot, options.images[i].publicPath),
      path.join(options.workDir, dest)
    );
    imagePaths.push(dest);
  }
  return { imagePaths };
}

function buildSceneSpecs(scenePlan: ScenePlan, imagePaths: string[]): RenderSceneSpec[] {
  let nextImageIndex = 0;
  return scenePlan.scenes.map((scene) => {
    const kind = KIND_TO_RENDER_KIND[scene.kind];
    const startFrame = Math.round(scene.startSeconds * FPS);
    const durationInFrames = Math.max(1, Math.round((scene.endSeconds - scene.startSeconds) * FPS));

    let imageSrc: string | undefined;
    if (kind === "ken-burns-image" && imagePaths.length > 0) {
      imageSrc = imagePaths[nextImageIndex % imagePaths.length];
      nextImageIndex++;
    }

    return {
      kind,
      startFrame,
      durationInFrames,
      year: scene.year,
      visualText: scene.visualRaw,
      imageSrc,
      captions: scene.captions.map((c) => ({
        text: c.text,
        startFrame: Math.round((c.startSeconds - scene.startSeconds) * FPS),
        endFrame: Math.round((c.endSeconds - scene.startSeconds) * FPS),
      })),
    };
  });
}

export async function renderVideo(options: RenderVideoOptions): Promise<void> {
  const { imagePaths } = await stageRenderAssets(options);
  const scenes = buildSceneSpecs(options.scenePlan, imagePaths);
  const { width, height } = FORMAT_DIMENSIONS[options.format];

  const compositionProps: ScriptToVideoCompositionProps = {
    format: options.format,
    width,
    height,
    scenes,
    audioSrc: "mixed.wav",
  };

  const bundleLocation = await bundle({
    entryPoint: ENTRY_POINT,
    publicDir: options.workDir,
  });

  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: "ScriptToVideo",
    inputProps: compositionProps,
  });

  await renderMedia({
    composition,
    serveUrl: bundleLocation,
    codec: "h264",
    outputLocation: options.outPath,
    inputProps: compositionProps,
    onProgress: ({ progress }) => {
      options.onProgress?.(Math.round(progress * 100));
    },
  });
}
