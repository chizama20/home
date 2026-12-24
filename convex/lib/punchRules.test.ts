import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { zonedWallToUtc } from "./localTime";
import {
  EARLY_WINDOW_MS,
  MAX_PUNCH_MS,
  cleanPunchNote,
  formatPunchClock,
  isPastDue,
  lateClockIn,
  missedClockOutDue,
  pickClockInShift,
  punchSnapshot,
  validatePunchTimes,
} from "./punchRules";

const DET = "America/Detroit";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const at = (date: string, time: string) => zonedWallToUtc(date, time, DET);

describe("pickClockInShift", () => {
  const day = (start: string, end: string, endDate = "2026-12-15") => ({
    id: start,
    startsAt: at("2026-12-15", start),
    endsAt: at(endDate, end),
  });
  const first = day("07:00", "15:00");
  const second = day("15:00", "23:00");

  test("none, one, and back-to-back picks the nearest start", () => {
    expect(pickClockInShift([], at("2026-12-15", "10:00"))).toBeNull();
    expect(pickClockInShift([first], at("2026-12-15", "10:00"))).toBe(first);
    expect(pickClockInShift([first, second], at("2026-12-15", "14:50"))).toBe(second);
    expect(pickClockInShift([first, second], at("2026-12-15", "10:00"))).toBe(first);
  });

  test("the window opens exactly 15 minutes early and closes at the end", () => {
    expect(pickClockInShift([first], first.startsAt - EARLY_WINDOW_MS)).toBe(first);
    expect(pickClockInShift([first], first.startsAt - EARLY_WINDOW_MS - 1)).toBeNull();
    expect(pickClockInShift([first], first.endsAt)).toBeNull();
  });

  test("ties go to the earlier start", () => {
    const a = { startsAt: 0, endsAt: 100 * MIN };
    const b = { startsAt: 20 * MIN, endsAt: 200 * MIN };
    expect(pickClockInShift([b, a], 10 * MIN)).toBe(a);
  });

  test("overnight and DST nights work on instants", () => {
    const fallBack = { startsAt: at("2026-10-31", "23:00"), endsAt: at("2026-11-01", "07:00") };
    expect(fallBack.endsAt - fallBack.startsAt).toBe(9 * HOUR);
    expect(pickClockInShift([fallBack], at("2026-11-01", "06:30"))).toBe(fallBack);
    const spring = { startsAt: at("2026-03-07", "23:00"), endsAt: at("2026-03-08", "07:00") };
    expect(spring.endsAt - spring.startsAt).toBe(7 * HOUR);
    expect(pickClockInShift([spring], at("2026-03-07", "22:50"))).toBe(spring);
  });
});

describe("missedClockOutDue / isPastDue", () => {
  const shift = { startsAt: 0, endsAt: 8 * HOUR };
  test("scheduled: the current end + 30 min; unscheduled: + 12 h; closed never", () => {
    expect(missedClockOutDue({ clockInAt: 0 }, shift)).toBe(8 * HOUR + 30 * MIN);
    expect(missedClockOutDue({ clockInAt: 5 }, null)).toBe(5 + 12 * HOUR);
    const open = { status: "open" as const, clockInAt: 0 };
    expect(isPastDue(open, shift, 8 * HOUR + 30 * MIN - 1)).toBe(false);
    expect(isPastDue(open, shift, 8 * HOUR + 30 * MIN)).toBe(true);
    expect(isPastDue({ status: "closed", clockInAt: 0, clockOutAt: 1 }, shift, 99 * HOUR)).toBe(false);
  });
});

describe("lateClockIn", () => {
  const shift = { startsAt: 0, endsAt: 8 * HOUR };
  const p = (clockInAt: number, status: "open" | "closed" | "voided" = "closed") => ({ status, clockInAt });
  test("the 5-minute grace", () => {
    expect(lateClockIn(shift, [p(5 * MIN - 1000)])).toBe(false);
    expect(lateClockIn(shift, [p(5 * MIN)])).toBe(true);
    expect(lateClockIn(shift, [])).toBe(false);
  });
  test("only the earliest non-voided punch counts", () => {
    expect(lateClockIn(shift, [p(2 * HOUR), p(0)])).toBe(false);
    expect(lateClockIn(shift, [p(0, "voided"), p(10 * MIN)])).toBe(true);
  });
});

describe("validatePunchTimes", () => {
  const now = 100 * HOUR;
  test("each problem names its field", () => {
    expect(validatePunchTimes({ clockInAt: now + 1 }, now)?.field).toBe("clockInAt");
    expect(validatePunchTimes({ clockInAt: 0 }, now)).toBeNull();
    expect(validatePunchTimes({ clockInAt: 0, clockOutAt: now + 1 }, now)?.field).toBe("clockOutAt");
    expect(validatePunchTimes({ clockInAt: 10, clockOutAt: 5 }, now, "leftAt")?.field).toBe("leftAt");
    expect(validatePunchTimes({ clockInAt: 10, clockOutAt: 10 }, now)?.field).toBe("clockOutAt");
    expect(validatePunchTimes({ clockInAt: 0, clockOutAt: MAX_PUNCH_MS + 1 }, 200 * HOUR)?.field).toBe(
      "clockOutAt",
    );
    expect(validatePunchTimes({ clockInAt: 0, clockOutAt: MAX_PUNCH_MS }, 200 * HOUR)).toBeNull();
  });
});

describe("cleanPunchNote and punchSnapshot", () => {
  test("a note is required and bounded", () => {
    expect(cleanPunchNote("  Forgot to clock out ")).toBe("Forgot to clock out");
    for (const bad of ["   ", "x".repeat(201)]) {
      expect(() => cleanPunchNote(bad)).toThrow(ConvexError);
    }
  });
  test("the snapshot never holds a note", () => {
    const snap = punchSnapshot({
      memberId: "m",
      homeId: "h",
      status: "closed",
      clockInAt: 1,
      clockOutAt: 2,
      edits: [{ note: "Resident Jane Doe" }],
    });
    expect(JSON.stringify(snap)).not.toContain("Jane");
    expect(snap).toMatchObject({ editCount: 1, reviewNeeded: false });
  });
});

describe("formatPunchClock", () => {
  test("the zone abbreviation shows only inside the repeated hour", () => {
    expect(formatPunchClock(1793511000000, DET)).toBe("1:30 AM EDT");
    expect(formatPunchClock(1793514600000, DET)).toBe("1:30 AM EST");
    expect(formatPunchClock(at("2026-12-15", "06:58"), DET)).toBe("6:58 AM");
  });
});
