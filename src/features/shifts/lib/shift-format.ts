import {
  addLocalDays,
  localDateString,
  localTimeString,
} from "../../../../convex/lib/localTime";
import {
  formatClock,
  formatShiftRange,
  formatShortDate,
  formatWallTime,
} from "../../../../convex/lib/shiftFormat";

// How shifts read on screen. Every instant is shown in the home's zone (the
// `timeZone` argument), never the device's. Clock text is built from "HH:mm"
// rather than Intl so it reads the same on every device and in tests. The
// long forms come from convex/lib/shiftFormat.ts, so the screen and the
// server's messages read the same; the compact grid forms live here.

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
const MONTHS_SHORT = [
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

export const WEEK_START_DAYS = WEEKDAYS_LONG;

// A "YYYY-MM-DD" local date's parts (the caller passes a valid date).
function dateParts(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, weekday };
}

// "Mon"
export const weekdayShort = (date: string) => WEEKDAYS_SHORT[dateParts(date).weekday];

// 22
export const dayOfMonth = (date: string) => dateParts(date).day;

// "Mon, Dec 22"
export const shortDate = formatShortDate;

// "Monday, Dec 22" (aria labels)
export function longDate(date: string): string {
  const { month, day, weekday } = dateParts(date);
  return `${WEEKDAYS_LONG[weekday]}, ${MONTHS_SHORT[month - 1]} ${day}`;
}

// The week beginning on `startDate`: "Dec 21 – 27, 2026",
// "Nov 30 – Dec 6, 2026", or "Dec 28, 2026 – Jan 3, 2027".
export function weekRangeLabel(startDate: string): string {
  const start = dateParts(startDate);
  const end = dateParts(addLocalDays(startDate, 6));
  const startMonth = MONTHS_SHORT[start.month - 1];
  const endMonth = MONTHS_SHORT[end.month - 1];
  if (start.year !== end.year) {
    return `${startMonth} ${start.day}, ${start.year} – ${endMonth} ${end.day}, ${end.year}`;
  }
  if (start.month !== end.month) {
    return `${startMonth} ${start.day} – ${endMonth} ${end.day}, ${end.year}`;
  }
  return `${startMonth} ${start.day} – ${end.day}, ${end.year}`;
}

function clockParts(hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number);
  return { hour12: hour % 12 === 0 ? 12 : hour % 12, minute, pm: hour >= 12 };
}

// "07:00" → "7a", "07:30" → "7:30a", "12:00" → "12p", "00:00" → "12a".
export function compactClock(hhmm: string): string {
  const { hour12, minute, pm } = clockParts(hhmm);
  const minutes = minute === 0 ? "" : `:${String(minute).padStart(2, "0")}`;
  return `${hour12}${minutes}${pm ? "p" : "a"}`;
}

// "07:00" → "7:00 AM"
export const clock = formatWallTime;

// The wall-clock time of an instant: "7:00 AM".
export const timeOfDay = formatClock;

// Whole calendar days from local date `from` to `to` ("YYYY-MM-DD").
function daysBetween(from: string, to: string): number {
  const a = dateParts(from);
  const b = dateParts(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}

// Decided by the home's calendar, not elapsed time, so a 7a–7a shift on a
// spring-forward night (23 h) still reads as multi-day. True when it ends two
// or more local days later, or the next day at or after its start time.
// Multi-day shifts name their end day ("7a–Thu 7a") and mark the following
// days in the grid; shorter overnights read fine as "11p–7a".
export function isMultiDay(startsAt: number, endsAt: number, timeZone: string): boolean {
  const days = daysBetween(localDateString(startsAt, timeZone), localDateString(endsAt, timeZone));
  if (days >= 2) return true;
  return days === 1 && localTimeString(endsAt, timeZone) >= localTimeString(startsAt, timeZone);
}

// The grid chip: "7a–3p", overnight "11p–7a", multi-day "7a–Thu 7a".
export function shiftChipLabel(startsAt: number, endsAt: number, timeZone: string): string {
  const start = compactClock(localTimeString(startsAt, timeZone));
  const end = compactClock(localTimeString(endsAt, timeZone));
  if (!isMultiDay(startsAt, endsAt, timeZone)) return `${start}–${end}`;
  return `${start}–${weekdayShort(localDateString(endsAt, timeZone))} ${end}`;
}

// The phone list and dialogs: "7:00 AM – 3:00 PM", or with both days when
// it ends on a later day: "Mon 11:00 PM – Tue 7:00 AM".
export const shiftRangeLabel = formatShiftRange;

// Screen-reader form: "7:00 AM to 3:00 PM", or "11:00 PM to 7:00 AM
// Tuesday, Dec 23" when it ends on a later day.
export function shiftSpokenRange(startsAt: number, endsAt: number, timeZone: string): string {
  const start = timeOfDay(startsAt, timeZone);
  const end = timeOfDay(endsAt, timeZone);
  const startDate = localDateString(startsAt, timeZone);
  const endDate = localDateString(endsAt, timeZone);
  return startDate === endDate ? `${start} to ${end}` : `${start} to ${end} ${longDate(endDate)}`;
}

// "8h", "7h 30m", "45m". Rounded to the minute.
export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

// How a person is named on the schedule (auth names are optional).
export const personName = (name: string | null) => name ?? "Unnamed member";
