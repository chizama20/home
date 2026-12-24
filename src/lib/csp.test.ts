import { describe, expect, test } from "vitest";
import { buildCsp } from "./csp";

const CLOUD = "https://happy-otter-123.convex.cloud";
const SITE = "https://happy-otter-123.convex.site";
const NONCE = "bm9uY2UtdmFsdWU=";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split("; ").map((part) => {
      const [name, ...values] = part.split(" ");
      return [name, values];
    }),
  );
}

const prod = () => buildCsp({ nonce: NONCE, isDev: false, convexUrl: CLOUD, convexSiteUrl: SITE });
const dev = () => buildCsp({ nonce: NONCE, isDev: true, convexUrl: CLOUD, convexSiteUrl: SITE });

describe("buildCsp", () => {
  test("production policy, exactly", () => {
    expect(prod()).toBe(
      "default-src 'self'; " +
        `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'; ` +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' blob: data:; " +
        "font-src 'self'; " +
        `connect-src 'self' ${CLOUD} wss://happy-otter-123.convex.cloud ${SITE}; ` +
        "frame-src blob:; " +
        "object-src 'none'; " +
        "base-uri 'none'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'; " +
        "upgrade-insecure-requests",
    );
  });

  test("the nonce is in script-src and nowhere else", () => {
    const d = directives(prod());
    expect(d.get("script-src")).toContain(`'nonce-${NONCE}'`);
    expect(d.get("script-src")).toContain("'strict-dynamic'");
    expect(prod().split(`'nonce-${NONCE}'`)).toHaveLength(2);
    // A nonce in style-src would switch 'unsafe-inline' off.
    expect(d.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
  });

  test("Convex origins come from the URLs; wss is the cloud host", () => {
    const connect = directives(
      buildCsp({
        nonce: NONCE,
        isDev: false,
        convexUrl: `${CLOUD}/some/path`,
        convexSiteUrl: `${SITE}/`,
      }),
    ).get("connect-src");
    expect(connect).toEqual(["'self'", CLOUD, "wss://happy-otter-123.convex.cloud", SITE]);
  });

  test("production never uses a wildcard and throws without the URLs", () => {
    expect(prod()).not.toContain("*");
    expect(() =>
      buildCsp({ nonce: NONCE, isDev: false, convexUrl: undefined, convexSiteUrl: SITE }),
    ).toThrow(/NEXT_PUBLIC_CONVEX_URL/);
    expect(() =>
      buildCsp({ nonce: NONCE, isDev: false, convexUrl: CLOUD, convexSiteUrl: undefined }),
    ).toThrow(/NEXT_PUBLIC_CONVEX_SITE_URL/);
  });

  test("production has no unsafe-eval", () => {
    expect(prod()).not.toContain("'unsafe-eval'");
  });

  test("dev adds unsafe-eval and drops upgrade-insecure-requests", () => {
    const d = directives(dev());
    expect(d.get("script-src")).toEqual(["'self'", `'nonce-${NONCE}'`, "'strict-dynamic'", "'unsafe-eval'"]);
    expect(d.has("upgrade-insecure-requests")).toBe(false);
    expect(directives(prod()).has("upgrade-insecure-requests")).toBe(true);
  });

  test("dev falls back to Convex wildcards when the URLs are unset", () => {
    const connect = directives(
      buildCsp({ nonce: NONCE, isDev: true, convexUrl: undefined, convexSiteUrl: undefined }),
    ).get("connect-src");
    expect(connect).toEqual(["'self'", "https://*.convex.cloud", "wss://*.convex.cloud", "https://*.convex.site"]);
  });
});
