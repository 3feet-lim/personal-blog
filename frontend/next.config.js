/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true
};

const { PHASE_DEVELOPMENT_SERVER } = require("next/constants");

module.exports = (phase) => {
  const api = process.env.NEXT_PUBLIC_API_URL;
  if (phase !== PHASE_DEVELOPMENT_SERVER || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(api ?? "")) return nextConfig;
  return {
    trailingSlash: true,
    skipTrailingSlashRedirect: true,
    env: { NEXT_PUBLIC_API_URL: "" },
    async rewrites() { return [{ source: "/api/:path*", destination: `${api}/api/:path*` }]; }
  };
};
