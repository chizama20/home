import { ConvexError } from "convex/values";
import {
  ERROR_CODES,
  type AppErrorCode,
  type AppErrorData,
  type AppErrorField,
  type DuplicateResident,
  type NoteWarning,
} from "../../convex/lib/errors";

// Turns any thrown error into text that is safe and useful to show a person.
// Shared by every feature: server code throws ConvexError({ code, message,
// field? }) (PLAN.md §5); a plain-string ConvexError still shows its
// text as is.

const GENERIC_MESSAGE = "Something went wrong. Try again.";

const CODE_MESSAGES: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Your session has ended. Sign in again.",
  FORBIDDEN: "You don't have access to this.",
  ORG_INACTIVE: "This organization isn't active right now.",
  NOT_FOUND: "We couldn't find that. It may have been removed.",
  VALIDATION: "Check your entries and try again.",
  CONFLICT: "That conflicts with something that already exists.",
  EMAIL_UNVERIFIED: "Verify your email to continue.",
  RATE_LIMITED: "Too many attempts. Try again later.",
};

// Codes whose server message is written for the person using the app.
const USER_FACING_CODES: ReadonlySet<AppErrorCode> = new Set([
  "VALIDATION",
  "CONFLICT",
]);

// Codes that can point at a form input. NOT_FOUND does when an ID came from
// a picker (e.g. a home that was removed); its message stays the generic one.
const FIELD_CODES: ReadonlySet<AppErrorCode> = new Set([
  ...USER_FACING_CODES,
  "NOT_FOUND",
]);

// Every AppErrorField, so the check below breaks the build if one is added.
const ERROR_FIELDS: Record<AppErrorField, true> = {
  name: true,
  slug: true,
  timezone: true,
  address: true,
  note: true,
  email: true,
  password: true,
  firstName: true,
  primaryHomeId: true,
  homeId: true,
  memberId: true,
  date: true,
  startTime: true,
  endTime: true,
  endDate: true,
  weekStartDay: true,
  reason: true,
  ranges: true,
  startsOn: true,
  startDate: true,
  clockInAt: true,
  clockOutAt: true,
  leftAt: true,
  shiftId: true,
  anchorDate: true,
  lastName: true,
  preferredName: true,
  dob: true,
  room: true,
  mhwinId: true,
  allergies: true,
  diet: true,
  mobility: true,
  insuranceTypes: true,
  genderIdentity: true,
  formerAddress: true,
  religiousPreference: true,
  funeralArrangements: true,
  admittedOn: true,
  dischargedOn: true,
  dischargeTo: true,
  movedOn: true,
  contactName: true,
  organization: true,
  phone: true,
  altPhone: true,
  duplicate: true,
  file: true,
  documentType: true,
  title: true,
  completedOn: true,
  measuredOn: true,
  pounds: true,
  agencyName: true,
  shortName: true,
  caseNumberLabel: true,
  orrPhone: true,
  orrFax: true,
  orrEmail: true,
  orrHours: true,
  defaultAgencyKey: true,
  fundingAgencyKey: true,
  credentials: true,
  licenseNumber: true,
  licensedCapacity: true,
  licenseeName: true,
  localPolicePhone: true,
  form: true,
  program: true,
  crspName: true,
  scCmName: true,
  goals: true,
  authorized: true,
  objectives: true,
  effectiveFrom: true,
  warnings: true,
  shiftLayouts: true,
  awayReasons: true,
  staffEditHours: true,
  staffReadDays: true,
  staffBackdateDays: true,
};

function isErrorCode(value: unknown): value is AppErrorCode {
  return (ERROR_CODES as readonly unknown[]).includes(value);
}

function isErrorField(value: unknown): value is AppErrorField {
  return typeof value === "string" && Object.hasOwn(ERROR_FIELDS, value);
}

function isRetryAfter(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// "Too many attempts. Try again in 3 minutes." Rounded up, so it never
// promises a retry that will still be refused.
function rateLimitedMessage(retryAfter: number | undefined): string {
  if (retryAfter === undefined) return CODE_MESSAGES.RATE_LIMITED;
  const minutes = Math.max(1, Math.ceil(retryAfter / 60_000));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

function getAppError(err: unknown): AppErrorData | null {
  if (!(err instanceof ConvexError)) return null;
  const data: unknown = err.data;
  if (typeof data !== "object" || data === null) return null;
  const { code, message, field, retryAfter } = data as {
    code?: unknown;
    message?: unknown;
    field?: unknown;
    retryAfter?: unknown;
  };
  if (!isErrorCode(code)) return null;
  return {
    code,
    message: typeof message === "string" ? message : "",
    ...(isErrorField(field) ? { field } : {}),
    ...(isRetryAfter(retryAfter) ? { retryAfter } : {}),
  };
}

// The app error code behind a thrown error, or null when it isn't an app
// error. For routing (e.g. a VALIDATION error to the one field a form has);
// show text from getErrorMessage, not from the code.
export function getErrorCode(err: unknown): AppErrorCode | null {
  return getAppError(err)?.code ?? null;
}

// The form input a server error is about, or null when it's about the whole
// form (or isn't an app error). Only FIELD_CODES carry a field.
export function getErrorField(err: unknown): AppErrorField | null {
  const appError = getAppError(err);
  if (appError === null || !FIELD_CODES.has(appError.code)) return null;
  return appError.field ?? null;
}

export function getErrorMessage(
  err: unknown,
  fallback: string = GENERIC_MESSAGE,
): string {
  const appError = getAppError(err);
  if (appError !== null) {
    if (appError.code === "RATE_LIMITED") {
      return rateLimitedMessage(appError.retryAfter);
    }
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

// The existing record behind a "duplicate" CONFLICT from residents.create,
// or null.
export function getDuplicateResident(err: unknown): DuplicateResident | null {
  if (getAppError(err)?.field !== "duplicate" || !(err instanceof ConvexError)) return null;
  const duplicate = (err.data as { duplicate?: unknown }).duplicate;
  if (typeof duplicate !== "object" || duplicate === null) return null;
  const { residentId, status, homeName } = duplicate as Record<string, unknown>;
  if (typeof residentId !== "string" || typeof homeName !== "string") return null;
  if (status !== "current" && status !== "moved_out") return null;
  return { residentId, status, homeName };
}

const NOTE_WARNING_KINDS: ReadonlySet<NoteWarning["kind"]> = new Set(["payer_mismatch", "not_specialized"]);

// The warnings behind a "Save anyway" CONFLICT (field "warnings"), or null.
// Unknown kinds are dropped.
export function getNoteWarnings(err: unknown): NoteWarning[] | null {
  if (getAppError(err)?.field !== "warnings" || !(err instanceof ConvexError)) return null;
  const warnings = (err.data as { warnings?: unknown }).warnings;
  if (!Array.isArray(warnings)) return null;
  return warnings.flatMap((warning: unknown) => {
    const kind = (warning as { kind?: unknown } | null)?.kind;
    return typeof kind === "string" && NOTE_WARNING_KINDS.has(kind as NoteWarning["kind"])
      ? [{ kind: kind as NoteWarning["kind"] }]
      : [];
  });
}
