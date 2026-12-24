import { localDateString } from "../../../../convex/lib/localTime";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isMultiDay } from "./shift-format";

// Lays a home's week (shifts.listWeek) out as schedule rows: open shifts
// first, then people in the server's order, each with one list of entries
// per day. Shared by the desktop grid and the phone day list.

export type WeekShift = {
  _id: Id<"shifts">;
  memberId: Id<"members"> | null;
  startsAt: number;
  endsAt: number;
  status: "draft" | "published";
  note?: string;
  needsNewTime: boolean;
  // Someone clocked in to it (Step 8, admin rows only): it keeps its person
  // and home and can't be deleted; only its times can change. Staff rows
  // leave it out.
  hasPunches?: boolean;
};

export type WeekMember = {
  _id: Id<"members">;
  name: string | null;
  primaryHere?: boolean;
  active?: boolean;
};

export type WeekInput = {
  days: readonly string[];
  timezone: string;
  members: readonly WeekMember[];
  shifts: readonly (WeekShift & { dayIndex: number })[];
  continuing: readonly WeekShift[];
};

// What one day cell shows.
// - start: the shift begins this day (its chip).
// - continued: a shift that began earlier is still running this day. Drawn
//   for multi-day shifts on each later day, and for shifts that began last
//   week on day 0 onwards (their chip is in last week's grid).
export type CellEntry =
  | { kind: "start"; shift: WeekShift }
  | {
      kind: "continued";
      shift: WeekShift;
      // Day 0 of a shift that began before this week.
      fromLastWeek: boolean;
      // It ends this day ("until 7a"); otherwise it runs all day.
      endsHere: boolean;
    };

export type WeekRow = {
  // "open" for the open-shifts row, else the member id.
  key: string;
  memberId: Id<"members"> | null;
  name: string | null;
  // Admin rows only: false for a deactivated member on a past shift.
  active: boolean;
  // Total length of the shifts starting this week (continuing ones belong
  // to last week).
  scheduledMs: number;
  // Shifts starting this week.
  shiftCount: number;
  cells: CellEntry[][];
};

export const OPEN_ROW_KEY = "open";

// The day index (0-6) a shift ends on within `days`; 6 when it runs past the
// week. A shift ending exactly at midnight ends on the day before.
function endDayIndex(shift: WeekShift, days: readonly string[], timeZone: string): number {
  const endDate = localDateString(shift.endsAt - 1, timeZone);
  const index = days.indexOf(endDate);
  if (index >= 0) return index;
  return endDate > days[days.length - 1] ? days.length - 1 : 0;
}

const emptyCells = (count: number): CellEntry[][] => Array.from({ length: count }, () => []);

// `withOpenRow`: always include the open-shifts row (admins add to it);
// otherwise only when it has something to show.
export function buildWeekRows(week: WeekInput, withOpenRow: boolean): WeekRow[] {
  const dayCount = week.days.length;
  const rows = new Map<string, WeekRow>();
  const newRow = (memberId: Id<"members"> | null, name: string | null, active: boolean): WeekRow => ({
    key: memberId ?? OPEN_ROW_KEY,
    memberId,
    name,
    active,
    scheduledMs: 0,
    shiftCount: 0,
    cells: emptyCells(dayCount),
  });

  rows.set(OPEN_ROW_KEY, newRow(null, null, true));
  for (const member of week.members) {
    rows.set(member._id, newRow(member._id, member.name, member.active ?? true));
  }
  // The server lists everyone on a shift; a missing row is only a safety net.
  const rowFor = (memberId: Id<"members"> | null): WeekRow => {
    const key = memberId ?? OPEN_ROW_KEY;
    let row = rows.get(key);
    if (row === undefined) {
      row = newRow(memberId, null, true);
      rows.set(key, row);
    }
    return row;
  };

  const markFollowingDays = (
    row: WeekRow,
    shift: WeekShift,
    from: number,
    fromLastWeek: boolean,
  ) => {
    const endIndex = endDayIndex(shift, week.days, week.timezone);
    const runsPastWeek = localDateString(shift.endsAt - 1, week.timezone) > week.days[dayCount - 1];
    for (let day = from; day <= endIndex; day++) {
      row.cells[day].push({
        kind: "continued",
        shift,
        fromLastWeek: fromLastWeek && day === 0,
        endsHere: day === endIndex && !runsPastWeek,
      });
    }
  };

  for (const shift of week.continuing) {
    markFollowingDays(rowFor(shift.memberId), shift, 0, true);
  }
  for (const shift of week.shifts) {
    const row = rowFor(shift.memberId);
    row.cells[shift.dayIndex].push({ kind: "start", shift });
    row.scheduledMs += shift.endsAt - shift.startsAt;
    row.shiftCount += 1;
    if (isMultiDay(shift.startsAt, shift.endsAt, week.timezone)) {
      markFollowingDays(row, shift, shift.dayIndex + 1, false);
    }
  }

  for (const row of rows.values()) {
    for (const cell of row.cells) {
      cell.sort(
        (a, b) =>
          (a.kind === "continued" ? 0 : 1) - (b.kind === "continued" ? 0 : 1) ||
          a.shift.startsAt - b.shift.startsAt,
      );
    }
  }

  const open = rows.get(OPEN_ROW_KEY);
  const hasOpen = open !== undefined && open.cells.some((cell) => cell.length > 0);
  if (!withOpenRow && !hasOpen) rows.delete(OPEN_ROW_KEY);
  return [...rows.values()];
}

// True when the week has nothing to draw (no shift starts or runs in it).
export const isEmptyWeek = (week: Pick<WeekInput, "shifts" | "continuing">) =>
  week.shifts.length === 0 && week.continuing.length === 0;

// Staff read the schedule for themselves first: their own row moves to the
// top (above open shifts and coworkers); the rest keep their order.
export function selfFirst(rows: readonly WeekRow[], selfMemberId: Id<"members">): WeekRow[] {
  const self = rows.find((row) => row.memberId === selfMemberId);
  return self === undefined ? [...rows] : [self, ...rows.filter((row) => row !== self)];
}
