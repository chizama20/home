// The Content-Security-Policy that src/proxy.ts sets on every page response
// (Next guide 02-guides/content-security-policy.md). Pure so it can be tested.
//
// Scripts: a per-request nonce + 'strict-dynamic'. Next reads the nonce from
// this header and stamps it on its own scripts; next-themes gets it through
// the root layout.
// Styles: 'unsafe-inline' and no nonce. Base UI renders style="" attributes,
// which nonces can't cover, and a nonce in style-src would switch
// 'unsafe-inline' off (PLAN.md §11, Dec 24).
//
// The browser talks to Convex directly: the client over https + wss to
// NEXT_PUBLIC_CONVEX_URL, resident files over POST to the Convex site URL
// (shown from a blob: URL; PDFs in a blob: iframe). Sign-in goes through
// same-origin /api/auth; Google OAuth is a full-page navigation, which CSP
// doesn't restrict. Fonts are self-hosted by next/font.

export type CspOptions = {
  nonce: string;
  isDev: boolean;
  convexUrl: string | undefined;
  convexSiteUrl: string | undefined;
};

// Wildcards are a dev-only convenience; production names its deployment.
const DEV_FALLBACK_CLOUD = "https://*.convex.cloud";
const DEV_FALLBACK_SITE = "https://*.convex.site";

function origin(url: string | undefined, name: string, isDev: boolean, fallback: string): string {
  if (url) return new URL(url).origin;
  if (isDev) return fallback;
  throw new Error(`${name} must be set in production (Content-Security-Policy connect-src).`);
}

export function buildCsp({ nonce, isDev, convexUrl, convexSiteUrl }: CspOptions): string {
  const cloud = origin(convexUrl, "NEXT_PUBLIC_CONVEX_URL", isDev, DEV_FALLBACK_CLOUD);
  const site = origin(convexSiteUrl, "NEXT_PUBLIC_CONVEX_SITE_URL", isDev, DEV_FALLBACK_SITE);
  const socket = cloud.replace(/^https:/, "wss:");

  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    // React uses eval in dev to rebuild server error stacks.
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])],
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "blob:", "data:"],
    ["font-src", "'self'"],
    ["connect-src", "'self'", cloud, socket, site],
    ["frame-src", "blob:"],
    ["object-src", "'none'"],
    ["base-uri", "'none'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    // Dev runs on http://localhost.
    ...(isDev ? [] : [["upgrade-insecure-requests"] as [string]]),
  ];
  return directives.map((parts) => parts.join(" ")).join("; ");
}
