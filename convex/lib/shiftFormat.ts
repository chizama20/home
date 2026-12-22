// How shift times and dates read on screen and in error messages, shared by
// the server and the UI. Free of server imports. Every instant is shown in
// the zone passed in (the home's), never the device's.
import {
  formatMonthDay,
  formatShortDate,
  formatWallTime,
  formatWeekday,
  localDateString,
  localTimeString,
} from "./localTime";

// "2027-03-14" -> "Sun, Mar 14" / "Mar 14"; "07:00" -> "7:00 AM";
// "2027-03-14" -> "Sun".
export { formatMonthDay, formatShortDate, formatWallTime, formatWeekday };

// The wall-clock time of `ms` in `timeZone`: "7:00 AM".
export function formatClock(ms: number, timeZone: string): string {
  return formatWallTime(localTimeString(ms, timeZone));
}

// [startsAt, endsAt) in `timeZone`: "7:00 AM – 3:00 PM", or with both days
// when it ends on another local day: "Mon 11:00 PM – Tue 7:00 AM".
export function formatShiftRange(startsAt: number, endsAt: number, timeZone: string): string {
  const start = formatClock(startsAt, timeZone);
  const end = formatClock(endsAt, timeZone);
  const startDate = localDateString(startsAt, timeZone);
  const endDate = localDateString(endsAt, timeZone);
  if (startDate === endDate) return `${start} – ${end}`;
  return `${formatWeekday(startDate)} ${start} – ${formatWeekday(endDate)} ${end}`;
}

// [startsAt, endsAt) with its start date, for lists and messages read out of
// the week grid's context: "Mon, Mar 16, 7:00 AM – 3:00 PM", or
// "Mon, Mar 16, 11:00 PM – Tue 7:00 AM" when it ends on another local day.
export function formatShiftWhen(startsAt: number, endsAt: number, timeZone: string): string {
  const startDate = localDateString(startsAt, timeZone);
  const endDate = localDateString(endsAt, timeZone);
  const end = formatClock(endsAt, timeZone);
  return `${formatShortDate(startDate)}, ${formatClock(startsAt, timeZone)} – ${
    startDate === endDate ? end : `${formatWeekday(endDate)} ${end}`
  }`;
}
