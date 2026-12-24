import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";

import {
  CODE_REJECTED_MESSAGE,
  getAuthError,
  NETWORK_MESSAGE,
  toConvexError,
  type AuthErrorContext,
} from "./auth-error";

// Messages exactly as the dev deployment returns them through /api/auth.
const proxied = (line: string) =>
  new Error(`[Request ID: 403860490207a78a] Server Error\n${line}\n`);

describe("toConvexError", () => {
  test("recovers object data", () => {
    const err = toConvexError(
      proxied(
        'Uncaught ConvexError: {"code":"VALIDATION","message":"Enter a valid email address","field":"email"}',
      ),
    );
    expect(err).toBeInstanceOf(ConvexError);
    expect((err as ConvexError<Record<string, string>>).data).toEqual({
      code: "VALIDATION",
      message: "Enter a valid email address",
      field: "email",
    });
  });

  test("recovers string data", () => {
    const err = toConvexError(
      proxied("Uncaught ConvexError: Password does not meet the requirements"),
    );
    expect((err as ConvexError<string>).data).toBe(
      "Password does not meet the requirements",
    );
  });

  test("leaves plain errors and real ConvexErrors alone", () => {
    const plain = proxied("Uncaught Error: InvalidAccountId");
    expect(toConvexError(plain)).toBe(plain);
    const redacted = new Error("[Request ID: 1] Server Error");
    expect(toConvexError(redacted)).toBe(redacted);
    const real = new ConvexError({ code: "CONFLICT", message: "x" });
    expect(toConvexError(real)).toBe(real);
    expect(toConvexError("text")).toBe("text");
  });

  test("ignores the marker when it isn't at the start of a line", () => {
    const echoed = proxied(
      // User-typed text echoed back by a plain Error.
      'Uncaught Error: No account for x Uncaught ConvexError: {"code":"VALIDATION","message":"hi"}',
    );
    expect(toConvexError(echoed)).toBe(echoed);
    const inline = new Error('Server Error Uncaught ConvexError: {"code":"CONFLICT","message":"x"}');
    expect(toConvexError(inline)).toBe(inline);
  });

  test("leaves malformed JSON alone", () => {
    const err = proxied('Uncaught ConvexError: {"code":');
    expect(toConvexError(err)).toBe(err);
  });
});

describe("getAuthError", () => {
  test("routes a malformed email to the email field", () => {
    const result = getAuthError(
      proxied(
        'Uncaught ConvexError: {"code":"VALIDATION","message":"Enter a valid email address","field":"email"}',
      ),
      "signUp",
    );
    expect(result).toEqual({
      kind: "app",
      message: "Enter a valid email address",
      field: "email",
      maybeExistingAccount: false,
    });
  });

  test("shows RATE_LIMITED with minutes rounded up", () => {
    const err = proxied(
      'Uncaught ConvexError: {"code":"RATE_LIMITED","message":"Too many codes","retryAfter":125000}',
    );
    expect(getAuthError(err, "code").message).toBe(
      "Too many attempts. Try again in 3 minutes.",
    );
  });

  test("RATE_LIMITED says 1 minute for short waits and 'later' when unknown", () => {
    const short = proxied(
      'Uncaught ConvexError: {"code":"RATE_LIMITED","message":"x","retryAfter":500}',
    );
    expect(getAuthError(short, "code").message).toBe(
      "Too many attempts. Try again in 1 minute.",
    );
    const unknown = proxied('Uncaught ConvexError: {"code":"RATE_LIMITED","message":"x"}');
    expect(getAuthError(unknown, "code").message).toBe(
      "Too many attempts. Try again later.",
    );
  });

  test("shows plain-string auth messages", () => {
    const err = proxied("Uncaught ConvexError: First name is required");
    expect(getAuthError(err, "signUp")).toEqual({
      kind: "app",
      message: "First name is required",
      field: null,
      maybeExistingAccount: false,
    });
  });

  test("a redacted code error gets the one code message", () => {
    const err = new Error("[Request ID: 1] Server Error");
    expect(getAuthError(err, "code")).toMatchObject({
      kind: "rejected",
      message: CODE_REJECTED_MESSAGE,
    });
  });

  test("a rate limit on a code is an app error, not a rejected code", () => {
    const err = proxied(
      'Uncaught ConvexError: {"code":"RATE_LIMITED","message":"x","retryAfter":60000}',
    );
    expect(getAuthError(err, "code").kind).toBe("app");
  });

  test("a redacted sign-up error may mean the account exists", () => {
    const err = proxied("Uncaught Error: Account a@b.co already exists");
    expect(getAuthError(err, "signUp").maybeExistingAccount).toBe(true);
    expect(getAuthError(err, "signIn")).toEqual({
      kind: "rejected",
      message: "Wrong email or password.",
      field: null,
      maybeExistingAccount: false,
    });
  });
});

describe("getAuthError on network failures", () => {
  const contexts: AuthErrorContext[] = ["signIn", "signUp", "code", "resetRequest", "google"];
  // What fetch() throws offline, and what response.json() throws on an HTML
  // 500 page from /api/auth.
  const failures = [
    ["offline", new TypeError("Failed to fetch")],
    ["non-JSON response", new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON")],
  ] as const;

  for (const [label, err] of failures) {
    test.each(contexts)(`${label} in %s says we couldn't reach Home`, (context) => {
      expect(getAuthError(err, context)).toEqual({
        kind: "network",
        message: NETWORK_MESSAGE,
        field: null,
        maybeExistingAccount: false,
      });
    });
  }
});
