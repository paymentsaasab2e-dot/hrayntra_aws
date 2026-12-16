import type { NextConfig } from "next";

/** When embedded under Phase 2 `/hrms-app`, assets must live under that prefix. */
const embedBasePath = String(process.env.HRMS_BASE_PATH || '').trim().replace(/\/$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@hryantra/ui'],
  devIndicators: false,
  typescript: {
    // Vendored module: don't block Phase 2 container start on strict UI type noise.
    ignoreBuildErrors: process.env.HRMS_STRICT_TYPES === '1' ? false : true,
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
