import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // ffmpeg сжимает тяжёлые ролики перед разбором видеоряда. Это бинарник:
  // сборщик его не упаковывает, а на Vercel его надо явно взять с собой.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: {
    "/api/analyze": ["./node_modules/ffmpeg-static/ffmpeg*"],
  },
};

export default nextConfig;
