/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@avantra/shared"],
  images: { unoptimized: true },
  // The chits PDF reads its fonts from disk (lib/server/chits.ts).
  outputFileTracingIncludes: { "/admin/wall/chits.pdf": ["./assets/fonts/*.ttf"], "/admin/export/final-teams.pdf": ["./assets/fonts/*.ttf"] },
  redirects: async () => [
    {
      source: "/venue",
      destination: "/about#venue",
      permanent: true,
    },
    {
      source: "/organizers",
      destination: "/about#committee",
      permanent: true,
    },
  ],
  // No other site may show our pages in a frame (clickjacking on /admin). We embed Google's form, not the reverse.
  headers: () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      ],
    },
  ],
};

module.exports = nextConfig;
