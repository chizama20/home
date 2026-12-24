import { formatShortDate, localDateString, weekBounds } from "../../../../convex/lib/localTime";
import { formatShiftRange, formatWeekday } from "../../../../convex/lib/shiftFormat";
import { formatHours as formatDecimalHours } from "../../../../convex/lib/timesheetMath";
import type { MyPunch, PunchFlags, PunchListRow, ShiftTimes } from "../types";
import { formatElapsed, formatPunchClock, punchTags, type TagAudience } from "./clock-copy";

// Lays punches out for the Time page (Step 8a): staff "My hours" by day,
// the admin punch list by person, and the words on each row. Every time
// reads in the punch's own home zone.

// How hours read (Baba, Dec 22): staff see "8 h 6 m" (easier to read);
// admins see 2 decimals, "8.10 h", rounded exactly as timesheets, payroll
// and the export do (integer hundredths, half-up; never toFixed's floats).
export type HoursStyle = "hm" | "decimal";

export function formatHours(ms: number, style: HoursStyle): string {
  if (style === "hm") return formatElapsed(ms);
  return formatDecimalHours(Math.max(0, ms));
}

// A punch's day: the local date of its clock-in in its home's zone.
export const punchDay = (punch: { clockInAt: number }, timeZone: string) =>
  localDateString(punch.clockInAt, timeZone);

// A time range that says which day: the end gets its weekday when it's on
// another local date than the start ("11:00 PM – Wed 7:00 AM"), and the
// start gets its date when it's on another date than `refDate` (a fix that
// moves a clock-in to the day before: "Mon, Nov 30, 11:00 PM – 7:00 AM").
// "– now" while open.
export function dayAwareRange(
  startMs: number,
  endMs: number | null | undefined,
  timeZone: string,
  refDate?: string,
): string {
  const startDate = localDateString(startMs, timeZone);
  const startClock = formatPunchClock(startMs, timeZone);
  const start = refDate !== undefined && startDate !== refDate ? `${formatShortDate(startDate)}, ${startClock}` : startClock;
  if (endMs == null) return `${start} – now`;
  return `${start} – ${dayAwareClock(endMs, timeZone, startDate)}`;
}

// One time, with its weekday when it isn't on `refDate`: "3:40 PM",
// "Wed 3:40 PM".
export function dayAwareClock(ms: number, timeZone: string, refDate: string): string {
  const date = localDateString(ms, timeZone);
  const clock = formatPunchClock(ms, timeZone);
  return date === refDate ? clock : `${formatWeekday(date)} ${clock}`;
}

// What was worked: "6:58 AM – 3:04 PM", "11:00 PM – Wed 7:02 AM" when it
// ends on another day, "6:58 AM – now" while open.
export const actualRange = (punch: { clockInAt: number; clockOutAt?: number | null }, timeZone: string) =>
  dayAwareRange(punch.clockInAt, punch.clockOutAt, timeZone);

// What was planned: "7:00 AM – 3:00 PM", or null for an Unscheduled Punch.
export const scheduledRange = (shift: ShiftTimes | null | undefined, timeZone: string) =>
  shift == null ? null : formatShiftRange(shift.startsAt, shift.endsAt, timeZone);

// A punch's hours ("8 h 6 m" / "8.10 h"), or "In progress" while it's
// open (it isn't counted yet).
export const punchHours = (punch: { clockInAt: number; clockOutAt?: number | null }, style: HoursStyle) =>
  punch.clockOutAt == null ? "In progress" : formatHours(punch.clockOutAt - punch.clockInAt, style);

export type TagTone = "warning" | "neutral";

// A punch row's labels with their tone: amber for what someone must act
// on or know about (Late, Missed clock-out, Waiting for admin); neutral
// for facts (Unscheduled, Edited by admin). Words always carry the meaning.
const WARNING_TAGS: ReadonlySet<string> = new Set(["Late", "Missed clock-out", "Waiting for admin", "Needs check"]);

export function punchTagList(flags: PunchFlags, audience: TagAudience = "staff"): { label: string; tone: TagTone }[] {
  return punchTags(flags, audience).map((label) => ({
    label,
    tone: WARNING_TAGS.has(label) ? "warning" : "neutral",
  }));
}

export type HoursDay = { date: string; punches: MyPunch[]; totalMs: number };

// A closed punch's time inside the week (its home's week bounds), as the
// server's totalMs counts it: a punch across a week boundary counts once
// in all. Open punches count nothing yet.
export function inWeekMs(
  punch: { clockInAt: number; clockOutAt?: number | null; timezone: string },
  weekStartDate: string,
): number {
  if (punch.clockOutAt == null) return 0;
  const bounds = weekBounds(weekStartDate, punch.timezone);
  return Math.max(0, Math.min(punch.clockOutAt, bounds[7]) - Math.max(punch.clockInAt, bounds[0]));
}

// "My hours": days that have punches, in date order, each soonest first.
// Day totals count only time inside the week, so the days add up to the
// week total; each row still shows its real times and hours.
export function groupByDay(punches: readonly MyPunch[], weekStartDate: string): HoursDay[] {
  const byDate = new Map<string, MyPunch[]>();
  for (const punch of punches) {
    const date = punchDay(punch, punch.timezone);
    byDate.set(date, [...(byDate.get(date) ?? []), punch]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, day]) => {
      const sorted = [...day].sort((a, b) => a.clockInAt - b.clockInAt);
      return {
        date,
        punches: sorted,
        totalMs: sorted.reduce((sum, p) => sum + inWeekMs(p, weekStartDate), 0),
      };
    });
}

// The line under "My hours": "Week total · 38 h 15 m", and "· 1 still
// open" while a punch isn't closed.
export function weekTotalText(totalMs: number, openCount: number): string {
  const open = openCount === 0 ? "" : ` · ${openCount} still open`;
  return `Week total · ${formatHours(totalMs, "hm")}${open}`;
}

export type PersonPunches = {
  memberId: string;
  name: string;
  active: boolean;
  rows: PunchListRow[];
  totalMs: number;
};

// The admin punch list: one group per person, by name, each with their
// punches soonest first and their closed hours inside the week (the home's
// week bounds), counted as My hours and the server count them, so a punch
// carried over from the previous week adds only its part in this week.
// Voided punches are left out unless `showRemoved` (then listed, never
// counted).
export function groupByPerson(
  rows: readonly PunchListRow[],
  weekStartDate: string,
  timezone: string,
  showRemoved = false,
): PersonPunches[] {
  const byMember = new Map<string, PersonPunches>();
  for (const row of rows) {
    if (row.status === "voided" && !showRemoved) continue;
    const group = byMember.get(row.memberId) ?? {
      memberId: row.memberId,
      name: row.name ?? "Unnamed member",
      active: row.active,
      rows: [],
      totalMs: 0,
    };
    group.rows.push(row);
    if (row.status !== "voided") group.totalMs += inWeekMs({ ...row, timezone }, weekStartDate);
    byMember.set(row.memberId, group);
  }
  return [...byMember.values()]
    .map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => a.clockInAt - b.clockInAt) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The admin list's clock-out cell: "3:04 PM", "Wed 7:02 AM" when it's
// another day than the clock-in, "Still clocked in" while open.
export function clockOutText(punch: { clockInAt: number; clockOutAt?: number | null }, timeZone: string): string {
  if (punch.clockOutAt == null) return "Still clocked in";
  const end = formatPunchClock(punch.clockOutAt, timeZone);
  const day = localDateString(punch.clockOutAt, timeZone);
  return day === localDateString(punch.clockInAt, timeZone) ? end : `${formatWeekday(day)} ${end}`;
}
