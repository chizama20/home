import { describe, expect, it } from "vitest";

import { EPOCH_DATE } from "../../../../convex/lib/payPeriods";
import type { PayrollSettings } from "../types";
import {
  anchorProblem,
  goLiveTip,
  payPeriodArgs,
  payPeriodFormOf,
  payPeriodPreview,
  savedText,
  upcomingChangeText,
  workweekChangeText,
} from "./pay-period-form";

// Twice a month, Sunday workweeks, today Wed, Jan 6, 2027.
const settings = (over: Partial<PayrollSettings> = {}): PayrollSettings => ({
  timezone: "America/Detroit",
  today: "2027-01-06",
  periods: [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }],
  workweeks: [{ effectiveFrom: EPOCH_DATE, startDay: 0 }],
  current: { period: { effectiveFrom: EPOCH_DATE, kind: "semimonthly" }, weekStartDay: 0 },
  upcoming: {},
  hasApprovals: true,
  ...over,
});

describe("pay period form", () => {
  it("starts on the pattern in force, with a suggested start date", () => {
    expect(payPeriodFormOf(settings())).toEqual({ kind: "semimonthly", anchorDate: "2027-01-17" });
  });

  it("starts on an upcoming change when one is waiting", () => {
    const upcoming = { effectiveFrom: "2027-01-16", kind: "biweekly" as const, anchorDate: "2027-01-17" };
    expect(payPeriodFormOf(settings({ upcoming: { period: upcoming } }))).toEqual({
      kind: "biweekly",
      anchorDate: "2027-01-17",
    });
  });

  it("needs every-2-weeks to start on the workweek's first day", () => {
    expect(anchorProblem({ kind: "biweekly", anchorDate: "2027-01-18" }, settings())).toBe(
      "Pick a Sunday (your workweek starts on Sunday)",
    );
    expect(anchorProblem({ kind: "biweekly", anchorDate: "" }, settings())).toBe("Pick a Sunday");
    expect(anchorProblem({ kind: "biweekly", anchorDate: "2027-01-17" }, settings())).toBeNull();
    expect(anchorProblem({ kind: "monthly", anchorDate: "" }, settings())).toBeNull();
  });

  it("sends an anchor only where the rule needs one", () => {
    expect(payPeriodArgs({ kind: "monthly", anchorDate: "2027-01-17" }, settings())).toEqual({ kind: "monthly" });
    expect(payPeriodArgs({ kind: "weekly", anchorDate: "" }, settings())).toEqual({
      kind: "weekly",
      anchorDate: "2027-01-17",
    });
  });
});

describe("pay period preview", () => {
  it("shows the transition period (spec §2.1.1 example)", () => {
    expect(payPeriodPreview({ kind: "biweekly", anchorDate: "2027-01-17" }, settings())).toEqual({
      changed: true,
      text: "Takes effect from Sat, Jan 16, after the current period. Jan 16, 2027 will be a 1-day transition period, then every 2 weeks, from Sun, Jan 17.",
      transition: { start: "2027-01-16", end: "2027-01-16" },
    });
  });

  it("has no transition when the new pattern starts right then", () => {
    const monthly = { effectiveFrom: EPOCH_DATE, kind: "monthly" as const };
    expect(
      payPeriodPreview(
        { kind: "semimonthly", anchorDate: "" },
        settings({ periods: [monthly], current: { period: monthly, weekStartDay: 0 } }),
      ),
    ).toEqual({ changed: true, text: "Takes effect from Mon, Feb 1, after the current period.", transition: null });
  });

  it("names a longer transition", () => {
    expect(payPeriodPreview({ kind: "monthly", anchorDate: "" }, settings())?.text).toBe(
      "Takes effect from Sat, Jan 16, after the current period. Jan 16 – 31, 2027 will be a 16-day transition period, then monthly.",
    );
  });

  it("refuses to plan a start date off the workweek", () => {
    expect(payPeriodPreview({ kind: "biweekly", anchorDate: "2027-01-16" }, settings())).toBeNull();
  });

  it("applies at once before the first approval", () => {
    expect(payPeriodPreview({ kind: "monthly", anchorDate: "" }, settings({ hasApprovals: false }))).toEqual({
      changed: true,
      text: "Takes effect now, for every pay period including this one.",
      transition: null,
    });
  });

  it("says when nothing changes", () => {
    expect(payPeriodPreview({ kind: "semimonthly", anchorDate: "" }, settings())?.changed).toBe(false);
  });

  it("cancels a waiting change when the current pattern is picked again", () => {
    const upcoming = { effectiveFrom: "2027-01-16", kind: "monthly" as const };
    expect(
      payPeriodPreview({ kind: "semimonthly", anchorDate: "" }, settings({
        periods: [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }, upcoming],
        upcoming: { period: upcoming },
      }))?.text,
    ).toBe("Cancels the change planned for Sat, Jan 16. Pay periods stay twice a month (1st–15th, 16th–end).");
  });

  it("names a change waiting to take effect", () => {
    expect(upcomingChangeText({ effectiveFrom: "2027-01-16", kind: "biweekly", anchorDate: "2027-01-17" })).toBe(
      "From Sat, Jan 16: every 2 weeks, from Sun, Jan 17",
    );
  });

  it("gives the go-live tip and the saved line", () => {
    expect(goLiveTip(settings())).toBe(
      "Start using the time clock on the first day of a workweek (Sunday) so overtime for the first week is complete.",
    );
    expect(savedText({ effectiveFrom: "2027-01-16" }, true)).toBe("Saved. It takes effect from Sat, Jan 16.");
    expect(savedText({ effectiveFrom: EPOCH_DATE }, false)).toBe("Saved. Every pay period now follows it.");
  });
});

describe("weekly, with the server's anchor rule (review M2)", () => {
  const weekly = { effectiveFrom: EPOCH_DATE, kind: "weekly" as const, anchorDate: "2026-12-27" };

  it("changes nothing when a weekly org opens the form", () => {
    const s = settings({ periods: [weekly], current: { period: weekly, weekStartDay: 0 } });
    const form = payPeriodFormOf(s);
    expect(form.kind).toBe("weekly");
    expect(payPeriodPreview(form, s)).toMatchObject({ changed: false });
  });

  it("choosing Weekly again cancels a planned change", () => {
    const planned = { effectiveFrom: "2027-01-09", kind: "monthly" as const };
    const s = settings({
      periods: [weekly, planned],
      current: { period: weekly, weekStartDay: 0 },
      upcoming: { period: planned },
    });
    expect(payPeriodPreview({ kind: "weekly", anchorDate: "" }, s)?.text).toMatch(/^Cancels the change planned for Sat, Jan 9\./);
  });
});

describe("a change already planned (review S6)", () => {
  it("says so instead of offering to save it again", () => {
    const planned = { effectiveFrom: "2027-01-16", kind: "monthly" as const };
    const s = settings({ periods: [...settings().periods, planned], upcoming: { period: planned } });
    expect(payPeriodPreview({ kind: "monthly", anchorDate: "" }, s)).toEqual({
      changed: false,
      text: "Already planned from Sat, Jan 16.",
      transition: null,
    });
  });
});

describe("workweekChangeText (review S7)", () => {
  it("names both workweeks while a change waits", () => {
    const next = { effectiveFrom: "2027-01-17", startDay: 1 };
    expect(workweekChangeText(settings({ upcoming: { workweek: next }, workweeks: [...settings().workweeks, next] }))).toBe(
      "Overtime weeks start on Sunday through Sat, Jan 16, then on Monday.",
    );
  });

  it("says nothing with no change waiting", () => {
    expect(workweekChangeText(settings())).toBeNull();
  });
});
