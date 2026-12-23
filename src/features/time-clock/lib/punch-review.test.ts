import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PunchListRow } from "../types";
import { reviewAction, rowControl, toCheckItem } from "./punch-review";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 12, 0);

const row = (extra: Partial<PunchListRow>): PunchListRow => ({
  _id: "p1" as Id<"punches">,
  memberId: "m1" as Id<"members">,
  name: "Jo Park",
  active: true,
  clockInAt: T0,
  clockOutAt: null,
  status: "open",
  clockOutSource: null,
  shift: { startsAt: T0, endsAt: T0 + 8 * HOUR },
  late: false,
  checked: false,
  unscheduled: false,
  missed: false,
  edited: false,
  reviewNeeded: false,
  locked: false,
  due: T0 + 8.5 * HOUR,
  ...extra,
});

describe("rowControl", () => {
  it("offers History for a removed punch, even inside an approved timesheet", () => {
    expect(rowControl(row({ status: "voided", locked: true, due: null }), T0)).toEqual({ kind: "history" });
  });

  it("offers nothing to change on approved hours, even past due", () => {
    expect(rowControl(row({ locked: true }), T0 + 99 * HOUR)).toEqual({ kind: "locked" });
  });

  it("offers Edit with the review action otherwise", () => {
    expect(rowControl(row({}), T0 + 9 * HOUR)).toEqual({ kind: "edit", review: "setClockOut" });
    expect(rowControl(row({}), T0)).toEqual({ kind: "edit", review: null });
  });
});

describe("reviewAction", () => {
  it("offers Set clock-out once an open punch is past due", () => {
    expect(reviewAction(row({}), T0 + 8 * HOUR)).toBeNull();
    expect(reviewAction(row({}), T0 + 8.5 * HOUR)).toBe("setClockOut");
  });

  it("offers Check on a closed punch waiting for an admin", () => {
    const closed = { status: "closed" as const, clockOutAt: T0 + 9 * HOUR, due: null };
    expect(reviewAction(row({ ...closed, reviewNeeded: true }), T0)).toBe("check");
    expect(reviewAction(row(closed), T0)).toBeNull();
  });

  it("offers nothing on a voided punch", () => {
    expect(reviewAction(row({ status: "voided", reviewNeeded: true, due: null }), T0 + 99 * HOUR)).toBeNull();
  });
});

describe("toCheckItem", () => {
  const maple = { _id: "maple" as Id<"homes">, name: "Maple House" };
  it("names how the punch was closed", () => {
    expect(toCheckItem(row({}), maple, "America/Detroit", T0 + 9 * HOUR)).toMatchObject({
      punchId: "p1",
      homeId: "maple",
      homeName: "Maple House",
      state: "open",
      pastDue: true,
      shift: { startsAt: T0, endsAt: T0 + 8 * HOUR },
    });
    const reported = row({ status: "closed", clockOutAt: T0 + 9 * HOUR, clockOutSource: "reported", shift: null });
    const item = toCheckItem(reported, maple, "America/Detroit", T0);
    expect(item).toMatchObject({
      state: "reported",
      clockOutAt: T0 + 9 * HOUR,
      clockOutSource: "reported",
      pastDue: false,
    });
    expect(item.shift).toBeNull();
    expect(toCheckItem(row({ status: "closed", clockOutAt: T0 + 9 * HOUR, clockOutSource: "clock" }), maple, "UTC", T0).state).toBe(
      "clockedOutLate",
    );
  });
});
