import { describe, expect, test } from "vitest";
import { safeRedirect, signInUrl } from "./safe-redirect";

const ORIGIN = "https://app.example.com";

describe("safeRedirect", () => {
  test.each([
    ["/", "/"],
    ["/acme/dash", "/acme/dash"],
    ["/invite/abc123", "/invite/abc123"],
    ["/acme/shifts?week=2026-12-14", "/acme/shifts?week=2026-12-14"],
    ["/acme/settings#homes", "/acme/settings#homes"],
    ["/invite/a.b-c_d", "/invite/a.b-c_d"],
    // Dot segments are resolved, staying on this origin.
    ["/acme/../admin/orgs", "/admin/orgs"],
    ["/%2F%2Fevil.com", "/%2F%2Fevil.com"],
  ])("keeps local path %s", (value, expected) => {
    expect(safeRedirect(value, ORIGIN)).toBe(expected);
  });

  test.each([
    // Not strings
    [undefined],
    [null],
    [42],
    [["/acme/dash"]],
    [{ toString: () => "/acme/dash" }],
    // Empty or not a path
    [""],
    ["acme/dash"],
    ["?redirectTo=/x"],
    ["#top"],
    [" /acme/dash"],
    // Absolute URLs and other schemes
    ["https://evil.com"],
    ["http://app.example.com/acme/dash"],
    ["https://app.example.com/acme/dash"],
    ["javascript:alert(1)"],
    ["data:text/html,<script>alert(1)</script>"],
    ["mailto:a@evil.com"],
    // Protocol-relative and backslash tricks
    ["//evil.com"],
    ["//evil.com/acme/dash"],
    ["///evil.com"],
    ["/\\evil.com"],
    ["\\\\evil.com"],
    ["/acme\\..\\..\\evil"],
    ["/acme/dash\\"],
    // Whitespace the URL parser strips, hiding "//"
    ["/\t/evil.com"],
    ["/\n/evil.com"],
    ["/\r\n/evil.com"],
    // Userinfo
    ["//user:pass@evil.com"],
    ["//app.example.com@evil.com"],
    // The sign-in page itself (loops back to "/")
    ["/auth"],
    ["/auth?redirectTo=/acme/dash"],
    ["/auth/"],
    ["/auth#x"],
  ])("rejects %j", (value) => {
    expect(safeRedirect(value, ORIGIN)).toBe("/");
  });

  test("keeps paths that only start with the word auth", () => {
    expect(safeRedirect("/authors", ORIGIN)).toBe("/authors");
  });

  test("works with an origin that has a port", () => {
    expect(safeRedirect("/acme/dash", "http://localhost:3000")).toBe("/acme/dash");
    expect(safeRedirect("//localhost:3001/x", "http://localhost:3000")).toBe("/");
  });
});

describe("signInUrl", () => {
  test("omits the param for the home page", () => {
    expect(signInUrl("/")).toBe("/auth");
  });

  test("encodes the path and query", () => {
    expect(signInUrl("/acme/shifts?week=1&home=2")).toBe(
      "/auth?redirectTo=%2Facme%2Fshifts%3Fweek%3D1%26home%3D2",
    );
  });

  test("round-trips through URLSearchParams and safeRedirect", () => {
    const path = "/invite/abc?x=1";
    const url = new URL(signInUrl(path), ORIGIN);
    expect(safeRedirect(url.searchParams.get("redirectTo"), ORIGIN)).toBe(path);
  });
});
