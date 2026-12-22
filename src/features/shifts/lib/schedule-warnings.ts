import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import { localTimeString, weekBounds } from "../../../../convex/lib/localTime";
import { clock, compactClock } from "./shift-format";

// Availability and time-off warnings in the admin's schedule (Steps 7a,
// 7b): the week grid's per-cell marks, the person picker's tags and the
// shift dialog's Save label. Warn, never block.

export type Interval = { startsAt: number; endsAt: number };

type WarningKind = FunctionReturnType<
  typeof api.scheduleWarnings.assignmentCheck
>["warnings"][number]["kind"];

// Free time in a cell: "Not free", or the free part of the day ("Free
// 7a–3p", "Free until 6a", "Free from 10p"). None when free all day or
// with no availability saved.
export type CellMarker =
  | { kind: "notFree"; text: "Not free"; spoken: string }
  | { kind: "free"; text: string; spoken: string };

// Time off in a cell: approved "Off" / "Off until 2p" / "Off from 6p" /
// "Off 10a–2p", or a pending "Off? (asked)".
export type TimeOffBadge = { kind: "approved" | "pending"; text: string; spoken: string };

// Everything a member's day cell shows besides its shifts.
export type DayMarks = { free: CellMarker | null; timeOff: TimeOffBadge | null };

// The parts of `spans` inside [dayStart, dayEnd), as compact and spoken
// text ("until 6a", "from 10p", "7a–3p"), or null when none touch the day.
function dayParts(spans: readonly Interval[], dayStart: number, dayEnd: number, timeZone: string) {
  const parts = spans
    .map((i) => ({ startsAt: Math.max(i.startsAt, dayStart), endsAt: Math.min(i.endsAt, dayEnd) }))
    .filter((i) => i.startsAt < i.endsAt);
  if (parts.length === 0) return null;
  const whole = parts.length === 1 && parts[0].startsAt === dayStart && parts[0].endsAt === dayEnd;
  const at = (ms: number) => localTimeString(ms, timeZone);
  const describe = (fmt: (hhmm: string) => string, to: string) =>
    parts
      .map((p) =>
        p.startsAt === dayStart
          ? `until ${fmt(at(p.endsAt))}`
          : p.endsAt === dayEnd
            ? `from ${fmt(at(p.startsAt))}`
            : `${fmt(at(p.startsAt))}${to}${fmt(at(p.endsAt))}`,
      )
      .join(", ");
  return { whole, text: describe(compactClock, "–"), spoken: describe(clock, " to ") };
}

// `free`: the person's free time (merged, sorted instants), or null for
// free at all times. [dayStart, dayEnd) is one local day in the home's zone
// (weekBounds), so a 23- or 25-hour DST day is handled by the instants.
export function cellMarker(
  free: readonly Interval[] | null,
  dayStart: number,
  dayEnd: number,
  timeZone: string,
): CellMarker | null {
  if (free === null) return null;
  const parts = dayParts(free, dayStart, dayEnd, timeZone);
  if (parts === null) return { kind: "notFree", text: "Not free", spoken: "Not free this day" };
  if (parts.whole) return null;
  return { kind: "free", text: `Free ${parts.text}`, spoken: `Free ${parts.spoken}` };
}

type TimeOffRow = Interval & { status: "approved" | "pending" };

// The day's time-off badge: approved time off wins over a pending request.
export function timeOffBadge(
  rows: readonly TimeOffRow[],
  dayStart: number,
  dayEnd: number,
  timeZone: string,
): TimeOffBadge | null {
  const approved = dayParts(rows.filter((r) => r.status === "approved"), dayStart, dayEnd, timeZone);
  if (approved !== null) {
    return approved.whole
      ? { kind: "approved", text: "Off", spoken: "Off (approved time off)" }
      : {
          kind: "approved",
          text: `Off ${approved.text}`,
          spoken: `Off ${approved.spoken} (approved time off)`,
        };
  }
  const pending = dayParts(rows.filter((r) => r.status === "pending"), dayStart, dayEnd, timeZone);
  if (pending === null) return null;
  return { kind: "pending", text: "Off? (asked)", spoken: "Asked for time off" };
}

type WeekMarkers = {
  weekStartDate: string;
  timezone: string;
  members: readonly { memberId: string; free: readonly Interval[] | null; timeOff: readonly TimeOffRow[] }[];
};

// Every member's marks for each of the 7 days of the week on screen, keyed
// by memberId. Null when the markers are for another week (still loading
// the new one). Members with nothing to show are left out.
export function weekCellMarkers(
  markers: WeekMarkers,
  weekStartDate: string,
): Map<string, DayMarks[]> | null {
  if (markers.weekStartDate !== weekStartDate) return null;
  const bounds = weekBounds(markers.weekStartDate, markers.timezone);
  const byMember = new Map<string, DayMarks[]>();
  for (const { memberId, free, timeOff } of markers.members) {
    if (free === null && timeOff.length === 0) continue;
    byMember.set(
      memberId,
      Array.from({ length: 7 }, (_, i) => ({
        free: cellMarker(free, bounds[i], bounds[i + 1], markers.timezone),
        timeOff: timeOffBadge(timeOff, bounds[i], bounds[i + 1], markers.timezone),
      })),
    );
  }
  return byMember;
}

// Why a chip carries the warning icon, said in its accessible name.
export type ShiftWarning = "outsideHours" | "approvedTimeOff";

export const SHIFT_WARNING_TEXT: Record<ShiftWarning, string> = {
  outsideHours: "outside their free hours",
  approvedTimeOff: "during approved time off",
};

// The week's warned chips by shift id. Approved time off wins when both
// apply (it's the stronger reason). Empty for another week's markers.
export function shiftWarnings(
  markers: { weekStartDate: string; outsideHoursShiftIds: readonly string[]; approvedTimeOffShiftIds: readonly string[] },
  weekStartDate: string,
): Map<string, ShiftWarning> {
  const byShift = new Map<string, ShiftWarning>();
  if (markers.weekStartDate !== weekStartDate) return byShift;
  for (const id of markers.outsideHoursShiftIds) byShift.set(id, "outsideHours");
  for (const id of markers.approvedTimeOffShiftIds) byShift.set(id, "approvedTimeOff");
  return byShift;
}

// Warnings from scheduleWarnings.assignmentCheck. Info-only kinds (pending
// time off) don't change the button; every other kind, including any the
// server adds later, makes Save read "Assign anyway".
const INFO_ONLY_KINDS: readonly string[] = ["pendingTimeOff"] satisfies WarningKind[];

export const isBlockingWarning = (warning: { kind: string }) => !INFO_ONLY_KINDS.includes(warning.kind);

// Whether the form assigns someone anew: a new shift, or an edit that
// changes the person or the times. An unchanged edit keeps its amber note
// but plain "Save".
export function isNewAssignment(
  editing: { memberId?: string | null; startsAt: number; endsAt: number } | null,
  next: { memberId: string | null; startsAt: number; endsAt: number } | null,
): boolean {
  if (editing === null) return true;
  if (next === null) return false;
  return (
    (editing.memberId ?? null) !== next.memberId ||
    editing.startsAt !== next.startsAt ||
    editing.endsAt !== next.endsAt
  );
}

// The shift dialog's Save button.
export function saveButtonLabel(opts: {
  editing: boolean;
  isPending: boolean;
  newAssignment: boolean;
  warnings: readonly { kind: string }[];
}): string {
  if (opts.isPending) return "Saving…";
  if (opts.newAssignment && opts.warnings.some(isBlockingWarning)) return "Assign anyway";
  return opts.editing ? "Save" : "Add shift";
}

// A picker tag from scheduleWarnings.pickerTags.
export type PickerTag = { outsideHours: boolean; timeOff: "approved" | "pending" | null };

// " · Off (approved)", " · Not free then · Asked for time off", or "".
export function pickerTagText(tag: PickerTag | undefined): string {
  if (tag === undefined) return "";
  const parts = [
    tag.timeOff === "approved" ? "Off (approved)" : tag.outsideHours ? "Not free then" : null,
    tag.timeOff === "pending" ? "Asked for time off" : null,
  ].filter((p) => p !== null);
  return parts.map((p) => ` · ${p}`).join("");
}

const tier = (tag: PickerTag | undefined) =>
  tag === undefined ? 0 : tag.timeOff === "approved" ? 2 : tag.outsideHours ? 1 : 0;

// The picker's people: free first, then "Not free then", then "Off
// (approved)", each tier keeping its order. A pending request alone
// doesn't move anyone.
export function sortByAvailability<T extends { _id: string }>(
  people: readonly T[],
  tags: ReadonlyMap<string, PickerTag>,
): T[] {
  return people
    .map((person, i) => ({ person, i, t: tier(tags.get(person._id)) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(({ person }) => person);
}

export type Kept<T> = { key: string; value: T };

// Keep-last for a live answer whose arguments change as the admin types:
// show the new result once it's in; until then the last one for the same
// key (the same person), else nothing. `keep` is what to remember next.
export function nextShown<T>(
  last: Kept<T> | null,
  key: string | null,
  result: T | undefined,
): { shown: T | undefined; keep: Kept<T> | null } {
  if (key === null) return { shown: undefined, keep: last };
  if (result !== undefined) {
    return { shown: result, keep: last?.key === key && last.value === result ? last : { key, value: result } };
  }
  return { shown: last?.key === key ? last.value : undefined, keep: last };
}
