import { EARLY_WINDOW_MS, formatPunchClock, isPastDue, pickClockInShift } from "../../../../convex/lib/punchRules";
import { localDateString } from "../../../../convex/lib/localTime";
import { formatShiftRange, formatWeekday } from "../../../../convex/lib/shiftFormat";
import type {
  ClockCandidate,
  ClockOutToCheck,
  MyClock,
  NextShift,
  OpenPunch,
  PunchFlags,
  ShiftTimes,
  WhoIsOnRow,
} from "../types";
import { PICK_OCCURRENCE, type PunchTimeValue, resolvePunchTime, timeValueOf } from "./punch-edit";

// A punch time: "6:58 AM", or "1:30 AM EST" inside the repeated fall-back
// hour. The server's own rule, so both read the same.
export { formatPunchClock };
// Shared with other features (src/lib/names.ts); re-exported for the
// clock card and timesheets, which import it from here.
export { shortName } from "@/lib/names";

// States and words for the time clock (Step 8a): the staff clock card, the
// admin "On now" card and "Clock-outs to check". Every time reads in the
// punch's or shift's own home zone.

const MINUTE = 60_000;

// "4 h 12 m", "45 m", "0 m". Whole minutes, rounded down (a running timer
// never runs ahead).
export function formatElapsed(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0 ? `${rest} m` : `${hours} h ${rest} m`;
}

// "Tue 7:00 AM"
const dayAndClock = (ms: number, timeZone: string) =>
  `${formatWeekday(localDateString(ms, timeZone))} ${formatPunchClock(ms, timeZone)}`;

// "3:10 PM Tue"
const clockAndDay = (ms: number, timeZone: string) =>
  `${formatPunchClock(ms, timeZone)} ${formatWeekday(localDateString(ms, timeZone))}`;

// What the staff clock card shows, decided from punches.myClock and the
// client clock.
export type ClockCardState =
  | { kind: "missed"; punch: OpenPunch }
  | { kind: "clockedIn"; punch: OpenPunch; elapsedMs: number }
  | { kind: "ready"; target: ClockCandidate; startedMs: number | null }
  | { kind: "upcoming"; next: NextShift; opensAt: number }
  | { kind: "none" };

export function clockCardState(clock: MyClock, now: number): ClockCardState {
  if (clock.open !== null) {
    return now >= clock.open.due
      ? { kind: "missed", punch: clock.open }
      : { kind: "clockedIn", punch: clock.open, elapsedMs: now - clock.open.clockInAt };
  }
  const target = pickClockInShift(clock.candidates, now);
  if (target !== null) {
    return { kind: "ready", target, startedMs: now >= target.startsAt ? now - target.startsAt : null };
  }
  if (clock.next !== null) {
    return { kind: "upcoming", next: clock.next, opensAt: clock.next.startsAt - EARLY_WINDOW_MS };
  }
  return { kind: "none" };
}

// The big button: "Clock in · Maple House 7:00 AM – 3:00 PM".
export const clockInLabel = (target: ClockCandidate) =>
  `Clock in · ${target.homeName} ${formatShiftRange(target.startsAt, target.endsAt, target.timezone)}`;

// Under it once the shift has begun: "Started 6 min ago", "Started 1 h 5 m ago".
export function startedText(startedMs: number): string {
  const minutes = Math.floor(startedMs / MINUTE);
  if (minutes < 1) return "Starting now";
  return minutes < 60 ? `Started ${minutes} min ago` : `Started ${formatElapsed(startedMs)} ago`;
}

// Before the window: "Next shift · Maple House · Tue 3:00 PM – 11:00 PM".
export const nextShiftText = (next: NextShift) =>
  `Next shift · ${next.homeName} · ${formatWeekday(localDateString(next.startsAt, next.timezone))} ${formatShiftRange(next.startsAt, next.endsAt, next.timezone)}`;

// The disabled button then: "Clock in opens at 2:45 PM".
export const opensAtText = (opensAt: number, timeZone: string) =>
  `Clock in opens at ${formatPunchClock(opensAt, timeZone)}`;

// Once clocked in: "Clocked in · 6:58 AM · Maple House".
export const clockedInText = (punch: OpenPunch) =>
  `Clocked in · ${formatPunchClock(punch.clockInAt, punch.timezone)} · ${punch.homeName}`;

// The clock-out confirm: "Clock out at 3:04 PM?".
export const clockOutConfirmText = (now: number, timeZone: string) =>
  `Clock out at ${formatPunchClock(now, timeZone)}?`;

// The missed state: "You didn't clock out of Tue 7:00 AM – 3:00 PM at Maple
// House." or, with no shift, "You've been clocked in at Maple House since
// Tue 7:00 AM."
export function missedText(punch: OpenPunch): string {
  if (punch.shift === null) {
    return `You've been clocked in at ${punch.homeName} since ${dayAndClock(punch.clockInAt, punch.timezone)}.`;
  }
  const { startsAt, endsAt } = punch.shift;
  return `You didn't clock out of ${formatWeekday(localDateString(startsAt, punch.timezone))} ${formatShiftRange(startsAt, endsAt, punch.timezone)} at ${punch.homeName}.`;
}

// Where "When did you leave?" starts, in the punch's zone: the shift's end
// (or now, if that's sooner), never before the clock-in. With no shift
// there's nothing to suggest, so the time starts empty (the date is
// today's) and they type it.
export function leftAtDefault(
  punch: { clockInAt: number; timezone: string; shift: ShiftTimes | null },
  now: number,
): PunchTimeValue {
  if (punch.shift === null) {
    return { date: localDateString(Math.max(now, punch.clockInAt), punch.timezone), time: "", occurrence: null };
  }
  return timeValueOf(Math.max(punch.clockInAt, Math.min(punch.shift.endsAt, now)), punch.timezone);
}

// The card's line after each action (announced, then shown).
export const clockedInDoneText = (clockInAt: number, timeZone: string) =>
  `Clocked in at ${formatPunchClock(clockInAt, timeZone)}`;
export const clockedOutDoneText = (clockOutAt: number, timeZone: string) =>
  `Clocked out at ${formatPunchClock(clockOutAt, timeZone)}`;
export const REPORTED_TEXT = "Sent to your admin. You can clock in now.";

// After Set clock-out / Check: "Clock-out set for Jane Doe", "Checked
// Jane Doe's clock-out", "Clock-out changed for Jane Doe".
export function reviewDoneText(kind: "set" | "confirm" | "change", name: string | null): string {
  const who = name ?? "Unnamed member";
  if (kind === "set") return `Clock-out set for ${who}`;
  if (kind === "change") return `Clock-out changed for ${who}`;
  return `Checked ${who}'s clock-out`;
}

// A typed time as the instant to send, or what's wrong with it (missing,
// skipped by spring forward, or which of two fall-back times).
export function punchTimeAt(value: PunchTimeValue, timeZone: string): { ms: number } | { problem: string } {
  const resolved = resolvePunchTime(value, timeZone);
  if (resolved.kind === "ok") return { ms: resolved.ms };
  if (resolved.kind === "error") return { problem: resolved.message };
  return { problem: PICK_OCCURRENCE };
}

export type Tone = "success" | "warning" | "muted";

// One "On now" row's words, never colour alone.
export function onNowRowText(row: WhoIsOnRow, timeZone: string): { status: string; tone: Tone } {
  const at = (ms: number | null | undefined) => (ms == null ? "" : formatPunchClock(ms, timeZone));
  switch (row.state) {
    case "missedClockOut":
      return {
        status: `Missed clock-out · since ${at(row.clockInAt)}${row.active ? "" : " · No access"}`,
        tone: "warning",
      };
    case "clockedIn":
      return { status: `Clocked in ${at(row.clockInAt)}`, tone: "success" };
    case "unscheduled":
      return { status: "Clocked in · not scheduled", tone: "muted" };
    case "notClockedIn":
      return row.elsewhereHomeName !== null
        ? { status: `Not clocked in · clocked in at ${row.elsewhereHomeName}`, tone: "warning" }
        : { status: `Not clocked in · shift started ${at(row.shift?.startsAt)}`, tone: "warning" };
  }
}

const STATE_ORDER: Record<WhoIsOnRow["state"], number> = {
  missedClockOut: 0,
  notClockedIn: 1,
  clockedIn: 2,
  unscheduled: 3,
};

// What needs a look first: missed clock-outs, then shifts nobody clocked in
// to, then everyone working; by name within each.
export function sortOnNow(rows: readonly WhoIsOnRow[]): WhoIsOnRow[] {
  return [...rows].sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] || (a.name ?? "").localeCompare(b.name ?? ""),
  );
}

// The "On now" card with nobody on: red when a shift is running.
export function onNowEmptyText(homeName: string, shiftRunningNobodyIn: boolean): string {
  return shiftRunningNobodyIn
    ? `${homeName} has a shift now but nobody is clocked in`
    : `Nobody is clocked in at ${homeName}`;
}

// One "Clock-outs to check" row: "since Tue 7:00 AM" · Set clock-out;
// "says they left at 3:10 PM Tue" · Check; "clocked out at 7:02 AM Wed" ·
// Check. An open punch whose shift was extended past the flag isn't past
// due any more by the client clock: "Still on shift (extended)", with Set
// clock-out tucked away (extended: true).
export function checkRowText(
  item: ClockOutToCheck,
  now: number,
): {
  detail: string;
  action: "setClockOut" | "check";
  actionLabel: string;
  extended: boolean;
} {
  if (item.state === "open" || item.clockOutAt === null) {
    const extended = !isPastDue({ status: "open", clockInAt: item.clockInAt }, item.shift, now);
    return {
      detail: extended
        ? `Still on shift (extended) · since ${dayAndClock(item.clockInAt, item.timezone)}`
        : `since ${dayAndClock(item.clockInAt, item.timezone)}`,
      action: "setClockOut",
      actionLabel: "Set clock-out",
      extended,
    };
  }
  return {
    detail:
      item.state === "reported"
        ? `says they left at ${clockAndDay(item.clockOutAt, item.timezone)}`
        : `clocked out at ${clockAndDay(item.clockOutAt, item.timezone)}`,
    action: "check",
    actionLabel: "Check",
    extended: false,
  };
}

// "7:00 AM – 3:00 PM" scheduled vs "6:58 AM – 3:10 PM" actual, for Check.
export function scheduledVsActual(item: ClockOutToCheck): { scheduled: string | null; actual: string } {
  const tz = item.timezone;
  const end = item.clockOutAt === null ? "now" : formatPunchClock(item.clockOutAt, tz);
  return {
    scheduled: item.shift ? formatShiftRange(item.shift.startsAt, item.shift.endsAt, tz) : null,
    actual: `${formatPunchClock(item.clockInAt, tz)} – ${end}`,
  };
}

// Who reads the labels: a punch waiting for review is "Waiting for admin"
// to its person and "Needs check" to the admin who must act on it.
export type TagAudience = "staff" | "admin";

// A punch row's labels, in reading order.
export function punchTags(flags: PunchFlags, audience: TagAudience = "staff"): string[] {
  return [
    flags.late && "Late",
    flags.unscheduled && "Unscheduled",
    flags.missed && "Missed clock-out",
    flags.edited && "Edited by admin",
    flags.checked && !flags.edited && "Checked by admin",
    flags.reviewNeeded && (audience === "admin" ? "Needs check" : "Waiting for admin"),
  ].filter((t): t is string => t !== false);
}
