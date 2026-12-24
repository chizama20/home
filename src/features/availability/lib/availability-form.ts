import { timezoneLabel } from "@/features/homes/timezones";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import {
  ALL_DAY,
  describeDay,
  normalizeRanges,
  versionFor,
  weekdayName,
  type AvailabilityRange,
  type AvailabilityVersion,
} from "../../../../convex/lib/availabilityRules";
import {
  formatShortDate,
  formatWallTime,
  minutesToWallTime,
} from "../../../../convex/lib/localTime";

// The availability form's state and the pure rules behind it (Step 7a,
// docs/step-7-phase0-domain-model.md §9a). A day is "All day", a few sets
// of hours, or "Not free". Each set of hours is two clock times; an end at
// or before the start ends the next day (overnight), which is how the
// server's endMin ≥ 1440 is entered without a date.

const MINUTES_PER_DAY = 24 * 60;

// The pickers offer whole and half hours (Baba, Dec 22). A saved time on a
// quarter hour (the server accepts 15-minute steps) is kept as an option.
const PICKER_STEP = 30;

export type DayMode = "allDay" | "hours" | "notFree";

// One set of free hours as clock minutes, each 0–1439. `end ≤ start` means
// it ends the next day (`end === start` is 24 hours).
export type HoursRow = { start: number; end: number };

// `hours` is kept while another mode is picked, so switching back to "Set
// hours" restores what was there.
export type DayForm = { mode: DayMode; hours: HoursRow[] };

// Indexed by weekday, 0 (Sunday) to 6 (Saturday).
export type WeekForm = DayForm[];

// What "Set hours" starts with: a typical day shift.
export const DEFAULT_HOURS: HoursRow = { start: 7 * 60, end: 15 * 60 };

// Mon–Fri, for "Copy to weekdays".
export const WEEKDAYS = [1, 2, 3, 4, 5] as const;

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// "Mon" for 1.
export const weekdayShort = (weekday: number) => SHORT_WEEKDAYS[weekday];

// The seven weekdays starting on the org's week start day.
export const weekOrder = (weekStartDay: number): number[] =>
  Array.from({ length: 7 }, (_, i) => (weekStartDay + i) % 7);

const isAllDay = (range: Pick<AvailabilityRange, "startMin" | "endMin">) =>
  range.startMin === ALL_DAY.startMin && range.endMin === ALL_DAY.endMin;

// The form for a saved version. No version (never saved, or only an
// upcoming change) starts every day at "All day": free at all times.
export function formFromVersion(version: AvailabilityVersion | null): WeekForm {
  return Array.from({ length: 7 }, (_, weekday): DayForm => {
    if (version === null) return { mode: "allDay", hours: [DEFAULT_HOURS] };
    const ranges = version.ranges.filter((r) => r.weekday === weekday);
    if (ranges.length === 0) return { mode: "notFree", hours: [DEFAULT_HOURS] };
    if (ranges.length === 1 && isAllDay(ranges[0])) {
      return { mode: "allDay", hours: [DEFAULT_HOURS] };
    }
    return {
      mode: "hours",
      hours: ranges.map((r) => ({ start: r.startMin, end: r.endMin % MINUTES_PER_DAY })),
    };
  });
}

// One set of hours as the range the server stores.
function rangeOf(weekday: number, row: HoursRow): AvailabilityRange {
  return {
    weekday,
    startMin: row.start,
    endMin: row.end <= row.start ? row.end + MINUTES_PER_DAY : row.end,
    kind: "free",
  };
}

// One day's ranges, in the order they were entered.
export function dayRanges(weekday: number, day: DayForm): AvailabilityRange[] {
  if (day.mode === "allDay") return [{ weekday, ...ALL_DAY, kind: "free" }];
  if (day.mode === "notFree") return [];
  return day.hours.map((row) => rangeOf(weekday, row));
}

// The whole week as `availability.set` takes it.
export function rangesFromForm(form: WeekForm): AvailabilityRange[] {
  return form.flatMap((day, weekday) => dayRanges(weekday, day));
}

// True when the set of hours runs past midnight.
export const endsNextDay = (row: HoursRow) => row.end <= row.start;

// "7:00 AM" for 420.
export const clockLabel = (minutes: number) => formatWallTime(minutesToWallTime(minutes));

// Under an overnight set of hours: "Ends next day, Tue 7:00 AM". Null
// when it ends the same day.
export function endHint(weekday: number, row: HoursRow): string | null {
  if (!endsNextDay(row)) return null;
  return `Ends next day, ${weekdayShort((weekday + 1) % 7)} ${clockLabel(row.end)}`;
}

export type TimeOption = { value: number; label: string };

// Half-hour times through the day, plus any of `keep` (saved quarter
// hours) so a select can show them.
export function timeOptions(keep: readonly number[] = []): TimeOption[] {
  const values = new Set<number>();
  for (let m = 0; m < MINUTES_PER_DAY; m += PICKER_STEP) values.add(m);
  for (const m of keep) values.add(m);
  return [...values].sort((a, b) => a - b).map((value) => ({ value, label: clockLabel(value) }));
}

// A "To" option's text: times at or before the start end the next day.
export const endOptionLabel = (option: TimeOption, start: number) =>
  option.value <= start ? `${option.label} (next day)` : option.label;

// The set "Add hours" appends: 2 hours after the last one ends, for 4
// hours (a split day, e.g. 7–11 AM then 1–5 PM).
export function nextHours(rows: readonly HoursRow[]): HoursRow {
  const last = rows[rows.length - 1];
  if (last === undefined) return DEFAULT_HOURS;
  const start = (last.end + 2 * 60) % MINUTES_PER_DAY;
  return { start, end: (start + 4 * 60) % MINUTES_PER_DAY };
}

// What's wrong with one day, as normalizeRanges words it ("Monday: free
// hours can't overlap"), or null. Only "Set hours" can be wrong.
export function dayError(weekday: number, day: DayForm): string | null {
  if (day.mode !== "hours") return null;
  const result = normalizeRanges(dayRanges(weekday, day));
  return "error" in result ? result.error : null;
}

// The weekdays with a problem, in weekday order.
export function invalidDays(form: WeekForm): number[] {
  return form.flatMap((day, weekday) => (dayError(weekday, day) === null ? [] : [weekday]));
}

// The day a server `ranges` message is about (normalizeRanges starts them
// with "Monday:"), or null when it's about the whole week.
export function dayOfMessage(message: string): number | null {
  for (let weekday = 0; weekday < 7; weekday++) {
    if (message.startsWith(`${weekdayName(weekday)}:`)) return weekday;
  }
  return null;
}

// Copies one day's choice (and its hours) onto other days.
export function copyDay(form: WeekForm, from: number, to: readonly number[]): WeekForm {
  const source = form[from];
  return form.map((day, weekday) =>
    weekday !== from && to.includes(weekday)
      ? { mode: source.mode, hours: source.hours.map((row) => ({ ...row })) }
      : day,
  );
}

// A day's row text: "All day", "Not free", or its hours earliest first
// ("7:00 AM – 3:00 PM", "11:00 PM – Tue 7:00 AM").
export function daySummary(weekday: number, day: DayForm): string {
  const ranges = dayRanges(weekday, day).sort((a, b) => a.startMin - b.startMin);
  return describeDay({ effectiveFrom: "", ranges }, weekday);
}

// The same ranges in the same order, once sorted.
function sameRanges(a: readonly AvailabilityRange[], b: readonly AvailabilityRange[]): boolean {
  const key = (ranges: readonly AvailabilityRange[]) =>
    JSON.stringify(
      [...ranges]
        .sort((x, y) => x.weekday - y.weekday || x.startMin - y.startMin)
        .map((r) => [r.weekday, r.startMin, r.endMin]),
    );
  return key(a) === key(b);
}

// True when the form differs from the version it started from.
export const formChanged = (form: WeekForm, from: AvailabilityVersion | null) =>
  !sameRanges(rangesFromForm(form), rangesFromForm(formFromVersion(from)));

export type SplitVersions = {
  current: AvailabilityVersion | null;
  upcoming: AvailabilityVersion | null;
};

// The version in force on `today` and the change that starts later, if any.
export function splitVersions(
  versions: readonly AvailabilityVersion[],
  today: string,
): SplitVersions {
  return {
    current: versionFor(versions, today),
    upcoming: versions.find((v) => v.effectiveFrom > today) ?? null,
  };
}

// Whose hours a sentence is about: null is the person themselves.
type Who = string | null;

// The line after a save (§9a): "Saved. Applies from today" or "Saved.
// Applies from Tue, Jan 5"; an admin's names the person ("Jo Park's hours
// saved. …"), since it shows on the Team page.
export function savedText(effectiveFrom: string, today: string, who: Who): string {
  const subject = who === null ? "Saved." : `${who}'s hours saved.`;
  const from = effectiveFrom > today ? formatShortDate(effectiveFrom) : "today";
  return `${subject} Applies from ${from}`;
}

// The explanation while nothing is saved (free at all times).
export const neverSetText = (who: Who) =>
  who === null
    ? "You haven't set your hours yet, so you show as free any time."
    : `${who} hasn't set their hours yet, so they show as free any time.`;

// The note when the person's primary home moved to another zone (§8.8):
// the saved times stay as shown and a save moves them to the new zone.
// Null when nothing is saved, the zones match, or saving isn't possible.
export function zoneChangeNote(
  stored: string | null,
  saveZone: string | null,
  who: Who,
): string | null {
  if (stored === null || saveZone === null || stored === saveZone) return null;
  const whose = who === null ? "Your" : `${who}'s`;
  return `${whose} hours are in ${timezoneLabel(stored)} time. Saving will use ${timezoneLabel(saveZone)} time.`;
}

// Where a failed save's message goes.
export type SaveError =
  | { kind: "day"; weekday: number; message: string }
  | { kind: "startsOn"; message: string }
  | { kind: "form"; message: string };

// `ranges` messages name their day ("Monday: …") and go under it;
// `startsOn` under the date; everything else (deactivated meanwhile, no
// home, not found) above Save.
export function toSaveError(err: unknown): SaveError {
  const field = getErrorField(err);
  const message = getErrorMessage(err, "Could not save the hours. Try again.");
  if (field === "ranges") {
    const weekday = dayOfMessage(message);
    if (weekday !== null) return { kind: "day", weekday, message };
  }
  if (field === "startsOn") return { kind: "startsOn", message };
  return { kind: "form", message };
}
