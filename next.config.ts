import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "ioredis"],
  poweredByHeader: false,
};

export default nextConfig;
