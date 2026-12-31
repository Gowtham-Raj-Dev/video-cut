/** @type {import('next').NextConfig} */

const isProd = process.env.NODE_ENV === "production";
const basePath = "";

const nextConfig = {
  output: "export",
  reactStrictMode: true,
  trailingSlash: true,
  // INSIDE_BASE_PATH is set only by codelove-parent-domain/scripts/build-inside.mjs, for the copy at codelove.in/products/videocut/.
  basePath: process.env.INSIDE_BASE_PATH || basePath,
  images: {
    unoptimized: true,
  },
  turbopack: {
    resolveAlias: {
      sharp: { browser: "./src/lib/empty-module.ts" },
      "onnxruntime-node": { browser: "./src/lib/empty-module.ts" },
    },
  },
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_SITE_URL: isProd
      ? "https://videocut.codelove.in"
      : "http://localhost:3000",
  },
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
