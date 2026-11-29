import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // These pull in esbuild/native binaries and must be require()'d at
  // runtime by the API routes, not statically bundled by Turbopack/webpack.
  serverExternalPackages: [
    "@remotion/bundler",
    "@remotion/renderer",
    "@remotion/fonts",
    "@remotion/google-fonts",
    "esbuild",
    "ffmpeg-static",
    "ffprobe-static",
    "msedge-tts",
    "microsoft-cognitiveservices-speech-sdk",
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
