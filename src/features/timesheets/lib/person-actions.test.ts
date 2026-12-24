import { describe, expect, it } from "vitest";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import type { PersonPeriod, PersonSegment } from "../types";
import { checkItemOf, personBlockers } from "./person-actions";

const TZ = "America/Detroit";
const at = (date: string, time: string) => zonedWallToUtc(date, time, TZ);
const H = 3_600_000;

const flags = { late: false, unscheduled: false, missed: false, edited: false, checked: false, reviewNeeded: false };

const segment = (over: Partial<PersonSegment> = {}): PersonSegment => ({
  punchId: "p1",
  homeId: "h1",
  homeName: "Maple House",
  timezone: TZ,
  clockInAt: at("2027-01-05", "07:00"),
  clockOutAt: at("2027-01-05", "15:00"),
  countedFrom: at("2027-01-05", "07:00"),
  countedTo: at("2027-01-05", "15:00"),
  regularMs: 8 * H,
  overtimeMs: 0,
  flags,
  locked: false,
  ...over,
});

const person = (over: Partial<PersonPeriod> = {}): Parameters<typeof personBlockers>[0] => ({
  name: "Jo Park",
  timezone: TZ,
  openSince: null as number | null,
  openPunch: null as PersonPeriod["openPunch"],
  blockers: [] as PersonPeriod["blockers"],
  days: [],
  earlierInWorkweek: [],
  period: {
    start: "2027-01-01",
    end: "2027-01-15",
    kind: "semimonthly" as const,
    transition: false,
    startAt: at("2027-01-01", "00:00"),
    endAt: at("2027-01-16", "00:00"),
    windowStart: "2026-12-27",
    windowStartAt: at("2026-12-27", "00:00"),
    ended: true,
    label: "Jan 1 – 15, 2027",
  },
  ...over,
});

describe("personBlockers (review M3, M4)", () => {
  const shift = { startsAt: at("2027-01-15", "07:00"), endsAt: at("2027-01-15", "15:00") };
  const openPunch = {
    punchId: "open",
    homeId: "h1",
    timezone: TZ,
    clockInAt: shift.startsAt,
    due: at("2027-01-15", "15:30"),
    pastDue: false,
  };
  const data = person({ blockers: ["stillClockedIn"], openSince: shift.startsAt, openPunch });

  it("says they're on shift, with nothing to do, before the punch is due", () => {
    expect(personBlockers(data, at("2027-01-15", "15:29"), 0)).toEqual([
      { code: "stillClockedIn", text: "Jo Park is still on shift", action: null },
    ]);
  });

  it("offers Set clock-out in place once it's past due, by the server or the clock", () => {
    const set = { kind: "review", punchId: "open", label: "Set clock-out" };
    expect(personBlockers(data, at("2027-01-15", "15:30"), 0)[0].action).toEqual(set);
    const server = person({ blockers: ["stillClockedIn"], openPunch: { ...openPunch, pastDue: true } });
    expect(personBlockers(server, at("2027-01-15", "15:00"), 0)[0].action).toEqual(set);
  });

  it("with no due time, waits for the server to say it's past due", () => {
    const noDue = person({ blockers: ["stillClockedIn"], openPunch: { ...openPunch, due: null } });
    expect(personBlockers(noDue, at("2027-01-20", "09:00"), 0)[0].action).toBeNull();
  });

  it("leaves the Set clock-out label to the action", () => {
    expect(personBlockers(data, at("2027-01-15", "15:30"), 0)[0]).toMatchObject({ text: "Still clocked in" });
    expect(personBlockers(data, at("2027-01-15", "15:30"), 0)[0].action).toEqual({
      kind: "review",
      punchId: "open",
      label: "Set clock-out",
    });
  });

  it("offers Check in place on the flagged punch", () => {
    const flagged = segment({ punchId: "late-out", flags: { ...flags, reviewNeeded: true } });
    const view = person({ blockers: ["toCheck"], days: [{ date: "2027-01-05", segments: [flagged] }] });
    expect(personBlockers(view, at("2027-01-20", "09:00"), 0)[0].action).toEqual({
      kind: "review",
      punchId: "late-out",
      label: "Check",
    });
  });

  it("finds a flagged punch among the earlier-in-the-workweek ones", () => {
    const flagged = segment({ punchId: "earlier", flags: { ...flags, reviewNeeded: true } });
    const earlier = { ...flagged, clockOutAt: at("2026-12-30", "15:00"), date: "2026-12-30" };
    const view = person({ blockers: ["toCheck"], earlierInWorkweek: [earlier] });
    expect(personBlockers(view, at("2027-01-20", "09:00"), 0)[0].action).toMatchObject({ punchId: "earlier" });
  });

  it("falls back to the Time page's week when the open punch isn't listed", () => {
    const view = person({ blockers: ["stillClockedIn"], openSince: at("2027-01-13", "07:00") });
    expect(personBlockers(view, at("2027-01-20", "09:00"), 0)[0].action).toEqual({
      kind: "time",
      week: "2027-01-10",
      label: "Open in Time",
    });
  });

  it("sends a waiting fix to Requests and skips what's said elsewhere", () => {
    const view = person({ blockers: ["inProgress", "noClockIn", "fixes", "shiftRunning"] });
    expect(personBlockers(view, at("2027-01-20", "09:00"), 0)).toEqual([
      { code: "fixes", text: "Hours fix waiting", action: { kind: "requests", label: "Review" } },
      { code: "shiftRunning", text: "Shift still going on with no clock-in", action: null },
    ]);
  });
});

describe("checkItemOf", () => {
  const punch = {
    punchId: "p1",
    memberId: "m1",
    name: "Jo Park",
    active: true,
    homeId: "h1",
    homeName: "Maple House",
    timezone: TZ,
    clockInAt: at("2027-01-05", "07:00"),
    clockOutAt: null,
    clockOutSource: null,
    shift: { startsAt: at("2027-01-05", "07:00"), endsAt: at("2027-01-05", "15:00") },
    missed: false,
    status: "open" as const,
  };

  it("reads an open punch, past due from its shift's end", () => {
    expect(checkItemOf(punch as never, at("2027-01-05", "15:29"))).toMatchObject({ state: "open", pastDue: false });
    expect(checkItemOf(punch as never, at("2027-01-05", "15:30"))).toMatchObject({ state: "open", pastDue: true });
  });

  it("reads a closed punch by how it was clocked out", () => {
    const closed = { ...punch, status: "closed" as const, clockOutAt: at("2027-01-05", "18:00") };
    expect(checkItemOf({ ...closed, clockOutSource: "reported" } as never, 0)).toMatchObject({ state: "reported", pastDue: false });
    expect(checkItemOf({ ...closed, clockOutSource: "clock" } as never, 0)).toMatchObject({ state: "clockedOutLate" });
  });
});
