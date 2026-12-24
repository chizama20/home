import { getErrorField, getErrorMessage } from "@/lib/errors";
import {
  formatPunchClock,
  MAX_PUNCH_EDITS,
  PUNCH_NOTE_MAX,
  validatePunchTimes,
} from "../../../../convex/lib/punchRules";
import { dayAwareClock, dayAwareRange } from "./hours-layout";
import {
  formatMonthDay,
  formatShortDate,
  formatWallTime,
  isLocalDate,
  isLocalTime,
  localDateString,
  localTimeString,
  wallTimeOccurrences,
} from "../../../../convex/lib/localTime";

// Admin punch editing (Step 8b, docs/step-8-phase0-domain-model.md §5.5,
// §11a) and the staff "Ask for a fix" (§5.6): the forms' state, turning
// local date+time into instants in the punch's home zone (never the
// device's), the EDT/EST choice in a repeated fall-back hour, and the edit
// history in words. Every time argument sent is UTC ms (§2.3).

// A punch time as typed: a local date and time in the home's zone, plus
// which occurrence when that wall time happens twice (fall back).
export type PunchTimeValue = {
  date: string;
  time: string;
  occurrence: "first" | "second" | null;
};

// An instant as the field's starting value.
export function timeValueOf(ms: number, timeZone: string): PunchTimeValue {
  const date = localDateString(ms, timeZone);
  const time = localTimeString(ms, timeZone);
  const occ = wallTimeOccurrences(date, time, timeZone);
  return {
    date,
    time,
    occurrence: occ.kind === "fold" ? (occ.first === ms ? "first" : "second") : null,
  };
}

export type ResolvedTime =
  | { kind: "ok"; ms: number }
  // The wall time happens twice: the field shows the two choices.
  | { kind: "choose"; first: { ms: number; label: string }; second: { ms: number; label: string } }
  | { kind: "error"; message: string };

// A typed time as an instant: one occurrence; the chosen one of two (fall
// back: "1:30 AM EDT (first)" / "1:30 AM EST (second)"); or a message for
// a missing value or a time skipped by spring forward.
export function resolvePunchTime(value: PunchTimeValue, timeZone: string): ResolvedTime {
  if (!isLocalDate(value.date)) return { kind: "error", message: "Enter a date" };
  if (!isLocalTime(value.time)) return { kind: "error", message: "Enter a time" };
  const occ = wallTimeOccurrences(value.date, value.time, timeZone);
  if (occ.kind === "one") return { kind: "ok", ms: occ.ms };
  if (occ.kind === "gap") {
    const opens = formatWallTime(localTimeString(occ.gapEndsAt, timeZone));
    return {
      kind: "error",
      message: `${formatWallTime(value.time)} doesn't exist on ${formatShortDate(value.date)}. Pick ${opens} or later.`,
    };
  }
  if (value.occurrence === "first") return { kind: "ok", ms: occ.first };
  if (value.occurrence === "second") return { kind: "ok", ms: occ.second };
  return {
    kind: "choose",
    first: { ms: occ.first, label: `${formatPunchClock(occ.first, timeZone)} (first)` },
    second: { ms: occ.second, label: `${formatPunchClock(occ.second, timeZone)} (second)` },
  };
}

// A repeated fall-back time with no occurrence picked yet. Past tense: a
// punch time is almost always looked at after that night.
export const PICK_OCCURRENCE = "This time happened twice that night. Pick which one.";

// The message for a field whose time can't be used yet (null when it can).
const timeProblem = (resolved: ResolvedTime) =>
  resolved.kind === "error"
    ? resolved.message
    : resolved.kind === "choose"
      ? PICK_OCCURRENCE
      : null;

// The admin's note: required, trimmed, at most 200.
export function noteProblem(note: string): string | null {
  const trimmed = note.trim();
  if (trimmed === "") return "Add a note saying why";
  if (trimmed.length > PUNCH_NOTE_MAX) return `Keep the note to ${PUNCH_NOTE_MAX} characters or fewer`;
  return null;
}

// Not tied to a shift, in the shift picker.
export const NO_SHIFT = "none";

export type PunchEditField = "clockInAt" | "clockOutAt" | "homeId" | "shiftId" | "note";
export type PunchFormErrors = Partial<Record<PunchEditField | "form", string>>;

// The punch being edited, as punches.get returns it (the parts the form
// needs).
export type EditablePunch = {
  punchId: string;
  status: "open" | "closed";
  clockInAt: number;
  clockOutAt?: number;
  homeId: string;
  shiftId?: string;
  timezone: string;
  // Non-void entries in its history; at MAX_PUNCH_EDITS it can't be edited.
  editCount: number;
  // Every history entry, voids included: the stale check (punches.get's
  // editsLength, sent back as expected.editsLength).
  editsLength: number;
  // Inside an approved timesheet: nothing can be saved or voided.
  locked: boolean;
};

// The punch as the admin saw it when the form opened: what edit and void
// send as `expected` (CONFLICT "This punch changed. Review it again." when
// it moved on since).
export type PunchExpected = { clockInAt: number; clockOutAt: number | null; editsLength: number };

export const expectedOf = (punch: Pick<EditablePunch, "clockInAt" | "clockOutAt" | "editsLength">): PunchExpected => ({
  clockInAt: punch.clockInAt,
  clockOutAt: punch.clockOutAt ?? null,
  editsLength: punch.editsLength,
});

// The live punch moved on while the form was open (another admin, a fix).
export const CHANGED_WHILE_EDITING = "This punch changed while you were editing. Close and open it again.";

export type PunchEditForm = {
  clockIn: PunchTimeValue;
  // Null keeps an open punch open ("Still clocked in"). A closed punch
  // always has one (it can't be reopened).
  clockOut: PunchTimeValue | null;
  homeId: string;
  shiftId: string;
  note: string;
};

// The edit form for a punch: its current values and an empty note (the
// note always starts empty; the chips fill it).
export function editFormOf(punch: EditablePunch): PunchEditForm {
  return {
    clockIn: timeValueOf(punch.clockInAt, punch.timezone),
    clockOut: punch.clockOutAt === undefined ? null : timeValueOf(punch.clockOutAt, punch.timezone),
    homeId: punch.homeId,
    shiftId: punch.shiftId ?? NO_SHIFT,
    note: "",
  };
}

// True when no more edits are allowed (§3.1); Void still is.
export const editCapReached = (punch: Pick<EditablePunch, "editCount">) =>
  punch.editCount >= MAX_PUNCH_EDITS;

export const EDIT_CAP_TEXT =
  "This punch has been changed too many times. Void it and add a new one.";

export type EditArgs = {
  punchId: string;
  expected: PunchExpected;
  clockInAt: number;
  clockOutAt?: number;
  homeId: string;
  shiftId: string | null;
  note: string;
};

// Checks the times (resolved in `timeZone`, the punch's home zone) and
// validatePunchTimes' rules: clock-in not in the future, clock-out after it
// and not in the future, at most 5 days.
function checkTimes(
  clockIn: PunchTimeValue,
  clockOut: PunchTimeValue | null,
  timeZone: string,
  now: number,
): { errors: PunchFormErrors; clockInAt?: number; clockOutAt?: number } {
  const errors: PunchFormErrors = {};
  const inResolved = resolvePunchTime(clockIn, timeZone);
  const outResolved = clockOut === null ? null : resolvePunchTime(clockOut, timeZone);
  const inProblem = timeProblem(inResolved);
  const outProblem = outResolved === null ? null : timeProblem(outResolved);
  if (inProblem !== null) errors.clockInAt = inProblem;
  if (outProblem !== null) errors.clockOutAt = outProblem;
  if (inResolved.kind !== "ok" || (outResolved !== null && outResolved.kind !== "ok")) return { errors };
  const clockInAt = inResolved.ms;
  const clockOutAt = outResolved?.kind === "ok" ? outResolved.ms : undefined;
  const problem = validatePunchTimes(
    clockOutAt === undefined ? { clockInAt } : { clockInAt, clockOutAt },
    now,
  );
  if (problem !== null) {
    errors[problem.field === "clockInAt" ? "clockInAt" : "clockOutAt"] = problem.message;
  }
  return { errors, clockInAt, clockOutAt };
}

// The edit form as punches.edit takes it, or what's wrong per field.
// `punch` is the snapshot taken when the form opened, so `expected` is
// what the admin saw. "Nothing changed." when it equals the punch (the
// server says the same).
export function buildEditArgs(
  punch: EditablePunch,
  form: PunchEditForm,
  now: number,
): { ok: true; args: EditArgs } | { ok: false; errors: PunchFormErrors } {
  if (editCapReached(punch)) return { ok: false, errors: { form: EDIT_CAP_TEXT } };
  const times = checkTimes(form.clockIn, form.clockOut, punch.timezone, now);
  const errors = { ...times.errors };
  const note = noteProblem(form.note);
  if (note !== null) errors.note = note;
  if (Object.keys(errors).length > 0 || times.clockInAt === undefined) return { ok: false, errors };
  const shiftId = form.shiftId === NO_SHIFT ? null : form.shiftId;
  const unchanged =
    times.clockInAt === punch.clockInAt &&
    times.clockOutAt === punch.clockOutAt &&
    form.homeId === punch.homeId &&
    shiftId === (punch.shiftId ?? null);
  if (unchanged) return { ok: false, errors: { form: "Nothing changed." } };
  return {
    ok: true,
    args: {
      punchId: punch.punchId,
      expected: expectedOf(punch),
      clockInAt: times.clockInAt,
      ...(times.clockOutAt === undefined ? {} : { clockOutAt: times.clockOutAt }),
      homeId: form.homeId,
      shiftId,
      note: form.note.trim(),
    },
  };
}

// A published shift a punch can be tied to.
export type ShiftChoice = {
  shiftId: string;
  memberId: string;
  homeId: string;
  startsAt: number;
  endsAt: number;
  // Someone already clocked in to it ("Already clocked in").
  punched?: boolean;
};

// The Add a punch person list: people with an ended, published shift
// nobody clocked in to come first (who the admin is most likely after),
// then everyone else; active before deactivated, by name within each.
export function orderAddPeople<P extends { memberId: string; name: string; active: boolean }>(
  people: readonly P[],
  shifts: readonly Pick<ShiftChoice, "memberId" | "punched">[],
): P[] {
  const missed = new Set(shifts.filter((s) => s.punched !== true).map((s) => s.memberId));
  const rank = (p: P) => (missed.has(p.memberId) ? 0 : 2) + (p.active ? 0 : 1);
  return [...people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// A punch inside an approved timesheet can't be changed until it's
// reopened (Step 9); the server says so too, with the period.
export const LOCKED_TEXT = "These hours are approved. Reopen the timesheet first.";

// Quick notes for Add a punch and for approving a staff fix.
export const ADD_NOTE_CHIPS = ["Forgot to clock in", "Worked as scheduled", "Confirmed with staff"] as const;
export const APPROVE_NOTE_CHIPS = ["Approved staff request", "Confirmed with staff"] as const;

export type AddPunchForm = {
  memberId: string;
  homeId: string;
  shiftId: string;
  clockIn: PunchTimeValue;
  clockOut: PunchTimeValue;
  note: string;
};

export type AddArgs = {
  memberId: string;
  homeId: string;
  shiftId: string | null;
  clockInAt: number;
  clockOutAt: number;
  note: string;
};

// The shifts the add form offers: that person's at that home, earliest
// first.
export const shiftChoicesFor = (shifts: readonly ShiftChoice[], memberId: string, homeId: string) =>
  shifts
    .filter((s) => s.memberId === memberId && s.homeId === homeId)
    .sort((a, b) => a.startsAt - b.startsAt);

// "Use scheduled times": the shift's start and end as the punch times.
export function withScheduledTimes(
  form: AddPunchForm,
  shift: ShiftChoice,
  timeZone: string,
): AddPunchForm {
  return {
    ...form,
    shiftId: shift.shiftId,
    clockIn: timeValueOf(shift.startsAt, timeZone),
    clockOut: timeValueOf(shift.endsAt, timeZone),
  };
}

// The add form as punches.add takes it (a closed punch: forgot to clock in
// at all), or what's wrong per field.
export function buildAddArgs(
  form: AddPunchForm,
  timeZone: string,
  now: number,
): { ok: true; args: AddArgs } | { ok: false; errors: PunchFormErrors } {
  const times = checkTimes(form.clockIn, form.clockOut, timeZone, now);
  const errors = { ...times.errors };
  if (form.homeId === "") errors.homeId = "Pick a home";
  const note = noteProblem(form.note);
  if (note !== null) errors.note = note;
  if (Object.keys(errors).length > 0 || times.clockInAt === undefined || times.clockOutAt === undefined) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    args: {
      memberId: form.memberId,
      homeId: form.homeId,
      shiftId: form.shiftId === NO_SHIFT ? null : form.shiftId,
      clockInAt: times.clockInAt,
      clockOutAt: times.clockOutAt,
      note: form.note.trim(),
    },
  };
}

// The void confirm: only the note to check.
export const buildVoidNote = (note: string): { ok: true; note: string } | { ok: false; error: string } => {
  const problem = noteProblem(note);
  return problem === null ? { ok: true, note: note.trim() } : { ok: false, error: problem };
};

// "Ask for a fix" (staff, a closed punch): the times they say are right
// and an optional reason. Nothing else can be changed here.
export type FixForm = { clockIn: PunchTimeValue; clockOut: PunchTimeValue; reason: string };

export type FixArgs = { punchId: string; clockInAt: number; clockOutAt: number; reason?: string };

export type FixPunch = { punchId: string; clockInAt: number; clockOutAt: number; timezone: string };

export const fixFormOf = (punch: FixPunch): FixForm => ({
  clockIn: timeValueOf(punch.clockInAt, punch.timezone),
  clockOut: timeValueOf(punch.clockOutAt, punch.timezone),
  reason: "",
});

export function buildFixArgs(
  punch: FixPunch,
  form: FixForm,
  now: number,
): { ok: true; args: FixArgs } | { ok: false; errors: Partial<Record<"clockInAt" | "clockOutAt" | "reason" | "form", string>> } {
  const times = checkTimes(form.clockIn, form.clockOut, punch.timezone, now);
  const errors: Partial<Record<"clockInAt" | "clockOutAt" | "reason" | "form", string>> = {
    ...(times.errors.clockInAt === undefined ? {} : { clockInAt: times.errors.clockInAt }),
    ...(times.errors.clockOutAt === undefined ? {} : { clockOutAt: times.errors.clockOutAt }),
  };
  const reason = form.reason.trim();
  if (reason.length > PUNCH_NOTE_MAX) errors.reason = `Keep the reason to ${PUNCH_NOTE_MAX} characters or fewer`;
  if (Object.keys(errors).length > 0 || times.clockInAt === undefined || times.clockOutAt === undefined) {
    return { ok: false, errors };
  }
  if (times.clockInAt === punch.clockInAt && times.clockOutAt === punch.clockOutAt) {
    return { ok: false, errors: { form: "Change a time first." } };
  }
  return {
    ok: true,
    args: {
      punchId: punch.punchId,
      clockInAt: times.clockInAt,
      clockOutAt: times.clockOutAt,
      ...(reason === "" ? {} : { reason }),
    },
  };
}

// Approve a staff fix (Requests → Hours fixes): a required note, and the
// requested times unless the admin changed them (More options → Change
// times). Times are sent only when they differ from the request.
export type ApproveFixForm = { changing: boolean; clockIn: PunchTimeValue; clockOut: PunchTimeValue; note: string };

export type ApproveFixArgs = { note: string; times?: { clockInAt: number; clockOutAt: number } };

export const approveFixFormOf = (fix: { requested: { clockInAt: number; clockOutAt: number }; timezone: string }): ApproveFixForm => ({
  changing: false,
  clockIn: timeValueOf(fix.requested.clockInAt, fix.timezone),
  clockOut: timeValueOf(fix.requested.clockOutAt, fix.timezone),
  note: "",
});

export function buildApproveFixArgs(
  fix: { requested: { clockInAt: number; clockOutAt: number }; timezone: string },
  form: ApproveFixForm,
  now: number,
): { ok: true; args: ApproveFixArgs } | { ok: false; errors: Partial<Record<"clockInAt" | "clockOutAt" | "note", string>> } {
  const errors: Partial<Record<"clockInAt" | "clockOutAt" | "note", string>> = {};
  const note = noteProblem(form.note);
  if (note !== null) errors.note = note;
  if (!form.changing) {
    return note === null ? { ok: true, args: { note: form.note.trim() } } : { ok: false, errors };
  }
  const times = checkTimes(form.clockIn, form.clockOut, fix.timezone, now);
  if (times.errors.clockInAt !== undefined) errors.clockInAt = times.errors.clockInAt;
  if (times.errors.clockOutAt !== undefined) errors.clockOutAt = times.errors.clockOutAt;
  if (Object.keys(errors).length > 0 || times.clockInAt === undefined || times.clockOutAt === undefined) {
    return { ok: false, errors };
  }
  const same = times.clockInAt === fix.requested.clockInAt && times.clockOutAt === fix.requested.clockOutAt;
  return {
    ok: true,
    args: {
      note: form.note.trim(),
      ...(same ? {} : { times: { clockInAt: times.clockInAt, clockOutAt: times.clockOutAt } }),
    },
  };
}

// A server error under its field, else above Save. `fields` are the ones
// the form shows (a shiftId error isn't an app error field yet, so it
// lands above Save until the server's field list has it).
export function toPunchFormError<F extends string>(
  err: unknown,
  fields: readonly F[],
  fallback: string,
): { field: F | "form"; message: string } {
  const field = getErrorField(err);
  const message = getErrorMessage(err, fallback);
  return field !== null && (fields as readonly string[]).includes(field)
    ? { field: field as F, message }
    : { field: "form", message };
}

// --- History ---

export type PunchTimes = { homeId: string; shiftId?: string; clockInAt: number; clockOutAt?: number };

export type PunchEditAction = "setClockOut" | "confirm" | "edit" | "add" | "void" | "approveFix";

// One entry of punches.get's history, newest first.
export type PunchEditEntry = {
  at: number;
  byName: string | null;
  action: PunchEditAction;
  // The punch as it was before (null for "add").
  before: PunchTimes | null;
  note: string;
};

const ACTION_LABELS: Record<PunchEditAction, string> = {
  setClockOut: "Set clock-out",
  confirm: "Confirmed",
  edit: "Edited",
  add: "Added",
  void: "Voided",
  approveFix: "Approved a fix",
};

export type HistoryRow = {
  who: string;
  when: string;
  action: string;
  // "clock-out 3:00 PM → 3:40 PM", one per changed part.
  changes: string[];
  note: string;
};

// The change from one version of the punch to the next, in words.
function changesBetween(
  before: PunchTimes,
  after: PunchTimes,
  timeZone: string,
  homeName: (homeId: string) => string,
): string[] {
  const day = (ms: number) => localDateString(ms, timeZone);
  // A clock-out reads against its own version's clock-in day ("Wed 3:40 PM"
  // when it ends the next day).
  const out = (version: PunchTimes) =>
    version.clockOutAt === undefined ? "still clocked in" : dayAwareClock(version.clockOutAt, timeZone, day(version.clockInAt));
  // A clock-in moved to another day gives both dates.
  const inText = (ms: number, otherDay: boolean) =>
    otherDay ? `${formatShortDate(day(ms))}, ${formatPunchClock(ms, timeZone)}` : formatPunchClock(ms, timeZone);
  const changes: string[] = [];
  if (before.clockInAt !== after.clockInAt) {
    const moved = day(before.clockInAt) !== day(after.clockInAt);
    changes.push(`clock-in ${inText(before.clockInAt, moved)} → ${inText(after.clockInAt, moved)}`);
  }
  if (before.clockOutAt !== after.clockOutAt) {
    changes.push(`clock-out ${out(before)} → ${out(after)}`);
  }
  if (before.homeId !== after.homeId) {
    changes.push(`home ${homeName(before.homeId)} → ${homeName(after.homeId)}`);
  }
  if ((before.shiftId ?? null) !== (after.shiftId ?? null)) {
    changes.push(after.shiftId === undefined ? "no longer tied to a shift" : "tied to a shift");
  }
  return changes;
}

// The history list's rows, newest first: "Ann K. · Dec 3, 9:14 AM ·
// Edited · clock-out 3:00 PM → 3:40 PM · 'Relief arrived late'". Each
// entry's "after" is the next newer entry's "before", or the punch now.
export function historyRows(
  entries: readonly PunchEditEntry[],
  current: PunchTimes,
  timeZone: string,
  homeName: (homeId: string) => string,
): HistoryRow[] {
  return entries.map((entry, i) => {
    const after = i === 0 ? current : (entries[i - 1].before ?? current);
    const changes =
      entry.before === null || entry.action === "void"
        ? []
        : changesBetween(entry.before, after, timeZone, homeName);
    return {
      who: entry.byName ?? "An admin",
      when: `${formatMonthDay(localDateString(entry.at, timeZone))}, ${formatPunchClock(entry.at, timeZone)}`,
      action: ACTION_LABELS[entry.action],
      changes,
      note: entry.note,
    };
  });
}

// The punch's times before anyone changed them: "Original: 6:58 AM –
// 3:04 PM". Null when it was never changed, or an admin added it.
export function originalTimesText(
  entries: readonly PunchEditEntry[],
  timeZone: string,
): string | null {
  const oldest = entries[entries.length - 1];
  if (oldest === undefined || oldest.before === null) return null;
  const { clockInAt, clockOutAt } = oldest.before;
  const day = formatShortDate(localDateString(clockInAt, timeZone));
  if (clockOutAt === undefined) return `Original: ${day}, ${formatPunchClock(clockInAt, timeZone)} – still clocked in`;
  return `Original: ${day}, ${dayAwareRange(clockInAt, clockOutAt, timeZone)}`;
}
