import { ConvexError } from "convex/values";
import {
  ERROR_CODES,
  type AppErrorCode,
  type AppErrorData,
  type AppErrorField,
} from "../../convex/lib/errors";

// Turns any thrown error into text that is safe and useful to show a person.
// Shared by every feature: org functions throw ConvexError({ code, message,
// field? }) (PLAN.md §5), while convex/auth.ts still throws
// ConvexError("plain string").

const GENERIC_MESSAGE = "Something went wrong. Try again.";

const CODE_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Your session has ended. Sign in again.",
  FORBIDDEN: "You don't have access to this.",
  ORG_INACTIVE: "This organization isn't active right now.",
  NOT_FOUND: "We couldn't find that. It may have been removed.",
  VALIDATION: "Check your entries and try again.",
  CONFLICT: "That conflicts with something that already exists.",
};

// Codes whose server message is written for the person using the app.
const USER_FACING_CODES: ReadonlySet<AppErrorCode> = new Set([
  "VALIDATION",
  "CONFLICT",
]);

// Every AppErrorField, so the check below breaks the build if one is added.
const ERROR_FIELDS: Record<AppErrorField, true> = {
  name: true,
  slug: true,
  timezone: true,
  address: true,
  note: true,
};

function isErrorCode(value: unknown): value is AppErrorCode {
  return (ERROR_CODES as readonly unknown[]).includes(value);
}

function isErrorField(value: unknown): value is AppErrorField {
  return typeof value === "string" && Object.hasOwn(ERROR_FIELDS, value);
}

function getAppError(err: unknown): AppErrorData | null {
  if (!(err instanceof ConvexError)) return null;
  const data: unknown = err.data;
  if (typeof data !== "object" || data === null) return null;
  const { code, message, field } = data as {
    code?: unknown;
    message?: unknown;
    field?: unknown;
  };
  if (!isErrorCode(code)) return null;
  return {
    code,
    message: typeof message === "string" ? message : "",
    ...(isErrorField(field) ? { field } : {}),
  };
}

// The app error code behind a thrown error, or null when it isn't an app
// error. For routing (e.g. a VALIDATION error to the one field a form has);
// show text from getErrorMessage, not from the code.
export function getErrorCode(err: unknown): AppErrorCode | null {
  return getAppError(err)?.code ?? null;
}

// The form input a server error is about, or null when it's about the whole
// form (or isn't an app error). Only user-facing codes carry a field.
export function getErrorField(err: unknown): AppErrorField | null {
  const appError = getAppError(err);
  if (appError === null || !USER_FACING_CODES.has(appError.code)) return null;
  return appError.field ?? null;
}

export function getErrorMessage(
  err: unknown,
  fallback: string = GENERIC_MESSAGE,
): string {
  const appError = getAppError(err);
  if (appError !== null) {
    if (USER_FACING_CODES.has(appError.code) && appError.message) {
      return appError.message;
    }
    return CODE_MESSAGES[appError.code];
  }
  // Plain-string ConvexErrors are deliberate, user-facing messages.
  if (err instanceof ConvexError && typeof err.data === "string" && err.data) {
    return err.data;
  }
  return fallback;
}
