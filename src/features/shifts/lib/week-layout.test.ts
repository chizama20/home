import { describe, expect, it } from "vitest";

import { addLocalDays, zonedWallToUtc } from "../../../../convex/lib/localTime";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  buildWeekRows,
  isEmptyWeek,
  OPEN_ROW_KEY,
  selfFirst,
  type WeekInput,
  type WeekShift,
} from "./week-layout";

const TZ = "America/Detroit";
const START = "2026-12-20"; // a Sunday
const days = Array.from({ length: 7 }, (_, i) => addLocalDays(START, i));
const at = (date: string, time: string) => zonedWallToUtc(date, time, TZ);

const jo = "m_jo" as Id<"members">;
const kim = "m_kim" as Id<"members">;

let n = 0;
const shift = (
  memberId: Id<"members"> | null,
  start: [string, string],
  end: [string, string],
): WeekShift => ({
  _id: `s_${n++}` as Id<"shifts">,
  memberId,
  startsAt: at(...start),
  endsAt: at(...end),
  status: "draft",
  needsNewTime: false,
});

const week = (overrides: Partial<WeekInput>): WeekInput => ({
  days,
  timezone: TZ,
  members: [
    { _id: jo, name: "Jo Park" },
    { _id: kim, name: "Kim Lee" },
  ],
  shifts: [],
  continuing: [],
  ...overrides,
});

describe("buildWeekRows", () => {
  it("puts open shifts first, then people in the server's order", () => {
    const rows = buildWeekRows(week({}), true);
    expect(rows.map((row) => row.key)).toEqual([OPEN_ROW_KEY, jo, kim]);
  });

  it("leaves out an empty open row unless asked for", () => {
    expect(buildWeekRows(week({}), false).map((row) => row.key)).toEqual([jo, kim]);
    const open = { ...shift(null, [days[1], "07:00"], [days[1], "15:00"]), dayIndex: 1 };
    expect(buildWeekRows(week({ shifts: [open] }), false)[0].key).toBe(OPEN_ROW_KEY);
  });

  it("places a shift on its start day and totals the person's hours", () => {
    const day = { ...shift(jo, [days[1], "07:00"], [days[1], "15:00"]), dayIndex: 1 };
    const night = { ...shift(jo, [days[2], "23:00"], [days[3], "07:00"]), dayIndex: 2 };
    const [, joRow] = buildWeekRows(week({ shifts: [day, night] }), true);
    expect(joRow.cells[1]).toEqual([{ kind: "start", shift: day }]);
    expect(joRow.cells[2]).toEqual([{ kind: "start", shift: night }]);
    // A short overnight doesn't mark the next morning.
    expect(joRow.cells[3]).toEqual([]);
    expect(joRow.scheduledMs).toBe(16 * 3_600_000);
    expect(joRow.shiftCount).toBe(2);
  });

  it("marks each later day of a multi-day shift", () => {
    const stay = { ...shift(kim, [days[1], "09:00"], [days[3], "17:00"]), dayIndex: 1 };
    const kimRow = buildWeekRows(week({ shifts: [stay] }), true)[2];
    expect(kimRow.cells[1]).toEqual([{ kind: "start", shift: stay }]);
    expect(kimRow.cells[2]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: false, endsHere: false },
    ]);
    expect(kimRow.cells[3]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: false, endsHere: true },
    ]);
    expect(kimRow.cells[4]).toEqual([]);
  });

  it("runs a multi-day shift to the end of the week without an end", () => {
    const stay = { ...shift(kim, [days[5], "09:00"], ["2026-12-28", "09:00"]), dayIndex: 5 };
    const kimRow = buildWeekRows(week({ shifts: [stay] }), true)[2];
    expect(kimRow.cells[6]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: false, endsHere: false },
    ]);
  });

  it("draws a shift from last week from day 0 to its end day", () => {
    const overnight = shift(jo, ["2026-12-19", "23:00"], [days[0], "07:00"]);
    const stay = shift(kim, ["2026-12-18", "07:00"], [days[1], "07:00"]);
    const rows = buildWeekRows(week({ continuing: [overnight, stay] }), true);
    expect(rows[1].cells[0]).toEqual([
      { kind: "continued", shift: overnight, fromLastWeek: true, endsHere: true },
    ]);
    expect(rows[2].cells[0]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: true, endsHere: false },
    ]);
    expect(rows[2].cells[1]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: false, endsHere: true },
    ]);
    // Last week's hours aren't counted here.
    expect(rows[1].scheduledMs).toBe(0);
  });

  it("treats a shift ending at midnight as ending the day before", () => {
    const stay = { ...shift(jo, [days[1], "00:00"], [days[3], "00:00"]), dayIndex: 1 };
    const joRow = buildWeekRows(week({ shifts: [stay] }), true)[1];
    expect(joRow.cells[2]).toEqual([
      { kind: "continued", shift: stay, fromLastWeek: false, endsHere: true },
    ]);
    expect(joRow.cells[3]).toEqual([]);
  });

  it("sorts a cell: running shifts first, then by start", () => {
    const late = { ...shift(jo, [days[0], "15:00"], [days[0], "23:00"]), dayIndex: 0 };
    const early = { ...shift(jo, [days[0], "08:00"], [days[0], "12:00"]), dayIndex: 0 };
    const carried = shift(jo, ["2026-12-19", "23:00"], [days[0], "07:00"]);
    const cell = buildWeekRows(week({ shifts: [late, early], continuing: [carried] }), true)[1]
      .cells[0];
    expect(cell.map((entry) => entry.shift)).toEqual([carried, early, late]);
  });

  it("marks the next day of a 23-hour 7a–7a shift on a spring-forward night", () => {
    // Mon Mar 8 – Sun Mar 14, 2027; clocks spring forward on Sun, Mar 14.
    const dstDays = Array.from({ length: 7 }, (_, i) => addLocalDays("2027-03-08", i));
    const dayShift = { ...shift(jo, ["2027-03-13", "07:00"], ["2027-03-14", "07:00"]), dayIndex: 5 };
    const longer = { ...shift(kim, ["2027-03-13", "09:00"], ["2027-03-14", "09:30"]), dayIndex: 5 };
    const [, joRow, kimRow] = buildWeekRows(
      week({ days: dstDays, shifts: [dayShift, longer] }),
      true,
    );
    expect(joRow.cells[6]).toEqual([
      { kind: "continued", shift: dayShift, fromLastWeek: false, endsHere: true },
    ]);
    expect(kimRow.cells[6]).toEqual([
      { kind: "continued", shift: longer, fromLastWeek: false, endsHere: true },
    ]);
  });

  it("adds a row for someone the roster doesn't list", () => {
    const ghost = "m_ghost" as Id<"members">;
    const s = { ...shift(ghost, [days[0], "07:00"], [days[0], "15:00"]), dayIndex: 0 };
    const rows = buildWeekRows(week({ shifts: [s] }), false);
    expect(rows.at(-1)).toMatchObject({ key: ghost, name: null });
  });
});

describe("isEmptyWeek", () => {
  it("counts shifts from last week too", () => {
    expect(isEmptyWeek({ shifts: [], continuing: [] })).toBe(true);
    expect(
      isEmptyWeek({
        shifts: [],
        continuing: [shift(jo, ["2026-12-19", "23:00"], [days[0], "07:00"])],
      }),
    ).toBe(false);
  });
});

describe("selfFirst", () => {
  it("moves the viewer's row to the top and keeps the rest in order", () => {
    const rows = buildWeekRows(week({}), true);
    expect(rows.map((r) => r.key)).toEqual([OPEN_ROW_KEY, jo, kim]);
    expect(selfFirst(rows, kim).map((r) => r.key)).toEqual([kim, OPEN_ROW_KEY, jo]);
  });

  it("leaves the rows alone when the viewer has no row", () => {
    const rows = buildWeekRows(week({}), false);
    expect(selfFirst(rows, "m_other" as Id<"members">).map((r) => r.key)).toEqual([jo, kim]);
  });
});
