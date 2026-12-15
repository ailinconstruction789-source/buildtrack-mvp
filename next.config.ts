import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['@sparticuz/chromium', 'playwright-core'],
  outputFileTracingIncludes: {
    '/api/contracts/**': [
      './lib/contracts/templates/**/*',
      './node_modules/@fontsource/sarabun/files/sarabun-thai-400-normal.woff2',
      './node_modules/@fontsource/sarabun/files/sarabun-thai-700-normal.woff2',
      './node_modules/@fontsource/sarabun/files/sarabun-latin-400-normal.woff2',
      './node_modules/@fontsource/sarabun/files/sarabun-latin-700-normal.woff2',
    ],
  },
  experimental: {
    agentUpgrade: "security",
  },
  async headers() {
    return [{ source: '/customer-voices', headers: [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'Cache-Control', value: 'no-store' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ] }];
  },
};

export default nextConfig;
