// The pay period setting (Settings → Payroll, Step 9a §2.1.1, §11a): the
// four choices, the every-2-weeks start date, and the preview of when a
// change takes effect. The plan itself is payPeriods.planPeriodChange, the
// same function the server runs, so the preview always matches the save.

import {
  addLocalDays,
  formatShortDate,
  isLocalDate,
  localWeekday,
} from "../../../../convex/lib/localTime";
import {
  defaultAnchor,
  describePeriodRule,
  formatPeriod,
  planPeriodChange,
  resolveAnchor,
  type PeriodKind,
  type PeriodRule,
} from "../../../../convex/lib/payPeriods";
import { getErrorMessage } from "@/lib/errors";
import { WEEK_START_DAYS } from "../../shifts/lib/shift-format";
import type { PayrollSettings } from "../types";

export const PERIOD_CHOICES: { kind: PeriodKind; label: string; hint: string }[] = [
  { kind: "weekly", label: "Weekly", hint: "Every week, on your workweek" },
  { kind: "biweekly", label: "Every 2 weeks", hint: "Every other week, from a start date" },
  { kind: "semimonthly", label: "Twice a month", hint: "1st–15th and 16th–end" },
  { kind: "monthly", label: "Monthly", hint: "1st to the end of the month" },
];

export type PayPeriodForm = { kind: PeriodKind; anchorDate: string };

const startDayOf = (settings: PayrollSettings) => settings.workweeks[settings.workweeks.length - 1].startDay;

// "Sunday"
export const workweekStartName = (settings: PayrollSettings) => WEEK_START_DAYS[startDayOf(settings)];

// The first date of an every-2-weeks pattern when nothing is set: as short
// a transition as possible (payPeriods.defaultAnchor).
export const suggestedAnchor = (settings: PayrollSettings) =>
  defaultAnchor(settings.periods, settings.workweeks, settings.today, settings.hasApprovals);

// The form starts on the pattern last chosen: the upcoming one if a change
// is waiting, else the one in force.
export function payPeriodFormOf(settings: PayrollSettings): PayPeriodForm {
  const rule = settings.upcoming.period ?? settings.current.period;
  return {
    kind: rule.kind,
    anchorDate: rule.kind === "biweekly" && rule.anchorDate !== undefined ? rule.anchorDate : suggestedAnchor(settings),
  };
}

// The start date must be a real date on the workweek's first day.
export function anchorProblem(form: PayPeriodForm, settings: PayrollSettings): string | null {
  if (form.kind !== "biweekly") return null;
  const day = workweekStartName(settings);
  if (!isLocalDate(form.anchorDate)) return `Pick a ${day}`;
  if (localWeekday(form.anchorDate) !== startDayOf(settings)) {
    return `Pick a ${day} (your workweek starts on ${day})`;
  }
  return null;
}

// What the save sends: weekly the anchor the server would store
// (payPeriods.resolveAnchor: a weekly rule in force keeps its own, so
// re-saving changes nothing), every 2 weeks the chosen date (checked by
// anchorProblem first), the others none.
export function payPeriodArgs(form: PayPeriodForm, settings: PayrollSettings): { kind: PeriodKind; anchorDate?: string } {
  if (form.kind === "weekly") {
    const anchorDate = resolveAnchor(settings.periods, settings.workweeks, settings.today, settings.hasApprovals, "weekly");
    return anchorDate === undefined ? { kind: "weekly" } : { kind: "weekly", anchorDate };
  }
  if (form.kind === "biweekly") return { kind: "biweekly", anchorDate: form.anchorDate };
  return { kind: form.kind };
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const daysBetween = (start: string, end: string) => {
  let n = 1;
  for (let d = start; d < end; d = addLocalDays(d, 1)) n += 1;
  return n;
};

export type PayPeriodPreview = {
  changed: boolean;
  // Takes effect from…, in words.
  text: string;
  transition: { start: string; end: string } | null;
};

// "Takes effect from Sat, Jan 16, after the current period. Jan 16, 2027
// will be a 1-day transition period, then every 2 weeks, from Sun, Jan 17."
// null while the form can't be planned (a bad start date).
export function payPeriodPreview(form: PayPeriodForm, settings: PayrollSettings): PayPeriodPreview | null {
  if (anchorProblem(form, settings) !== null) return null;
  const args = payPeriodArgs(form, settings);
  const planned = settings.upcoming.period;
  if (
    planned !== undefined &&
    planned.kind === args.kind &&
    (args.kind === "weekly" || planned.anchorDate === args.anchorDate)
  ) {
    return { changed: false, text: `Already planned from ${formatShortDate(planned.effectiveFrom)}.`, transition: null };
  }
  let plan: ReturnType<typeof planPeriodChange>;
  try {
    plan = planPeriodChange(settings.periods, settings.today, args, settings.hasApprovals);
  } catch {
    return null;
  }
  if (!plan.changed) return { changed: false, text: "This is your pay period now.", transition: null };
  if (!settings.hasApprovals) {
    return { changed: true, text: "Takes effect now, for every pay period including this one.", transition: null };
  }
  const upcoming = settings.upcoming.period;
  const current = settings.current.period;
  if (current.kind === args.kind && current.anchorDate === args.anchorDate && upcoming !== undefined) {
    return {
      changed: true,
      text: `Cancels the change planned for ${formatShortDate(upcoming.effectiveFrom)}. Pay periods stay ${lowerFirst(describePeriodRule(current))}.`,
      transition: null,
    };
  }
  const starts = `Takes effect from ${formatShortDate(plan.effectiveFrom)}, after the current period.`;
  if (plan.transition === null) return { changed: true, text: starts, transition: null };
  const t = plan.transition;
  const days = daysBetween(t.start, t.end);
  const after = describePeriodRule(args);
  return {
    changed: true,
    text: `${starts} ${formatPeriod(t)} will be a ${days}-day transition period, then ${lowerFirst(after)}.`,
    transition: { start: t.start, end: t.end },
  };
}

// A change waiting to take effect: "From Sat, Jan 16: every 2 weeks,
// from Sun, Jan 17".
export const upcomingChangeText = (rule: PeriodRule) =>
  `From ${formatShortDate(rule.effectiveFrom)}: ${lowerFirst(describePeriodRule(rule))}`;

// While a workweek change waits: "Overtime weeks start on Sunday through
// Sat, Jan 16, then on Monday." null with none waiting.
export function workweekChangeText(settings: PayrollSettings): string | null {
  const next = settings.upcoming.workweek;
  if (next === undefined) return null;
  const inForce = settings.workweeks.filter((w) => w.effectiveFrom <= settings.today);
  const now = inForce[inForce.length - 1] ?? settings.workweeks[0];
  return `Overtime weeks start on ${WEEK_START_DAYS[now.startDay]} through ${formatShortDate(addLocalDays(next.effectiveFrom, -1))}, then on ${WEEK_START_DAYS[next.startDay]}.`;
}

// Before the first approval: start the clock on a workweek's first day so
// the first week's overtime is complete (§10.17).
export const goLiveTip = (settings: PayrollSettings) =>
  `Start using the time clock on the first day of a workweek (${workweekStartName(settings)}) so overtime for the first week is complete.`;

export const saveErrorText = (err: unknown) => getErrorMessage(err, "Could not save the pay period. Try again.");

// Success line after a save.
export function savedText(result: { effectiveFrom: string }, hadApprovals: boolean): string {
  if (!hadApprovals) return "Saved. Every pay period now follows it.";
  return `Saved. It takes effect from ${formatShortDate(result.effectiveFrom)}.`;
}
