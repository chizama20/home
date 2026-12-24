import { describe, expect, test } from "vitest";
import { addLocalDays, startOfLocalDay } from "./localTime";
import {
  computationWindow,
  defaultAnchor,
  describePeriodRule,
  EPOCH_DATE,
  formatPeriod,
  MAX_RULE_VERSIONS,
  nextPeriod,
  type Period,
  periodBounds,
  periodContaining,
  type PeriodRule,
  planPeriodChange,
  planWorkweekChange,
  previousPeriod,
  resolveAnchor,
  rulePeriodContaining,
  windowBounds,
  workweekContaining,
  type WorkweekRule,
} from "./payPeriods";

// Vectors from docs/step-9-phase0-research.md §2.6 and the domain model's
// examples (America/Detroit). Jan 1, 2027 is a Friday; Jan 17 a Sunday.
const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;
const SEMI: PeriodRule[] = [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }];
const SUNDAY_WEEKS: WorkweekRule[] = [{ effectiveFrom: EPOCH_DATE, startDay: 0 }];

function expectCode(fn: () => unknown, code: string) {
  expect(fn).toThrow(expect.objectContaining({ data: expect.objectContaining({ code }) }));
}

describe("rulePeriodContaining", () => {
  test("semimonthly: 1st–15th and 16th to the month's last day, leap years included", () => {
    const rule = { kind: "semimonthly" } as const;
    expect(rulePeriodContaining(rule, "2027-01-07")).toEqual({ start: "2027-01-01", end: "2027-01-15" });
    expect(rulePeriodContaining(rule, "2027-01-15")).toEqual({ start: "2027-01-01", end: "2027-01-15" });
    expect(rulePeriodContaining(rule, "2027-01-16")).toEqual({ start: "2027-01-16", end: "2027-01-31" });
    expect(rulePeriodContaining(rule, "2027-02-20")).toEqual({ start: "2027-02-16", end: "2027-02-28" });
    expect(rulePeriodContaining(rule, "2028-02-29")).toEqual({ start: "2028-02-16", end: "2028-02-29" });
    expect(rulePeriodContaining(rule, "2027-04-30")).toEqual({ start: "2027-04-16", end: "2027-04-30" });
  });

  test("monthly: the whole calendar month", () => {
    const rule = { kind: "monthly" } as const;
    expect(rulePeriodContaining(rule, "2027-02-10")).toEqual({ start: "2027-02-01", end: "2027-02-28" });
    expect(rulePeriodContaining(rule, "2026-12-31")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });

  test("weekly: anchor + 7k, before and after the anchor", () => {
    const rule = { kind: "weekly", anchorDate: "2027-01-17" } as const;
    expect(rulePeriodContaining(rule, "2027-01-17")).toEqual({ start: "2027-01-17", end: "2027-01-23" });
    expect(rulePeriodContaining(rule, "2027-01-23")).toEqual({ start: "2027-01-17", end: "2027-01-23" });
    expect(rulePeriodContaining(rule, "2027-01-16")).toEqual({ start: "2027-01-10", end: "2027-01-16" });
  });

  test("biweekly: anchor + 14k with floor division, so a future anchor computes backwards", () => {
    const rule = { kind: "biweekly", anchorDate: "2027-01-17" } as const;
    expect(rulePeriodContaining(rule, "2027-01-30")).toEqual({ start: "2027-01-17", end: "2027-01-30" });
    expect(rulePeriodContaining(rule, "2027-01-31")).toEqual({ start: "2027-01-31", end: "2027-02-13" });
    expect(rulePeriodContaining(rule, "2027-01-16")).toEqual({ start: "2027-01-03", end: "2027-01-16" });
    expect(rulePeriodContaining(rule, "2026-12-20")).toEqual({ start: "2026-12-20", end: "2027-01-02" });
  });

  test("weekly and biweekly need an anchor; dates must be real", () => {
    expectCode(() => rulePeriodContaining({ kind: "biweekly" }, "2027-01-10"), "VALIDATION");
    expectCode(() => rulePeriodContaining({ kind: "semimonthly" }, "2027-02-30"), "VALIDATION");
  });
});

describe("periodContaining with versions", () => {
  // Twice a month, then every 2 weeks from Sun, Jan 17 (switch on Jan 16).
  const SWITCHED: PeriodRule[] = [
    ...SEMI,
    { effectiveFrom: "2027-01-16", kind: "biweekly", anchorDate: "2027-01-17" },
  ];

  test("a new version's first period is clipped at effectiveFrom and marked transition", () => {
    expect(periodContaining(SWITCHED, "2027-01-10")).toEqual({
      start: "2027-01-01",
      end: "2027-01-15",
      kind: "semimonthly",
      transition: false,
    });
    expect(periodContaining(SWITCHED, "2027-01-16")).toEqual({
      start: "2027-01-16",
      end: "2027-01-16",
      kind: "biweekly",
      transition: true,
    });
    expect(periodContaining(SWITCHED, "2027-01-17")).toEqual({
      start: "2027-01-17",
      end: "2027-01-30",
      kind: "biweekly",
      transition: false,
    });
  });

  test("the old version's last period is clipped at the next effectiveFrom", () => {
    const rules: PeriodRule[] = [
      { effectiveFrom: EPOCH_DATE, kind: "monthly" },
      { effectiveFrom: "2027-01-20", kind: "semimonthly" },
    ];
    expect(periodContaining(rules, "2027-01-05")).toMatchObject({ start: "2027-01-01", end: "2027-01-19" });
    expect(periodContaining(rules, "2027-01-20")).toMatchObject({
      start: "2027-01-20",
      end: "2027-01-31",
      transition: true,
    });
  });

  test("previous and next walk across a transition and round-trip", () => {
    const transition = periodContaining(SWITCHED, "2027-01-16");
    expect(previousPeriod(SWITCHED, transition)).toMatchObject({ start: "2027-01-01", end: "2027-01-15" });
    expect(nextPeriod(SWITCHED, transition)).toMatchObject({ start: "2027-01-17", end: "2027-01-30" });
    expect(previousPeriod(SWITCHED, nextPeriod(SWITCHED, transition))).toEqual(transition);
    expect(nextPeriod(SWITCHED, previousPeriod(SWITCHED, transition))).toEqual(transition);
  });

  test("tiling: over two years every date is in exactly one period, with no gaps", () => {
    const rules: PeriodRule[] = [
      { effectiveFrom: EPOCH_DATE, kind: "monthly" },
      { effectiveFrom: "2026-09-20", kind: "semimonthly" },
      { effectiveFrom: "2027-01-16", kind: "biweekly", anchorDate: "2027-01-17" },
      { effectiveFrom: "2027-06-03", kind: "weekly", anchorDate: "2027-06-06" },
    ];
    const first = "2026-06-01";
    const last = addLocalDays(first, 730);
    let period: Period = periodContaining(rules, first);
    let date = period.start;
    let count = 0;
    while (period.start <= last) {
      expect(period.start).toBe(date);
      expect(period.end >= period.start).toBe(true);
      for (let d = period.start; d <= period.end; d = addLocalDays(d, 1)) {
        expect(periodContaining(rules, d)).toEqual(period);
      }
      const next = nextPeriod(rules, period);
      expect(previousPeriod(rules, next)).toEqual(period);
      date = addLocalDays(period.end, 1);
      period = next;
      count++;
    }
    expect(count).toBeGreaterThan(40);
  });

  test("a date before the first version is refused", () => {
    expectCode(() => periodContaining(SEMI, "1999-12-31"), "VALIDATION");
  });
});

describe("periodBounds (research §2.6 vectors, Detroit)", () => {
  test.each([
    ["2026-12-16", "2026-12-31", 384],
    ["2027-01-01", "2027-01-15", 360],
    ["2027-02-16", "2027-02-28", 312],
    ["2027-03-01", "2027-03-15", 359],
    ["2026-11-01", "2026-11-15", 361],
  ])("%s – %s is %i hours", (start, end, hours) => {
    const { startAt, endAt } = periodBounds({ start, end }, DET);
    expect(startAt).toBe(startOfLocalDay(start, DET));
    expect((endAt - startAt) / HOUR).toBe(hours);
  });

  test("starts at local midnight, not UTC midnight", () => {
    expect(periodBounds({ start: "2027-01-01", end: "2027-01-15" }, DET)).toEqual({
      startAt: Date.UTC(2027, 0, 1, 5),
      endAt: Date.UTC(2027, 0, 16, 5),
    });
  });
});

describe("workweekContaining", () => {
  test("Sunday weeks: the fall-back week is 169 h, the spring-forward week 167 h", () => {
    const fall = workweekContaining(SUNDAY_WEEKS, "2026-11-04");
    expect(fall).toEqual({ start: "2026-11-01", endExclusive: "2026-11-08", short: false });
    expect((startOfLocalDay(fall.endExclusive, DET) - startOfLocalDay(fall.start, DET)) / HOUR).toBe(169);
    const spring = workweekContaining(SUNDAY_WEEKS, "2027-03-14");
    expect(spring).toEqual({ start: "2027-03-14", endExclusive: "2027-03-21", short: false });
    expect((startOfLocalDay(spring.endExclusive, DET) - startOfLocalDay(spring.start, DET)) / HOUR).toBe(167);
  });

  test("a change to Monday weeks leaves one short week before it", () => {
    const weeks: WorkweekRule[] = [...SUNDAY_WEEKS, { effectiveFrom: "2027-01-11", startDay: 1 }];
    expect(workweekContaining(weeks, "2027-01-09")).toEqual({
      start: "2027-01-03",
      endExclusive: "2027-01-10",
      short: false,
    });
    expect(workweekContaining(weeks, "2027-01-10")).toEqual({
      start: "2027-01-10",
      endExclusive: "2027-01-11",
      short: true,
    });
    expect(workweekContaining(weeks, "2027-01-11")).toEqual({
      start: "2027-01-11",
      endExclusive: "2027-01-18",
      short: false,
    });
  });
});

describe("computationWindow and windowBounds", () => {
  test("twice a month: the window starts with the period's first Sunday week", () => {
    expect(computationWindow(SUNDAY_WEEKS, { start: "2027-01-01", end: "2027-01-15" })).toEqual({
      from: "2026-12-27",
      to: "2027-01-15",
    });
    expect(computationWindow(SUNDAY_WEEKS, { start: "2027-01-16", end: "2027-01-31" })).toEqual({
      from: "2027-01-10",
      to: "2027-01-31",
    });
    expect(windowBounds(SUNDAY_WEEKS, { start: "2027-01-16", end: "2027-01-31" }, DET)).toEqual({
      windowStartAt: Date.UTC(2027, 0, 10, 5),
      periodEndAt: Date.UTC(2027, 1, 1, 5),
    });
  });

  test("biweekly aligned with the workweek: the window is the period", () => {
    const rules: PeriodRule[] = [{ effectiveFrom: EPOCH_DATE, kind: "biweekly", anchorDate: "2027-01-17" }];
    const period = periodContaining(rules, "2027-01-20");
    expect(computationWindow(SUNDAY_WEEKS, period)).toEqual({ from: period.start, to: period.end });
  });

  test("a short week after a workweek change starts the window at the short week", () => {
    const weeks: WorkweekRule[] = [...SUNDAY_WEEKS, { effectiveFrom: "2027-01-11", startDay: 1 }];
    expect(computationWindow(weeks, { start: "2027-01-10", end: "2027-01-23" }).from).toBe("2027-01-10");
    expect(computationWindow(weeks, { start: "2027-01-16", end: "2027-01-31" }).from).toBe("2027-01-11");
  });
});

describe("planPeriodChange", () => {
  const BIWEEKLY = { kind: "biweekly", anchorDate: "2027-01-17" } as const;

  test("no approvals: the new rule replaces the whole history", () => {
    const plan = planPeriodChange(
      [...SEMI, { effectiveFrom: "2026-06-01", kind: "monthly" }],
      "2027-01-06",
      BIWEEKLY,
      false,
    );
    expect(plan).toEqual({
      rules: [{ effectiveFrom: EPOCH_DATE, ...BIWEEKLY }],
      effectiveFrom: EPOCH_DATE,
      transition: null,
      changed: true,
    });
    expect(planPeriodChange(SEMI, "2027-01-06", { kind: "semimonthly" }, false).changed).toBe(false);
  });

  test("§2.1.1 example: twice a month → every 2 weeks on Wed, Jan 6 gives a 1-day transition on Jan 16", () => {
    const plan = planPeriodChange(SEMI, "2027-01-06", BIWEEKLY, true);
    expect(plan.effectiveFrom).toBe("2027-01-16");
    expect(plan.transition).toEqual({ start: "2027-01-16", end: "2027-01-16", kind: "biweekly", transition: true });
    expect(plan.rules).toEqual([...SEMI, { effectiveFrom: "2027-01-16", ...BIWEEKLY }]);
    expect(plan.changed).toBe(true);
    expect(periodContaining(plan.rules, "2027-01-10")).toMatchObject({ start: "2027-01-01", end: "2027-01-15" });
  });

  test("no transition when the new rule's period starts exactly at effectiveFrom", () => {
    const plan = planPeriodChange(SEMI, "2027-01-20", { kind: "monthly" }, true);
    expect(plan.effectiveFrom).toBe("2027-02-01");
    expect(plan.transition).toBeNull();
  });

  test("an upcoming version is replaced, not stacked", () => {
    const upcoming: PeriodRule[] = [...SEMI, { effectiveFrom: "2027-01-16", ...BIWEEKLY }];
    const plan = planPeriodChange(upcoming, "2027-01-06", { kind: "monthly", anchorDate: "2027-01-17" }, true);
    expect(plan.rules).toEqual([...SEMI, { effectiveFrom: "2027-01-16", kind: "monthly" }]);
    expect(plan.transition).toEqual({ start: "2027-01-16", end: "2027-01-31", kind: "monthly", transition: true });
  });

  test("choosing the rule in force cancels an upcoming change; choosing it again changes nothing", () => {
    const upcoming: PeriodRule[] = [...SEMI, { effectiveFrom: "2027-01-16", ...BIWEEKLY }];
    const cancelled = planPeriodChange(upcoming, "2027-01-06", { kind: "semimonthly" }, true);
    expect(cancelled).toMatchObject({ rules: SEMI, transition: null, changed: true });
    expect(planPeriodChange(SEMI, "2027-01-06", { kind: "semimonthly" }, true).changed).toBe(false);
  });

  test("weekly and biweekly need an anchor", () => {
    expectCode(() => planPeriodChange(SEMI, "2027-01-06", { kind: "weekly" }, true), "VALIDATION");
  });

  test(`a change past ${MAX_RULE_VERSIONS} versions is a CONFLICT`, () => {
    const rules: PeriodRule[] = Array.from({ length: MAX_RULE_VERSIONS }, (_, i) => ({
      effectiveFrom: i === 0 ? EPOCH_DATE : `20${String(i + 1).padStart(2, "0")}-01-01`,
      kind: i % 2 === 0 ? "semimonthly" : "monthly",
    }));
    expect(rules[rules.length - 1].kind).toBe("monthly");
    expectCode(() => planPeriodChange(rules, "2030-06-10", { kind: "semimonthly" }, true), "CONFLICT");
  });
});

describe("planWorkweekChange", () => {
  test("no approvals: applies at once", () => {
    expect(planWorkweekChange(SUNDAY_WEEKS, "2027-01-06", 1, false)).toEqual({
      workweeks: [{ effectiveFrom: EPOCH_DATE, startDay: 1 }],
      effectiveFrom: null,
      changed: true,
    });
  });

  test("with approvals: from the first new start day on or after the next week boundary", () => {
    expect(planWorkweekChange(SUNDAY_WEEKS, "2027-01-06", 1, true)).toEqual({
      workweeks: [...SUNDAY_WEEKS, { effectiveFrom: "2027-01-11", startDay: 1 }],
      effectiveFrom: "2027-01-11",
      changed: true,
    });
    // Today is the first day of a week: that week still finishes.
    expect(planWorkweekChange(SUNDAY_WEEKS, "2027-01-10", 1, true).effectiveFrom).toBe("2027-01-18");
    // Saturday weeks: a 6-day short week Jan 10–15.
    const saturday = planWorkweekChange(SUNDAY_WEEKS, "2027-01-06", 6, true);
    expect(saturday.effectiveFrom).toBe("2027-01-16");
    expect(workweekContaining(saturday.workweeks, "2027-01-12")).toEqual({
      start: "2027-01-10",
      endExclusive: "2027-01-16",
      short: true,
    });
  });

  test("the start day in force: nothing changes, or an upcoming change is cancelled", () => {
    expect(planWorkweekChange(SUNDAY_WEEKS, "2027-01-06", 0, true).changed).toBe(false);
    const upcoming: WorkweekRule[] = [...SUNDAY_WEEKS, { effectiveFrom: "2027-01-11", startDay: 1 }];
    expect(planWorkweekChange(upcoming, "2027-01-06", 0, true)).toEqual({
      workweeks: SUNDAY_WEEKS,
      effectiveFrom: null,
      changed: true,
    });
  });

  test("a start day outside 0–6 is refused", () => {
    expectCode(() => planWorkweekChange(SUNDAY_WEEKS, "2027-01-06", 7, true), "VALIDATION");
  });
});

describe("defaultAnchor", () => {
  test("with approvals: the first workweek start day on or after the change", () => {
    expect(defaultAnchor(SEMI, SUNDAY_WEEKS, "2027-01-06", true)).toBe("2027-01-17");
  });

  test("without approvals: the start of the current workweek", () => {
    expect(defaultAnchor(SEMI, SUNDAY_WEEKS, "2027-01-06", false)).toBe("2027-01-03");
  });
});

describe("labels", () => {
  test("describePeriodRule", () => {
    expect(describePeriodRule({ kind: "semimonthly" })).toBe("Twice a month (1st–15th, 16th–end)");
    expect(describePeriodRule({ kind: "monthly" })).toBe("Monthly");
    expect(describePeriodRule({ kind: "weekly", anchorDate: "2027-01-17" })).toBe("Weekly (Sun–Sat)");
    expect(describePeriodRule({ kind: "biweekly", anchorDate: "2027-01-17" })).toBe(
      "Every 2 weeks, from Sun, Jan 17",
    );
  });

  test("formatPeriod", () => {
    expect(formatPeriod({ start: "2027-01-01", end: "2027-01-15" })).toBe("Jan 1 – 15, 2027");
    expect(formatPeriod({ start: "2027-01-17", end: "2027-01-30" })).toBe("Jan 17 – 30, 2027");
    expect(formatPeriod({ start: "2027-01-31", end: "2027-02-13" })).toBe("Jan 31 – Feb 13, 2027");
    expect(formatPeriod({ start: "2026-12-27", end: "2027-01-09" })).toBe("Dec 27, 2026 – Jan 9, 2027");
    expect(formatPeriod({ start: "2027-01-16", end: "2027-01-16" })).toBe("Jan 16, 2027");
  });
});

describe("resolveAnchor", () => {
  const sundays = [{ effectiveFrom: EPOCH_DATE, startDay: 0 }];
  test("weekly keeps the anchor of a weekly rule in force, so a re-save plans no change", () => {
    const weekly: PeriodRule[] = [{ effectiveFrom: EPOCH_DATE, kind: "weekly", anchorDate: "2026-11-01" }];
    const anchor = resolveAnchor(weekly, sundays, "2027-01-06", true, "weekly");
    expect(anchor).toBe("2026-11-01");
    expect(planPeriodChange(weekly, "2027-01-06", { kind: "weekly", anchorDate: anchor }, true).changed).toBe(false);
  });
  test("weekly from another rule: the default anchor", () => {
    const semi: PeriodRule[] = [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }];
    expect(resolveAnchor(semi, sundays, "2027-01-06", true, "weekly")).toBe("2027-01-17");
    expect(resolveAnchor(semi, sundays, "2027-01-06", false, "weekly")).toBe("2027-01-03");
  });
  test("every 2 weeks needs a date on the workweek start day; others take none", () => {
    const semi: PeriodRule[] = [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }];
    expect(resolveAnchor(semi, sundays, "2027-01-06", true, "biweekly", "2027-01-17")).toBe("2027-01-17");
    expect(() => resolveAnchor(semi, sundays, "2027-01-06", true, "biweekly")).toThrow(/first pay period/);
    expect(() => resolveAnchor(semi, sundays, "2027-01-06", true, "biweekly", "2027-01-18")).toThrow(
      "Pick a Sunday (your workweek starts on Sunday)",
    );
    expect(resolveAnchor(semi, sundays, "2027-01-06", true, "monthly", "2027-01-17")).toBeUndefined();
  });
});
