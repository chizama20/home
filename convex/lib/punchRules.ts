// Time clock rules (Step 8a, docs/step-8-phase0-domain-model.md §2.1),
// shared by the server and the clock card. Free of server imports so the
// Next.js app can bundle it.
//
// A punch is one stretch of work at one home: [clockInAt, clockOutAt) in
// UTC ms, open while clockOutAt is unset. Duration is clockOutAt − clockInAt,
// never computed from wall times. Late, Unscheduled and "past due" are
// derived here from the punch, its shift and the clock; only what happened
// is stored (missedClockOutAt, reviewNeeded).
import { appError, type AppErrorField } from "./errors";
import { localDateString, localTimeString, wallTimeOccurrences } from "./localTime";
import { formatClock } from "./shiftFormat";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// Clock-in opens this long before a shift's start (Baba, Dec 22).
export const EARLY_WINDOW_MS = 15 * MINUTE_MS;

// The Late grace: a shift's first clock-in at or after startsAt + 5 min
// reads Late (PLAN.md §11 Dec 22; information only).
export const LATE_AFTER_MS = 5 * MINUTE_MS;

// A scheduled punch still open at shift end + 30 min is past due.
export const MISSED_GRACE_MS = 30 * MINUTE_MS;

// An unscheduled punch still open 12 h after clock-in is past due.
export const UNSCHEDULED_LIMIT_MS = 12 * HOUR_MS;

// The longest a punch may be: a 4-day stay plus the early window and a
// hold-over, with room. A size bound that keeps look-backs exact, not a pay
// rule.
export const MAX_PUNCH_MS = 5 * 24 * HOUR_MS;

// Bounds every "punch starting before X that may still reach past X" read
// (a closed punch is at most MAX_PUNCH_MS long).
export const PUNCH_LOOKBACK_MS = MAX_PUNCH_MS;

// Admin changes one punch may collect, voids not counted (a void is always
// allowed, once: at most 21 entries). edits[] stays far under Convex's
// array and document limits.
export const MAX_PUNCH_EDITS = 20;

// Pending "Ask for a fix" requests one member may have (a size bound).
export const MAX_PENDING_FIXES_PER_MEMBER = 20;

// An admin's note on a punch change.
export const PUNCH_NOTE_MAX = 200;

// Quick picks above the (empty) note field; tapping one fills it.
export const NOTE_CHIPS = [
  "Forgot to clock out",
  "Left at shift end",
  "Relief arrived late",
  "Confirmed with staff",
  "Clocked in by mistake",
] as const;

// The shift fields these rules read.
export type ClockShift = { startsAt: number; endsAt: number };

// The punch fields these rules read.
export type ClockPunch = {
  status: "open" | "closed" | "voided";
  clockInAt: number;
  clockOutAt?: number;
};

// Clock-in's target (§5.1): of the candidate shifts (at most 2: the one
// running now and the next starting within EARLY_WINDOW_MS), the one whose
// start is nearest to `now`; ties go to the earlier. null when none.
export function pickClockInShift<S extends ClockShift>(candidates: readonly S[], now: number): S | null {
  let best: S | null = null;
  for (const shift of candidates) {
    const inWindow = shift.startsAt - EARLY_WINDOW_MS <= now && now < shift.endsAt;
    if (!inWindow) continue;
    const distance = Math.abs(shift.startsAt - now);
    const bestDistance = best === null ? Infinity : Math.abs(best.startsAt - now);
    if (distance < bestDistance || (distance === bestDistance && best !== null && shift.startsAt < best.startsAt)) {
      best = shift;
    }
  }
  return best;
}

// When an open punch becomes past due: its shift's current end + 30 min, or
// 12 h after clock-in when it has no shift.
export function missedClockOutDue(punch: { clockInAt: number }, shift: ClockShift | null): number {
  return shift === null ? punch.clockInAt + UNSCHEDULED_LIMIT_MS : shift.endsAt + MISSED_GRACE_MS;
}

// "Missed clock-out now": still open at or after its due. Every screen
// derives this from `now`; the scheduled check only records history and
// sends notices.
export function isPastDue(punch: ClockPunch, shift: ClockShift | null, now: number): boolean {
  return punch.status === "open" && now >= missedClockOutDue(punch, shift);
}

// Whether a shift reads Late: its earliest non-voided punch clocked in at or
// after startsAt + LATE_AFTER_MS. A later punch on the same shift (back
// after a mistaken clock-out) is never Late; no punches, not Late.
export function lateClockIn(shift: ClockShift, punchesOnShift: readonly ClockPunch[]): boolean {
  let earliest: number | null = null;
  for (const punch of punchesOnShift) {
    if (punch.status === "voided") continue;
    if (earliest === null || punch.clockInAt < earliest) earliest = punch.clockInAt;
  }
  return earliest !== null && earliest >= shift.startsAt + LATE_AFTER_MS;
}

// Checks a punch's times against the clock: clockInAt ≤ now; when closed,
// clockInAt < clockOutAt ≤ now and at most MAX_PUNCH_MS long. Returns the
// field to point at and a message, or null when they're fine.
// `clockOutField` names the form's end field (leftAt or clockOutAt).
export function validatePunchTimes(
  times: { clockInAt: number; clockOutAt?: number },
  now: number,
  clockOutField: "leftAt" | "clockOutAt" = "clockOutAt",
): { field: AppErrorField; message: string } | null {
  if (!Number.isFinite(times.clockInAt) || times.clockInAt > now) {
    return { field: "clockInAt", message: "The clock-in can't be in the future" };
  }
  if (times.clockOutAt === undefined) return null;
  if (!Number.isFinite(times.clockOutAt) || times.clockOutAt > now) {
    return { field: clockOutField, message: "That time hasn't happened yet" };
  }
  if (times.clockOutAt <= times.clockInAt) {
    return { field: clockOutField, message: "Pick a time after the clock-in" };
  }
  if (times.clockOutAt - times.clockInAt > MAX_PUNCH_MS) {
    return { field: clockOutField, message: "A punch can be at most 5 days long" };
  }
  return null;
}

// An admin's note, trimmed: required, 1–200 characters (VALIDATION, field
// note). The form hints "Why? Don't include resident information."
export function cleanPunchNote(note: string): string {
  const trimmed = note.trim();
  if (trimmed === "") throw appError("VALIDATION", "Add a note saying why", "note");
  if (trimmed.length > PUNCH_NOTE_MAX) {
    throw appError("VALIDATION", `Keep the note to ${PUNCH_NOTE_MAX} characters or fewer`, "note");
  }
  return trimmed;
}

// What the audit log records about a punch. Never a note: admin actions
// add hasNote: true next to it.
export function punchSnapshot(punch: {
  memberId: string;
  homeId: string;
  shiftId?: string;
  status: "open" | "closed" | "voided";
  clockInAt: number;
  clockOutAt?: number;
  clockOutSource?: "clock" | "reported" | "admin";
  missedClockOutAt?: number;
  reviewNeeded?: true;
  edits: readonly unknown[];
}) {
  return {
    memberId: punch.memberId,
    homeId: punch.homeId,
    shiftId: punch.shiftId,
    status: punch.status,
    clockInAt: punch.clockInAt,
    clockOutAt: punch.clockOutAt,
    clockOutSource: punch.clockOutSource,
    missedClockOutAt: punch.missedClockOutAt,
    reviewNeeded: punch.reviewNeeded === true,
    editCount: punch.edits.length,
  };
}

// The zone's short name at `ms` ("EDT", "EST"; "GMT+1" where the locale has
// no abbreviation).
function zoneName(ms: number, timeZone: string): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(ms)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? timeZone;
}

// Entries counted against MAX_PUNCH_EDITS: every one but a void.
export function nonVoidEditCount(edits: readonly { action: string }[]): number {
  return edits.filter((e) => e.action !== "void").length;
}

// A punch instant's wall time in the home's zone: "6:58 AM", or "1:30 AM
// EST" inside a repeated fall-back hour, so two different instants never
// read the same.
export function formatPunchClock(ms: number, timeZone: string): string {
  const clock = formatClock(ms, timeZone);
  const occurrences = wallTimeOccurrences(localDateString(ms, timeZone), localTimeString(ms, timeZone), timeZone);
  return occurrences.kind === "fold" ? `${clock} ${zoneName(ms, timeZone)}` : clock;
}

// "6:58 AM – 3:40 PM", or "from 6:58 AM" while still open; each end as
// formatPunchClock.
export function formatPunchRange(clockInAt: number, clockOutAt: number | undefined, timeZone: string): string {
  const start = formatPunchClock(clockInAt, timeZone);
  return clockOutAt === undefined ? `from ${start}` : `${start} – ${formatPunchClock(clockOutAt, timeZone)}`;
}
