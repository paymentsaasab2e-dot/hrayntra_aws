import type { NextConfig } from "next";

/** When embedded under Phase 2 `/hrms-app`, assets must live under that prefix. */
const embedBasePath = String(process.env.HRMS_BASE_PATH || '').trim().replace(/\/$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@hryantra/ui'],
  // Keep this app's tracing root local — parent pnpm-lock was poisoning Next resolution.
  outputFileTracingRoot: process.cwd(),
  devIndicators: false,
  typescript: {
    // Vendored into Phase 2 — never block container start on UI type noise.
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  ...(embedBasePath
    ? {
        basePath: embedBasePath,
        assetPrefix: embedBasePath,
      }
    : {}),
  // Phase 2 same-origin rewrite (/hrms-app) + direct localhost embeds
  allowedDevOrigins: ['127.0.0.1', 'localhost', 'localhost:3001', '127.0.0.1:3001'],
};

export default nextConfig;
