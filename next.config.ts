import type { NextConfig } from "next";

// Security headers (docs/step-10-phase0-research.md §9; Next guide
// 02-guides/content-security-policy.md). Content-Security-Policy is not set
// here: it carries a per-request nonce, so src/proxy.ts sets it
// (src/lib/csp.ts).
//
// Production must name its Convex deployment: the CSP's connect-src is built
// from these URLs and never falls back to a *.convex.cloud wildcard (dev only).
if (process.env.NODE_ENV === "production") {
  for (const name of ["NEXT_PUBLIC_CONVEX_URL", "NEXT_PUBLIC_CONVEX_SITE_URL"] as const) {
    if (!process.env[name]) throw new Error(`${name} must be set for a production build.`);
  }
}

const securityHeaders = [
  // Two years; no `preload` (a list submission that's hard to undo).
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
