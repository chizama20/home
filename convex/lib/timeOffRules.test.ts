import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { zonedWallToUtc } from "./localTime";
import {
  formatTimeOff,
  resolveTimeOff,
  type TimeOffInput,
} from "./timeOffRules";

const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;

function fieldOf(input: TimeOffInput): string | undefined {
  try {
    resolveTimeOff(input, DET);
  } catch (e) {
    if (e instanceof ConvexError)
      return (e.data as { code: string; field?: string }).field;
    throw e;
  }
  return undefined;
}

describe("resolveTimeOff", () => {
  test("all-day spans whole local days, the end date inclusive", () => {
    const span = resolveTimeOff(
      { allDay: true, startDate: "2026-12-24", endDate: "2026-12-26" },
      DET,
    );
    expect(span).toEqual({
      startsAt: zonedWallToUtc("2026-12-24", "00:00", DET),
      endsAt: zonedWallToUtc("2026-12-27", "00:00", DET),
      startDate: "2026-12-24",
      endDate: "2026-12-26",
    });
  });

  test("an all-day spring-forward day is 23 hours", () => {
    const span = resolveTimeOff(
      { allDay: true, startDate: "2027-03-14", endDate: "2027-03-14" },
      DET,
    );
    expect(span.endsAt - span.startsAt).toBe(23 * HOUR);
  });

  test("all-day across DST: the fall-back day is 25 h, Mar 8–9 is 47 h", () => {
    const span = (startDate: string, endDate: string) =>
      resolveTimeOff({ allDay: true, startDate, endDate }, DET);
    const fallBack = span("2026-11-01", "2026-11-01");
    expect(fallBack.endsAt - fallBack.startsAt).toBe(25 * HOUR);
    const spring = span("2026-03-08", "2026-03-09");
    expect(spring.endsAt - spring.startsAt).toBe(47 * HOUR);
  });

  test("60 days counts local days across a DST change", () => {
    // Feb 1 .. Apr 1 2027 is 60 dates, with spring-forward (Mar 14) inside.
    expect(
      fieldOf({ allDay: true, startDate: "2027-02-01", endDate: "2027-04-01" }),
    ).toBe(undefined);
    expect(
      fieldOf({ allDay: true, startDate: "2027-02-01", endDate: "2027-04-02" }),
    ).toBe("endDate");
    const hours = (endTime: string): TimeOffInput => ({
      allDay: false,
      startDate: "2027-02-01",
      startTime: "08:00",
      endDate: "2027-04-02",
      endTime,
    });
    // 8:00 AM 60 local days later is 60 × 24 − 1 hours of real time.
    expect(fieldOf(hours("08:00"))).toBe(undefined);
    expect(fieldOf(hours("08:15"))).toBe("endDate");
  });

  test("an end in the repeated fall-back hour takes its first occurrence", () => {
    const span = resolveTimeOff(
      {
        allDay: false,
        startDate: "2027-11-06",
        startTime: "22:00",
        endDate: "2027-11-07",
        endTime: "01:30",
      },
      DET,
    );
    // 1:30 AM EDT (UTC−4), not the second 1:30 AM EST.
    expect(span.endsAt).toBe(Date.parse("2027-11-07T05:30:00Z"));
    expect(span.endsAt - span.startsAt).toBe(3.5 * HOUR);
  });

  test("specific hours, overnight", () => {
    const span = resolveTimeOff(
      {
        allDay: false,
        startDate: "2026-12-24",
        startTime: "18:00",
        endDate: "2026-12-25",
        endTime: "07:00",
      },
      DET,
    );
    expect(span.endsAt - span.startsAt).toBe(13 * HOUR);
  });

  test("60 days is the most, both ways", () => {
    expect(
      fieldOf({ allDay: true, startDate: "2027-01-01", endDate: "2027-03-01" }),
    ).toBe(undefined);
    expect(
      fieldOf({ allDay: true, startDate: "2027-01-01", endDate: "2027-03-02" }),
    ).toBe("endDate");
    const hours = (endDate: string, endTime: string): TimeOffInput => ({
      allDay: false,
      startDate: "2027-01-01",
      startTime: "08:00",
      endDate,
      endTime,
    });
    expect(fieldOf(hours("2027-03-02", "08:00"))).toBe(undefined);
    expect(fieldOf(hours("2027-03-02", "08:15"))).toBe("endDate");
  });

  test("bad input names its field", () => {
    expect(
      fieldOf({ allDay: true, startDate: "2026-13-01", endDate: "2026-12-01" }),
    ).toBe("startDate");
    expect(
      fieldOf({ allDay: true, startDate: "2026-12-02", endDate: "2026-12-01" }),
    ).toBe("endDate");
    expect(
      fieldOf({
        allDay: false,
        startDate: "2026-12-24",
        startTime: "9am",
        endDate: "2026-12-24",
        endTime: "10:00",
      }),
    ).toBe("startTime");
    expect(
      fieldOf({
        allDay: false,
        startDate: "2026-12-24",
        startTime: "10:00",
        endDate: "2026-12-24",
        endTime: "10:00",
      }),
    ).toBe("endTime");
    // 2:30 AM doesn't exist on the spring-forward night.
    expect(
      fieldOf({
        allDay: false,
        startDate: "2027-03-14",
        startTime: "02:30",
        endDate: "2027-03-14",
        endTime: "09:00",
      }),
    ).toBe("startTime");
  });
});

describe("formatTimeOff years", () => {
  const now = zonedWallToUtc("2026-12-14", "07:00", DET);
  const allDay = (startDate: string, endDate: string) =>
    formatTimeOff(
      {
        allDay: true,
        startDate,
        endDate,
        timezone: DET,
        startsAt: 0,
        endsAt: 0,
      },
      now,
    );
  test("only dates outside the current year carry it", () => {
    expect(allDay("2026-12-24", "2026-12-26")).toBe("Dec 24–26");
    expect(allDay("2027-01-04", "2027-01-04")).toBe("Mon, Jan 4, 2027");
    expect(allDay("2027-01-04", "2027-01-06")).toBe("Jan 4–6, 2027");
    expect(allDay("2027-03-30", "2027-04-02")).toBe("Mar 30 – Apr 2, 2027");
    expect(allDay("2026-12-30", "2027-01-02")).toBe("Dec 30 – Jan 2, 2027");
    expect(
      formatTimeOff(
        {
          allDay: true,
          startDate: "2026-12-30",
          endDate: "2027-01-02",
          timezone: DET,
          startsAt: 0,
          endsAt: 0,
        },
        Date.parse("2025-06-01T12:00:00Z"),
      ),
    ).toBe("Dec 30, 2026 – Jan 2, 2027");
    expect(
      formatTimeOff(
        {
          allDay: false,
          startDate: "2026-12-31",
          endDate: "2027-01-01",
          timezone: DET,
          startsAt: zonedWallToUtc("2026-12-31", "18:00", DET),
          endsAt: zonedWallToUtc("2027-01-01", "07:00", DET),
        },
        now,
      ),
    ).toBe("Thu, Dec 31, 6:00 PM – Fri, Jan 1, 2027, 7:00 AM");
  });
});

describe("formatTimeOff", () => {
  const allDay = (startDate: string, endDate: string) =>
    formatTimeOff({
      allDay: true,
      startDate,
      endDate,
      timezone: DET,
      startsAt: 0,
      endsAt: 0,
    });
  test("all-day", () => {
    expect(allDay("2026-12-24", "2026-12-24")).toBe("Thu, Dec 24");
    expect(allDay("2026-12-24", "2026-12-26")).toBe("Dec 24–26");
    expect(allDay("2026-12-30", "2027-01-02")).toBe("Dec 30 – Jan 2");
  });
  test("hours, same day and overnight, in the request's zone", () => {
    const span = (endDate: string, endTime: string) => ({
      allDay: false,
      startDate: "2026-12-24",
      endDate,
      timezone: DET,
      startsAt: zonedWallToUtc("2026-12-24", "18:00", DET),
      endsAt: zonedWallToUtc(endDate, endTime, DET),
    });
    expect(formatTimeOff(span("2026-12-24", "22:00"))).toBe(
      "Thu, Dec 24, 6:00 PM – 10:00 PM",
    );
    expect(formatTimeOff(span("2026-12-25", "07:00"))).toBe(
      "Thu, Dec 24, 6:00 PM – Fri, Dec 25, 7:00 AM",
    );
  });
});
