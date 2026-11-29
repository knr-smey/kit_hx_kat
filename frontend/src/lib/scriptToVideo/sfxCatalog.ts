/**
 * Built-in background music the Studio can preview. The backend
 * (backend/app/pipeline/sfx_catalog.py) owns the real catalog used for
 * mixing; keep the id and path here in sync with it.
 */
export const DEFAULT_MUSIC_TRACK = {
  id: "soft-pad-loop",
  label: "Soft ambient pad (placeholder)",
  publicPath: "music/soft-pad-loop.mp3",
};
