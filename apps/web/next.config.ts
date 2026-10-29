import type { NextConfig } from "next";

// One .env at the repo root serves both apps.
try {
  process.loadEnvFile("../../.env");
} catch {}

const nextConfig: NextConfig = {
  // Client uploads (10 MB per file) travel through a server action, which is
  // capped at 1 MB by default. The extra room is the multipart overhead.
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
  // The browser only ever talks to this origin; /api/* goes on to Nest, so the
  // session cookie stays first-party. An array means afterFiles: route handlers
  // still under src/app/api/ win until they move.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_URL}/api/:path*` }];
  },
};

export default nextConfig;
