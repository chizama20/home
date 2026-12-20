import { ConvexError, type Value } from "convex/values";

import { getErrorField, getErrorMessage } from "@/lib/errors";
import type { AppErrorField } from "../../../../convex/lib/errors";

// On Next.js, signIn() goes through the /api/auth route, which re-throws
// every server error as `new Error(message)` and drops ConvexError data
// (@convex-dev/auth nextjs/client.tsx, nextjs/server/proxy.ts). The data
// survives inside the message as "Uncaught ConvexError: <data>", e.g.
//   [Request ID: 1a2b] Server Error\nUncaught ConvexError: {"code":"VALIDATION",...}\n
// This turns that back into a ConvexError so src/lib/errors.ts can map it.
// Anything else (Convex Auth's own plain Errors, which production redacts
// to "Server Error") is returned unchanged and gets the caller's fallback.
const CONVEX_ERROR_LINE = /Uncaught ConvexError: (.+)$/m;

export function toConvexError(err: unknown): unknown {
  if (err instanceof ConvexError || !(err instanceof Error)) return err;
  const match = CONVEX_ERROR_LINE.exec(err.message);
  if (match === null) return err;
  const raw = match[1].trim();
  if (raw.startsWith("{")) {
    try {
      return new ConvexError(JSON.parse(raw) as Value);
    } catch {
      return err;
    }
  }
  return new ConvexError(raw);
}

// Wrong, expired or used-up codes all arrive as one redacted Error, so they
// share one message.
export const CODE_REJECTED_MESSAGE =
  "That code didn't work. Check it or send a new one.";

export type AuthErrorContext =
  | "signIn"
  | "signUp"
  | "code"
  | "resetRequest"
  | "google";

const FALLBACKS: Record<AuthErrorContext, string> = {
  signIn: "Wrong email or password.",
  signUp:
    "We couldn't create your account. If you already have one, sign in or reset your password.",
  code: CODE_REJECTED_MESSAGE,
  resetRequest: "We couldn't send a code. Try again.",
  google: "We couldn't sign you in with Google. Try again.",
};

export interface AuthError {
  message: string;
  // The input the error is about (e.g. a malformed email), or null when it's
  // about the whole form.
  field: AppErrorField | null;
  // Sign-up only: the error may mean the email already has an account, so
  // offer "Forgot password?".
  maybeExistingAccount: boolean;
}

export function getAuthError(err: unknown, context: AuthErrorContext): AuthError {
  const error = toConvexError(err);
  return {
    message: getErrorMessage(error, FALLBACKS[context]),
    field: getErrorField(error),
    // Convex Auth's "Account ... already exists" is a plain Error.
    maybeExistingAccount: context === "signUp" && !(error instanceof ConvexError),
  };
}
