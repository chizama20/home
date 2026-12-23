import { getErrorField, getErrorMessage } from "@/lib/errors";
import { localDateString } from "../../../../convex/lib/localTime";
import {
  resolveShiftTimes,
  shiftToForm,
  validateShiftNote,
} from "../../../../convex/lib/shiftRules";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatDuration, shortDate, timeOfDay } from "./shift-format";
import type { WeekShift } from "./week-layout";

// The add/edit shift form, in the home's wall time. Pure, so the same rules
// the server runs (convex/lib/shiftRules.ts) can preview and check the form.

// The person select's value for an open shift (nobody assigned).
export const OPEN_SHIFT = "open";

export type ShiftFormValues = {
  // A member id, OPEN_SHIFT, or "" = not chosen yet (the toolbar's Add
  // shift asks first).
  memberId: string;
  date: string;
  startTime: string;
  endTime: string;
  // "" = ends the same day, or the next morning when end <= start.
  endDate: string;
  note: string;
};

export type ShiftFormField = "memberId" | "date" | "startTime" | "endTime" | "endDate" | "note";

export type ShiftArgs = {
  date: string;
  startTime: string;
  endTime: string;
  memberId?: Id<"members">;
  endDate?: string;
  note?: string;
};

// A new shift starts as the common day shift.
export const DEFAULT_START = "07:00";
export const DEFAULT_END = "15:00";

// `memberId`: a person, null for an open shift, or undefined to make the
// admin choose.
export function emptyShiftForm(
  memberId: Id<"members"> | null | undefined,
  date: string,
): ShiftFormValues {
  return {
    memberId: memberId === undefined ? "" : (memberId ?? OPEN_SHIFT),
    date,
    startTime: DEFAULT_START,
    endTime: DEFAULT_END,
    endDate: "",
    note: "",
  };
}

// An existing shift as form values (the edit dialog's prefill).
export function shiftFormFrom(shift: WeekShift, timeZone: string): ShiftFormValues {
  const times = shiftToForm(shift.startsAt, shift.endsAt, timeZone);
  return {
    memberId: shift.memberId ?? OPEN_SHIFT,
    date: times.date,
    startTime: times.startTime,
    endTime: times.endTime,
    endDate: times.endDate ?? "",
    note: shift.note ?? "",
  };
}

// The mutation arguments: blanks left out (open or unchosen = no member, no
// endDate = inferred, no note = none). checkPerson runs first.
export function toShiftArgs(values: ShiftFormValues): ShiftArgs {
  const note = values.note.trim();
  return {
    date: values.date,
    startTime: values.startTime,
    endTime: values.endTime,
    ...(values.memberId === "" || values.memberId === OPEN_SHIFT
      ? {}
      : { memberId: values.memberId as Id<"members"> }),
    ...(values.endDate === "" ? {} : { endDate: values.endDate }),
    ...(note === "" ? {} : { note }),
  };
}

const FORM_FIELDS: ReadonlySet<string> = new Set<ShiftFormField>([
  "memberId",
  "date",
  "startTime",
  "endTime",
  "endDate",
  "note",
]);

export type FieldError = { field: ShiftFormField | "form"; message: string };

// Why a clocked-in shift's person, home and Delete are locked (Step 8 §6).
export const PUNCHED_SHIFT_TEXT = "Someone clocked in to this shift. You can still change its times.";

// True when someone clocked in to the shift, so the schedule must keep it
// with its person and home (the server refuses otherwise).
export const isPunched = (shift: { hasPunches?: boolean } | null | undefined) =>
  shift?.hasPunches === true;

// A thrown error (client check or server) as the input it belongs to.
// Errors about the home, or about nothing in particular, go to the form.
export function toFieldError(err: unknown, fallback: string): FieldError {
  const field = getErrorField(err);
  const message = getErrorMessage(err, fallback);
  return field !== null && FORM_FIELDS.has(field)
    ? { field: field as ShiftFormField, message }
    : { field: "form", message };
}

export type ShiftCheck =
  | { ok: true; startsAt: number; endsAt: number; hint: string }
  | { ok: false; error: FieldError };

// Checks the form with the server's rules and describes the result:
// "8h", or "Ends Tue, Dec 23 at 7:00 AM · 8h" when it ends on a later day.
export function checkShiftForm(values: ShiftFormValues, timeZone: string): ShiftCheck {
  const noteError = validateShiftNote(values.note.trim());
  if (noteError !== null) return { ok: false, error: { field: "note", message: noteError } };
  try {
    const args = toShiftArgs(values);
    const { startsAt, endsAt } = resolveShiftTimes(args, timeZone);
    const duration = formatDuration(endsAt - startsAt);
    const endDate = localDateString(endsAt, timeZone);
    const hint =
      endDate === values.date
        ? duration
        : `Ends ${shortDate(endDate)} at ${timeOfDay(endsAt, timeZone)} · ${duration}`;
    return { ok: true, startsAt, endsAt, hint };
  } catch (err) {
    return { ok: false, error: toFieldError(err, "Check the times") };
  }
}

// The person select still on "Choose a person". Checked on submit only, so
// the select doesn't start out red.
export function checkPerson(values: ShiftFormValues): FieldError | null {
  return values.memberId === ""
    ? { field: "memberId", message: "Choose a person, or leave it open." }
    : null;
}
