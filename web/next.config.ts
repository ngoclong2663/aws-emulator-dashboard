import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Only for the container image (web/Dockerfile): a server with just the files it needs.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  cacheComponents: true,
  // Static redirects: a redirect() inside a page can't be validated during prerendering.
  async redirects() {
    return [{ source: "/iam", destination: "/iam/users", permanent: false }];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
      // Course lessons (features/course/content): `import.meta.glob("…/*.md", { query: "?raw" })` gives their text.
      "*.md": { condition: { query: "?raw" }, type: "text" },
    },
  },
};

export default nextConfig;
