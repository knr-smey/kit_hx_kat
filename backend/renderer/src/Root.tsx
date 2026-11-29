import { Composition } from "remotion";
import { ScriptToVideoComposition, type ScriptToVideoCompositionProps } from "./ScriptToVideoComposition";

const FPS = 30;

// A minimal default so the Remotion Studio / CLI can preview this
// composition standalone; the real render always passes full `defaultProps`
// via renderMedia()'s inputProps.
const defaultProps: ScriptToVideoCompositionProps = {
  format: "long-16-9",
  width: 1920,
  height: 1080,
  scenes: [],
};

type NoSchema = Record<string, unknown> & { _def: unknown; _input: unknown };

export function ScriptToVideoRoot() {
  return (
    <Composition<NoSchema, ScriptToVideoCompositionProps>
      id="ScriptToVideo"
      component={ScriptToVideoComposition}
      fps={FPS}
      width={defaultProps.width}
      height={defaultProps.height}
      durationInFrames={150}
      defaultProps={defaultProps}
      calculateMetadata={async ({ props }) => ({
        width: props.width,
        height: props.height,
        durationInFrames: Math.max(
          1,
          ...props.scenes.map((s) => s.startFrame + s.durationInFrames)
        ),
      })}
    />
  );
}
