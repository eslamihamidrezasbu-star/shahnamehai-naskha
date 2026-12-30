import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/sw.js", headers: [
      { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'self'" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ] }];
  },
  devIndicators: false,
  env: {
    NEXT_PUBLIC_BOOKWORM_CHECKS: process.env.BOOKWORM_UPDATE_CHECKS === "off" ? "off" : "on",
    NEXT_PUBLIC_BOOKWORM_COMMIT: process.env.GITHUB_SHA?.slice(0, 8) ?? "",
  },
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: { root: process.cwd() },
};

export default nextConfig;
