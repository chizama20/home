import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";

import { CODE_REJECTED_MESSAGE, getAuthError, toConvexError } from "./auth-error";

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
      message: "First name is required",
      field: null,
      maybeExistingAccount: false,
    });
  });

  test("a redacted code error gets the one code message", () => {
    const err = new Error("[Request ID: 1] Server Error");
    expect(getAuthError(err, "code").message).toBe(CODE_REJECTED_MESSAGE);
  });

  test("a redacted sign-up error may mean the account exists", () => {
    const err = proxied("Uncaught Error: Account a@b.co already exists");
    expect(getAuthError(err, "signUp").maybeExistingAccount).toBe(true);
    expect(getAuthError(err, "signIn")).toEqual({
      message: "Wrong email or password.",
      field: null,
      maybeExistingAccount: false,
    });
  });
});
