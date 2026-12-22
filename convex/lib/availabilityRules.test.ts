import { describe, expect, test } from "vitest";
import {
  ALL_DAY,
  MAX_RANGES_PER_DAY,
  describeDay,
  freeIntervals,
  nextVersions,
  normalizeRanges,
  normalizeVersions,
  outsideHours,
  outsideHoursText,
  versionFor,
  type AvailabilityPattern,
  type AvailabilityRange,
  type AvailabilityVersion,
} from "./availabilityRules";
import { zonedWallToUtc } from "./localTime";

const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;

// A plain week (no DST): Sunday 2026-03-15 .. Saturday 2026-03-21.
const SUN = 0;
const MON = 1;
const TUE = 2;
const WED = 3;
const SAT = 6;

function r(weekday: number, startMin: number, endMin: number): AvailabilityRange {
  return { weekday, startMin, endMin, kind: "free" };
}

function h(hours: number): number {
  return hours * 60;
}

function at(date: string, time: string, tz = DET): number {
  return zonedWallToUtc(date, time, tz);
}

function pattern(ranges: AvailabilityRange[], effectiveFrom = "2026-01-01", tz = DET): AvailabilityPattern {
  return { timezone: tz, versions: [{ effectiveFrom, ranges }] };
}

function allWeek(): AvailabilityRange[] {
  return [0, 1, 2, 3, 4, 5, 6].map((d) => r(d, ALL_DAY.startMin, ALL_DAY.endMin));
}

function expectRanges(result: ReturnType<typeof normalizeRanges>): AvailabilityRange[] {
  if ("error" in result) throw new Error(`unexpected error: ${result.error}`);
  return result.ranges;
}

function expectError(result: ReturnType<typeof normalizeRanges>, text: RegExp) {
  expect("error" in result && result.error).toMatch(text);
}

describe("normalizeRanges", () => {
  test("sorts by weekday then start, and keeps only the range fields", () => {
    const input = [r(TUE, h(15), h(21)), r(MON, h(7), h(15)), { ...r(TUE, h(7), h(11)), extra: 1 }];
    expect(expectRanges(normalizeRanges(input))).toEqual([
      r(MON, h(7), h(15)),
      r(TUE, h(7), h(11)),
      r(TUE, h(15), h(21)),
    ]);
  });

  test("refuses overlap within a weekday; touching is fine", () => {
    expectError(normalizeRanges([r(MON, h(7), h(12)), r(MON, h(11), h(15))]), /Monday: free hours can't overlap/);
    expectRanges(normalizeRanges([r(MON, h(7), h(12)), r(MON, h(12), h(15))]));
  });

  test("allows ranges on different weekdays to overlap", () => {
    // Sat 11 PM – Sun 7 AM and Sun 6 AM – 2 PM.
    expectRanges(normalizeRanges([r(SAT, h(23), h(24 + 7)), r(SUN, h(6), h(14))]));
  });

  test(`caps ranges at ${MAX_RANGES_PER_DAY} a weekday`, () => {
    const three = [r(MON, h(1), h(2)), r(MON, h(3), h(4)), r(MON, h(5), h(6))];
    expectRanges(normalizeRanges(three));
    expectError(normalizeRanges([...three, r(MON, h(7), h(8))]), /up to 3 sets of hours a day/);
    expectError(normalizeRanges(Array.from({ length: 22 }, () => r(MON, 0, 15))), /Up to 3/);
  });

  test("a range is at most 24 hours and may end the next day (up to 2880)", () => {
    expectRanges(normalizeRanges([r(MON, 0, 1440)]));
    expectRanges(normalizeRanges([r(MON, 1425, 2865)]));
    expectError(normalizeRanges([r(MON, 1425, 2880)]), /at most 24 hours/);
    expectError(normalizeRanges([r(MON, 0, 1455)]), /at most 24 hours/);
  });

  test("end after start, start within the day, weekday 0–6", () => {
    expectError(normalizeRanges([r(MON, h(9), h(9))]), /end after they start/);
    expectError(normalizeRanges([r(MON, h(9), h(8))]), /end after they start/);
    expectError(normalizeRanges([r(MON, 1440, 1500)]), /valid start time/);
    expectError(normalizeRanges([r(MON, -15, 60)]), /valid start time/);
    expectError(normalizeRanges([r(7, 0, 60)]), /day of the week/);
    expectError(normalizeRanges([r(1.5, 0, 60)]), /day of the week/);
  });

  test("15-minute steps are accepted; anything finer is refused", () => {
    expectRanges(normalizeRanges([r(MON, 435, 915)]));
    expectError(normalizeRanges([r(MON, 430, 900)]), /quarter or half hour/);
    expectError(normalizeRanges([r(MON, 420, 900.5)]), /quarter or half hour/);
  });
});

describe("versions", () => {
  const a: AvailabilityVersion = { effectiveFrom: "2026-01-05", ranges: [] };
  const b: AvailabilityVersion = { effectiveFrom: "2026-02-02", ranges: allWeek() };

  test("versionFor picks the latest effectiveFrom on or before the date", () => {
    expect(versionFor([a, b], "2026-01-04")).toBeNull();
    expect(versionFor([a, b], "2026-01-05")).toBe(a);
    expect(versionFor([a, b], "2026-02-01")).toBe(a);
    expect(versionFor([a, b], "2026-02-02")).toBe(b);
    expect(versionFor([], "2026-02-02")).toBeNull();
  });

  test("normalizeVersions keeps the current one and at most one later one", () => {
    expect(normalizeVersions([a, b], "2026-01-10")).toEqual([a, b]);
    // The upcoming date has arrived: the old current is dropped.
    expect(normalizeVersions([a, b], "2026-02-02")).toEqual([b]);
    expect(normalizeVersions([b], "2026-01-10")).toEqual([b]);
  });

  test("nextVersions: now replaces the current from today and keeps the upcoming", () => {
    const ranges = [r(MON, 0, 60)];
    expect(nextVersions([a, b], ranges, "2026-01-10", "2026-01-10")).toEqual([
      { effectiveFrom: "2026-01-10", ranges },
      b,
    ]);
    expect(nextVersions([], ranges, "2026-01-10", "2026-01-10")).toEqual([
      { effectiveFrom: "2026-01-10", ranges },
    ]);
  });

  test("nextVersions: the same ranges as the current keep it unchanged (no move to today)", () => {
    expect(nextVersions([b], allWeek(), "2026-03-01", "2026-03-01")).toEqual([b]);
    expect(nextVersions([a, b], [], "2026-01-10", "2026-01-10")).toEqual([a, b]);
  });

  test("nextVersions: a later date sets or replaces the upcoming and keeps the current", () => {
    const ranges = [r(MON, 0, 60)];
    expect(nextVersions([a, b], ranges, "2026-03-02", "2026-01-10")).toEqual([
      a,
      { effectiveFrom: "2026-03-02", ranges },
    ]);
    expect(nextVersions([a], ranges, "2026-03-02", "2026-01-10")).toEqual([
      a,
      { effectiveFrom: "2026-03-02", ranges },
    ]);
    // No current yet: days before the upcoming date stay free.
    expect(nextVersions([], ranges, "2026-03-02", "2026-01-10")).toEqual([
      { effectiveFrom: "2026-03-02", ranges },
    ]);
  });
});

describe("outsideHours and freeIntervals", () => {
  const weekday = pattern([r(MON, h(7), h(15))]);

  test("inside the free hours: nothing outside", () => {
    expect(outsideHours(weekday, at("2026-03-16", "08:00"), at("2026-03-16", "15:00"))).toEqual([]);
  });

  test("partly outside: the parts outside are returned", () => {
    expect(outsideHours(weekday, at("2026-03-16", "06:00"), at("2026-03-16", "16:00"))).toEqual([
      { startsAt: at("2026-03-16", "06:00"), endsAt: at("2026-03-16", "07:00") },
      { startsAt: at("2026-03-16", "15:00"), endsAt: at("2026-03-16", "16:00") },
    ]);
  });

  test("a weekday with no ranges is not free", () => {
    const tue = [at("2026-03-17", "08:00"), at("2026-03-17", "12:00")] as const;
    expect(outsideHours(weekday, ...tue)).toEqual([{ startsAt: tue[0], endsAt: tue[1] }]);
  });

  test("an overnight range from the day before reaches into the window", () => {
    const p = pattern([r(MON, h(22), h(24 + 6))]);
    expect(outsideHours(p, at("2026-03-17", "00:00"), at("2026-03-17", "06:00"))).toEqual([]);
    expect(outsideHours(p, at("2026-03-17", "05:00"), at("2026-03-17", "07:00"))).toEqual([
      { startsAt: at("2026-03-17", "06:00"), endsAt: at("2026-03-17", "07:00") },
    ]);
  });

  test("adjacent ranges across midnight merge", () => {
    const p = pattern([r(MON, h(16), h(24)), r(TUE, 0, h(8))]);
    expect(outsideHours(p, at("2026-03-16", "22:00"), at("2026-03-17", "06:00"))).toEqual([]);
    expect(freeIntervals(p, at("2026-03-16", "00:00"), at("2026-03-18", "00:00"))).toEqual([
      { startsAt: at("2026-03-16", "16:00"), endsAt: at("2026-03-17", "08:00") },
    ]);
  });

  test("ranges overlapping across weekdays are merged", () => {
    const p = pattern([r(SAT, h(23), h(24 + 7)), r(SUN, h(6), h(14))]);
    // Sat 2026-03-21 23:00 → Sun 2026-03-22 14:00 as one free stretch.
    expect(freeIntervals(p, at("2026-03-21", "12:00"), at("2026-03-22", "20:00"))).toEqual([
      { startsAt: at("2026-03-21", "23:00"), endsAt: at("2026-03-22", "14:00") },
    ]);
    expect(outsideHours(p, at("2026-03-22", "00:00"), at("2026-03-22", "13:00"))).toEqual([]);
  });

  test("multiple ranges in one day", () => {
    const p = pattern([r(MON, h(7), h(11)), r(MON, h(15), h(21))]);
    expect(outsideHours(p, at("2026-03-16", "10:00"), at("2026-03-16", "16:00"))).toEqual([
      { startsAt: at("2026-03-16", "11:00"), endsAt: at("2026-03-16", "15:00") },
    ]);
  });

  test("dates before the first version are free", () => {
    const p = pattern([], "2026-03-17");
    // Monday is before the pattern exists; Tuesday has no ranges.
    expect(outsideHours(p, at("2026-03-16", "20:00"), at("2026-03-17", "04:00"))).toEqual([
      { startsAt: at("2026-03-17", "00:00"), endsAt: at("2026-03-17", "04:00") },
    ]);
  });

  test("a 4-day shift across a version switch: each range uses its start date's version", () => {
    // v1: all day every day, except Tuesday's range runs 0:00 → Wed 12:00.
    // v2 from Wednesday: not free at all.
    const v1 = [...allWeek().filter((x) => x.weekday !== TUE), r(TUE, 0, h(36))].sort(
      (x, y) => x.weekday - y.weekday,
    );
    const p: AvailabilityPattern = {
      timezone: DET,
      versions: [
        { effectiveFrom: "2026-01-01", ranges: v1 },
        { effectiveFrom: "2026-03-18", ranges: [] },
      ],
    };
    expect(outsideHours(p, at("2026-03-16", "08:00"), at("2026-03-20", "08:00"))).toEqual([
      { startsAt: at("2026-03-18", "12:00"), endsAt: at("2026-03-20", "08:00") },
    ]);
  });

  test("the pattern's own zone decides, not the home's", () => {
    // 7 AM – 3 PM Chicago is 8 AM – 4 PM Detroit.
    const p = pattern([r(MON, h(7), h(15))], "2026-01-01", "America/Chicago");
    expect(outsideHours(p, at("2026-03-16", "08:00"), at("2026-03-16", "16:00"))).toEqual([]);
    expect(outsideHours(p, at("2026-03-16", "07:00"), at("2026-03-16", "15:00"))).toEqual([
      { startsAt: at("2026-03-16", "07:00"), endsAt: at("2026-03-16", "08:00") },
    ]);
  });

  test("an empty window has nothing free and nothing outside", () => {
    expect(freeIntervals(weekday, 10, 10)).toEqual([]);
    expect(outsideHours(weekday, 10, 10)).toEqual([]);
  });
});

describe("DST (research §3.6 vectors, America/Detroit)", () => {
  test("Sat 10 PM – Sun 6 AM is 7 h on the spring-forward night", () => {
    const p = pattern([r(SAT, h(22), h(24 + 6))]);
    expect(freeIntervals(p, at("2026-03-07", "12:00"), at("2026-03-08", "12:00"))).toEqual([
      { startsAt: 1772938800000, endsAt: 1772964000000 },
    ]);
    expect(1772964000000 - 1772938800000).toBe(7 * HOUR);
  });

  test("Sat 10 PM – Sun 6 AM is 9 h on the fall-back night", () => {
    const p = pattern([r(SAT, h(22), h(24 + 6))]);
    expect(freeIntervals(p, at("2026-10-31", "12:00"), at("2026-11-01", "12:00"))).toEqual([
      { startsAt: 1793498400000, endsAt: 1793530800000 },
    ]);
    expect(1793530800000 - 1793498400000).toBe(9 * HOUR);
  });

  test("Sun 2:30–3:15 AM on 2026-03-08 lies in the gap: dropped, not refused", () => {
    const ranges = expectRanges(normalizeRanges([r(SUN, 150, 195)]));
    const p = pattern(ranges);
    // Resolved: start 3:30 AM EDT (1772955000000), end 3:15 AM EDT
    // (1772954100000): end ≤ start, so no free time that night.
    const night = [at("2026-03-08", "00:00"), at("2026-03-08", "06:00")] as const;
    expect(freeIntervals(p, ...night)).toEqual([]);
    expect(outsideHours(p, ...night)).toEqual([{ startsAt: night[0], endsAt: night[1] }]);
    // The next Sunday it exists again: 45 minutes.
    expect(freeIntervals(p, at("2026-03-15", "00:00"), at("2026-03-15", "06:00"))).toEqual([
      { startsAt: at("2026-03-15", "02:30"), endsAt: at("2026-03-15", "03:15") },
    ]);
  });

  test("a start inside the gap moves forward; an edge in the fold takes the first 1 AM", () => {
    const gap = pattern([r(SUN, 150, h(5))]);
    expect(freeIntervals(gap, at("2026-03-08", "00:00"), at("2026-03-08", "06:00"))).toEqual([
      { startsAt: 1772955000000, endsAt: at("2026-03-08", "05:00") },
    ]);
    const fold = pattern([r(SUN, 0, h(1) + 30)]);
    // 1:30 AM first occurrence (EDT) on 2026-11-01.
    expect(freeIntervals(fold, at("2026-11-01", "00:00"), at("2026-11-01", "06:00"))).toEqual([
      { startsAt: at("2026-11-01", "00:00"), endsAt: at("2026-11-01", "01:30") },
    ]);
  });
});

describe("describeDay", () => {
  test("reads like the form", () => {
    const v: AvailabilityVersion = {
      effectiveFrom: "2026-01-01",
      ranges: [r(SUN, 0, 1440), r(MON, h(7), h(11)), r(MON, h(15), h(21)), r(SAT, h(23), h(24 + 7))],
    };
    expect(describeDay(v, SUN)).toBe("All day");
    expect(describeDay(v, MON)).toBe("7:00 AM – 11:00 AM, 3:00 PM – 9:00 PM");
    expect(describeDay(v, WED)).toBe("Not free");
    expect(describeDay(v, SAT)).toBe("11:00 PM – Sun 7:00 AM");
    expect(describeDay(null, WED)).toBe("All day");
  });
});

describe("outsideHoursText", () => {
  // Thursday all day, Friday 9–5, nothing else.
  const p = pattern([r(4, 0, 1440), r(5, h(9), h(17))]);

  test("names only the weekday the outside hours fall on (overnight Thu → Fri)", () => {
    const outside = outsideHours(p, at("2026-03-19", "23:00"), at("2026-03-20", "07:00"));
    expect(outsideHoursText(p, outside, "Jane")).toEqual([
      "Outside Jane's free hours. Fridays: 9:00 AM – 5:00 PM",
    ]);
  });

  test("a day with no free hours reads \"isn't free\"; one sentence per weekday, in order", () => {
    const outside = outsideHours(p, at("2026-03-20", "16:00"), at("2026-03-21", "02:00"));
    expect(outsideHoursText(p, outside, "Jane")).toEqual([
      "Outside Jane's free hours. Fridays: 9:00 AM – 5:00 PM",
      "Jane isn't free on Saturdays",
    ]);
    expect(outsideHoursText(p, outside, null)).toEqual([
      "Outside this person's free hours. Fridays: 9:00 AM – 5:00 PM",
      "This person isn't free on Saturdays",
    ]);
  });

  test("nothing outside: no sentences", () => {
    expect(outsideHoursText(p, [], "Jane")).toEqual([]);
  });
});
