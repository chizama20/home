import { describe, expect, test } from "vitest";
import {
  addLocalDays,
  isLocalDate,
  isLocalTime,
  isWeekStartDay,
  localDateString,
  localTimeString,
  localWeekday,
  minutesToWallTime,
  resolveWallTime,
  startOfLocalDay,
  wallTimeOccurrences,
  weekBounds,
  weekStartDate,
  zonedWallToUtc,
} from "./localTime";

// Vectors from docs/step-6-phase0-research.md §1.5 (America/Detroit; Intl on
// Node and Bun cross-checked against native Temporal), plus other zones
// computed with Bun's native Temporal as an independent oracle.
const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;

function expectValidation(fn: () => unknown) {
  expect(fn).toThrow(
    expect.objectContaining({ data: expect.objectContaining({ code: "VALIDATION" }) }),
  );
}

describe("input checks", () => {
  test("isLocalDate accepts real dates only", () => {
    expect(isLocalDate("2026-03-08")).toBe(true);
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(isLocalDate("2026-02-29")).toBe(false);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("2026-13-01")).toBe(false);
    expect(isLocalDate("2026-3-8")).toBe(false);
    expect(isLocalDate("2026-03-08T00:00")).toBe(false);
    expect(isLocalDate("")).toBe(false);
  });

  test("isLocalTime accepts 00:00-23:59", () => {
    expect(isLocalTime("00:00")).toBe(true);
    expect(isLocalTime("23:59")).toBe(true);
    expect(isLocalTime("24:00")).toBe(false);
    expect(isLocalTime("7:00")).toBe(false);
    expect(isLocalTime("07:60")).toBe(false);
    expect(isLocalTime("07:00:00")).toBe(false);
  });

  test("isWeekStartDay accepts integers 0-6", () => {
    for (let d = 0; d <= 6; d++) expect(isWeekStartDay(d)).toBe(true);
    expect(isWeekStartDay(-1)).toBe(false);
    expect(isWeekStartDay(7)).toBe(false);
    expect(isWeekStartDay(1.5)).toBe(false);
    expect(isWeekStartDay(Number.NaN)).toBe(false);
  });

  test("malformed dates and times throw VALIDATION", () => {
    expectValidation(() => resolveWallTime("2026-02-30", "07:00", DET));
    expectValidation(() => resolveWallTime("2026-03-08", "25:00", DET));
    expectValidation(() => addLocalDays("nope", 1));
    expectValidation(() => weekStartDate("2026-03-08", 7));
  });
});

describe("startOfLocalDay and day lengths (America/Detroit)", () => {
  const midnights: [string, number, number][] = [
    ["2026-03-07", 1772859600000, 24],
    ["2026-03-08", 1772946000000, 23],
    ["2026-03-09", 1773028800000, 24],
    ["2026-10-31", 1793419200000, 24],
    ["2026-11-01", 1793505600000, 25],
    ["2026-11-02", 1793595600000, 24],
    ["2027-03-13", 1804914000000, 24],
    ["2027-03-14", 1805000400000, 23],
    ["2027-03-15", 1805083200000, 24],
    ["2027-11-06", 1825473600000, 24],
    ["2027-11-07", 1825560000000, 25],
    ["2027-11-08", 1825650000000, 24],
  ];
  test.each(midnights)("%s starts at %i and lasts %i h", (date, ms, hours) => {
    expect(startOfLocalDay(date, DET)).toBe(ms);
    expect(startOfLocalDay(addLocalDays(date, 1), DET) - ms).toBe(hours * HOUR);
  });
});

describe("resolveWallTime (America/Detroit)", () => {
  const overnight: [string, string, number, number, number][] = [
    ["2026-03-07", "2026-03-08", 1772942400000, 1772967600000, 7],
    ["2026-10-31", "2026-11-01", 1793502000000, 1793534400000, 9],
    ["2027-03-13", "2027-03-14", 1804996800000, 1805022000000, 7],
    ["2027-11-06", "2027-11-07", 1825556400000, 1825588800000, 9],
    ["2026-03-08", "2026-03-09", 1773025200000, 1773054000000, 8],
  ];
  test.each(overnight)(
    "23:00 %s -> 07:00 %s is %i..%i (%i h)",
    (startDate, endDate, startsAt, endsAt, hours) => {
      expect(resolveWallTime(startDate, "23:00", DET).ms).toBe(startsAt);
      expect(resolveWallTime(endDate, "07:00", DET).ms).toBe(endsAt);
      expect(endsAt - startsAt).toBe(hours * HOUR);
      // The shift belongs to the local day it starts on.
      expect(localDateString(startsAt, DET)).toBe(startDate);
    },
  );

  test("a spring-forward gap time reports the gap and the instant it ends", () => {
    // 2026-03-08 and 2027-03-14: 02:00-02:59 don't exist; clocks jump at 03:00.
    for (const time of ["02:00", "02:30", "02:59"]) {
      expect(resolveWallTime("2026-03-08", time, DET)).toMatchObject({
        inGap: true,
        gapEndsAt: 1772953200000,
      });
    }
    const gap2027 = resolveWallTime("2027-03-14", "02:59", DET);
    expect(gap2027.inGap && localTimeString(gap2027.gapEndsAt, DET)).toBe("03:00");
    // The edges of the gap exist.
    expect(resolveWallTime("2026-03-08", "01:59", DET)).toEqual({
      ms: 1772953140000,
      inGap: false,
    });
    expect(resolveWallTime("2026-03-08", "03:00", DET)).toEqual({
      ms: 1772953200000,
      inGap: false,
    });
  });

  test("zonedWallToUtc refuses a gap time with a friendly message on the field", () => {
    expect(() => zonedWallToUtc("2027-03-14", "02:30", DET, "startTime")).toThrow(
      expect.objectContaining({
        data: {
          code: "VALIDATION",
          field: "startTime",
          message:
            "2:30 AM doesn't exist on Sun, Mar 14 (clocks spring forward). Pick 3:00 AM or later.",
        },
      }),
    );
    expectValidation(() => zonedWallToUtc("2026-03-08", "02:00", DET));
    expect(zonedWallToUtc("2026-03-08", "03:00", DET)).toBe(1772953200000);
  });

  test("a gap that isn't a whole hour ends where the clocks jump", () => {
    // Lord Howe Island springs forward 30 min: 02:00 -> 02:30 on 2026-10-04.
    const lordHowe = resolveWallTime("2026-10-04", "02:15", "Australia/Lord_Howe");
    expect(lordHowe.inGap && localTimeString(lordHowe.gapEndsAt, "Australia/Lord_Howe")).toBe("02:30");
  });

  test("a fall-back repeated time is its first occurrence (EDT)", () => {
    expect(resolveWallTime("2026-11-01", "01:30", DET).ms).toBe(1793511000000);
    expect(localDateString(1793511000000, DET)).toBe("2026-11-01");
    // The second occurrence (EST) is an hour later and reads the same.
    expect(localTimeString(1793514600000, DET)).toBe("01:30");
  });
});

describe("resolveWallTime", () => {
  test("a gap time moves forward by the gap and reports it", () => {
    expect(resolveWallTime("2026-03-08", "02:30", DET)).toEqual({
      ms: 1772955000000,
      inGap: true,
      gapEndsAt: 1772953200000,
    });
    expect(localTimeString(1772955000000, DET)).toBe("03:30");
  });

  test("ordinary and fold times report no gap", () => {
    expect(resolveWallTime("2026-03-07", "23:00", DET)).toEqual({
      ms: 1772942400000,
      inGap: false,
    });
    expect(resolveWallTime("2026-11-01", "01:30", DET)).toEqual({
      ms: 1793511000000,
      inGap: false,
    });
  });
});

describe("localDateString and localTimeString", () => {
  test("day ownership is half-open at local midnight", () => {
    expect(localDateString(1793505599999, DET)).toBe("2026-10-31");
    expect(localDateString(1793505600000, DET)).toBe("2026-11-01");
  });

  test("the same instant is a different day in another zone", () => {
    // 2026-03-08T04:30Z: 23:30 Mar 7 in Detroit, 04:30 Mar 8 in London.
    const ms = Date.UTC(2026, 2, 8, 4, 30);
    expect(localDateString(ms, DET)).toBe("2026-03-07");
    expect(localTimeString(ms, DET)).toBe("23:30");
    expect(localDateString(ms, "Europe/London")).toBe("2026-03-08");
    expect(localTimeString(ms, "Europe/London")).toBe("04:30");
  });

  test("midnight reads 00:00, not 24:00", () => {
    expect(localTimeString(1793505600000, DET)).toBe("00:00");
  });
});

describe("addLocalDays", () => {
  test("is calendar arithmetic across months, years and leap days", () => {
    expect(addLocalDays("2026-03-01", 7)).toBe("2026-03-08");
    expect(addLocalDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addLocalDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addLocalDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addLocalDays("2026-03-08", -7)).toBe("2026-03-01");
    expect(addLocalDays("2026-03-08", 0)).toBe("2026-03-08");
  });

  test("+7 local days keeps the wall time across DST (never 7 x 24 h)", () => {
    const vectors: [string, string, number, number, number][] = [
      ["2026-03-01", "23:00", 1772424000000, 1773025200000, 167],
      ["2026-10-25", "09:00", 1792933200000, 1793541600000, 169],
      ["2027-03-07", "07:00", 1804420800000, 1805022000000, 167],
      ["2027-10-31", "15:00", 1825009200000, 1825617600000, 169],
    ];
    for (const [date, time, source, copied, hours] of vectors) {
      expect(zonedWallToUtc(date, time, DET)).toBe(source);
      expect(zonedWallToUtc(addLocalDays(date, 7), time, DET)).toBe(copied);
      expect(copied - source).toBe(hours * HOUR);
    }
  });
});

describe("weekStartDate", () => {
  test("Sunday- and Monday-start weeks (research §1.5)", () => {
    const vectors: [string, string, string][] = [
      ["2026-03-08", "2026-03-08", "2026-03-02"],
      ["2026-11-01", "2026-11-01", "2026-10-26"],
      ["2027-03-14", "2027-03-14", "2027-03-08"],
      ["2027-11-07", "2027-11-07", "2027-11-01"],
    ];
    for (const [date, sunday, monday] of vectors) {
      expect(weekStartDate(date, 0)).toBe(sunday);
      expect(weekStartDate(date, 1)).toBe(monday);
    }
  });

  // 2026-03-08 is a Sunday. For each week start day, every day of the
  // surrounding fortnight maps to the start on or before it, at most 6 days
  // back, and never crosses into the next week.
  test.each([0, 1, 2, 3, 4, 5, 6])("weekStartDay %i", (weekStartDay) => {
    // The first date on or after 2026-03-08 that is weekStartDay.
    const start = addLocalDays("2026-03-08", weekStartDay);
    expect(weekStartDate(start, weekStartDay)).toBe(start);
    for (let i = 0; i < 7; i++) {
      expect(weekStartDate(addLocalDays(start, i), weekStartDay)).toBe(start);
    }
    expect(weekStartDate(addLocalDays(start, 7), weekStartDay)).toBe(
      addLocalDays(start, 7),
    );
    expect(weekStartDate(addLocalDays(start, -1), weekStartDay)).toBe(
      addLocalDays(start, -7),
    );
  });

  test("crosses year boundaries", () => {
    // 2027-01-01 is a Friday.
    expect(weekStartDate("2027-01-01", 0)).toBe("2026-12-27");
    expect(weekStartDate("2027-01-01", 6)).toBe("2026-12-26");
    expect(weekStartDate("2027-01-01", 5)).toBe("2027-01-01");
  });
});

describe("weekBounds", () => {
  test("spring-forward week is 167 h, day 0 is 23 h", () => {
    const bounds = weekBounds("2026-03-08", DET);
    expect(bounds).toEqual([
      1772946000000, 1773028800000, 1773115200000, 1773201600000, 1773288000000,
      1773374400000, 1773460800000, 1773547200000,
    ]);
    expect(bounds[1] - bounds[0]).toBe(23 * HOUR);
    expect(bounds[7] - bounds[0]).toBe(167 * HOUR);
  });

  test("fall-back week is 169 h, day 0 is 25 h", () => {
    const bounds = weekBounds("2026-11-01", DET);
    expect(bounds).toEqual([
      1793505600000, 1793595600000, 1793682000000, 1793768400000, 1793854800000,
      1793941200000, 1794027600000, 1794114000000,
    ]);
    expect(bounds[1] - bounds[0]).toBe(25 * HOUR);
    expect(bounds[7] - bounds[0]).toBe(169 * HOUR);
  });

  test("a Monday-start week containing spring-forward has the 23 h day at index 6", () => {
    const bounds = weekBounds(weekStartDate("2026-03-08", 1), DET);
    expect(bounds[0]).toBe(startOfLocalDay("2026-03-02", DET));
    expect(bounds[7] - bounds[6]).toBe(23 * HOUR);
    expect(bounds[7] - bounds[0]).toBe(167 * HOUR);
  });
});

describe("other zones", () => {
  test("Europe/London: gap at 01:00, fold at 01:00, day lengths", () => {
    const LON = "Europe/London";
    expect(startOfLocalDay("2026-03-29", LON)).toBe(1774742400000);
    expectValidation(() => zonedWallToUtc("2026-03-29", "01:30", LON));
    expect(resolveWallTime("2026-03-29", "01:30", LON)).toEqual({
      ms: 1774747800000,
      inGap: true,
      // 01:00Z: the clocks jump to 02:00 BST.
      gapEndsAt: 1774746000000,
    });
    expect(startOfLocalDay("2026-10-25", LON)).toBe(1792882800000);
    expect(zonedWallToUtc("2026-10-25", "01:30", LON)).toBe(1792888200000);
    expect(startOfLocalDay("2026-10-26", LON) - startOfLocalDay("2026-10-25", LON)).toBe(
      25 * HOUR,
    );
  });

  test("America/Santiago: clocks skip midnight, so the day starts at 01:00", () => {
    const SCL = "America/Santiago";
    expect(startOfLocalDay("2026-09-05", SCL)).toBe(1788580800000);
    expect(startOfLocalDay("2026-09-06", SCL)).toBe(1788667200000);
    expect(localTimeString(1788667200000, SCL)).toBe("01:00");
    expect(startOfLocalDay("2026-09-07", SCL) - startOfLocalDay("2026-09-06", SCL)).toBe(
      23 * HOUR,
    );
    expectValidation(() => zonedWallToUtc("2026-09-06", "00:30", SCL));
    // Fall back at midnight: 23:30 on Apr 4 happens twice; first occurrence.
    expect(zonedWallToUtc("2026-04-04", "23:30", SCL)).toBe(1775356200000);
    expect(startOfLocalDay("2026-04-05", SCL) - startOfLocalDay("2026-04-04", SCL)).toBe(
      25 * HOUR,
    );
  });

  test("Pacific/Auckland (southern hemisphere, UTC+12/13)", () => {
    const AKL = "Pacific/Auckland";
    expect(startOfLocalDay("2026-09-27", AKL)).toBe(1790424000000);
    expect(startOfLocalDay("2026-09-28", AKL) - startOfLocalDay("2026-09-27", AKL)).toBe(
      23 * HOUR,
    );
    expect(startOfLocalDay("2026-04-05", AKL)).toBe(1775300400000);
    expect(startOfLocalDay("2026-04-06", AKL) - startOfLocalDay("2026-04-05", AKL)).toBe(
      25 * HOUR,
    );
  });

  test("America/Phoenix has no DST: 02:30 on Detroit's gap night exists", () => {
    expect(startOfLocalDay("2026-03-08", "America/Phoenix")).toBe(1772953200000);
    expect(resolveWallTime("2026-03-08", "02:30", "America/Phoenix").inGap).toBe(false);
  });
});

describe("Step 7 additions", () => {
  test("localWeekday is 0 (Sunday) to 6 (Saturday)", () => {
    expect(localWeekday("2026-03-08")).toBe(0);
    expect(localWeekday("2026-03-14")).toBe(6);
    expect(localWeekday("2028-02-29")).toBe(2);
    expectValidation(() => localWeekday("2026-02-30"));
  });

  test("minutesToWallTime covers 0 to 1439 only", () => {
    expect(minutesToWallTime(0)).toBe("00:00");
    expect(minutesToWallTime(435)).toBe("07:15");
    expect(minutesToWallTime(1439)).toBe("23:59");
    expectValidation(() => minutesToWallTime(1440));
    expectValidation(() => minutesToWallTime(-15));
    expectValidation(() => minutesToWallTime(7.5));
  });
});

describe("wallTimeOccurrences", () => {
  test("one, fold, gap, and another zone", () => {
    expect(wallTimeOccurrences("2026-12-15", "06:58", DET)).toEqual({
      kind: "one",
      ms: zonedWallToUtc("2026-12-15", "06:58", DET),
    });
    expect(wallTimeOccurrences("2026-11-01", "01:30", DET)).toEqual({
      kind: "fold",
      first: 1793511000000,
      second: 1793514600000,
    });
    const gap = wallTimeOccurrences("2026-03-08", "02:30", DET);
    expect(gap).toEqual({ kind: "gap", gapEndsAt: Date.parse("2026-03-08T07:00:00Z") });
    // London falls back at 2:00 BST on Oct 25, 2026: 1:30 happens twice.
    expect(wallTimeOccurrences("2026-10-25", "01:30", "Europe/London")).toEqual({
      kind: "fold",
      first: Date.parse("2026-10-25T00:30:00Z"),
      second: Date.parse("2026-10-25T01:30:00Z"),
    });
  });
});
