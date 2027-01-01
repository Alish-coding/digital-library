import type { NextConfig } from "next";

const djangoOrigin = (process.env.DJANGO_ORIGIN ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const bodyLimitBytes = Number(process.env.DJANGO_UPLOAD_PROXY_LIMIT_BYTES ?? 51 * 1024 * 1024);
if (!Number.isSafeInteger(bodyLimitBytes) || bodyLimitBytes < 1) {
  throw new Error("DJANGO_UPLOAD_PROXY_LIMIT_BYTES must be a positive number of bytes.");
}

const config: NextConfig = {
  experimental: {
    // Leave room for multipart headers above the Sprint 1 file limit of 50 MiB.
    proxyClientMaxBodySize: bodyLimitBytes,
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${djangoOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default config;
