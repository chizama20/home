import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { groupMyShifts, showHomeNames, zoneNote, type MyShift, type MyWeek } from "./my-shifts-layout";

const DAYS = [
  "2026-12-20",
  "2026-12-21",
  "2026-12-22",
  "2026-12-23",
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
];

const shift = (id: string, startsAt: number, homeId = "maple", timezone = "America/Detroit"): MyShift => ({
  _id: id as Id<"shifts">,
  homeId: homeId as Id<"homes">,
  homeName: homeId === "maple" ? "Maple House" : "Oak House",
  timezone,
  startsAt,
  endsAt: startsAt + 8 * 3_600_000,
  myRequestId: null,
});

const week = (overrides: Partial<MyWeek> = {}): MyWeek => ({
  weekStartDate: DAYS[0],
  days: DAYS,
  shifts: [],
  continuing: [],
  ...overrides,
});

describe("groupMyShifts", () => {
  it("returns nothing for an empty week", () => {
    expect(groupMyShifts(week())).toEqual([]);
  });

  it("groups by start day, earliest first, skipping empty days", () => {
    const days = groupMyShifts(
      week({
        shifts: [
          { ...shift("late", 300), dayIndex: 2 },
          { ...shift("early", 100), dayIndex: 2 },
          { ...shift("fri", 500), dayIndex: 5 },
        ],
      }),
    );
    expect(days.map((d) => d.date)).toEqual(["2026-12-22", "2026-12-25"]);
    expect(days[0].entries.map((e) => e.shift._id)).toEqual(["early", "late"]);
    expect(days[0].entries[0]).not.toHaveProperty("shift.dayIndex");
  });

  it("puts last week's shifts first on day one, marked", () => {
    const days = groupMyShifts(
      week({
        shifts: [{ ...shift("sun", 50), dayIndex: 0 }],
        continuing: [shift("overnight", 10)],
      }),
    );
    expect(days).toHaveLength(1);
    expect(days[0].date).toBe("2026-12-20");
    expect(days[0].entries.map((e) => [e.shift._id, e.fromLastWeek])).toEqual([
      ["overnight", true],
      ["sun", false],
    ]);
  });
});

describe("showHomeNames", () => {
  it("names homes when the org or the week has several", () => {
    const one = week({ shifts: [{ ...shift("a", 1), dayIndex: 0 }] });
    expect(showHomeNames(one, 1)).toBe(false);
    expect(showHomeNames(one, 2)).toBe(true);
    const two = week({
      shifts: [{ ...shift("a", 1), dayIndex: 0 }],
      continuing: [shift("b", 0, "oak")],
    });
    expect(showHomeNames(two, 1)).toBe(true);
  });
});

describe("zoneNote", () => {
  it("stays quiet when every shift is in the device's zone", () => {
    expect(zoneNote(week(), "America/Chicago")).toBeNull();
    const local = week({ shifts: [{ ...shift("a", 1), dayIndex: 0 }] });
    expect(zoneNote(local, "America/Detroit")).toBeNull();
  });

  it("names one other zone, or says each home's zone", () => {
    const one = week({ shifts: [{ ...shift("a", 1), dayIndex: 0 }] });
    expect(zoneNote(one, "America/Chicago")).toBe("Times are in Eastern (Detroit).");
    const two = week({
      shifts: [{ ...shift("a", 1), dayIndex: 0 }],
      continuing: [shift("b", 0, "oak", "America/Chicago")],
    });
    expect(zoneNote(two, "America/Chicago")).toBe("Times are in each home's time zone.");
  });
});
