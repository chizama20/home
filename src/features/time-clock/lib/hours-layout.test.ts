import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { MyPunch, PunchListRow } from "../types";
import {
  actualRange,
  clockOutText,
  dayAwareRange,
  formatHours,
  groupByDay,
  groupByPerson,
  inWeekMs,
  punchHours,
  punchTagList,
  scheduledRange,
  weekTotalText,
} from "./hours-layout";

const TZ = "America/Detroit";
const MIN = 60_000;
const HOUR = 60 * MIN;
// Tue Dec 1, 2026, 7:00 AM Eastern (UTC-5).
const TUE_7AM = Date.UTC(2026, 11, 1, 12, 0);
const NO_FLAGS = {
  late: false,
  unscheduled: false,
  missed: false,
  edited: false,
  checked: false,
  reviewNeeded: false,
  due: null,
};

const mine = (id: string, clockInAt: number, clockOutAt?: number): MyPunch => ({
  _id: id as Id<"punches">,
  homeId: "maple" as Id<"homes">,
  homeName: "Maple House",
  timezone: TZ,
  clockInAt,
  clockOutAt: clockOutAt ?? null,
  status: clockOutAt === undefined ? "open" : "closed",
  shift: null,
  editCapReached: false,
  ...NO_FLAGS,
});

describe("formatHours", () => {
  it("reads hours to 2 decimals for admins", () => {
    expect(formatHours(8 * HOUR + 6 * MIN, "decimal")).toBe("8.10 h");
    expect(formatHours(45 * MIN, "decimal")).toBe("0.75 h");
    expect(formatHours(0, "decimal")).toBe("0.00 h");
    // 1.005 h: toFixed(2) gives "1.00" (the float is just under); the
    // timesheet's integer hundredths round half-up to 1.01.
    expect(formatHours(3_618_000, "decimal")).toBe("1.01 h");
    expect(formatHours(-5, "decimal")).toBe("0.00 h");
  });

  it("reads hours and minutes for staff", () => {
    expect(formatHours(8 * HOUR + 6 * MIN, "hm")).toBe("8 h 6 m");
    expect(formatHours(45 * MIN, "hm")).toBe("45 m");
    expect(formatHours(8 * HOUR + 6 * MIN + 59_000, "hm")).toBe("8 h 6 m");
    expect(formatHours(0, "hm")).toBe("0 m");
  });
});

describe("row words", () => {
  it("reads what was worked, across midnight and while open", () => {
    expect(actualRange({ clockInAt: TUE_7AM - 2 * MIN, clockOutAt: TUE_7AM + 8 * HOUR + 4 * MIN }, TZ)).toBe(
      "6:58 AM – 3:04 PM",
    );
    expect(actualRange({ clockInAt: TUE_7AM + 16 * HOUR, clockOutAt: TUE_7AM + 24 * HOUR + 2 * MIN }, TZ)).toBe(
      "11:00 PM – Wed 7:02 AM",
    );
    expect(actualRange({ clockInAt: TUE_7AM }, TZ)).toBe("7:00 AM – now");
  });

  it("shows the fold hour's zone so two times never read the same", () => {
    // Sun Nov 1, 2026: 1:30 AM EDT, then 1:30 AM EST an hour later.
    const edt = 1793511000000;
    expect(actualRange({ clockInAt: edt, clockOutAt: edt + HOUR }, TZ)).toBe("1:30 AM EDT – 1:30 AM EST");
  });

  it("reads the plan, or nothing when unscheduled", () => {
    expect(scheduledRange({ startsAt: TUE_7AM, endsAt: TUE_7AM + 8 * HOUR }, TZ)).toBe("7:00 AM – 3:00 PM");
    expect(scheduledRange(null, TZ)).toBeNull();
  });

  it("reads the clock-out cell", () => {
    expect(clockOutText({ clockInAt: TUE_7AM, clockOutAt: TUE_7AM + 8 * HOUR + 4 * MIN }, TZ)).toBe("3:04 PM");
    expect(clockOutText({ clockInAt: TUE_7AM + 16 * HOUR, clockOutAt: TUE_7AM + 24 * HOUR + 2 * MIN }, TZ)).toBe(
      "Wed 7:02 AM",
    );
    expect(clockOutText({ clockInAt: TUE_7AM }, TZ)).toBe("Still clocked in");
    expect(clockOutText({ clockInAt: TUE_7AM, clockOutAt: null }, TZ)).toBe("Still clocked in");
  });

  it("gives hours only once closed", () => {
    const closed = { clockInAt: TUE_7AM, clockOutAt: TUE_7AM + 8 * HOUR + 6 * MIN };
    expect(punchHours(closed, "decimal")).toBe("8.10 h");
    expect(punchHours(closed, "hm")).toBe("8 h 6 m");
    expect(punchHours({ clockInAt: TUE_7AM }, "hm")).toBe("In progress");
  });

  it("tones each label, warnings first in reading order", () => {
    expect(punchTagList({ ...NO_FLAGS, late: true, unscheduled: true, reviewNeeded: true })).toEqual([
      { label: "Late", tone: "warning" },
      { label: "Unscheduled", tone: "neutral" },
      { label: "Waiting for admin", tone: "warning" },
    ]);
    expect(punchTagList({ ...NO_FLAGS, missed: true, edited: true })).toEqual([
      { label: "Missed clock-out", tone: "warning" },
      { label: "Edited by admin", tone: "neutral" },
    ]);
    expect(punchTagList(NO_FLAGS)).toEqual([]);
  });

  it("says an admin checked it, unless they edited it", () => {
    expect(punchTagList({ ...NO_FLAGS, checked: true })).toEqual([{ label: "Checked by admin", tone: "neutral" }]);
    expect(punchTagList({ ...NO_FLAGS, checked: true, edited: true }).map((t) => t.label)).toEqual(["Edited by admin"]);
  });

  it("tells the admin a punch needs their check", () => {
    expect(punchTagList({ ...NO_FLAGS, reviewNeeded: true }, "admin")).toEqual([
      { label: "Needs check", tone: "warning" },
    ]);
  });
});

describe("groupByDay", () => {
  it("groups by the clock-in's local day, sorted, with closed hours per day", () => {
    const wedNight = mine("c", TUE_7AM + 40 * HOUR, TUE_7AM + 48 * HOUR); // Wed 11 PM – Thu 7 AM
    const tueLate = mine("b", TUE_7AM + 9 * HOUR); // Tue 4 PM, open
    const tueEarly = mine("a", TUE_7AM, TUE_7AM + 8 * HOUR);
    // The week of Sun Nov 29 – Sat Dec 5.
    const days = groupByDay([wedNight, tueLate, tueEarly], "2026-11-29");
    expect(days.map((d) => [d.date, d.punches.map((p) => p._id), d.totalMs])).toEqual([
      ["2026-12-01", ["a", "b"], 8 * HOUR],
      ["2026-12-02", ["c"], 8 * HOUR],
    ]);
  });

  it("is empty with no punches", () => {
    expect(groupByDay([], "2026-11-29")).toEqual([]);
  });

  it("counts only the in-week part of a punch across the week's end, as the week total does", () => {
    // Sat Dec 5, 11 PM – Sun Dec 6, 7 AM: the week (Sun Nov 29 – Sat Dec 5)
    // ends at midnight, so 1 h counts here and 7 h next week.
    const satNight = mine("s", TUE_7AM + 4 * 24 * HOUR + 16 * HOUR, TUE_7AM + 5 * 24 * HOUR);
    const [day] = groupByDay([satNight], "2026-11-29");
    expect(day.date).toBe("2026-12-05");
    expect(day.totalMs).toBe(HOUR);
    expect(inWeekMs(satNight, "2026-12-06")).toBe(7 * HOUR);
    // The row itself still reads its real times and hours.
    expect(actualRange(satNight, TZ)).toBe("11:00 PM – Sun 7:00 AM");
    expect(punchHours(satNight, "hm")).toBe("8 h 0 m");
  });

  it("counts the in-week part of a punch that started last week, on its own day", () => {
    const sunEarly = mine("e", Date.UTC(2026, 10, 29, 3, 0), Date.UTC(2026, 10, 29, 12, 0)); // Sat 10 PM – Sun 7 AM
    const [day] = groupByDay([sunEarly], "2026-11-29");
    expect(day.date).toBe("2026-11-28");
    expect(day.totalMs).toBe(7 * HOUR);
  });
});

describe("weekTotalText", () => {
  it("totals the week and says when a punch is still open", () => {
    expect(weekTotalText(38 * HOUR + 15 * MIN, 0)).toBe("Week total · 38 h 15 m");
    expect(weekTotalText(8 * HOUR, 1)).toBe("Week total · 8 h 0 m · 1 still open");
  });
});

describe("groupByPerson", () => {
  const row = (
    id: string,
    memberId: string,
    name: string | null,
    clockInAt: number,
    clockOutAt?: number,
    status: PunchListRow["status"] = clockOutAt === undefined ? "open" : "closed",
  ): PunchListRow => ({
    _id: id as Id<"punches">,
    memberId: memberId as Id<"members">,
    name,
    active: true,
    clockInAt,
    clockOutAt: clockOutAt ?? null,
    status,
    clockOutSource: null,
    shift: null,
    locked: false,
    ...NO_FLAGS,
  });

  it("groups by person, by name, soonest first, without voided punches", () => {
    const groups = groupByPerson([
      row("p2", "m1", "Lee Ray", TUE_7AM + 24 * HOUR, TUE_7AM + 32 * HOUR),
      row("p1", "m1", "Lee Ray", TUE_7AM, TUE_7AM + 8 * HOUR),
      row("p3", "m2", "Ann Kim", TUE_7AM, TUE_7AM + 4 * HOUR),
      row("p4", "m2", "Ann Kim", TUE_7AM + 5 * HOUR, TUE_7AM + 6 * HOUR, "voided"),
      row("p5", "m3", null, TUE_7AM),
    ], "2026-11-29", TZ);
    expect(groups.map((g) => [g.name, g.rows.map((r) => r._id), g.totalMs])).toEqual([
      ["Ann Kim", ["p3"], 4 * HOUR],
      ["Lee Ray", ["p1", "p2"], 16 * HOUR],
      ["Unnamed member", ["p5"], 0],
    ]);
  });

  it("counts only the in-week part of a punch carried over from last week, as My hours does", () => {
    // Sat Nov 28, 11 PM – Sun Nov 29, 7 AM: 7 h belong to the week of Nov 29.
    const carried = row("p0", "m1", "Lee Ray", TUE_7AM - 3 * 24 * HOUR + 16 * HOUR, TUE_7AM - 2 * 24 * HOUR);
    const [group] = groupByPerson([carried, row("p1", "m1", "Lee Ray", TUE_7AM, TUE_7AM + 8 * HOUR)], "2026-11-29", TZ);
    expect(group.totalMs).toBe(15 * HOUR);
    expect(group.totalMs).toBe(inWeekMs({ ...carried, timezone: TZ }, "2026-11-29") + 8 * HOUR);
  });
});

describe("dayAwareRange", () => {
  it("puts the weekday before an end on another day", () => {
    // Tue Dec 1, 11:00 PM – Wed 7:00 AM.
    expect(dayAwareRange(TUE_7AM + 16 * HOUR, TUE_7AM + 24 * HOUR, TZ)).toBe("11:00 PM – Wed 7:00 AM");
    expect(dayAwareRange(TUE_7AM, TUE_7AM + 8 * HOUR, TZ)).toBe("7:00 AM – 3:00 PM");
    expect(dayAwareRange(TUE_7AM, null, TZ)).toBe("7:00 AM – now");
  });

  it("gives the date for a start on another day than the punch's", () => {
    // A fix asking for Mon Nov 30, 11:00 PM on a punch that began Tue.
    expect(dayAwareRange(TUE_7AM - 8 * HOUR, TUE_7AM + 8 * HOUR, TZ, "2026-12-01")).toBe(
      "Mon, Nov 30, 11:00 PM – Tue 3:00 PM",
    );
    expect(dayAwareRange(TUE_7AM, TUE_7AM + 8 * HOUR, TZ, "2026-12-01")).toBe("7:00 AM – 3:00 PM");
  });
});
