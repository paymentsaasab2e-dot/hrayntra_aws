import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ['@hryantra/ui'],
  devIndicators: false,
  // Phase 2 same-origin rewrite (/hrms-app) + direct localhost embeds
  allowedDevOrigins: ['127.0.0.1', 'localhost', 'localhost:3001', '127.0.0.1:3001'],
};

export default nextConfig;
