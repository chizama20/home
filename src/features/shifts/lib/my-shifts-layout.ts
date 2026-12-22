import { timezoneLabel } from "@/features/homes/timezones";
import type { Id } from "../../../../convex/_generated/dataModel";

// Lays "My shifts" (shifts.mine) out as a list grouped by day. Each shift
// is placed and shown in its own home's zone (the server already worked
// out which day of the week it starts on).

export type MyShift = {
  _id: Id<"shifts">;
  homeId: Id<"homes">;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
  note?: string;
  // The caller's pending drop request for it, if any.
  myRequestId: Id<"shiftRequests"> | null;
};

export type MyWeek = {
  weekStartDate: string;
  days: readonly string[];
  shifts: readonly (MyShift & { dayIndex: number })[];
  continuing: readonly MyShift[];
};

export type MyEntry = {
  shift: MyShift;
  // Started before this week and still running at its start; listed on the
  // first day.
  fromLastWeek: boolean;
};

export type MyDay = { date: string; entries: MyEntry[] };

// Only days with something on them, in order. Shifts from last week lead
// the first day; the rest sit on their start day, earliest first.
export function groupMyShifts(week: MyWeek): MyDay[] {
  const byDay: MyEntry[][] = week.days.map(() => []);
  for (const shift of week.continuing) {
    byDay[0].push({ shift, fromLastWeek: true });
  }
  for (const { dayIndex, ...shift } of week.shifts) {
    byDay[dayIndex]?.push({ shift, fromLastWeek: false });
  }
  return week.days
    .map((date, i) => ({
      date,
      entries: byDay[i].sort(
        (a, b) =>
          Number(b.fromLastWeek) - Number(a.fromLastWeek) || a.shift.startsAt - b.shift.startsAt,
      ),
    }))
    .filter((day) => day.entries.length > 0);
}

// Name the home on each shift when it could be any of several: the org has
// more than one home, or this week spans more than one (one since archived).
export function showHomeNames(week: MyWeek, orgHomeCount: number): boolean {
  if (orgHomeCount > 1) return true;
  const homes = new Set([...week.shifts, ...week.continuing].map((s) => s.homeId));
  return homes.size > 1;
}

// The line above a list of shifts when times aren't in the device's zone:
// "Times are in Eastern (Detroit)." for one zone, or "Times are in each
// home's time zone." when the shifts span several. Null when every shift
// is in the device's zone (or there are none).
export function zonesNote(
  shifts: Iterable<{ timezone: string }>,
  deviceZone: string,
): string | null {
  const zones = new Set(Array.from(shifts, (s) => s.timezone));
  if (zones.size === 0 || (zones.size === 1 && zones.has(deviceZone))) return null;
  if (zones.size > 1) return "Times are in each home's time zone.";
  return `Times are in ${timezoneLabel([...zones][0])}.`;
}

// zonesNote for a week of My shifts.
export const zoneNote = (week: MyWeek, deviceZone: string) =>
  zonesNote([...week.shifts, ...week.continuing], deviceZone);
