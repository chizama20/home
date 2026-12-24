// Pay periods and workweeks (Step 9a, docs/step-9-phase0-domain-model.md
// §2.1), shared by the server and the UI. Free of server imports so the
// Next.js app can bundle it.
//
// Every date here is a "YYYY-MM-DD" local date in the org's payroll zone.
// Calendar arithmetic runs on dates (addLocalDays), never on instants;
// instants come only from periodBounds / windowBounds, via startOfLocalDay,
// so 23 h and 25 h DST days are handled by localTime.ts.
//
// Rules are versioned (payrollSettings.periods / .workweeks): sorted by
// effectiveFrom, the first at EPOCH_DATE. A version applies from its
// effectiveFrom up to the day before the next one's, so periods and
// workweeks always tile time and every past one computes the same forever.
import { appError } from "./errors";
import {
  addLocalDays,
  formatMonthDay,
  formatShortDate,
  formatWeekday,
  isLocalDate,
  isWeekStartDay,
  localWeekday,
  startOfLocalDay,
  weekStartDate,
} from "./localTime";

const DAY_MS = 24 * 60 * 60 * 1000;

// effectiveFrom of an org's first version: the rules cover all of the past.
export const EPOCH_DATE = "2000-01-01";

// Versions per array in payrollSettings: a size bound, years away.
export const MAX_RULE_VERSIONS = 24;

export type PeriodKind = "weekly" | "biweekly" | "semimonthly" | "monthly";

// anchorDate: required for weekly and biweekly (a date on the workweek start
// day when saved), absent for semimonthly and monthly.
export type PeriodRule = { effectiveFrom: string; kind: PeriodKind; anchorDate?: string };

// `end` is inclusive. `transition`: the first period of a new version,
// clipped at its effectiveFrom (§2.1.1).
export type Period = { start: string; end: string; kind: PeriodKind; transition: boolean };

export type WorkweekRule = { effectiveFrom: string; startDay: number };

// `short`: under 7 days, which happens only around a workweek change.
export type Workweek = { start: string; endExclusive: string; short: boolean };

function requireDate(date: string): string {
  if (!isLocalDate(date)) throw appError("VALIDATION", "Enter a valid date");
  return date;
}

// Days since 1970-01-01 of a local date: a calendar count, not an instant.
function dayNumber(date: string): number {
  const [year, month, day] = requireDate(date).split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

function monthStart(date: string): string {
  return `${requireDate(date).slice(0, 8)}01`;
}

function monthEnd(date: string): string {
  const [year, month] = requireDate(date).split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${date.slice(0, 8)}${String(lastDay).padStart(2, "0")}`;
}

// Index of the version in force on `date`: the greatest effectiveFrom ≤ date.
function versionIndex(versions: readonly { effectiveFrom: string }[], date: string): number {
  requireDate(date);
  let found = -1;
  for (let i = 0; i < versions.length && versions[i].effectiveFrom <= date; i++) found = i;
  if (found === -1) throw appError("VALIDATION", "That date is before the pay rules start");
  return found;
}

function requireAnchor(rule: { kind: PeriodKind; anchorDate?: string }): string {
  if (rule.anchorDate === undefined) {
    throw appError("VALIDATION", "Pick the date the first pay period starts");
  }
  return requireDate(rule.anchorDate);
}

// The rule's own period containing `date`, ignoring versions: weekly
// anchor + 7k, biweekly anchor + 14k (floor division, so dates before the
// anchor work), semimonthly 1–15 / 16–last, monthly 1–last.
export function rulePeriodContaining(
  rule: Pick<PeriodRule, "kind" | "anchorDate">,
  date: string,
): { start: string; end: string } {
  switch (rule.kind) {
    case "weekly":
    case "biweekly": {
      const length = rule.kind === "weekly" ? 7 : 14;
      const anchor = requireAnchor(rule);
      const k = Math.floor(daysBetween(anchor, date) / length);
      const start = addLocalDays(anchor, k * length);
      return { start, end: addLocalDays(start, length - 1) };
    }
    case "semimonthly": {
      const day = Number(requireDate(date).slice(8));
      return day <= 15
        ? { start: monthStart(date), end: `${date.slice(0, 8)}15` }
        : { start: `${date.slice(0, 8)}16`, end: monthEnd(date) };
    }
    case "monthly":
      return { start: monthStart(date), end: monthEnd(date) };
  }
}

// The period containing `date` under a rules history: the version in force,
// its rule's period, the start clipped up to the version's effectiveFrom
// (transition) and the end clipped down to the day before the next version.
// For navigation and building a period only: the lock compares stored
// instants and never maps punches to periods (§6).
export function periodContaining(rules: readonly PeriodRule[], date: string): Period {
  const index = versionIndex(rules, date);
  const rule = rules[index];
  const own = rulePeriodContaining(rule, date);
  const start = maxDate(own.start, rule.effectiveFrom);
  const next = rules[index + 1];
  const end = next === undefined ? own.end : minDate(own.end, addLocalDays(next.effectiveFrom, -1));
  return { start, end, kind: rule.kind, transition: start !== own.start };
}

export function previousPeriod(rules: readonly PeriodRule[], period: Period): Period {
  return periodContaining(rules, addLocalDays(period.start, -1));
}

export function nextPeriod(rules: readonly PeriodRule[], period: Period): Period {
  return periodContaining(rules, addLocalDays(period.end, 1));
}

// The period's instants: [start of its first day, start of the day after
// its last). 359, 360 or 361 h for a 15-day period, by DST.
export function periodBounds(
  period: Pick<Period, "start" | "end">,
  timeZone: string,
): { startAt: number; endAt: number } {
  return {
    startAt: startOfLocalDay(period.start, timeZone),
    endAt: startOfLocalDay(addLocalDays(period.end, 1), timeZone),
  };
}

// The workweek containing `date`: the week on the version's start day,
// clipped up to its effectiveFrom and down to the next version's.
export function workweekContaining(weeks: readonly WorkweekRule[], date: string): Workweek {
  const index = versionIndex(weeks, date);
  const version = weeks[index];
  const ownStart = weekStartDate(date, version.startDay);
  const start = maxDate(ownStart, version.effectiveFrom);
  const next = weeks[index + 1];
  const ownEnd = addLocalDays(ownStart, 7);
  const endExclusive = next === undefined ? ownEnd : minDate(ownEnd, next.effectiveFrom);
  return { start, endExclusive, short: daysBetween(start, endExclusive) < 7 };
}

// Every date whose punches can change this period's overtime split: from the
// start of its first workweek (up to 6 days early) to its last day.
// `to` is inclusive.
export function computationWindow(
  weeks: readonly WorkweekRule[],
  period: Pick<Period, "start" | "end">,
): { from: string; to: string } {
  return { from: workweekContaining(weeks, period.start).start, to: period.end };
}

// The window's instants, stored on an approval: what the lock compares.
export function windowBounds(
  weeks: readonly WorkweekRule[],
  period: Pick<Period, "start" | "end">,
  timeZone: string,
): { windowStartAt: number; periodEndAt: number } {
  const { from } = computationWindow(weeks, period);
  return {
    windowStartAt: startOfLocalDay(from, timeZone),
    periodEndAt: startOfLocalDay(addLocalDays(period.end, 1), timeZone),
  };
}

function capVersions<T>(versions: T[]): T[] {
  if (versions.length > MAX_RULE_VERSIONS) {
    throw appError("CONFLICT", "Too many changes to the pay rules. Contact support.");
  }
  return versions;
}

function sameRule(a: PeriodRule, b: Omit<PeriodRule, "effectiveFrom">): boolean {
  return a.kind === b.kind && a.anchorDate === b.anchorDate;
}

function sameVersions(a: readonly PeriodRule[], b: readonly PeriodRule[]): boolean {
  return (
    a.length === b.length &&
    a.every((rule, i) => rule.effectiveFrom === b[i].effectiveFrom && sameRule(rule, b[i]))
  );
}

// Plans a pay period change (§2.1.1). `today` is the payroll zone's date,
// computed on the server. Without approvals the new rule replaces the whole
// history (setup); with approvals it starts the day after the current
// period, replacing any upcoming version, and its first period is clipped
// there (`transition`, null when the rule's period starts exactly then).
// `changed` is false when the result equals `rules` (the mutation answers
// "Nothing changed."). The caller still checks that an anchor falls on the
// workweek start day and that effectiveFrom starts after the latest approval.
export function planPeriodChange(
  rules: readonly PeriodRule[],
  today: string,
  next: { kind: PeriodKind; anchorDate?: string },
  hasApprovals: boolean,
): { rules: PeriodRule[]; effectiveFrom: string; transition: Period | null; changed: boolean } {
  const rule: Omit<PeriodRule, "effectiveFrom"> =
    next.kind === "weekly" || next.kind === "biweekly"
      ? { kind: next.kind, anchorDate: requireAnchor(next) }
      : { kind: next.kind };
  if (!hasApprovals) {
    const replaced = [{ effectiveFrom: EPOCH_DATE, ...rule }];
    return {
      rules: replaced,
      effectiveFrom: EPOCH_DATE,
      transition: null,
      changed: !sameVersions(rules, replaced),
    };
  }
  const kept = rules.filter((version) => version.effectiveFrom <= requireDate(today));
  const effectiveFrom = addLocalDays(periodContaining(kept, today).end, 1);
  if (sameRule(kept[kept.length - 1], rule)) {
    // The rule in force already: drop any upcoming version.
    return { rules: kept, effectiveFrom, transition: null, changed: !sameVersions(rules, kept) };
  }
  const planned = capVersions([...kept, { effectiveFrom, ...rule }]);
  const own = rulePeriodContaining(rule, effectiveFrom);
  return {
    rules: planned,
    effectiveFrom,
    transition:
      own.start === effectiveFrom
        ? null
        : { start: effectiveFrom, end: own.end, kind: rule.kind, transition: true },
    changed: true,
  };
}

// The first date on `startDay` that is on or after `date`.
function firstOnOrAfter(date: string, startDay: number): string {
  return addLocalDays(date, (startDay - localWeekday(date) + 7) % 7);
}

// Plans a workweek start change (§2.1.2). Without approvals: one version at
// EPOCH_DATE, applied at once (effectiveFrom null). With approvals: from the
// first `startDay` on or after the start of the next workweek, replacing any
// upcoming version; the days between form one short workweek. Back to the
// start day in force cancels an upcoming change (effectiveFrom null).
export function planWorkweekChange(
  weeks: readonly WorkweekRule[],
  today: string,
  startDay: number,
  hasApprovals: boolean,
): { workweeks: WorkweekRule[]; effectiveFrom: string | null; changed: boolean } {
  if (!isWeekStartDay(startDay)) {
    throw appError("VALIDATION", "Week start day must be 0 (Sunday) to 6 (Saturday)", "weekStartDay");
  }
  const same = (a: readonly WorkweekRule[], b: readonly WorkweekRule[]) =>
    a.length === b.length &&
    a.every((w, i) => w.effectiveFrom === b[i].effectiveFrom && w.startDay === b[i].startDay);
  if (!hasApprovals) {
    const replaced = [{ effectiveFrom: EPOCH_DATE, startDay }];
    return { workweeks: replaced, effectiveFrom: null, changed: !same(weeks, replaced) };
  }
  const kept = weeks.filter((week) => week.effectiveFrom <= requireDate(today));
  if (kept[kept.length - 1].startDay === startDay) {
    return { workweeks: kept, effectiveFrom: null, changed: !same(weeks, kept) };
  }
  const nextWeekStart = workweekContaining(kept, today).endExclusive;
  const effectiveFrom = firstOnOrAfter(nextWeekStart, startDay);
  return {
    workweeks: capVersions([...kept, { effectiveFrom, startDay }]),
    effectiveFrom,
    changed: true,
  };
}

// The default anchor for a weekly or biweekly rule, on the workweek start
// day (the last workweek version's, which equals orgs.weekStartDay). With
// approvals: the first such date on or after the change's effectiveFrom, so
// the transition is as short as possible. Without: the start of the current
// workweek, so the current period starts this week rather than in 2000.
export function defaultAnchor(
  rules: readonly PeriodRule[],
  weeks: readonly WorkweekRule[],
  today: string,
  hasApprovals: boolean,
): string {
  const startDay = weeks[weeks.length - 1].startDay;
  if (!hasApprovals) return weekStartDate(today, startDay);
  const kept = rules.filter((version) => version.effectiveFrom <= requireDate(today));
  return firstOnOrAfter(addLocalDays(periodContaining(kept, today).end, 1), startDay);
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// The anchor a pay period save stores, shared by payroll.setPayPeriod and
// the settings form so both agree on "Nothing changed". Weekly: the anchor
// of a weekly rule already in force today (so re-saving changes nothing),
// else defaultAnchor. Every 2 weeks: `anchorDate`, required, on the
// workweek start day (VALIDATION, field anchorDate). Twice a month and
// monthly: none (anchorDate ignored).
export function resolveAnchor(
  rules: readonly PeriodRule[],
  weeks: readonly WorkweekRule[],
  today: string,
  hasApprovals: boolean,
  kind: PeriodKind,
  anchorDate?: string,
): string | undefined {
  if (kind === "weekly") {
    const inForce = rules[versionIndex(rules, today)];
    return inForce.kind === "weekly" && inForce.anchorDate !== undefined
      ? inForce.anchorDate
      : defaultAnchor(rules, weeks, today, hasApprovals);
  }
  if (kind !== "biweekly") return undefined;
  if (anchorDate === undefined || !isLocalDate(anchorDate)) {
    throw appError("VALIDATION", "Pick the date the first pay period starts", "anchorDate");
  }
  const startDay = weeks[weeks.length - 1].startDay;
  if (localWeekday(anchorDate) !== startDay) {
    const day = DAY_NAMES[startDay];
    throw appError("VALIDATION", `Pick a ${day} (your workweek starts on ${day})`, "anchorDate");
  }
  return anchorDate;
}

// "Twice a month (1st–15th, 16th–end)", "Every 2 weeks, from Sun, Jan 17",
// "Weekly (Sun–Sat)", "Monthly".
export function describePeriodRule(rule: Pick<PeriodRule, "kind" | "anchorDate">): string {
  switch (rule.kind) {
    case "weekly": {
      const anchor = requireAnchor(rule);
      return `Weekly (${formatWeekday(anchor)}–${formatWeekday(addLocalDays(anchor, 6))})`;
    }
    case "biweekly":
      return `Every 2 weeks, from ${formatShortDate(requireAnchor(rule))}`;
    case "semimonthly":
      return "Twice a month (1st–15th, 16th–end)";
    case "monthly":
      return "Monthly";
  }
}

// "Jan 1 – 15, 2027", "Jan 16 – Feb 12, 2027", "Dec 27, 2026 – Jan 9, 2027",
// "Jan 16, 2027".
export function formatPeriod(period: Pick<Period, "start" | "end">): string {
  const startYear = requireDate(period.start).slice(0, 4);
  const endYear = requireDate(period.end).slice(0, 4);
  if (period.start === period.end) return `${formatMonthDay(period.start)}, ${startYear}`;
  if (startYear !== endYear) {
    return `${formatMonthDay(period.start)}, ${startYear} – ${formatMonthDay(period.end)}, ${endYear}`;
  }
  if (period.start.slice(0, 7) === period.end.slice(0, 7)) {
    return `${formatMonthDay(period.start)} – ${Number(period.end.slice(8))}, ${endYear}`;
  }
  return `${formatMonthDay(period.start)} – ${formatMonthDay(period.end)}, ${endYear}`;
}
