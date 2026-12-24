import { describe, expect, test } from "vitest";
import {
  formatClock,
  formatMonthDay,
  formatShiftRange,
  formatShiftWhen,
  formatShortDate,
  formatWallTime,
} from "./shiftFormat";

const DET = "America/Detroit";

describe("shiftFormat", () => {
  test("formatWallTime is a 12-hour clock", () => {
    expect(formatWallTime("07:00")).toBe("7:00 AM");
    expect(formatWallTime("00:30")).toBe("12:30 AM");
    expect(formatWallTime("12:00")).toBe("12:00 PM");
    expect(formatWallTime("23:05")).toBe("11:05 PM");
  });

  test("formatClock reads the instant in the given zone", () => {
    // 2026-03-16T11:00Z: 7:00 AM in Detroit (EDT), 4:00 AM in Los Angeles.
    const ms = Date.UTC(2026, 2, 16, 11, 0);
    expect(formatClock(ms, DET)).toBe("7:00 AM");
    expect(formatClock(ms, "America/Los_Angeles")).toBe("4:00 AM");
  });

  test("formatShortDate", () => {
    expect(formatShortDate("2027-03-14")).toBe("Sun, Mar 14");
    expect(formatShortDate("2026-12-01")).toBe("Tue, Dec 1");
    expect(formatMonthDay("2026-12-21")).toBe("Dec 21");
  });

  test("formatShiftWhen leads with the start date and names the end day only when it differs", () => {
    expect(formatShiftWhen(Date.UTC(2026, 2, 16, 11), Date.UTC(2026, 2, 16, 19), DET)).toBe(
      "Mon, Mar 16, 7:00 AM – 3:00 PM",
    );
    expect(formatShiftWhen(Date.UTC(2026, 2, 17, 3), Date.UTC(2026, 2, 17, 11), DET)).toBe(
      "Mon, Mar 16, 11:00 PM – Tue 7:00 AM",
    );
  });

  test("formatShiftRange names both days only when it ends on another local day", () => {
    // Mon 2026-03-16 07:00 -> 15:00 EDT.
    expect(formatShiftRange(Date.UTC(2026, 2, 16, 11), Date.UTC(2026, 2, 16, 19), DET)).toBe(
      "7:00 AM – 3:00 PM",
    );
    // Mon 23:00 -> Tue 07:00 EDT.
    expect(formatShiftRange(Date.UTC(2026, 2, 17, 3), Date.UTC(2026, 2, 17, 11), DET)).toBe(
      "Mon 11:00 PM – Tue 7:00 AM",
    );
    // The same instants read as one day in London.
    expect(
      formatShiftRange(Date.UTC(2026, 2, 17, 3), Date.UTC(2026, 2, 17, 11), "Europe/London"),
    ).toBe("3:00 AM – 11:00 AM");
  });
});
