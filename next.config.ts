import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    preloadEntriesOnStart: false,
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["better-sqlite3", "sharp"],
};

export default function config(phase: string): NextConfig {
  return {
    ...nextConfig,
    // Keep production builds from replacing files served by the running dev server.
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  };
}
