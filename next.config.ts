import type { NextConfig } from "next";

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

export default nextConfig;
