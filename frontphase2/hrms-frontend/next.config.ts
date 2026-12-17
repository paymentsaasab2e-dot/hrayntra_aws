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
  ...(embedBasePath
    ? {
        basePath: embedBasePath,
        assetPrefix: embedBasePath,
      }
    : {}),
  // Phase 2 same-origin rewrite (/hrms-app) + direct localhost embeds
  allowedDevOrigins: ['127.0.0.1', 'localhost', 'localhost:3001', '127.0.0.1:3001'],
  // Friendly aliases so /hrms/holidays etc. do not 404 inside the embed.
  async redirects() {
    return [
      { source: '/holidays', destination: '/time-off', permanent: false },
      { source: '/holiday', destination: '/time-off', permanent: false },
      { source: '/shifts', destination: '/roster', permanent: false },
      { source: '/shift', destination: '/roster', permanent: false },
      { source: '/employee', destination: '/employees', permanent: false },
      { source: '/org', destination: '/org-structure', permanent: false },
      { source: '/orgchart', destination: '/org-chart', permanent: false },
      { source: '/exit', destination: '/my-exit', permanent: false },
      { source: '/separation', destination: '/separations', permanent: false },
    ];
  },
};

export default nextConfig;
