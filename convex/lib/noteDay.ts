// Shift layouts and the note day (Step 11a, docs/step-11-phase0-domain-model.md
// §2.4, §3.1). Pure, shared with the UI. Instants are UTC ms; a home's IANA
// zone decides the wall clock (lib/localTime.ts), never UTC.
//
// A layout is 1–4 shifts in ascending start order; each runs until the next
// one starts and the last wraps to the first, so they tile the 24 hours.
// Columns are fixed (AM | PM | MN) because plans belong to a resident who
// can move between homes; each home maps its shifts onto them.
import { addLocalDays, isLocalDate, localDateString, localTimeString, resolveWallTime } from "./localTime";
import type { NoteColumn } from "./noteForms";

export type ShiftKey = "s1" | "s2" | "s3" | "s4";
export type Shift = { key: ShiftKey; label: string; startMin: number; column: NoteColumn };
export type NoteDayRule = "calendar" | "from_first_shift";
export type ShiftLayout = { noteDay: NoteDayRule; shifts: Shift[] };

export type OrgVersion = ShiftLayout & { effectiveFrom: string };
export type HomeVersion = { effectiveFrom: string; inherit: true } | OrgVersion;

export const SHIFT_LABEL_MAX = 20;
export const MAX_LAYOUT_VERSIONS = 10;
const STEP_MIN = 15;
const DAY_MIN = 24 * 60;
const SHIFT_KEYS: readonly ShiftKey[] = ["s1", "s2", "s3", "s4"];

// The preset's base version starts here, before any record can exist.
export const BASE_EFFECTIVE_FROM = "2000-01-01";

// AM 7:00 · PM 15:00 · MN 23:00, midnight-to-midnight note days.
export const DEFAULT_SHIFT_LAYOUT: ShiftLayout = {
  noteDay: "calendar",
  shifts: [
    { key: "s1", label: "AM", startMin: 7 * 60, column: "AM" },
    { key: "s2", label: "PM", startMin: 15 * 60, column: "PM" },
    { key: "s3", label: "MN", startMin: 23 * 60, column: "MN" },
  ],
};

// The shift editor's quick layouts (§2.4).
export const QUICK_LAYOUTS: readonly { key: string; label: string; layout: ShiftLayout }[] = [
  { key: "three_8h", label: "Three 8-hour shifts", layout: DEFAULT_SHIFT_LAYOUT },
  { key: "three_8h_7to7", label: "Three 8-hour shifts, 7-to-7 note day", layout: { ...DEFAULT_SHIFT_LAYOUT, noteDay: "from_first_shift" } },
  {
    key: "two_12h",
    label: "Two 12-hour shifts",
    layout: {
      noteDay: "calendar",
      shifts: [
        { key: "s1", label: "Days", startMin: 7 * 60, column: "AM" },
        { key: "s2", label: "Nights", startMin: 19 * 60, column: "MN" },
      ],
    },
  },
];

// The first problem with a layout as fixed text, or null: 1–4 shifts keyed
// s1… in order, labels 1–20, distinct ascending starts on a 15-minute step.
export function validateShiftLayout(layout: ShiftLayout): string | null {
  const { shifts } = layout;
  if (shifts.length < 1 || shifts.length > 4) return "Use 1 to 4 shifts";
  for (const [i, shift] of shifts.entries()) {
    if (shift.key !== SHIFT_KEYS[i]) return "Shifts are out of order";
    const label = shift.label.trim();
    if (label === "" || label.length > SHIFT_LABEL_MAX || label !== shift.label) {
      return `Name each shift in ${SHIFT_LABEL_MAX} characters or fewer`;
    }
    if (!Number.isInteger(shift.startMin) || shift.startMin < 0 || shift.startMin >= DAY_MIN || shift.startMin % STEP_MIN !== 0) {
      return "Start shifts on the quarter hour";
    }
    if (i > 0 && shift.startMin <= shifts[i - 1].startMin) return "Each shift must start after the one before";
  }
  return null;
}

export const sameLayout = (a: ShiftLayout, b: ShiftLayout): boolean =>
  a.noteDay === b.noteDay && JSON.stringify(a.shifts) === JSON.stringify(b.shifts);

// The newest version on or before `date`; a tie goes to the later one in
// the list (an org's own version over the preset's base).
function versionOn<T extends { effectiveFrom: string }>(versions: readonly T[], date: string): T | null {
  let found: T | null = null;
  for (const version of versions) {
    if (version.effectiveFrom <= date && (found === null || version.effectiveFrom >= found.effectiveFrom)) found = version;
  }
  return found;
}

const layoutOf = (version: OrgVersion): ShiftLayout => ({ noteDay: version.noteDay, shifts: version.shifts });

// The layout a home uses on `date` (§2.4): its newest version on or before
// the date; "inherit" or none → the org's newest (which always includes the
// preset's base version); none at all → the default.
export function layoutOn(
  orgVersions: readonly OrgVersion[],
  homeVersions: readonly HomeVersion[],
  date: string,
): { layout: ShiftLayout; source: "home" | "org"; effectiveFrom: string } {
  const home = versionOn(homeVersions, date);
  if (home !== null && !("inherit" in home)) return { layout: layoutOf(home), source: "home", effectiveFrom: home.effectiveFrom };
  const org = versionOn(orgVersions, date);
  const effectiveFrom = [home?.effectiveFrom, org?.effectiveFrom ?? BASE_EFFECTIVE_FROM]
    .filter((d): d is string => d !== undefined)
    .sort()
    .at(-1)!;
  return { layout: org === null ? DEFAULT_SHIFT_LAYOUT : layoutOf(org), source: "org", effectiveFrom };
}

// The next date after `date` on which the home's layout changes, or null.
export function nextLayoutChange(
  orgVersions: readonly OrgVersion[],
  homeVersions: readonly HomeVersion[],
  date: string,
): { layout: ShiftLayout; source: "home" | "org"; effectiveFrom: string } | null {
  const current = layoutOn(orgVersions, homeVersions, date).layout;
  const dates = [...new Set([...orgVersions, ...homeVersions].map((v) => v.effectiveFrom).filter((d) => d > date))].sort();
  for (const candidate of dates) {
    const next = layoutOn(orgVersions, homeVersions, candidate);
    if (!sameLayout(next.layout, current)) return { ...next, effectiveFrom: candidate };
  }
  return null;
}

const minuteOfDay = (instant: number, zone: string): number => {
  const [hour, minute] = localTimeString(instant, zone).split(":").map(Number);
  return hour * 60 + minute;
};

const wall = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// The instant a wall minute on a local date means (a repeated time is its
// first occurrence; a skipped one moves forward past the gap).
const at = (date: string, minutes: number, zone: string): number => resolveWallTime(date, wall(minutes), zone).ms;

// The shift instance containing `instant`. shiftDate is the local date the
// instance started on; bounds are real instants, so the fall-back night's
// MN is 9 hours and spring-forward's 7.
export function shiftInstanceAt(
  instant: number,
  layout: ShiftLayout,
  zone: string,
): { shiftKey: ShiftKey; label: string; column: NoteColumn; shiftDate: string; startsAt: number; endsAt: number } {
  const date = localDateString(instant, zone);
  const minute = minuteOfDay(instant, zone);
  const { shifts } = layout;
  let index = shifts.findLastIndex((shift) => shift.startMin <= minute);
  let shiftDate = date;
  if (index === -1) {
    index = shifts.length - 1;
    shiftDate = addLocalDays(date, -1);
  }
  const shift = shifts[index];
  const next = shifts[index + 1];
  const startsAt = at(shiftDate, shift.startMin, zone);
  const endsAt = next === undefined ? at(addLocalDays(shiftDate, 1), shifts[0].startMin, zone) : at(shiftDate, next.startMin, zone);
  return { shiftKey: shift.key, label: shift.label, column: shift.column, shiftDate, startsAt, endsAt };
}

// The note day an instant files under: its local calendar date, or under
// from_first_shift the day whose window (first shift's start to the next
// day's) contains it.
export function noteDateFor(instant: number, layout: ShiftLayout, zone: string): string {
  const date = localDateString(instant, zone);
  if (layout.noteDay === "calendar") return date;
  return minuteOfDay(instant, zone) < layout.shifts[0].startMin ? addLocalDays(date, -1) : date;
}

// [start, end) of a note day: 23, 24 or 25 hours across DST.
export function noteDayBounds(date: string, layout: ShiftLayout, zone: string): [number, number] {
  if (!isLocalDate(date)) throw new Error("noteDayBounds: bad date");
  const first = layout.noteDay === "calendar" ? 0 : layout.shifts[0].startMin;
  return [at(date, first, zone), at(addLocalDays(date, 1), first, zone)];
}

// How far back a layout version can still matter: the longest back-dating
// window (staffBackdateDays ≤ 31, the move hook's 31 days).
export const LAYOUT_HISTORY_DAYS = 31;

// Drops versions no date from `today − LAYOUT_HISTORY_DAYS` on can reach:
// every version before the one in force on that cutoff date. Order kept
// (by effectiveFrom, ties in list order).
export function pruneVersions<T extends { effectiveFrom: string }>(versions: readonly T[], today: string): T[] {
  const cutoff = addLocalDays(today, -LAYOUT_HISTORY_DAYS);
  const sorted = versions.map((version, i) => ({ version, i })).sort((a, b) => a.version.effectiveFrom.localeCompare(b.version.effectiveFrom) || a.i - b.i);
  const inForce = sorted.findLastIndex(({ version }) => version.effectiveFrom <= cutoff);
  return sorted.slice(Math.max(inForce, 0)).map(({ version }) => version);
}

// True when the two version lists give the same layout on every date from
// `today − LAYOUT_HISTORY_DAYS` up to (not including) `until`: filed
// history that a change may not rewrite.
export function sameHistory(
  before: { org: readonly OrgVersion[]; home: readonly HomeVersion[] },
  after: { org: readonly OrgVersion[]; home: readonly HomeVersion[] },
  today: string,
  until: string,
): boolean {
  const from = addLocalDays(today, -LAYOUT_HISTORY_DAYS);
  const dates = new Set([from]);
  for (const version of [...before.org, ...before.home, ...after.org, ...after.home]) {
    if (version.effectiveFrom > from && version.effectiveFrom < until) dates.add(version.effectiveFrom);
  }
  return [...dates].every((date) =>
    sameLayout(layoutOn(before.org, before.home, date).layout, layoutOn(after.org, after.home, date).layout),
  );
}
