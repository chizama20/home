// Home-local calendar math (PLAN.md §6, §11 Dec 21). Instants are UTC ms; a
// home's IANA zone decides what day and time it is there. Built only on
// Intl.DateTimeFormat#formatToParts: no Luxon, no date-fns-tz, and no
// Temporal (absent in convex-test's runtime; ESLint bans it). Free of server
// imports so the browser converts with the home's zone, never the device's.
//
// Local dates are "YYYY-MM-DD" strings and wall times "HH:mm" (24-hour).
// Calendar arithmetic runs on the date parts, never by adding N × 24 h to an
// instant: DST days are 23 or 25 hours long.
import { appError, type AppErrorField } from "./errors";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

type DateParts = { year: number; month: number; day: number };

// The parts of a real calendar date, or null (bad shape, or e.g. Feb 30).
function parseDate(date: string): DateParts | null {
  const match = DATE_PATTERN.exec(date);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function requireDate(date: string): DateParts {
  const parts = parseDate(date);
  if (parts === null) throw appError("VALIDATION", "Enter a valid date");
  return parts;
}

function requireTime(time: string): { hour: number; minute: number } {
  const match = TIME_PATTERN.exec(time);
  if (match === null) throw appError("VALIDATION", "Enter a valid time");
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function formatDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

// True for a real "YYYY-MM-DD" calendar date.
export function isLocalDate(date: string): boolean {
  return parseDate(date) !== null;
}

// True for a "HH:mm" wall time, 00:00 to 23:59.
export function isLocalTime(time: string): boolean {
  return TIME_PATTERN.test(time);
}

// True for 0 (Sunday) through 6 (Saturday).
export function isWeekStartDay(day: number): boolean {
  return Number.isInteger(day) && day >= 0 && day <= 6;
}

// Display text for local values, re-exported by shiftFormat.ts (which adds
// the zone-aware helpers). They live here so zonedWallToUtc's message can use
// them without an import cycle. Built from the strings, not Intl's time
// formatting, so they read the same on every runtime.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

// "Sun" for a valid "YYYY-MM-DD" local date.
export function formatWeekday(date: string): string {
  return WEEKDAYS[localWeekday(date)];
}

// The weekday of a valid "YYYY-MM-DD" local date: 0 (Sunday) to 6 (Saturday).
export function localWeekday(date: string): number {
  const { year, month, day } = requireDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

// Minutes after local midnight, 0 to 1439, as "HH:mm" (Step 7 availability).
// Callers turn a minute of 1440 or more into (the next date, minute − 1440)
// first. Throws VALIDATION outside 0–1439 or for a non-integer.
export function minutesToWallTime(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 24 * 60) {
    throw appError("VALIDATION", "Enter a valid time");
  }
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// "2027-03-14" -> "Mar 14".
export function formatMonthDay(date: string): string {
  const { month, day } = requireDate(date);
  return `${MONTHS[month - 1]} ${day}`;
}

// "2027-03-14" -> "Sun, Mar 14".
export function formatShortDate(date: string): string {
  return `${formatWeekday(date)}, ${formatMonthDay(date)}`;
}

// "07:00" -> "7:00 AM", "00:30" -> "12:30 AM", "12:00" -> "12:00 PM".
export function formatWallTime(time: string): string {
  const { hour, minute } = requireTime(time);
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${pad(minute)} ${hour >= 12 ? "PM" : "AM"}`;
}

// One cached formatter per zone (formatter construction is the slow part).
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

type WallParts = DateParts & { hour: number; minute: number; second: number };

// The wall-clock reading in `timeZone` at instant `ms`.
function wallParts(ms: number, timeZone: string): WallParts {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(ms)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

// The zone's offset at instant `ms` (local − UTC), in ms.
function offsetAt(ms: number, timeZone: string): number {
  const p = wallParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

// The home-local date of an instant: the day a shift starting then belongs to.
export function localDateString(ms: number, timeZone: string): string {
  const p = wallParts(ms, timeZone);
  return formatDate(p.year, p.month, p.day);
}

// The home-local "HH:mm" of an instant (seconds dropped).
export function localTimeString(ms: number, timeZone: string): string {
  const p = wallParts(ms, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

// A local date and wall time read as if they were UTC. Throws VALIDATION for
// a malformed date or time.
function wallAsUtc(date: string, time: string): number {
  const { year, month, day } = requireDate(date);
  const { hour, minute } = requireTime(time);
  return Date.UTC(year, month - 1, day, hour, minute);
}

// Every instant whose wall reading in `timeZone` is `wall` (wallAsUtc),
// earliest first: one normally, two in a fall-back fold, none in a
// spring-forward gap. The offsets in force a day either side cover any
// single transition near this wall time; each one that maps back to the
// same wall time is valid.
function instantsOf(wall: number, timeZone: string): number[] {
  const offsets = new Set(
    [wall - DAY_MS, wall, wall + DAY_MS].map((ms) => offsetAt(ms, timeZone)),
  );
  return [...offsets]
    .map((offset) => wall - offset)
    .filter((ms) => offsetAt(ms, timeZone) === wall - ms)
    .sort((a, b) => a - b);
}

// Every instant a wall time on a local date can mean in `timeZone` (Step 8:
// punch time fields, where the fold choice matters for pay):
// - "one": the usual case;
// - "fold": a repeated fall-back time; `first` is the earlier (daylight)
//   occurrence, `second` the later (standard) one;
// - "gap": a time that doesn't exist (spring-forward); `gapEndsAt` is the
//   instant the clocks jump (its wall time is the first that exists again).
// Shifts and availability keep resolveWallTime's first-occurrence policy.
// Throws VALIDATION for a malformed date or time.
export function wallTimeOccurrences(
  date: string,
  time: string,
  timeZone: string,
):
  | { kind: "one"; ms: number }
  | { kind: "fold"; first: number; second: number }
  | { kind: "gap"; gapEndsAt: number } {
  const valid = instantsOf(wallAsUtc(date, time), timeZone);
  if (valid.length === 1) return { kind: "one", ms: valid[0] };
  if (valid.length === 2) return { kind: "fold", first: valid[0], second: valid[1] };
  const resolved = resolveWallTime(date, time, timeZone);
  // instantsOf found none, so resolveWallTime took its gap branch.
  return { kind: "gap", gapEndsAt: resolved.inGap ? resolved.gapEndsAt : resolved.ms };
}

// Resolves a wall time on a local date to an instant, the way Temporal's
// "compatible" disambiguation does:
// - a repeated time (fall-back fold) resolves to its first occurrence;
// - a time that doesn't exist (spring-forward gap) moves forward by the gap
//   length (02:30 -> 03:30) and reports inGap: true, with gapEndsAt, the
//   instant the clocks jump (its wall time, e.g. 03:00, is the first one
//   that exists again).
// Throws VALIDATION for a malformed date or time.
export function resolveWallTime(
  date: string,
  time: string,
  timeZone: string,
): { ms: number; inGap: false } | { ms: number; inGap: true; gapEndsAt: number } {
  const wall = wallAsUtc(date, time);
  const valid = instantsOf(wall, timeZone);
  if (valid.length > 0) return { ms: valid[0], inGap: false };
  // A gap: keep the offset from before the transition, which lands after it.
  const offsetBefore = offsetAt(wall - DAY_MS, timeZone);
  const ms = wall - offsetBefore;
  // The transition lies in (wall - offsetAfter, ms]; bisect it to the minute
  // (zones change offset on whole minutes). At most ~7 steps for a 1 h gap.
  let before = wall - offsetAt(ms, timeZone);
  let after = ms;
  while (after - before > MINUTE_MS) {
    const steps = Math.max(1, Math.floor((after - before) / 2 / MINUTE_MS));
    const mid = before + steps * MINUTE_MS;
    if (offsetAt(mid, timeZone) === offsetBefore) before = mid;
    else after = mid;
  }
  return { ms, inGap: true, gapEndsAt: after };
}

// A wall time on a local date as UTC ms. A repeated time (fall-back) is its
// first occurrence; a time that doesn't exist (spring-forward) throws
// VALIDATION, pointing at `field` when given and naming the first time that
// exists again (PLAN.md §11, Dec 21).
export function zonedWallToUtc(
  date: string,
  time: string,
  timeZone: string,
  field?: AppErrorField,
): number {
  const resolved = resolveWallTime(date, time, timeZone);
  if (resolved.inGap) {
    const reopens = formatWallTime(localTimeString(resolved.gapEndsAt, timeZone));
    throw appError(
      "VALIDATION",
      `${formatWallTime(time)} doesn't exist on ${formatShortDate(date)} (clocks spring forward). Pick ${reopens} or later.`,
      field,
    );
  }
  return resolved.ms;
}

// The first instant of a local date. Usually local midnight; in zones whose
// clocks skip midnight (e.g. America/Santiago in September) it is the first
// wall time that exists that day.
export function startOfLocalDay(date: string, timeZone: string): number {
  return resolveWallTime(date, "00:00", timeZone).ms;
}

// The local date `days` calendar days after `date` (negative goes back).
export function addLocalDays(date: string, days: number): string {
  const { year, month, day } = requireDate(date);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return formatDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

// The local date the week containing `date` begins on, for a week starting on
// `weekStartDay` (0 = Sunday … 6 = Saturday).
export function weekStartDate(date: string, weekStartDay: number): string {
  if (!isWeekStartDay(weekStartDay)) {
    throw appError("VALIDATION", "Week start day must be 0 (Sunday) to 6 (Saturday)");
  }
  const { year, month, day } = requireDate(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addLocalDays(date, -((weekday - weekStartDay + 7) % 7));
}

// The 8 instants bounding the 7 local days of the week beginning on
// `startDate`: day i is [bounds[i], bounds[i + 1]). A DST week is 167 or
// 169 hours long.
export function weekBounds(startDate: string, timeZone: string): number[] {
  const bounds: number[] = [];
  for (let i = 0; i <= 7; i++) {
    bounds.push(startOfLocalDay(addLocalDays(startDate, i), timeZone));
  }
  return bounds;
}
