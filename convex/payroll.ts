// Payroll settings (Step 9a, docs/step-9-phase0-domain-model.md §5.1): the
// pay period rule. The workweek start lives in orgs.setWeekStartDay; the
// payroll zone can't be changed in Step 9 (S10). Admin only.
import { v } from "convex/values";
import { adminMutation, adminQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { isLocalDate, localDateString, localWeekday } from "./lib/localTime";
import { defaultAnchor, planPeriodChange } from "./lib/payPeriods";
import {
  periodKindValidator,
  periodRuleValidator,
  workweekRuleValidator,
} from "./lib/timesheetValidators";
import { assertAfterApprovals, hasApprovals, loadPayrollRules, saveRules } from "./lib/timesheets";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// The pay rules for Settings → Payroll. `now15` is the client clock rounded
// down to 15 minutes; `today` is its date in the payroll zone. The defaults
// when nothing is saved. current: the period rule in force today and the
// schedule grid's week start (orgs.weekStartDay); upcoming: a version that
// starts after today, if any. The client runs planPeriodChange /
// planWorkweekChange for the confirm text. Errors: CONFLICT "Add a home
// first" (no home yet).
export const settings = adminQuery({
  args: { now15: v.number() },
  returns: v.object({
    timezone: v.string(),
    today: v.string(),
    periods: v.array(periodRuleValidator),
    workweeks: v.array(workweekRuleValidator),
    current: v.object({ period: periodRuleValidator, weekStartDay: v.number() }),
    upcoming: v.object({
      period: v.optional(periodRuleValidator),
      workweek: v.optional(workweekRuleValidator),
    }),
    hasApprovals: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const rules = await loadPayrollRules(ctx);
    const today = localDateString(args.now15, rules.timezone);
    const inForce = rules.periods.filter((p) => p.effectiveFrom <= today);
    const upcomingPeriod = rules.periods.find((p) => p.effectiveFrom > today);
    const upcomingWeek = rules.workweeks.find((w) => w.effectiveFrom > today);
    return {
      timezone: rules.timezone,
      today,
      periods: rules.periods,
      workweeks: rules.workweeks,
      current: { period: inForce[inForce.length - 1], weekStartDay: ctx.org.weekStartDay ?? 0 },
      upcoming: {
        ...(upcomingPeriod === undefined ? {} : { period: upcomingPeriod }),
        ...(upcomingWeek === undefined ? {} : { workweek: upcomingWeek }),
      },
      hasApprovals: await hasApprovals(ctx),
    };
  },
});

// Change the pay period (§2.1.1). `today` comes from the server clock in
// the payroll zone. Before any approval the rule replaces the whole history
// (effectiveFrom "2000-01-01"); after, it starts the day after the current
// period, replacing any upcoming change, and `transition` is its clipped
// first period. anchorDate: required for biweekly and on the workweek start
// day; derived for weekly; ignored for twice a month and monthly. Audited.
// Errors: VALIDATION anchorDate (missing, not a date, wrong weekday),
// "Nothing changed."; CONFLICT "That would change approved hours." (S11),
// the version cap, "Add a home first".
export const setPayPeriod = adminMutation({
  args: { kind: periodKindValidator, anchorDate: v.optional(v.string()) },
  returns: v.object({
    effectiveFrom: v.string(),
    transition: v.union(v.object({ start: v.string(), end: v.string() }), v.null()),
  }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const rules = await loadPayrollRules(ctx);
    const today = localDateString(now, rules.timezone);
    const approvals = await hasApprovals(ctx);
    let anchorDate: string | undefined;
    if (args.kind === "weekly") {
      // Weekly in force keeps its anchor, so re-saving it changes nothing.
      const inForce = rules.periods.filter((p) => p.effectiveFrom <= today).pop()!;
      anchorDate =
        inForce.kind === "weekly"
          ? inForce.anchorDate
          : defaultAnchor(rules.periods, rules.workweeks, today, approvals);
    } else if (args.kind === "biweekly") {
      if (args.anchorDate === undefined || !isLocalDate(args.anchorDate)) {
        throw appError("VALIDATION", "Pick the date the first pay period starts", "anchorDate");
      }
      const startDay = rules.workweeks[rules.workweeks.length - 1].startDay;
      if (localWeekday(args.anchorDate) !== startDay) {
        const day = DAY_NAMES[startDay];
        throw appError("VALIDATION", `Pick a ${day} (your workweek starts on ${day})`, "anchorDate");
      }
      anchorDate = args.anchorDate;
    }
    const plan = planPeriodChange(
      rules.periods,
      today,
      { kind: args.kind, ...(anchorDate === undefined ? {} : { anchorDate }) },
      approvals,
    );
    if (!plan.changed) throw appError("VALIDATION", "Nothing changed.");
    if (approvals) await assertAfterApprovals(ctx, plan.effectiveFrom, rules.timezone);
    const docId = await saveRules(ctx, rules, { periods: plan.rules }, now);
    await writeAudit(ctx, {
      action: "payroll.setPayPeriod",
      table: "payrollSettings",
      docId,
      before: { periods: rules.periods },
      after: { periods: plan.rules, effectiveFrom: plan.effectiveFrom },
    });
    return {
      effectiveFrom: plan.effectiveFrom,
      transition: plan.transition === null ? null : { start: plan.transition.start, end: plan.transition.end },
    };
  },
});
