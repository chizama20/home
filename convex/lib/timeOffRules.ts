// Time-off rules (Step 7b, docs/step-7-phase0-domain-model.md §2.3), shared
// by the server and the request sheet. Free of server imports so the
// Next.js app can bundle it.
//
// Time off is a span of instants [startsAt, endsAt) in UTC ms. All-day
// requests also keep the local dates picked, and every request keeps the
// zone it was made in, so its words never shift when a home changes zone.
import { appError } from "./errors";
import {
  addLocalDays,
  isLocalDate,
  isLocalTime,
  localDateString,
  resolveWallTime,
  startOfLocalDay,
  zonedWallToUtc,
} from "./localTime";
import { formatClock, formatMonthDay, formatShortDate } from "./shiftFormat";

// The longest request, in local days (Baba, Dec 22).
export const MAX_TIME_OFF_DAYS = 60;

// How far back a request still running at some instant can have started:
// 60 local days plus DST slack. Bounds every look-back range.
export const TIME_OFF_LOOKBACK_MS = 61 * 24 * 60 * 60 * 1000;

// Not-ended pending plus approved requests one member may hold. A size
// bound that keeps every per-member read small, not a staffing policy.
export const MAX_LIVE_TIME_OFF_PER_MEMBER = 20;

// A request starts within this many days of the member's today.
export const MAX_DAYS_AHEAD = 365;

// What the request sheet sends: whole days by default, or specific hours
// (More options), in the member's zone. End times may be on a later date
// (overnight).
export type TimeOffInput =
  | { allDay: true; startDate: string; endDate: string }
  | { allDay: false; startDate: string; startTime: string; endDate: string; endTime: string };

// Resolves a request to instants in `timeZone` (§2.3):
// - all-day: startsAt = start of startDate, endsAt = start of the day after
//   endDate (a DST day is 23 or 25 h); at most 60 dates inclusive;
// - specific hours: each date and time resolved exactly (a time that
//   doesn't exist on a spring-forward night is VALIDATION on that field);
//   the end at most the same wall time 60 local days after the start.
// Returns the instants and the local dates to store. Throws VALIDATION on
// startDate, endDate, startTime or endTime.
export function resolveTimeOff(
  input: TimeOffInput,
  timeZone: string,
): { startsAt: number; endsAt: number; startDate: string; endDate: string } {
  if (!isLocalDate(input.startDate)) {
    throw appError("VALIDATION", "Enter a valid start date", "startDate");
  }
  if (!isLocalDate(input.endDate)) {
    throw appError("VALIDATION", "Enter a valid end date", "endDate");
  }
  // Same-shape "YYYY-MM-DD" strings compare in calendar order.
  if (input.endDate < input.startDate) {
    throw appError("VALIDATION", "The end date can't be before the start date", "endDate");
  }
  const tooLong = `Time off can be at most ${MAX_TIME_OFF_DAYS} days`;
  if (input.allDay) {
    if (input.endDate > addLocalDays(input.startDate, MAX_TIME_OFF_DAYS - 1)) {
      throw appError("VALIDATION", tooLong, "endDate");
    }
    return {
      startsAt: startOfLocalDay(input.startDate, timeZone),
      endsAt: startOfLocalDay(addLocalDays(input.endDate, 1), timeZone),
      startDate: input.startDate,
      endDate: input.endDate,
    };
  }
  if (!isLocalTime(input.startTime)) {
    throw appError("VALIDATION", "Enter a valid start time", "startTime");
  }
  if (!isLocalTime(input.endTime)) {
    throw appError("VALIDATION", "Enter a valid end time", "endTime");
  }
  const startsAt = zonedWallToUtc(input.startDate, input.startTime, timeZone, "startTime");
  const endsAt = zonedWallToUtc(input.endDate, input.endTime, timeZone, "endTime");
  if (endsAt <= startsAt) {
    throw appError("VALIDATION", "Time off must end after it starts", "endTime");
  }
  const latest = resolveWallTime(
    addLocalDays(input.startDate, MAX_TIME_OFF_DAYS),
    input.startTime,
    timeZone,
  ).ms;
  if (endsAt > latest) throw appError("VALIDATION", tooLong, "endDate");
  return { startsAt, endsAt, startDate: input.startDate, endDate: input.endDate };
}

// The fields formatTimeOff reads.
export type TimeOffSpan = {
  allDay: boolean;
  startDate: string;
  endDate: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
};

// A request in words, always in its own zone:
// - all-day: "Thu, Dec 24" (one day), "Dec 24–26", "Dec 30 – Jan 2";
// - hours: "Thu, Dec 24, 6:00 PM – 10:00 PM" or "Thu, Dec 24, 6:00 PM –
//   Fri, Dec 25, 7:00 AM".
// A date not in the current year (the year of `now` in the request's zone)
// carries its year: "Dec 24–26, 2027", "Dec 30 – Jan 2, 2027", "Fri, Jan
// 1, 2027, 6:00 PM – 10:00 PM". Without `now` (the request sheet's
// preview) years are never shown.
export function formatTimeOff(span: TimeOffSpan, now?: number): string {
  const tz = span.timezone;
  const thisYear = now === undefined ? null : localDateString(now, tz).slice(0, 4);
  const year = (date: string) =>
    thisYear === null || date.slice(0, 4) === thisYear ? "" : `, ${date.slice(0, 4)}`;
  if (span.allDay) {
    if (span.startDate === span.endDate) return `${formatShortDate(span.startDate)}${year(span.startDate)}`;
    const end = year(span.endDate);
    if (span.startDate.slice(0, 7) === span.endDate.slice(0, 7)) {
      return `${formatMonthDay(span.startDate)}–${Number(span.endDate.slice(8))}${end}`;
    }
    // Same year: one year at the end.
    const start = span.startDate.slice(0, 4) === span.endDate.slice(0, 4) ? "" : year(span.startDate);
    return `${formatMonthDay(span.startDate)}${start} – ${formatMonthDay(span.endDate)}${end}`;
  }
  const startDate = localDateString(span.startsAt, tz);
  const endDate = localDateString(span.endsAt, tz);
  const start = `${formatShortDate(startDate)}${year(startDate)}, ${formatClock(span.startsAt, tz)}`;
  const end = formatClock(span.endsAt, tz);
  return startDate === endDate
    ? `${start} – ${end}`
    : `${start} – ${formatShortDate(endDate)}${year(endDate)}, ${end}`;
}
