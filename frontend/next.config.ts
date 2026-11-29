import type { NextConfig } from "next";

/**
 * Where the Python (FastAPI) backend lives. The browser only ever talks to
 * this Next.js app; /api, /uploads and /renders are proxied to the backend,
 * so the anonymous-user cookie stays same-origin and no CORS setup is needed.
 *
 * Read at build time (rewrites are compiled into the build), so set it when
 * running `next build` / building the Docker image.
 */
const BACKEND_URL = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  // Self-contained server bundle for Docker / any Node host.
  output: "standalone",
  experimental: {
    // Proxied request bodies are buffered up to this size (default 10MB).
    // Voice uploads can be up to 200MB (see backend LIMITS_BYTES).
    proxyClientMaxBodySize: "210mb",
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` },
      { source: "/uploads/:path*", destination: `${BACKEND_URL}/uploads/:path*` },
      { source: "/renders/:path*", destination: `${BACKEND_URL}/renders/:path*` },
    ];
  },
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
