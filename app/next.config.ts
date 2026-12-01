import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["ethers"],
  outputFileTracingIncludes: {
    "/*": ["./scripts/**/*", "./vendor/protocol/**/*"],
  },
  /** Morpho, Steakhouse and Lighter are Robinhood Chain only. On Elysium those screens go back to the portfolio. */
  async redirects() {
    // The app is now the perps testnet: the old wallet screens go to the trade screen.
    return [
      "/supply",
      "/supply/:path*",
      "/vault",
      "/vault/:path*",
      "/margin",
      "/send",
      "/swap",
      "/bridge",
      "/receive",
      "/activity",
      "/sign",
      "/spend",
      "/settings",
    ].map((source) => ({
      source,
      destination: "/",
      permanent: false,
    }));
  },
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
