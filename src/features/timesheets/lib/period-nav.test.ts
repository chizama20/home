import { describe, expect, it } from "vitest";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import type { PeriodRule } from "../../../../convex/lib/payPeriods";
import { neighbourStarts, placeFromParams, placeHref, toQuarter, weekOfShift } from "./period-nav";

const params = (query: string) => new URLSearchParams(query);

describe("toQuarter", () => {
  it("rounds down to 15 minutes", () => {
    const base = Date.UTC(2027, 0, 5, 14, 0);
    expect(toQuarter(base)).toBe(base);
    expect(toQuarter(base + 14 * 60_000 + 59_999)).toBe(base);
    expect(toQuarter(base + 15 * 60_000)).toBe(base + 15 * 60_000);
  });
});

describe("placeFromParams", () => {
  it("reads the period and the person", () => {
    expect(placeFromParams(params("period=2027-01-01&person=m1"))).toEqual({ period: "2027-01-01", person: "m1" });
  });

  it("drops a period that isn't a date and an empty person", () => {
    expect(placeFromParams(params("period=soon&person="))).toEqual({ period: null, person: null });
  });

  it("opens the latest ended period with no params", () => {
    expect(placeFromParams(params(""))).toEqual({ period: null, person: null });
  });
});

describe("placeHref", () => {
  const path = "/acme/time/timesheets";

  it("writes the period, then the person", () => {
    expect(placeHref(path, { period: "2027-01-01", person: "m1" })).toBe(`${path}?period=2027-01-01&person=m1`);
    expect(placeHref(path, { period: "2027-01-01", person: null })).toBe(`${path}?period=2027-01-01`);
  });

  it("writes no person without a period", () => {
    expect(placeHref(path, { period: null, person: "m1" })).toBe(path);
  });
});

describe("neighbourStarts", () => {
  const semimonthly: PeriodRule[] = [{ effectiveFrom: "2000-01-01", kind: "semimonthly" }];

  it("steps a twice-a-month period both ways", () => {
    const period = { start: "2027-01-16", end: "2027-01-31", kind: "semimonthly" as const, transition: false };
    expect(neighbourStarts(semimonthly, period)).toEqual({ previous: "2027-01-01", next: "2027-02-01" });
  });

  it("crosses into a new pattern on its transition period", () => {
    const rules: PeriodRule[] = [
      ...semimonthly,
      { effectiveFrom: "2027-02-01", kind: "biweekly", anchorDate: "2027-02-07" },
    ];
    const period = { start: "2027-01-16", end: "2027-01-31", kind: "semimonthly" as const, transition: false };
    expect(neighbourStarts(rules, period).next).toBe("2027-02-01");
  });
});

describe("weekOfShift", () => {
  it("uses the shift's own day in its home's zone", () => {
    // 11:30 PM Saturday in Detroit is already Sunday in UTC.
    const shift = { startsAt: zonedWallToUtc("2027-01-09", "23:30", "America/Detroit"), timezone: "America/Detroit" };
    expect(weekOfShift(shift, 0)).toBe("2027-01-03");
    expect(weekOfShift(shift, 1)).toBe("2027-01-04");
  });
});
