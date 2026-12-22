// Shift input rules, shared by convex/shifts.ts (server) and the shift form
// (client) so both enforce the same thing. Keep this module free of server
// imports so it can be bundled into the Next.js app.
import { appError } from "./errors";
import {
  addLocalDays,
  isLocalDate,
  isLocalTime,
  localDateString,
  localTimeString,
  resolveWallTime,
  zonedWallToUtc,
} from "./localTime";

// Longest shift (Baba, Dec 21): it ends no later than the same wall time
// MAX_SHIFT_DAYS local days after it starts, so a multi-day live-in stay is
// one shift. In real time that is 96 h, give or take a DST change.
export const MAX_SHIFT_DAYS = 4;

// How far back a shift still running at some instant can have started: more
// than MAX_SHIFT_DAYS of real time, to cover any DST change inside a
// maximum-length shift. Bounds the overlap check's and the week grid's
// look-back ranges.
export const SHIFT_LOOKBACK_MS = 5 * 24 * 60 * 60 * 1000;

// The latest instant a shift starting at `startTime` on `date` may end: the
// same wall time MAX_SHIFT_DAYS local days later. If that wall time doesn't
// exist (spring-forward gap) it moves forward past the gap, as
// resolveWallTime does, rather than failing.
export function latestShiftEnd(
  date: string,
  startTime: string,
  timeZone: string,
): number {
  return resolveWallTime(addLocalDays(date, MAX_SHIFT_DAYS), startTime, timeZone).ms;
}

// Shifts one home-week can hold for listWeek, copyWeek and publishWeek (the
// UI reads it too, e.g. "more than 500 shifts"). A home runs ~3 shifts a day
// (~21 a week). copyWeek's cost per shift is at most 1 member read, 2
// overlap index ranges, 1 insert and 1 audit row, so 500 shifts is ~1,500
// index ranges (limit 4,096) and ~1,000 writes (limit 16,000).
export const MAX_SHIFTS_PER_HOME_WEEK = 500;

export const SHIFT_NOTE_MAX = 500;

// Error message for an invalid note, or null when valid. Expects the note
// already trimmed.
export function validateShiftNote(note: string): string | null {
  if (note.length > SHIFT_NOTE_MAX) {
    return `Note must be ${SHIFT_NOTE_MAX} characters or fewer`;
  }
  return null;
}

// A shift as the form enters it, in the home's wall time.
export type ShiftTimeInput = {
  // The local day the shift starts (and belongs to).
  date: string;
  startTime: string;
  endTime: string;
  // Only for shifts that end more than one night later. Without it the
  // shift ends on `date`, or the next morning when endTime <= startTime
  // (07:00 -> 07:00 is a full day).
  endDate?: string;
};

// The end day when the form gives no endDate: `date`, or the next day when
// endTime <= startTime. "HH:mm" strings compare in clock order.
function inferredEndDate(input: ShiftTimeInput): string {
  return input.endTime > input.startTime ? input.date : addLocalDays(input.date, 1);
}

// A stored shift as form input in the home's zone (the edit dialog's
// prefill), the inverse of resolveShiftTimes. endDate is set only when the
// default inference above would pick a different end day (multi-day shifts).
// Round-trips exactly for minute-precision instants, except one that falls
// in the second pass of a fall-back hour: a wall time names its first
// occurrence, so that instant can't be expressed in the form.
export function shiftToForm(
  startsAt: number,
  endsAt: number,
  timeZone: string,
): ShiftTimeInput {
  const form = {
    date: localDateString(startsAt, timeZone),
    startTime: localTimeString(startsAt, timeZone),
    endTime: localTimeString(endsAt, timeZone),
  };
  const endDate = localDateString(endsAt, timeZone);
  return endDate === inferredEndDate(form) ? form : { ...form, endDate };
}

// Resolves form input to [startsAt, endsAt) in UTC ms using the home's zone.
// Throws VALIDATION pointing at the offending field for a malformed value, a
// time that doesn't exist (spring-forward), an end not after the start, or a
// shift ending after latestShiftEnd. A repeated time (fall-back) is its first
// occurrence. Duration is endsAt - startsAt: 23:00 -> 07:00 is 7 h in March
// and 9 h in November.
export function resolveShiftTimes(
  input: ShiftTimeInput,
  timeZone: string,
): { startsAt: number; endsAt: number } {
  if (!isLocalDate(input.date)) {
    throw appError("VALIDATION", "Enter a valid date", "date");
  }
  if (!isLocalTime(input.startTime)) {
    throw appError("VALIDATION", "Enter a valid start time", "startTime");
  }
  if (!isLocalTime(input.endTime)) {
    throw appError("VALIDATION", "Enter a valid end time", "endTime");
  }
  if (input.endDate !== undefined) {
    if (!isLocalDate(input.endDate)) {
      throw appError("VALIDATION", "Enter a valid end date", "endDate");
    }
    // Same-shape "YYYY-MM-DD" strings compare in calendar order.
    if (input.endDate < input.date) {
      throw appError(
        "VALIDATION",
        "The end date can't be before the start date",
        "endDate",
      );
    }
  }

  const endDay = input.endDate ?? inferredEndDate(input);
  const startsAt = zonedWallToUtc(input.date, input.startTime, timeZone, "startTime");
  const endsAt = zonedWallToUtc(endDay, input.endTime, timeZone, "endTime");

  const endField = input.endDate === undefined ? "endTime" : "endDate";
  if (endsAt <= startsAt) {
    throw appError("VALIDATION", "The shift must end after it starts", endField);
  }
  if (endsAt > latestShiftEnd(input.date, input.startTime, timeZone)) {
    throw appError(
      "VALIDATION",
      `A shift can be at most ${MAX_SHIFT_DAYS} days long`,
      endField,
    );
  }
  return { startsAt, endsAt };
}
