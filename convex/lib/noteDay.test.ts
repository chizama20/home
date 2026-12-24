// Shift layouts and the note day (Step 11a, docs/step-11-phase0-domain-model.md
// §2.4, §3.1, §12): validation, resolution home → inherit → org → preset,
// shift instances and note days across both DST changes (America/Detroit,
// 2026: spring forward Mar 8, fall back Nov 1).
import { describe, expect, test } from "vitest";
import {
  DEFAULT_SHIFT_LAYOUT,
  layoutOn,
  nextLayoutChange,
  noteDateFor,
  noteDayBounds,
  type OrgVersion,
  pruneVersions,
  QUICK_LAYOUTS,
  sameHistory,
  shiftInstanceAt,
  validateShiftLayout,
} from "./noteDay";

const ZONE = "America/Detroit";
const HOUR = 60 * 60 * 1000;
const utc = (iso: string) => Date.parse(iso);
const base: OrgVersion = { effectiveFrom: "2000-01-01", ...DEFAULT_SHIFT_LAYOUT };
const twelve = QUICK_LAYOUTS.find((q) => q.key === "two_12h")!.layout;
const sevenToSeven = { ...DEFAULT_SHIFT_LAYOUT, noteDay: "from_first_shift" as const };

describe("validateShiftLayout", () => {
  test("every quick layout is valid", () => {
    for (const quick of QUICK_LAYOUTS) expect(validateShiftLayout(quick.layout)).toBeNull();
  });

  test.each([
    ["no shifts", { noteDay: "calendar", shifts: [] }],
    ["five shifts", { noteDay: "calendar", shifts: ["s1", "s2", "s3", "s4", "s5"].map((key, i) => ({ key, label: "X", startMin: i * 60, column: "AM" })) }],
    ["keys out of order", { noteDay: "calendar", shifts: [{ key: "s2", label: "AM", startMin: 0, column: "AM" }] }],
    ["blank label", { noteDay: "calendar", shifts: [{ key: "s1", label: " ", startMin: 0, column: "AM" }] }],
    ["long label", { noteDay: "calendar", shifts: [{ key: "s1", label: "x".repeat(21), startMin: 0, column: "AM" }] }],
    ["off the quarter hour", { noteDay: "calendar", shifts: [{ key: "s1", label: "AM", startMin: 7 * 60 + 5, column: "AM" }] }],
    ["past midnight", { noteDay: "calendar", shifts: [{ key: "s1", label: "AM", startMin: 1440, column: "AM" }] }],
    [
      "starts not ascending",
      {
        noteDay: "calendar",
        shifts: [
          { key: "s1", label: "PM", startMin: 900, column: "PM" },
          { key: "s2", label: "AM", startMin: 420, column: "AM" },
        ],
      },
    ],
  ])("refuses %s", (_name, layout) => {
    expect(validateShiftLayout(layout as never)).not.toBeNull();
  });
});

describe("layoutOn", () => {
  const orgChange: OrgVersion = { effectiveFrom: "2026-06-01", ...twelve };
  test("no versions → the preset's base; the org's newest on or before the date", () => {
    expect(layoutOn([base], [], "2026-05-31")).toMatchObject({ layout: DEFAULT_SHIFT_LAYOUT, source: "org" });
    expect(layoutOn([base, orgChange], [], "2026-06-01")).toMatchObject({ layout: twelve, source: "org", effectiveFrom: "2026-06-01" });
  });

  test("a home's own version wins; inherit hands back to the org from its date", () => {
    const home = [
      { effectiveFrom: "2026-03-01", ...sevenToSeven },
      { effectiveFrom: "2026-07-01", inherit: true as const },
    ];
    expect(layoutOn([base, orgChange], home, "2026-04-01")).toMatchObject({ layout: sevenToSeven, source: "home" });
    expect(layoutOn([base, orgChange], home, "2026-07-02")).toMatchObject({ layout: twelve, source: "org", effectiveFrom: "2026-07-01" });
    expect(layoutOn([base, orgChange], home, "2026-02-01")).toMatchObject({ layout: DEFAULT_SHIFT_LAYOUT, source: "org" });
  });

  test("a same-date org version wins over the preset base (later in the list)", () => {
    expect(layoutOn([base, { ...base, ...twelve }], [], "2026-01-01").layout).toEqual(twelve);
  });

  test("nextLayoutChange skips dates that change nothing", () => {
    const same: OrgVersion = { effectiveFrom: "2026-05-01", ...DEFAULT_SHIFT_LAYOUT };
    expect(nextLayoutChange([base, same, orgChange], [], "2026-04-01")).toMatchObject({ effectiveFrom: "2026-06-01", layout: twelve });
    expect(nextLayoutChange([base], [], "2026-04-01")).toBeNull();
  });
});

describe("shiftInstanceAt and noteDateFor", () => {
  test("an ordinary day: AM, PM, and MN across midnight filed by calendar date", () => {
    const pm = shiftInstanceAt(utc("2026-06-10T20:00:00Z"), DEFAULT_SHIFT_LAYOUT, ZONE); // 4 PM EDT
    expect(pm).toMatchObject({ shiftKey: "s2", column: "PM", shiftDate: "2026-06-10" });
    expect(pm.endsAt - pm.startsAt).toBe(8 * HOUR);
    const lateNight = utc("2026-06-11T06:00:00Z"); // 2 AM EDT on Jun 11
    expect(shiftInstanceAt(lateNight, DEFAULT_SHIFT_LAYOUT, ZONE)).toMatchObject({ column: "MN", shiftDate: "2026-06-10" });
    expect(noteDateFor(lateNight, DEFAULT_SHIFT_LAYOUT, ZONE)).toBe("2026-06-11");
    expect(noteDateFor(lateNight, sevenToSeven, ZONE)).toBe("2026-06-10");
  });

  test("fall back: the MN shift is 9 hours and 1:30 AM files the same both times", () => {
    const first = utc("2026-11-01T05:30:00Z"); // 1:30 AM EDT
    const second = utc("2026-11-01T06:30:00Z"); // 1:30 AM EST
    for (const instant of [first, second]) {
      const mn = shiftInstanceAt(instant, DEFAULT_SHIFT_LAYOUT, ZONE);
      expect(mn).toMatchObject({ column: "MN", shiftDate: "2026-10-31" });
      expect(mn.endsAt - mn.startsAt).toBe(9 * HOUR);
      expect(noteDateFor(instant, DEFAULT_SHIFT_LAYOUT, ZONE)).toBe("2026-11-01");
      expect(noteDateFor(instant, sevenToSeven, ZONE)).toBe("2026-10-31");
    }
  });

  test("spring forward: the MN shift is 7 hours", () => {
    const mn = shiftInstanceAt(utc("2026-03-08T08:00:00Z"), DEFAULT_SHIFT_LAYOUT, ZONE); // 4 AM EDT
    expect(mn).toMatchObject({ column: "MN", shiftDate: "2026-03-07" });
    expect(mn.endsAt - mn.startsAt).toBe(7 * HOUR);
  });

  test("two 12-hour shifts map to AM and MN", () => {
    expect(shiftInstanceAt(utc("2026-06-11T01:00:00Z"), twelve, ZONE)).toMatchObject({ label: "Nights", column: "MN", shiftDate: "2026-06-10" });
  });
});

describe("noteDayBounds", () => {
  test("calendar days are 23, 24 or 25 hours; 7-to-7 days start at the first shift", () => {
    const length = (date: string, layout = DEFAULT_SHIFT_LAYOUT) => {
      const [start, end] = noteDayBounds(date, layout, ZONE);
      return (end - start) / HOUR;
    };
    expect(length("2026-06-10")).toBe(24);
    expect(length("2026-03-08")).toBe(23);
    expect(length("2026-11-01")).toBe(25);
    expect(length("2026-10-31", sevenToSeven)).toBe(25);
    expect(noteDayBounds("2026-06-10", sevenToSeven, ZONE)[0]).toBe(utc("2026-06-10T11:00:00Z"));
  });
});

describe("history", () => {
  test("pruneVersions keeps the version in force 31 days back and everything after", () => {
    const versions = ["2000-01-01", "2026-01-01", "2026-05-01", "2026-06-20"].map((effectiveFrom) => ({ effectiveFrom }));
    expect(pruneVersions(versions, "2026-07-01").map((v) => v.effectiveFrom)).toEqual(["2026-05-01", "2026-06-20"]);
    expect(pruneVersions(versions.slice(0, 1), "2026-07-01")).toHaveLength(1);
  });

  test("sameHistory: a change from today keeps history; one in the past doesn't; pruning old versions is fine", () => {
    const fromToday: OrgVersion = { effectiveFrom: "2026-07-01", ...twelve };
    const past: OrgVersion = { effectiveFrom: "2026-06-15", ...twelve };
    const before = { org: [base], home: [] };
    expect(sameHistory(before, { org: [base, fromToday], home: [] }, "2026-07-01", "2026-07-01")).toBe(true);
    expect(sameHistory(before, { org: [base, past], home: [] }, "2026-07-01", "2026-07-01")).toBe(false);
    const old: OrgVersion = { effectiveFrom: "2026-01-01", ...twelve };
    const pruned = { effectiveFrom: "2026-02-01", ...DEFAULT_SHIFT_LAYOUT };
    expect(sameHistory({ org: [base, old, pruned], home: [] }, { org: [base, pruned], home: [] }, "2026-07-01", "2026-07-01")).toBe(true);
  });
});
