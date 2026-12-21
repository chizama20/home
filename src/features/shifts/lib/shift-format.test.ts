import { describe, expect, it } from "vitest";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import {
  clock,
  compactClock,
  formatDuration,
  isMultiDay,
  longDate,
  shiftChipLabel,
  shiftRangeLabel,
  shiftSpokenRange,
  shortDate,
  weekRangeLabel,
} from "./shift-format";

const TZ = "America/Detroit";
const at = (date: string, time: string, tz = TZ) => zonedWallToUtc(date, time, tz);

describe("clocks", () => {
  it("compacts to the hour and keeps minutes when set", () => {
    expect(compactClock("07:00")).toBe("7a");
    expect(compactClock("07:30")).toBe("7:30a");
    expect(compactClock("12:00")).toBe("12p");
    expect(compactClock("00:00")).toBe("12a");
    expect(compactClock("23:05")).toBe("11:05p");
  });

  it("writes the full clock", () => {
    expect(clock("07:00")).toBe("7:00 AM");
    expect(clock("15:30")).toBe("3:30 PM");
    expect(clock("00:15")).toBe("12:15 AM");
  });
});

describe("dates", () => {
  it("names days", () => {
    expect(shortDate("2026-12-22")).toBe("Tue, Dec 22");
    expect(longDate("2026-12-21")).toBe("Monday, Dec 21");
  });

  it("labels a week within a month, across months and across years", () => {
    expect(weekRangeLabel("2026-12-20")).toBe("Dec 20 – 26, 2026");
    expect(weekRangeLabel("2026-11-29")).toBe("Nov 29 – Dec 5, 2026");
    expect(weekRangeLabel("2026-12-27")).toBe("Dec 27, 2026 – Jan 2, 2027");
  });
});

describe("shift labels", () => {
  it("shows a day shift compactly", () => {
    expect(shiftChipLabel(at("2026-12-21", "07:00"), at("2026-12-21", "15:00"), TZ)).toBe("7a–3p");
  });

  it("reads an overnight as plain times, with the end day in full forms", () => {
    const start = at("2026-12-21", "23:00");
    const end = at("2026-12-22", "07:00");
    expect(shiftChipLabel(start, end, TZ)).toBe("11p–7a");
    expect(shiftRangeLabel(start, end, TZ)).toBe("Mon 11:00 PM – Tue 7:00 AM");
    expect(shiftSpokenRange(start, end, TZ)).toBe("11:00 PM to 7:00 AM Tuesday, Dec 22");
  });

  it("names the end day of a multi-day shift", () => {
    expect(shiftChipLabel(at("2026-12-21", "07:00"), at("2026-12-24", "07:00"), TZ)).toBe(
      "7a–Thu 7a",
    );
  });

  it("decides multi-day by the calendar on a spring-forward night", () => {
    // Clocks spring forward on Sun, Mar 14, 2027: 7a–7a is only 23 hours.
    const start = at("2027-03-13", "07:00");
    expect(at("2027-03-14", "07:00") - start).toBe(23 * 3_600_000);
    expect(isMultiDay(start, at("2027-03-14", "07:00"), TZ)).toBe(true);
    expect(shiftChipLabel(start, at("2027-03-14", "07:00"), TZ)).toBe("7a–Sun 7a");
    expect(shiftChipLabel(at("2027-03-13", "09:00"), at("2027-03-14", "09:30"), TZ)).toBe(
      "9a–Sun 9:30a",
    );
  });

  it("keeps a next-morning end before the start time as an overnight", () => {
    expect(isMultiDay(at("2027-03-13", "23:00"), at("2027-03-14", "07:00"), TZ)).toBe(false);
    expect(isMultiDay(at("2026-12-21", "07:00"), at("2026-12-23", "06:00"), TZ)).toBe(true);
    expect(isMultiDay(at("2026-12-21", "07:00"), at("2026-12-21", "15:00"), TZ)).toBe(false);
  });

  it("uses the home's zone, not the device's", () => {
    const start = at("2026-12-21", "07:00", "America/Los_Angeles");
    const end = at("2026-12-21", "15:00", "America/Los_Angeles");
    expect(shiftChipLabel(start, end, "America/Los_Angeles")).toBe("7a–3p");
    expect(shiftChipLabel(start, end, TZ)).toBe("10a–6p");
  });
});

describe("formatDuration", () => {
  it("rounds to minutes", () => {
    expect(formatDuration(8 * 3_600_000)).toBe("8h");
    expect(formatDuration(7.5 * 3_600_000)).toBe("7h 30m");
    expect(formatDuration(45 * 60_000)).toBe("45m");
  });

  it("measures a DST night from instants", () => {
    // Clocks fall back on Nov 1, 2026: 11p–7a is 9 hours.
    expect(formatDuration(at("2026-11-01", "07:00") - at("2026-10-31", "23:00"))).toBe("9h");
  });
});
