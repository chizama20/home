// Hours and overtime (Step 9a, docs/step-9-phase0-domain-model.md §2.2,
// §2.3), shared by the server and the UI. Free of server imports so the
// Next.js app can bundle it.
//
// Hours are real elapsed time, clockOutAt − clockInAt in exact ms, cut at
// payroll-zone midnights (R 408.702(1)(e) daily totals). Overtime is the
// time after the 40th hour of each workweek, counted in time order across
// every home and across pay-period edges (FLSA, MCL 408.934a; no daily
// overtime). Figures are rounded only when shown or exported, to integer
// hundredths of an hour, and a rounded total is always regular + overtime.
import type { Id } from "../_generated/dataModel";
import { appError } from "./errors";
import { addLocalDays, startOfLocalDay } from "./localTime";
import {
  computationWindow,
  type Period,
  type WorkweekRule,
  workweekContaining,
} from "./payPeriods";

const HOUR_MS = 60 * 60 * 1000;

// Exactly 40:00:00 in a workweek is regular; overtime starts after it.
export const OVERTIME_AFTER_MS = 40 * HOUR_MS;

// Stamped on every snapshot and in every checksum; a future rule (8-and-80)
// gets a new tag.
export const RULES_TAG = "weekly40-v1";

// A punch as the engine reads it. Only closed punches count: voided ones
// are dropped and open ones are counted live by the client (§2.3 step 5).
export type HourPunch = {
  _id: Id<"punches">;
  homeId: Id<"homes">;
  clockInAt: number;
  clockOutAt: number | null;
  status: "open" | "closed" | "voided";
  editCount: number;
};

// The local dates of a window and their first instants: day i is
// [starts[i], starts[i + 1]), so starts has one more entry than dates.
export type DayBoundaries = { dates: string[]; starts: number[] };

// A punch's part inside one payroll-zone day.
export type DaySegment = {
  punchId: Id<"punches">;
  homeId: Id<"homes">;
  date: string;
  startAt: number;
  endAt: number;
};

export type HoursResult = {
  totals: { regularMs: number; overtimeMs: number; totalMs: number };
  // Every workweek touching the period, in order. carriedInMs: hours in the
  // part before the period, which count toward the 40 but aren't paid here.
  weeks: {
    start: string;
    endExclusive: string;
    short: boolean;
    carriedInMs: number;
    regularMs: number;
    overtimeMs: number;
  }[];
  // Sorted by homeId.
  homes: { homeId: Id<"homes">; regularMs: number; overtimeMs: number }[];
  // Sorted by date, then homeId.
  days: { date: string; homeId: Id<"homes">; regularMs: number; overtimeMs: number }[];
  // Each day segment inside the period with its split, by startAt (the
  // person view's rows; not part of the checksum or the snapshot).
  segments: (DaySegment & { regularMs: number; overtimeMs: number })[];
  // Each punch with time inside the period, by clockInAt; countedFrom/To is
  // that part ("continues" / "continued" at a boundary).
  punches: {
    punchId: Id<"punches">;
    homeId: Id<"homes">;
    clockInAt: number;
    clockOutAt: number;
    countedFrom: number;
    countedTo: number;
    editCount: number;
  }[];
};

// The local-midnight instants from `fromDate` through the day after
// `toDate`, computed once per window (≤ ~45 startOfLocalDay calls).
export function dayBoundaries(fromDate: string, toDate: string, timeZone: string): DayBoundaries {
  if (toDate < fromDate) throw appError("VALIDATION", "The end date is before the start date");
  const dates: string[] = [];
  const starts: number[] = [];
  for (let date = fromDate; date <= toDate; date = addLocalDays(date, 1)) {
    dates.push(date);
    starts.push(startOfLocalDay(date, timeZone));
  }
  starts.push(startOfLocalDay(addLocalDays(toDate, 1), timeZone));
  return { dates, starts };
}

// The index of the day containing `ms`, for starts[0] ≤ ms < starts[last].
function dayIndexOf(starts: readonly number[], ms: number): number {
  let low = 0;
  let high = starts.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= ms) low = mid;
    else high = mid - 1;
  }
  return low;
}

// Each closed punch clipped to the window and cut at every payroll-zone
// midnight, the cuts found by binary search. Sorted by startAt (a member's
// punches never overlap: Step 8 invariant 2).
export function splitIntoDays(
  punches: readonly HourPunch[],
  days: DayBoundaries,
): DaySegment[] {
  const windowFrom = days.starts[0];
  const windowTo = days.starts[days.starts.length - 1];
  const segments: DaySegment[] = [];
  for (const punch of punches) {
    if (punch.status !== "closed" || punch.clockOutAt === null) continue;
    let from = Math.max(punch.clockInAt, windowFrom);
    const to = Math.min(punch.clockOutAt, windowTo);
    if (from >= to) continue;
    for (let i = dayIndexOf(days.starts, from); from < to; i++) {
      const endAt = Math.min(to, days.starts[i + 1]);
      segments.push({ punchId: punch._id, homeId: punch.homeId, date: days.dates[i], startAt: from, endAt });
      from = endAt;
    }
  }
  return segments.sort((a, b) => a.startAt - b.startAt);
}

function addTo<K>(map: Map<K, { regularMs: number; overtimeMs: number }>, key: K, regularMs: number, overtimeMs: number) {
  const row = map.get(key) ?? { regularMs: 0, overtimeMs: 0 };
  row.regularMs += regularMs;
  row.overtimeMs += overtimeMs;
  map.set(key, row);
}

// One member's hours for one period (§2.3). The window starts with the
// period's first workweek so its earlier hours count toward the 40; only
// segments dated inside the period are paid here. Independent of `now`.
export function computeHours(input: {
  punches: readonly HourPunch[];
  period: Pick<Period, "start" | "end">;
  weeks: readonly WorkweekRule[];
  timeZone: string;
}): HoursResult {
  const { period } = input;
  const window = computationWindow(input.weeks, period);
  const days = dayBoundaries(window.from, period.end, input.timeZone);
  const segments = splitIntoDays(input.punches, days);
  const periodStartAt = days.starts[days.dates.indexOf(period.start)];
  const periodEndAt = days.starts[days.starts.length - 1];

  const weeks: HoursResult["weeks"] = [];
  const homes = new Map<Id<"homes">, { regularMs: number; overtimeMs: number }>();
  const dayRows = new Map<string, { regularMs: number; overtimeMs: number }>();
  const paidSegments: HoursResult["segments"] = [];
  const totals = { regularMs: 0, overtimeMs: 0, totalMs: 0 };

  let next = 0;
  for (let week = workweekContaining(input.weeks, window.from); week.start <= period.end; ) {
    const row = { ...week, carriedInMs: 0, regularMs: 0, overtimeMs: 0 };
    let workedMs = 0;
    for (; next < segments.length && segments[next].date < week.endExclusive; next++) {
      const segment = segments[next];
      const lengthMs = segment.endAt - segment.startAt;
      const regularMs = Math.min(lengthMs, Math.max(0, OVERTIME_AFTER_MS - workedMs));
      const overtimeMs = lengthMs - regularMs;
      workedMs += lengthMs;
      if (segment.date < period.start) {
        row.carriedInMs += lengthMs;
        continue;
      }
      row.regularMs += regularMs;
      row.overtimeMs += overtimeMs;
      addTo(homes, segment.homeId, regularMs, overtimeMs);
      addTo(dayRows, `${segment.date}|${segment.homeId}`, regularMs, overtimeMs);
      paidSegments.push({ ...segment, regularMs, overtimeMs });
    }
    totals.regularMs += row.regularMs;
    totals.overtimeMs += row.overtimeMs;
    weeks.push(row);
    week = workweekContaining(input.weeks, week.endExclusive);
  }
  totals.totalMs = totals.regularMs + totals.overtimeMs;

  const punches: HoursResult["punches"] = [];
  for (const punch of [...input.punches].sort((a, b) => a.clockInAt - b.clockInAt)) {
    if (punch.status !== "closed" || punch.clockOutAt === null) continue;
    const countedFrom = Math.max(punch.clockInAt, periodStartAt);
    const countedTo = Math.min(punch.clockOutAt, periodEndAt);
    if (countedFrom >= countedTo) continue;
    punches.push({
      punchId: punch._id,
      homeId: punch.homeId,
      clockInAt: punch.clockInAt,
      clockOutAt: punch.clockOutAt,
      countedFrom,
      countedTo,
      editCount: punch.editCount,
    });
  }

  return {
    totals,
    weeks,
    homes: [...homes]
      .map(([homeId, row]) => ({ homeId, ...row }))
      .sort((a, b) => (a.homeId < b.homeId ? -1 : a.homeId > b.homeId ? 1 : 0)),
    days: [...dayRows]
      .map(([key, row]) => {
        const [date, homeId] = key.split("|");
        return { date, homeId: homeId as Id<"homes">, ...row };
      })
      .sort((a, b) =>
        a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.homeId < b.homeId ? -1 : a.homeId > b.homeId ? 1 : 0,
      ),
    punches,
    segments: paidSegments,
  };
}

// The shifts' time inside [startAt, endAt), by instants. The caller passes
// only published, assigned shifts.
export function scheduledMs(
  shifts: readonly { startsAt: number; endsAt: number }[],
  bounds: { startAt: number; endAt: number },
): number {
  let total = 0;
  for (const shift of shifts) {
    total += Math.max(0, Math.min(shift.endsAt, bounds.endAt) - Math.max(shift.startsAt, bounds.startAt));
  }
  return total;
}

// An integer count of hundredths of an hour (36,000 ms each), half-up.
export function toHundredths(ms: number): number {
  if (!Number.isFinite(ms) || ms < 0) throw appError("VALIDATION", "Hours can't be negative");
  return Math.round(ms / 36_000);
}

// Rounded figures whose total is regular + overtime, so every row adds up.
export function roundedFigures(
  regularMs: number,
  overtimeMs: number,
): { regular: number; overtime: number; total: number } {
  const regular = toHundredths(regularMs);
  const overtime = toHundredths(overtimeMs);
  return { regular, overtime, total: regular + overtime };
}

// 8650 -> "86.50", built from the integer, never from a float.
export function formatHundredths(hundredths: number): string {
  if (!Number.isInteger(hundredths) || hundredths < 0) {
    throw appError("VALIDATION", "Hours must be a whole number of hundredths");
  }
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
}

// "86.50 h".
export function formatHours(ms: number): string {
  return `${formatHundredths(toHundredths(ms))} h`;
}

// cyrb53 (bryc, public domain): a fast 53-bit string hash. Not
// cryptographic; it only detects that figures changed between page and
// approval.
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// The approve mutation's stale guard (§5.4): a hash of every per-week and
// per-day figure, the punches (ids, times, edit counts), the settled
// no-clock-in shift ids, RULES_TAG, the payroll zone and the workweeks in
// force over the window (their dates are in `hours.weeks`). 14 hex digits.
export function checksum(input: {
  hours: HoursResult;
  settledShiftIds: readonly Id<"shifts">[];
  timeZone: string;
}): string {
  const { hours } = input;
  const parts = [
    RULES_TAG,
    input.timeZone,
    ...hours.weeks.map(
      (w) => `w:${w.start}:${w.endExclusive}:${w.short}:${w.carriedInMs}:${w.regularMs}:${w.overtimeMs}`,
    ),
    ...hours.days.map((d) => `d:${d.date}:${d.homeId}:${d.regularMs}:${d.overtimeMs}`),
    ...hours.punches.map(
      (p) => `p:${p.punchId}:${p.homeId}:${p.clockInAt}:${p.clockOutAt}:${p.editCount}`,
    ),
    ...[...input.settledShiftIds].sort().map((id) => `s:${id}`),
  ];
  return cyrb53(parts.join("\n")).toString(16).padStart(14, "0");
}
