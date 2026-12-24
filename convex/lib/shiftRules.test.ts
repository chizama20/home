import { describe, expect, test } from "vitest";
import {
  SHIFT_LOOKBACK_MS,
  SHIFT_NOTE_MAX,
  latestShiftEnd,
  resolveShiftTimes,
  shiftToForm,
  validateShiftNote,
} from "./shiftRules";

const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;

function expectFieldError(fn: () => unknown, field: string) {
  expect(fn).toThrow(
    expect.objectContaining({ data: expect.objectContaining({ code: "VALIDATION", field }) }),
  );
}

describe("resolveShiftTimes", () => {
  test("a same-day shift", () => {
    const { startsAt, endsAt } = resolveShiftTimes(
      { date: "2026-03-09", startTime: "07:00", endTime: "15:00" },
      DET,
    );
    expect(endsAt - startsAt).toBe(8 * HOUR);
  });

  test("end at or before start ends the next morning; DST nights are 7 h and 9 h", () => {
    const march = resolveShiftTimes({ date: "2026-03-07", startTime: "23:00", endTime: "07:00" }, DET);
    expect(march).toEqual({ startsAt: 1772942400000, endsAt: 1772967600000 });
    const november = resolveShiftTimes(
      { date: "2026-10-31", startTime: "23:00", endTime: "07:00" },
      DET,
    );
    expect(november).toEqual({ startsAt: 1793502000000, endsAt: 1793534400000 });
    expect(november.endsAt - november.startsAt).toBe(9 * HOUR);
  });

  test("start == end is a full day (25 h across fall-back)", () => {
    const { startsAt, endsAt } = resolveShiftTimes(
      { date: "2026-10-31", startTime: "07:00", endTime: "07:00" },
      DET,
    );
    expect(endsAt - startsAt).toBe(25 * HOUR);
  });

  test("endDate makes a multi-day shift, up to the same wall time 4 local days later", () => {
    const plain = resolveShiftTimes(
      { date: "2026-03-09", startTime: "09:00", endTime: "09:00", endDate: "2026-03-13" },
      DET,
    );
    expect(plain.endsAt - plain.startsAt).toBe(96 * HOUR);
    // Across fall-back 4 local days are 97 h, across spring-forward 95 h.
    const fallBack = resolveShiftTimes(
      { date: "2026-10-30", startTime: "09:00", endTime: "09:00", endDate: "2026-11-03" },
      DET,
    );
    expect(fallBack.endsAt - fallBack.startsAt).toBe(97 * HOUR);
    const springForward = resolveShiftTimes(
      { date: "2026-03-06", startTime: "09:00", endTime: "09:00", endDate: "2026-03-10" },
      DET,
    );
    expect(springForward.endsAt - springForward.startsAt).toBe(95 * HOUR);
    // The look-back covers the longest real span.
    expect(SHIFT_LOOKBACK_MS).toBeGreaterThan(97 * HOUR);
  });

  test("past 4 local days is VALIDATION on endDate", () => {
    for (const input of [
      { date: "2026-03-09", startTime: "09:00", endTime: "09:01", endDate: "2026-03-13" },
      { date: "2026-03-06", startTime: "09:00", endTime: "09:01", endDate: "2026-03-10" },
      { date: "2026-10-30", startTime: "09:00", endTime: "09:01", endDate: "2026-11-03" },
      { date: "2026-03-09", startTime: "09:00", endTime: "08:00", endDate: "2026-03-14" },
    ]) {
      expectFieldError(() => resolveShiftTimes(input, DET), "endDate");
    }
    expect(() =>
      resolveShiftTimes(
        { date: "2026-03-09", startTime: "09:00", endTime: "09:00", endDate: "2026-03-14" },
        DET,
      ),
    ).toThrow(
      expect.objectContaining({
        data: expect.objectContaining({ message: "A shift can be at most 4 days long" }),
      }),
    );
  });

  test("latestShiftEnd moves a gap wall time forward instead of failing", () => {
    // 4 days after Wed 03-04 02:30 is 03-08 02:30, which doesn't exist.
    expect(latestShiftEnd("2026-03-04", "02:30", DET)).toBe(
      resolveShiftTimes({ date: "2026-03-08", startTime: "03:30", endTime: "04:00" }, DET).startsAt,
    );
  });

  test("endDate before date, or an end not after the start, is VALIDATION on endDate", () => {
    expectFieldError(
      () =>
        resolveShiftTimes(
          { date: "2026-03-09", startTime: "09:00", endTime: "17:00", endDate: "2026-03-08" },
          DET,
        ),
      "endDate",
    );
    expectFieldError(
      () =>
        resolveShiftTimes(
          { date: "2026-03-09", startTime: "09:00", endTime: "08:00", endDate: "2026-03-09" },
          DET,
        ),
      "endDate",
    );
  });

  test("a gap time names the time, the day and the first time that exists", () => {
    expect(() =>
      resolveShiftTimes({ date: "2027-03-14", startTime: "02:30", endTime: "10:00" }, DET),
    ).toThrow(
      expect.objectContaining({
        data: {
          code: "VALIDATION",
          field: "startTime",
          message:
            "2:30 AM doesn't exist on Sun, Mar 14 (clocks spring forward). Pick 3:00 AM or later.",
        },
      }),
    );
  });

  test("a gap start or end is VALIDATION on that field", () => {
    expectFieldError(
      () => resolveShiftTimes({ date: "2026-03-08", startTime: "02:30", endTime: "10:00" }, DET),
      "startTime",
    );
    expectFieldError(
      () => resolveShiftTimes({ date: "2026-03-07", startTime: "18:00", endTime: "02:15" }, DET),
      "endTime",
    );
  });

  test("a fold start resolves to the first occurrence", () => {
    const { startsAt, endsAt } = resolveShiftTimes(
      { date: "2026-11-01", startTime: "01:30", endTime: "09:30" },
      DET,
    );
    expect(startsAt).toBe(1793511000000);
    // 01:30 EDT -> 09:30 EST is 9 h of real time.
    expect(endsAt - startsAt).toBe(9 * HOUR);
  });

  test("malformed values point at their field", () => {
    const ok = { date: "2026-03-09", startTime: "07:00", endTime: "15:00" };
    expectFieldError(() => resolveShiftTimes({ ...ok, date: "2026-02-30" }, DET), "date");
    expectFieldError(() => resolveShiftTimes({ ...ok, startTime: "7am" }, DET), "startTime");
    expectFieldError(() => resolveShiftTimes({ ...ok, endTime: "24:00" }, DET), "endTime");
    expectFieldError(() => resolveShiftTimes({ ...ok, endDate: "tomorrow" }, DET), "endDate");
  });
});

describe("shiftToForm", () => {
  const cases: Array<[string, { date: string; startTime: string; endTime: string; endDate?: string }]> = [
    ["same day", { date: "2026-03-09", startTime: "07:00", endTime: "15:00" }],
    ["overnight", { date: "2026-03-09", startTime: "23:00", endTime: "07:00" }],
    ["a full day, start == end", { date: "2026-03-09", startTime: "07:00", endTime: "07:00" }],
    ["overnight into spring-forward (7 h)", { date: "2026-03-07", startTime: "23:00", endTime: "07:00" }],
    ["overnight into fall-back (9 h)", { date: "2026-10-31", startTime: "23:00", endTime: "07:00" }],
    ["fold start, first occurrence", { date: "2026-11-01", startTime: "01:30", endTime: "09:30" }],
    ["two nights", { date: "2026-03-09", startTime: "20:00", endTime: "08:00", endDate: "2026-03-11" }],
    ["multi-day, end time after start time", { date: "2026-03-09", startTime: "08:00", endTime: "20:00", endDate: "2026-03-11" }],
    ["4 days across fall-back", { date: "2026-10-30", startTime: "09:00", endTime: "09:00", endDate: "2026-11-03" }],
    ["4 days across spring-forward", { date: "2026-03-06", startTime: "09:00", endTime: "09:00", endDate: "2026-03-10" }],
  ];

  test.each(cases)("round-trips: %s", (_, form) => {
    for (const tz of [DET, "Europe/London"]) {
      const { startsAt, endsAt } = resolveShiftTimes(form, tz);
      const back = shiftToForm(startsAt, endsAt, tz);
      expect(back).toEqual(form);
      expect(resolveShiftTimes(back, tz)).toEqual({ startsAt, endsAt });
    }
  });

  test("omits endDate exactly when the default inference finds the end day", () => {
    const overnight = resolveShiftTimes({ date: "2026-03-09", startTime: "23:00", endTime: "07:00" }, DET);
    expect(shiftToForm(overnight.startsAt, overnight.endsAt, DET)).not.toHaveProperty("endDate");
    const long = resolveShiftTimes(
      { date: "2026-03-09", startTime: "08:00", endTime: "20:00", endDate: "2026-03-10" },
      DET,
    );
    expect(shiftToForm(long.startsAt, long.endsAt, DET)).toEqual({
      date: "2026-03-09",
      startTime: "08:00",
      endTime: "20:00",
      endDate: "2026-03-10",
    });
  });
});

describe("validateShiftNote", () => {
  test("allows up to 500 characters", () => {
    expect(validateShiftNote("x".repeat(SHIFT_NOTE_MAX))).toBeNull();
    expect(validateShiftNote("x".repeat(SHIFT_NOTE_MAX + 1))).not.toBeNull();
  });
});
