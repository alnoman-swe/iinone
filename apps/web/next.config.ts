import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Client uploads (10 MB per file) travel through a server action, which is
  // capped at 1 MB by default. The extra room is the multipart overhead.
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
};

export default nextConfig;
