import type { NextConfig } from "next";

// Security headers (docs/step-10-phase0-research.md §9; Next guides
// 02-guides/content-security-policy.md and next-config-js/headers.md).
//
// The browser talks to Convex directly: queries over a websocket to
// NEXT_PUBLIC_CONVEX_URL (https + wss). Sign-in goes through same-origin
// /api/auth (src/proxy.ts); Google OAuth is a full-page navigation to the
// Convex site URL, which CSP doesn't restrict. Fonts are self-hosted by
// next/font, and no page loads third-party scripts or images.
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const convexOrigins = convexUrl
  ? [new URL(convexUrl).origin, new URL(convexUrl).origin.replace(/^https:/, "wss:")]
  : ["https://*.convex.cloud", "wss://*.convex.cloud"];
// The Convex site origin serves POST /resident-files (Step 10b): resident
// documents are fetched with the bearer token and shown from a blob: URL.
const convexSiteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
const convexSiteOrigin = convexSiteUrl ? new URL(convexSiteUrl).origin : "https://*.convex.site";
const isDev = process.env.NODE_ENV === "development";

function policy(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}

// Enforced now: directives no page relies on breaking, so nothing the app
// does can be blocked by them.
const enforcedCsp = policy({
  "frame-ancestors": ["'none'"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
});

// The full policy, report-only until it has been click-tested in a browser
// (sign-in with password and Google, an org page's live data) with no
// violations in the console; then move it into Content-Security-Policy.
// 'unsafe-inline' scripts because Next's inline bootstrap scripts need it
// without per-request nonces (nonces would need src/proxy.ts and dynamic
// rendering everywhere).
const reportOnlyCsp = policy({
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "blob:", "data:"],
  "font-src": ["'self'"],
  "connect-src": ["'self'", ...convexOrigins, convexSiteOrigin],
  // The document viewer's PDF iframe (a blob: URL built with an
  // allow-listed type, §5.3).
  "frame-src": ["blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  ...(isDev ? {} : { "upgrade-insecure-requests": [] }),
});

const securityHeaders = [
  { key: "Content-Security-Policy", value: enforcedCsp },
  { key: "Content-Security-Policy-Report-Only", value: reportOnlyCsp },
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
