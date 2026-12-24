import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  groupOpenShifts,
  myShiftAction,
  openShiftAction,
  type OpenShift,
} from "./open-shifts-layout";

const HOUR = 3_600_000;
const REQUEST = "req1" as Id<"shiftRequests">;

const open = (id: string, date: string, startsAt: number, extra: Partial<OpenShift> = {}): OpenShift => ({
  _id: id as Id<"shifts">,
  homeId: "maple" as Id<"homes">,
  homeName: "Maple House",
  timezone: "America/Detroit",
  startsAt,
  endsAt: startsAt + 8 * HOUR,
  myRequestId: null,
  date,
  clash: false,
  ...extra,
});

describe("groupOpenShifts", () => {
  it("returns nothing for no shifts", () => {
    expect(groupOpenShifts([])).toEqual([]);
  });

  it("groups by home-local date, days in order, soonest first within a day", () => {
    const days = groupOpenShifts([
      open("a", "2026-12-27", 10 * HOUR),
      open("b", "2026-12-28", 30 * HOUR),
      open("c", "2026-12-27", 5 * HOUR),
    ]);
    expect(days.map((d) => d.date)).toEqual(["2026-12-27", "2026-12-28"]);
    expect(days[0].shifts.map((s) => s._id)).toEqual(["c", "a"]);
  });

  it("keeps a later instant on its earlier home-local day across zones", () => {
    // 10 PM Pacific on the 27th starts after 12:30 AM Eastern on the 28th.
    const days = groupOpenShifts([
      open("east", "2026-12-28", 100 * HOUR),
      open("west", "2026-12-27", 101 * HOUR, { timezone: "America/Los_Angeles" }),
    ]);
    expect(days.map((d) => d.date)).toEqual(["2026-12-27", "2026-12-28"]);
    expect(days[0].shifts[0]._id).toBe("west");
  });
});

describe("openShiftAction", () => {
  it("offers Request, or says you're working then", () => {
    expect(openShiftAction({ myRequestId: null, clash: false })).toBe("request");
    expect(openShiftAction({ myRequestId: null, clash: true })).toBe("clash");
  });

  it("shows a pending request even when it now clashes, so it can be cancelled", () => {
    expect(openShiftAction({ myRequestId: REQUEST, clash: false })).toBe("pending");
    expect(openShiftAction({ myRequestId: REQUEST, clash: true })).toBe("pending");
  });
});

describe("myShiftAction", () => {
  const now = 1_000 * HOUR;

  it("offers Can't make it before the shift starts", () => {
    expect(myShiftAction({ startsAt: now + 1, myRequestId: null }, now)).toBe("drop");
  });

  it("shows the pending drop request", () => {
    expect(myShiftAction({ startsAt: now + HOUR, myRequestId: REQUEST }, now)).toBe("pending");
  });

  it("offers nothing once the shift has started, even with a request still showing", () => {
    expect(myShiftAction({ startsAt: now, myRequestId: null }, now)).toBe("none");
    expect(myShiftAction({ startsAt: now - HOUR, myRequestId: REQUEST }, now)).toBe("none");
  });
});
