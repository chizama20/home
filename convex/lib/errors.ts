import { ConvexError } from "convex/values";

// Error codes shared with the client error mapper (PLAN.md §5).
export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "ORG_INACTIVE",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  // The action needs a verified email (Step 5.1: accepting an invite).
  "EMAIL_UNVERIFIED",
  // Too many attempts; `retryAfter` says when trying again can succeed.
  "RATE_LIMITED",
] as const;

export type AppErrorCode = (typeof ERROR_CODES)[number];

// Form inputs a VALIDATION/CONFLICT error can point at, so forms route errors
// by field instead of by message text.
export type AppErrorField =
  | "name"
  | "slug"
  | "timezone"
  | "address"
  | "note"
  | "email"
  | "firstName"
  | "primaryHomeId"
  // Shift form (Step 6a) and the org's week start setting.
  | "homeId"
  | "memberId"
  | "date"
  | "startTime"
  | "endTime"
  | "endDate"
  | "weekStartDay"
  // A drop request's optional reason (Step 6c).
  | "reason"
  // The availability form (Step 7a): the weekly free hours and "Starts on".
  | "ranges"
  | "startsOn"
  // The time-off request form (Step 7b).
  | "startDate";

export type AppErrorData = {
  code: AppErrorCode;
  message: string;
  field?: AppErrorField;
  // RATE_LIMITED only: milliseconds until a retry can succeed. Absent when
  // unknown.
  retryAfter?: number;
};

// Usage: `throw appError("CONFLICT", "That URL is taken", "slug")`.
// Pass `field` only when the error is about one form input.
export function appError(
  code: AppErrorCode,
  message: string,
  field?: AppErrorField,
): ConvexError<AppErrorData> {
  return new ConvexError(
    field === undefined ? { code, message } : { code, message, field },
  );
}

// Usage: `throw rateLimitedError("Too many codes...", status.retryAfter)`
// with the `retryAfter` from rateLimiter.limit.
export function rateLimitedError(
  message: string,
  retryAfter: number | undefined,
): ConvexError<AppErrorData> {
  return new ConvexError(
    retryAfter === undefined
      ? { code: "RATE_LIMITED", message }
      : { code: "RATE_LIMITED", message, retryAfter },
  );
}
