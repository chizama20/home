// Availability rules (Step 7a, docs/step-7-phase0-domain-model.md §2.2),
// shared by the server and the availability form. Free of server imports so
// the Next.js app can bundle it.
//
// Availability is a weekly wall-clock pattern in one IANA zone (the
// document's `timezone`), never stored as UTC. It is resolved into instants
// on demand with resolveWallTime's "compatible" policy: a time in a
// spring-forward gap moves forward, a repeated fall-back time takes its first
// occurrence, and nothing is ever refused for DST (a weekly rule isn't one
// date). A member with no availability saved is free at all times.
import {
  addLocalDays,
  formatWallTime,
  localDateString,
  localWeekday,
  minutesToWallTime,
  resolveWallTime,
} from "./localTime";

const MINUTES_PER_DAY = 24 * 60;

// "Add hours" offers up to this many ranges a day.
export const MAX_RANGES_PER_DAY = 3;

// The server accepts minutes on multiples of 15; the form's pickers offer
// half hours (Baba, Dec 22).
export const MINUTE_STEP = 15;

// A version holds at most this many ranges (3 a day).
export const MAX_RANGES = 7 * MAX_RANGES_PER_DAY;

// "Starts on" may be at most this many days after the member's today.
export const MAX_STARTS_ON_DAYS = 365;

// The one-tap "All day".
export const ALL_DAY = { startMin: 0, endMin: MINUTES_PER_DAY } as const;

export type AvailabilityRange = {
  // 0 (Sunday) to 6 (Saturday): the day the range starts on.
  weekday: number;
  // Minutes after local midnight, 0 to 1439.
  startMin: number;
  // After startMin, at most 24 h later; 1440 or more ends the next day.
  endMin: number;
  kind: "free";
};

export type AvailabilityVersion = {
  // "YYYY-MM-DD" in the pattern's timezone.
  effectiveFrom: string;
  ranges: AvailabilityRange[];
};

// What the free check needs from an availability document.
export type AvailabilityPattern = {
  timezone: string;
  versions: AvailabilityVersion[];
};

// A half-open span of instants [startsAt, endsAt) in UTC ms.
export type Interval = { startsAt: number; endsAt: number };

// Resolved wall times, keyed by zone, date and minute. Pass one map to every
// call in a request: members of one org mostly share a zone and their hours,
// so most resolutions repeat.
export type ResolveCache = Map<string, number>;

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

// "Thursday" for 4.
export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday];
}

function isStep(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes % MINUTE_STEP === 0;
}

// Validates and sorts ranges by (weekday, startMin), returning the sorted
// copies or the first problem as a sentence for the form. Rules:
// - weekday 0–6; 0 ≤ startMin < 1440; startMin < endMin ≤ startMin + 1440;
// - both on 15-minute steps;
// - at most 3 ranges start on one weekday, and those don't overlap
//   (touching is fine). Ranges starting on different weekdays may overlap
//   (Sat 11 PM – Sun 7 AM and Sun 6 AM – 2 PM): the check takes the union.
export function normalizeRanges(
  ranges: readonly AvailabilityRange[],
): { ranges: AvailabilityRange[] } | { error: string } {
  if (ranges.length > MAX_RANGES) {
    return { error: `Up to ${MAX_RANGES_PER_DAY} sets of hours a day` };
  }
  for (const range of ranges) {
    if (!Number.isInteger(range.weekday) || range.weekday < 0 || range.weekday > 6) {
      return { error: "Pick a day of the week" };
    }
    const day = weekdayName(range.weekday);
    if (!isStep(range.startMin) || !isStep(range.endMin)) {
      return { error: `${day}: times must be on the hour, quarter or half hour` };
    }
    if (range.startMin < 0 || range.startMin >= MINUTES_PER_DAY) {
      return { error: `${day}: enter a valid start time` };
    }
    if (range.endMin <= range.startMin) {
      return { error: `${day}: free hours must end after they start` };
    }
    if (range.endMin > range.startMin + MINUTES_PER_DAY) {
      return { error: `${day}: free hours can be at most 24 hours long` };
    }
  }
  const sorted = ranges
    .map((r) => ({ weekday: r.weekday, startMin: r.startMin, endMin: r.endMin, kind: "free" as const }))
    .sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin);
  let perDay = 0;
  for (let i = 0; i < sorted.length; i++) {
    const previous = i > 0 ? sorted[i - 1] : null;
    const range = sorted[i];
    perDay = previous !== null && previous.weekday === range.weekday ? perDay + 1 : 1;
    const day = weekdayName(range.weekday);
    if (perDay > MAX_RANGES_PER_DAY) {
      return { error: `${day}: up to ${MAX_RANGES_PER_DAY} sets of hours a day` };
    }
    if (previous !== null && previous.weekday === range.weekday && previous.endMin > range.startMin) {
      return { error: `${day}: free hours can't overlap` };
    }
  }
  return { ranges: sorted };
}

// The version in force on local `date`: the greatest effectiveFrom ≤ date,
// or null when the date is before availability was first saved (that day
// counts as free). `versions` sorted by effectiveFrom.
export function versionFor(
  versions: readonly AvailabilityVersion[],
  date: string,
): AvailabilityVersion | null {
  let found: AvailabilityVersion | null = null;
  // "YYYY-MM-DD" strings compare in calendar order.
  for (const version of versions) {
    if (version.effectiveFrom <= date) found = version;
  }
  return found;
}

// The versions a save keeps (§3.1): the latest one in force on `today` plus
// at most one later one; anything older is dropped (the audit row keeps it).
export function normalizeVersions(
  versions: readonly AvailabilityVersion[],
  today: string,
): AvailabilityVersion[] {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const current = versionFor(sorted, today);
  const upcoming = sorted.find((v) => v.effectiveFrom > today);
  return [...(current === null ? [] : [current]), ...(upcoming === undefined ? [] : [upcoming])];
}

// True when two range lists hold the same ranges in the same order.
function sameRanges(a: readonly AvailabilityRange[], b: readonly AvailabilityRange[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.weekday === b[i].weekday &&
        x.startMin === b[i].startMin &&
        x.endMin === b[i].endMin &&
        x.kind === b[i].kind,
    )
  );
}

// The versions after saving `ranges` (normalised) from `effectiveFrom` (§4.1):
// effectiveFrom ≤ today replaces the current version (it then starts today)
// and keeps an upcoming one; a later date sets or replaces the upcoming
// version and keeps the current one.
export function nextVersions(
  existing: readonly AvailabilityVersion[],
  ranges: AvailabilityRange[],
  effectiveFrom: string,
  today: string,
): AvailabilityVersion[] {
  const kept = normalizeVersions(existing, today);
  const current = kept.find((v) => v.effectiveFrom <= today);
  const upcoming = kept.find((v) => v.effectiveFrom > today);
  if (effectiveFrom <= today) {
    // The same ranges as the current version keep it as it is: a re-save on
    // a later day moves nothing (and so writes nothing).
    const next =
      current !== undefined && sameRanges(current.ranges, ranges)
        ? current
        : { effectiveFrom: today, ranges };
    return [next, ...(upcoming === undefined ? [] : [upcoming])];
  }
  return [...(current === undefined ? [] : [current]), { effectiveFrom, ranges }];
}

// The instant of `minutes` after local midnight on `date` (1440 or more is
// the next date), "compatible" for gaps and folds.
function resolveMinute(
  date: string,
  minutes: number,
  timeZone: string,
  cache: ResolveCache,
): number {
  const day = minutes >= MINUTES_PER_DAY ? addLocalDays(date, 1) : date;
  const time = minutesToWallTime(minutes % MINUTES_PER_DAY);
  const key = `${timeZone}|${day}|${time}`;
  let ms = cache.get(key);
  if (ms === undefined) {
    ms = resolveWallTime(day, time, timeZone).ms;
    cache.set(key, ms);
  }
  return ms;
}

// Sorted, merged copies: overlapping or touching intervals become one.
function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.startsAt - b.startsAt);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && interval.startsAt <= last.endsAt) {
      last.endsAt = Math.max(last.endsAt, interval.endsAt);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

// The longest window freeIntervals resolves, in local dates. Callers pass a
// shift (at most 4 days) or a week; this only stops a bad caller from
// spending a request's CPU.
const MAX_WINDOW_DATES = 31;

// The member's free time within [fromMs, toMs), merged and sorted (§2.5).
// Looks at each local date from the day before fromMs (an overnight range
// can reach in) to the date of toMs. For each date, its own version decides:
// none means the whole day is free; otherwise each range starting on that
// weekday becomes [start, end) in instants. A range belongs to the date it
// starts on, even when it runs past a version switch. An interval that
// resolves to end ≤ start (wholly inside a spring-forward gap) is dropped.
export function freeIntervals(
  pattern: AvailabilityPattern,
  fromMs: number,
  toMs: number,
  cache: ResolveCache = new Map(),
): Interval[] {
  if (toMs <= fromMs) return [];
  const tz = pattern.timezone;
  const lastDate = localDateString(toMs, tz);
  const free: Interval[] = [];
  let date = addLocalDays(localDateString(fromMs, tz), -1);
  for (let i = 0; date <= lastDate; i++, date = addLocalDays(date, 1)) {
    if (i > MAX_WINDOW_DATES) {
      throw new Error(`freeIntervals window over ${MAX_WINDOW_DATES} days`);
    }
    const version = versionFor(pattern.versions, date);
    if (version === null) {
      free.push({
        startsAt: resolveMinute(date, 0, tz, cache),
        endsAt: resolveMinute(date, MINUTES_PER_DAY, tz, cache),
      });
      continue;
    }
    const weekday = localWeekday(date);
    for (const range of version.ranges) {
      if (range.weekday !== weekday) continue;
      const startsAt = resolveMinute(date, range.startMin, tz, cache);
      const endsAt = resolveMinute(date, range.endMin, tz, cache);
      if (endsAt > startsAt) free.push({ startsAt, endsAt });
    }
  }
  return mergeIntervals(
    free
      .map((f) => ({ startsAt: Math.max(f.startsAt, fromMs), endsAt: Math.min(f.endsAt, toMs) }))
      .filter((f) => f.endsAt > f.startsAt),
  );
}

// The parts of [startsAt, endsAt) not covered by free time; empty means the
// member is free throughout.
export function outsideHours(
  pattern: AvailabilityPattern,
  startsAt: number,
  endsAt: number,
  cache: ResolveCache = new Map(),
): Interval[] {
  const outside: Interval[] = [];
  let cursor = startsAt;
  for (const free of freeIntervals(pattern, startsAt, endsAt, cache)) {
    if (free.startsAt > cursor) outside.push({ startsAt: cursor, endsAt: free.startsAt });
    cursor = Math.max(cursor, free.endsAt);
  }
  if (cursor < endsAt) outside.push({ startsAt: cursor, endsAt });
  return outside;
}

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// One range as the form and warnings read it, on the day it starts:
// "7:00 AM – 3:00 PM", or "11:00 PM – Sun 7:00 AM" when it ends the next day.
export function describeRange(range: Pick<AvailabilityRange, "weekday" | "startMin" | "endMin">): string {
  const start = formatWallTime(minutesToWallTime(range.startMin));
  if (range.endMin < MINUTES_PER_DAY) {
    return `${start} – ${formatWallTime(minutesToWallTime(range.endMin))}`;
  }
  const end = formatWallTime(minutesToWallTime(range.endMin - MINUTES_PER_DAY));
  return `${start} – ${SHORT_WEEKDAYS[(range.weekday + 1) % 7]} ${end}`;
}

// A weekday of a version in words: "All day" (also when there is no version:
// free at all times), "Not free" (no ranges start that day), or its ranges
// joined: "7:00 AM – 11:00 AM, 3:00 PM – 9:00 PM".
export function describeDay(version: AvailabilityVersion | null, weekday: number): string {
  if (version === null) return "All day";
  const ranges = version.ranges.filter((r) => r.weekday === weekday);
  if (ranges.length === 0) return "Not free";
  if (ranges.length === 1 && ranges[0].startMin === ALL_DAY.startMin && ranges[0].endMin === ALL_DAY.endMin) {
    return "All day";
  }
  return ranges.map(describeRange).join(", ");
}

// The shift dialog's sentences for time outside a member's free hours
// (`outside`, from outsideHours): one per weekday the outside time falls on
// in the pattern's zone, in order. "Outside Jane's free hours. Fridays:
// 9:00 AM – 5:00 PM", or "Jane isn't free on Tuesdays" when no free hours
// start that day; `name` null reads "this person". So an overnight Thu
// 11 PM → Fri 7 AM shift against Thu all day / Fri 9–5 names Friday only.
export function outsideHoursText(
  pattern: AvailabilityPattern,
  outside: readonly Interval[],
  name: string | null,
): string[] {
  const tz = pattern.timezone;
  const dates: string[] = [];
  for (const interval of outside) {
    const last = localDateString(interval.endsAt - 1, tz);
    for (let date = localDateString(interval.startsAt, tz); date <= last; date = addLocalDays(date, 1)) {
      if (!dates.includes(date)) dates.push(date);
    }
  }
  const seen = new Set<number>();
  const texts: string[] = [];
  for (const date of dates) {
    const weekday = localWeekday(date);
    if (seen.has(weekday)) continue;
    seen.add(weekday);
    const day = `${weekdayName(weekday)}s`;
    const hours = describeDay(versionFor(pattern.versions, date), weekday);
    texts.push(
      hours === "Not free"
        ? `${name ?? "This person"} isn't free on ${day}`
        : `Outside ${name === null ? "this person's" : `${name}'s`} free hours. ${day}: ${hours}`,
    );
  }
  return texts;
}
