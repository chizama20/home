import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { zonedWallToUtc } from "./localTime";
import { EPOCH_DATE, type WorkweekRule } from "./payPeriods";
import {
  checksum,
  computeHours,
  dayBoundaries,
  type DayBoundaries,
  formatHours,
  formatHundredths,
  type HourPunch,
  OVERTIME_AFTER_MS,
  roundedFigures,
  scheduledMs,
  splitIntoDays,
  toHundredths,
} from "./timesheetMath";

// America/Detroit. Oct 31, 2026 is a Saturday (fall back Nov 1); Mar 13,
// 2027 a Saturday (spring forward Mar 14); Jan 1, 2027 a Friday.
const DET = "America/Detroit";
const HOUR = 60 * 60 * 1000;
const SUNDAY_WEEKS: WorkweekRule[] = [{ effectiveFrom: EPOCH_DATE, startDay: 0 }];
const HOME_A = "homeA" as Id<"homes">;
const HOME_B = "homeB" as Id<"homes">;
const JAN_1_15 = { start: "2027-01-01", end: "2027-01-15" };
const JAN_16_31 = { start: "2027-01-16", end: "2027-01-31" };

let nextId = 0;
function punch(
  date: string,
  time: string,
  hours: number,
  extra: Partial<HourPunch> = {},
): HourPunch {
  const clockInAt = zonedWallToUtc(date, time, DET);
  return {
    _id: `p${nextId++}` as Id<"punches">,
    homeId: HOME_A,
    clockInAt,
    clockOutAt: clockInAt + hours * HOUR,
    status: "closed",
    editCount: 0,
    ...extra,
  };
}

// Five 8-hour days from `firstDate` (07:00–15:00).
function fiveDays(firstDate: string, extra: Partial<HourPunch> = {}): HourPunch[] {
  const [y, m, d] = firstDate.split("-").map(Number);
  return Array.from({ length: 5 }, (_, i) => {
    const date = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
    return punch(date, "07:00", 8, extra);
  });
}

function hours(punches: HourPunch[], period = JAN_1_15, weeks = SUNDAY_WEEKS) {
  return computeHours({ punches, period, weeks, timeZone: DET });
}

// The obvious per-day loop splitIntoDays must agree with.
function naiveSplit(punches: HourPunch[], days: DayBoundaries) {
  const out: { punchId: string; date: string; startAt: number; endAt: number }[] = [];
  for (const p of punches) {
    if (p.status !== "closed" || p.clockOutAt === null) continue;
    for (let i = 0; i < days.dates.length; i++) {
      const startAt = Math.max(p.clockInAt, days.starts[i]);
      const endAt = Math.min(p.clockOutAt, days.starts[i + 1]);
      if (startAt < endAt) out.push({ punchId: p._id, date: days.dates[i], startAt, endAt });
    }
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}

// Deterministic PRNG (mulberry32) for the sweep.
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("dayBoundaries", () => {
  test("local midnights, with the 25-hour fall-back day", () => {
    const days = dayBoundaries("2026-10-31", "2026-11-02", DET);
    expect(days.dates).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(days.starts[0]).toBe(Date.UTC(2026, 9, 31, 4));
    expect(days.starts.slice(1).map((s, i) => (s - days.starts[i]) / HOUR)).toEqual([24, 25, 24]);
  });

  test("an end before the start is refused", () => {
    expect(() => dayBoundaries("2027-01-02", "2027-01-01", DET)).toThrow(
      expect.objectContaining({ data: expect.objectContaining({ code: "VALIDATION" }) }),
    );
  });
});

describe("splitIntoDays", () => {
  test("binary-searched cuts equal a naive per-day loop over a random sweep", () => {
    const days = dayBoundaries("2026-10-25", "2026-11-20", DET);
    const rand = random(42);
    const from = days.starts[0] - 3 * 24 * HOUR;
    const span = days.starts[days.starts.length - 1] + 3 * 24 * HOUR - from;
    for (let round = 0; round < 50; round++) {
      const punches: HourPunch[] = Array.from({ length: 10 }, (_, i) => {
        const clockInAt = Math.floor(from + rand() * span);
        return {
          _id: `r${round}-${i}` as Id<"punches">,
          homeId: HOME_A,
          clockInAt,
          clockOutAt: clockInAt + Math.floor(rand() * 5 * 24 * HOUR),
          status: "closed",
          editCount: 0,
        };
      });
      const split = splitIntoDays(punches, days).map(({ punchId, date, startAt, endAt }) => ({
        punchId,
        date,
        startAt,
        endAt,
      }));
      expect(split).toEqual(naiveSplit(punches, days));
    }
  });

  test("Sat Oct 31 23:00 → Sun Nov 1 07:00, 2026 is 1 h + 8 h (fall back)", () => {
    const p = punch("2026-10-31", "23:00", 9);
    expect(p.clockOutAt).toBe(zonedWallToUtc("2026-11-01", "07:00", DET));
    const segments = splitIntoDays([p], dayBoundaries("2026-10-30", "2026-11-02", DET));
    expect(segments.map((s) => [s.date, (s.endAt - s.startAt) / HOUR])).toEqual([
      ["2026-10-31", 1],
      ["2026-11-01", 8],
    ]);
  });

  test("Sat Mar 13 23:00 → Sun Mar 14 07:00, 2027 is 1 h + 6 h (spring forward)", () => {
    const p = punch("2027-03-13", "23:00", 7);
    expect(p.clockOutAt).toBe(zonedWallToUtc("2027-03-14", "07:00", DET));
    const segments = splitIntoDays([p], dayBoundaries("2027-03-12", "2027-03-15", DET));
    expect(segments.map((s) => [s.date, (s.endAt - s.startAt) / HOUR])).toEqual([
      ["2027-03-13", 1],
      ["2027-03-14", 6],
    ]);
  });

  test("clips to the window, splits a 5-day stay, and skips open and voided punches", () => {
    const days = dayBoundaries("2027-01-03", "2027-01-06", DET);
    const stay = punch("2027-01-01", "12:00", 5 * 24);
    const open = { ...punch("2027-01-04", "07:00", 8), clockOutAt: null, status: "open" as const };
    const voided = punch("2027-01-05", "07:00", 8, { status: "voided" });
    const segments = splitIntoDays([stay, open, voided], days);
    expect(segments.map((s) => [s.date, (s.endAt - s.startAt) / HOUR])).toEqual([
      ["2027-01-03", 24],
      ["2027-01-04", 24],
      ["2027-01-05", 24],
      ["2027-01-06", 12],
    ]);
  });

  test("cuts at the payroll zone's midnight (Asia/Kolkata, UTC+5:30)", () => {
    const days = dayBoundaries("2027-01-04", "2027-01-05", "Asia/Kolkata");
    const clockInAt = Date.UTC(2027, 0, 4, 17, 30); // 23:00 IST
    const segments = splitIntoDays(
      [{ _id: "k" as Id<"punches">, homeId: HOME_A, clockInAt, clockOutAt: clockInAt + 2 * HOUR, status: "closed", editCount: 0 }],
      days,
    );
    expect(segments.map((s) => [s.date, s.startAt, s.endAt])).toEqual([
      ["2027-01-04", clockInAt, Date.UTC(2027, 0, 4, 18, 30)],
      ["2027-01-05", Date.UTC(2027, 0, 4, 18, 30), clockInAt + 2 * HOUR],
    ]);
  });
});

describe("computeHours", () => {
  test("under 40 hours is all regular", () => {
    const result = hours(fiveDays("2027-01-04").slice(0, 3));
    expect(result.totals).toEqual({ regularMs: 24 * HOUR, overtimeMs: 0, totalMs: 24 * HOUR });
  });

  test("exactly 40:00:00 is regular; one more second is overtime", () => {
    const week = fiveDays("2027-01-10");
    expect(hours(week).totals).toEqual({ regularMs: 40 * HOUR, overtimeMs: 0, totalMs: 40 * HOUR });
    const extra = punch("2027-01-15", "20:00", 0);
    extra.clockOutAt = extra.clockInAt + 1000;
    expect(hours([...week, extra]).totals).toEqual({
      regularMs: OVERTIME_AFTER_MS,
      overtimeMs: 1000,
      totalMs: OVERTIME_AFTER_MS + 1000,
    });
  });

  test("a segment is cut at the 40-hour instant", () => {
    const week = [...fiveDays("2027-01-10").slice(0, 4), punch("2027-01-14", "07:00", 12)];
    const result = hours(week);
    expect(result.totals).toEqual({ regularMs: 40 * HOUR, overtimeMs: 4 * HOUR, totalMs: 44 * HOUR });
    expect(result.days.find((d) => d.date === "2027-01-14")).toEqual({
      date: "2027-01-14",
      homeId: HOME_A,
      regularMs: 8 * HOUR,
      overtimeMs: 4 * HOUR,
    });
  });

  test("§2.3: 40 h Sun–Thu Jan 10–14 and 8 h Sat Jan 16 → 40 regular in Jan 1–15, 8 overtime in Jan 16–31", () => {
    const punches = [...fiveDays("2027-01-10"), punch("2027-01-16", "07:00", 8)];
    const first = hours(punches, JAN_1_15);
    expect(first.totals).toEqual({ regularMs: 40 * HOUR, overtimeMs: 0, totalMs: 40 * HOUR });
    const second = hours(punches, JAN_16_31);
    expect(second.totals).toEqual({ regularMs: 0, overtimeMs: 8 * HOUR, totalMs: 8 * HOUR });
    expect(second.weeks[0]).toEqual({
      start: "2027-01-10",
      endExclusive: "2027-01-17",
      short: false,
      carriedInMs: 40 * HOUR,
      regularMs: 0,
      overtimeMs: 8 * HOUR,
    });
    expect(second.weeks.map((w) => w.start)).toEqual(["2027-01-10", "2027-01-17", "2027-01-24", "2027-01-31"]);
  });

  test("two homes in one week combine; the home of the 41st hour carries the overtime", () => {
    const punches = [
      ...fiveDays("2027-01-10").slice(0, 4),
      punch("2027-01-14", "07:00", 12, { homeId: HOME_B }),
    ];
    expect(hours(punches).homes).toEqual([
      { homeId: HOME_A, regularMs: 32 * HOUR, overtimeMs: 0 },
      { homeId: HOME_B, regularMs: 8 * HOUR, overtimeMs: 4 * HOUR },
    ]);
  });

  test("an overnight punch across the week boundary: Saturday's hour is overtime, Sunday's regular", () => {
    const punches = [...fiveDays("2027-01-04"), punch("2027-01-09", "23:00", 8)];
    const result = hours(punches);
    expect(result.totals).toEqual({ regularMs: 47 * HOUR, overtimeMs: 1 * HOUR, totalMs: 48 * HOUR });
    expect(result.days.filter((d) => d.date >= "2027-01-09")).toEqual([
      { date: "2027-01-09", homeId: HOME_A, regularMs: 0, overtimeMs: 1 * HOUR },
      { date: "2027-01-10", homeId: HOME_A, regularMs: 7 * HOUR, overtimeMs: 0 },
    ]);
  });

  test("a punch across the period boundary counts its part in each period", () => {
    const p = punch("2027-01-15", "23:00", 8);
    const first = hours([p], JAN_1_15);
    expect(first.totals.totalMs).toBe(1 * HOUR);
    expect(first.punches).toEqual([
      {
        punchId: p._id,
        homeId: HOME_A,
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt,
        countedFrom: p.clockInAt,
        countedTo: zonedWallToUtc("2027-01-16", "00:00", DET),
        editCount: 0,
      },
    ]);
    expect(hours([p], JAN_16_31).totals.totalMs).toBe(7 * HOUR);
  });

  test("voided and open punches are left out", () => {
    const punches = [
      ...fiveDays("2027-01-10"),
      punch("2027-01-15", "07:00", 8, { status: "voided" }),
      { ...punch("2027-01-15", "16:00", 1), clockOutAt: null, status: "open" as const },
    ];
    const result = hours(punches);
    expect(result.totals).toEqual({ regularMs: 40 * HOUR, overtimeMs: 0, totalMs: 40 * HOUR });
    expect(result.punches).toHaveLength(5);
  });

  test("a short week after a workweek change counts on its own", () => {
    const weeks: WorkweekRule[] = [...SUNDAY_WEEKS, { effectiveFrom: "2027-01-11", startDay: 1 }];
    const punches = [punch("2027-01-10", "07:00", 12), ...fiveDays("2027-01-11")];
    const result = hours(punches, JAN_1_15, weeks);
    expect(result.totals).toEqual({ regularMs: 52 * HOUR, overtimeMs: 0, totalMs: 52 * HOUR });
    expect(result.weeks.filter((w) => w.short)).toEqual([
      { start: "2027-01-10", endExclusive: "2027-01-11", short: true, carriedInMs: 0, regularMs: 12 * HOUR, overtimeMs: 0 },
    ]);
    // The same hours in Sunday weeks: 12 h overtime.
    expect(hours(punches, JAN_1_15).totals.overtimeMs).toBe(12 * HOUR);
  });

  test("regular + overtime = total, in every week and overall", () => {
    const punches = [...fiveDays("2026-12-28"), ...fiveDays("2027-01-04"), punch("2027-01-09", "07:00", 14)];
    const result = hours(punches);
    expect(result.totals.regularMs + result.totals.overtimeMs).toBe(result.totals.totalMs);
    const days = result.days.reduce((sum, d) => sum + d.regularMs + d.overtimeMs, 0);
    expect(days).toBe(result.totals.totalMs);
    expect(result.weeks.find((w) => w.start === "2026-12-27")?.carriedInMs).toBe(32 * HOUR);
  });
});

describe("scheduledMs", () => {
  test("counts only the part of each shift inside the bounds", () => {
    const bounds = { startAt: 100, endAt: 200 };
    expect(scheduledMs([{ startsAt: 50, endsAt: 150 }, { startsAt: 150, endsAt: 160 }, { startsAt: 190, endsAt: 300 }, { startsAt: 300, endsAt: 400 }], bounds)).toBe(70);
  });
});

describe("rounding", () => {
  test("toHundredths is an integer, half-up", () => {
    expect(toHundredths(18_000)).toBe(1);
    expect(toHundredths(17_999)).toBe(0);
    expect(toHundredths(86.5 * HOUR)).toBe(8650);
    expect(() => toHundredths(-1)).toThrow();
  });

  test("roundedFigures: total is regular + overtime, never rounded on its own", () => {
    expect(roundedFigures(18_000, 18_000)).toEqual({ regular: 1, overtime: 1, total: 2 });
    expect(roundedFigures(39 * HOUR + 59 * 60_000 + 50_000, 0)).toEqual({ regular: 4000, overtime: 0, total: 4000 });
  });

  test("formatHundredths builds from the integer", () => {
    expect(formatHundredths(8650)).toBe("86.50");
    expect(formatHundredths(5)).toBe("0.05");
    expect(formatHundredths(0)).toBe("0.00");
    expect(formatHundredths(100)).toBe("1.00");
    expect(formatHundredths(1_234_567)).toBe("12345.67");
    expect(() => formatHundredths(1.5)).toThrow();
    expect(formatHours(86.5 * HOUR)).toBe("86.50 h");
  });
});

describe("checksum", () => {
  const base = [...fiveDays("2027-01-10").slice(0, 4), punch("2027-01-14", "07:00", 12)];
  const sum = (punches: HourPunch[], extra: Partial<Parameters<typeof checksum>[0]> = {}, weeks = SUNDAY_WEEKS) =>
    checksum({ hours: hours(punches, JAN_1_15, weeks), settledShiftIds: [], timeZone: DET, ...extra });

  test("is stable, 14 hex digits, and ignores the order of settled shifts", () => {
    expect(sum(base)).toMatch(/^[0-9a-f]{14}$/);
    expect(sum(base)).toBe(sum(base));
    const a = "s1" as Id<"shifts">;
    const b = "s2" as Id<"shifts">;
    expect(sum(base, { settledShiftIds: [a, b] })).toBe(sum(base, { settledShiftIds: [b, a] }));
    expect(sum(base, { settledShiftIds: [a] })).not.toBe(sum(base));
  });

  test("changes with the same total when a home, a day, an edit, the zone or the workweek changes", () => {
    const original = sum(base);
    const moved = base.map((p, i) => (i === 4 ? { ...p, homeId: HOME_B } : p));
    expect(hours(moved).totals).toEqual(hours(base).totals);
    expect(sum(moved)).not.toBe(original);

    const shifted = base.map((p, i) => (i === 1 ? { ...p, clockInAt: p.clockInAt + 96 * HOUR, clockOutAt: p.clockOutAt! + 96 * HOUR } : p));
    expect(hours(shifted).totals).toEqual(hours(base).totals);
    expect(sum(shifted)).not.toBe(original);

    expect(sum(base.map((p, i) => (i === 0 ? { ...p, editCount: 1 } : p)))).not.toBe(original);
    expect(sum(base, { timeZone: "America/Chicago" })).not.toBe(original);
    const mondays: WorkweekRule[] = [{ effectiveFrom: EPOCH_DATE, startDay: 1 }];
    expect(sum(base, {}, mondays)).not.toBe(original);
  });
});
