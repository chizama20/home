import { ConvexError } from "convex/values";

// Error codes shared with the client error mapper (PLAN.md §5).
export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "ORG_INACTIVE",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
] as const;

export type AppErrorCode = (typeof ERROR_CODES)[number];

// Form inputs a VALIDATION/CONFLICT error can point at, so forms route errors
// by field instead of by message text.
export type AppErrorField = "name" | "slug" | "timezone" | "address" | "note";

export type AppErrorData = {
  code: AppErrorCode;
  message: string;
  field?: AppErrorField;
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
