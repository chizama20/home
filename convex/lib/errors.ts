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
  // A new password (sign-up, reset; convex/auth.ts).
  | "password"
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
  | "startDate"
  // Punch time fields (Step 8a): an admin's clock-out, the person's "When
  // did you leave?", and a clock-in time.
  | "clockInAt"
  | "clockOutAt"
  | "leftAt"
  // The Shift picker on a punch (Step 8b edit/add: linking a shift).
  | "shiftId"
  // The pay period form (Step 9a): the every-2-weeks "First period starts".
  | "anchorDate"
  // Resident forms (Step 10a; lib/residentRules.ts ResidentField). "address"
  // and "email" above serve contacts too. "duplicate": the add dialog's
  // same-person match (data in AppErrorData.duplicate).
  | "lastName"
  | "preferredName"
  | "dob"
  | "room"
  | "mhwinId"
  | "allergies"
  | "diet"
  | "mobility"
  | "insuranceTypes"
  | "genderIdentity"
  | "formerAddress"
  | "religiousPreference"
  | "funeralArrangements"
  | "admittedOn"
  | "dischargedOn"
  | "dischargeTo"
  | "movedOn"
  | "contactName"
  | "organization"
  | "phone"
  | "altPhone"
  | "duplicate"
  // Documents and weights (Step 10b). "file": the upload's size or type.
  | "file"
  | "documentType"
  | "title"
  | "completedOn"
  | "measuredOn"
  | "pounds"
  // Sub-step F: funding agencies (lib/agencyPresets.ts AgencyField), the
  // resident's agency, member credentials, home facility fields ("phone"
  // above serves the facility phone).
  | "agencyName"
  | "shortName"
  | "caseNumberLabel"
  | "orrPhone"
  | "orrFax"
  | "orrEmail"
  | "orrHours"
  | "defaultAgencyKey"
  | "fundingAgencyKey"
  | "credentials"
  | "licenseNumber"
  | "licensedCapacity"
  | "licenseeName"
  | "localPolicePhone"
  // Daily notes set-up (Step 11a): the plan wizard and Settings → Daily
  // notes. "warnings": a "Save anyway" CONFLICT (data in
  // AppErrorData.warnings).
  | "form"
  | "program"
  | "crspName"
  | "scCmName"
  | "goals"
  | "authorized"
  | "objectives"
  | "effectiveFrom"
  | "warnings"
  | "shiftLayouts"
  | "awayReasons"
  | "staffEditHours"
  | "staffReadDays"
  | "staffBackdateDays";

export type AppErrorData = {
  code: AppErrorCode;
  message: string;
  field?: AppErrorField;
  // RATE_LIMITED only: milliseconds until a retry can succeed. Absent when
  // unknown.
  retryAfter?: number;
  // CONFLICT with field "duplicate" only (residents.create): the matching
  // record, never its name or other resident data (§10).
  duplicate?: DuplicateResident;
  // CONFLICT with field "warnings" only: what to confirm before "Save
  // anyway". Kinds only, never a resident's id or name.
  warnings?: NoteWarning[];
};

// servicePlans.create's soft warnings (Step 11a; 11b adds the entry ones).
export type NoteWarning = { kind: "payer_mismatch" } | { kind: "not_specialized" };

// A "Save anyway" CONFLICT: the caller re-sends with `acknowledge`.
export function warningsError(warnings: NoteWarning[]): ConvexError<AppErrorData> {
  return new ConvexError({
    code: "CONFLICT",
    message: "Check the warnings, then save anyway.",
    field: "warnings",
    warnings,
  });
}

export type DuplicateResident = {
  residentId: string;
  status: "current" | "moved_out";
  homeName: string;
};

// residents.create's same-person match: "Open their record" / "Move back
// in" / "Add anyway". The message names no one.
export function duplicateResidentError(duplicate: DuplicateResident): ConvexError<AppErrorData> {
  return new ConvexError({
    code: "CONFLICT",
    message: "This person may already have a record.",
    field: "duplicate",
    duplicate,
  });
}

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
