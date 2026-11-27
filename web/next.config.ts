import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Static redirects: a redirect() inside a page can't be validated during prerendering.
  async redirects() {
    return [
      { source: "/", destination: "/s3", permanent: false },
      { source: "/iam", destination: "/iam/users", permanent: false },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
