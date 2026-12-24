import { describe, expect, it } from "vitest";

import { keepPreviousList, nextQueryNow, upcomingOpenShifts } from "./open-shifts-query";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 27, 12, 0);

describe("nextQueryNow", () => {
  const shifts = [{ startsAt: T0 + 30 * MIN }, { startsAt: T0 + 90 * MIN }];

  it("holds still until the soonest shift starts", () => {
    expect(nextQueryNow(T0, T0 + 29 * MIN, shifts)).toBe(T0);
  });

  it("moves to the client clock once the soonest shift has started", () => {
    expect(nextQueryNow(T0, T0 + 30 * MIN, shifts)).toBe(T0 + 30 * MIN);
    expect(nextQueryNow(T0, T0 + 31 * MIN, shifts)).toBe(T0 + 31 * MIN);
  });

  it("doesn't care about the server's order", () => {
    expect(nextQueryNow(T0, T0 + 30 * MIN, [...shifts].reverse())).toBe(T0 + 30 * MIN);
  });

  it("stays put with no shifts, while loading, or for a clock that went back", () => {
    expect(nextQueryNow(T0, T0 + 600 * MIN, [])).toBe(T0);
    expect(nextQueryNow(T0, T0 + 600 * MIN, undefined)).toBe(T0);
    expect(nextQueryNow(T0 + 60 * MIN, T0 + 40 * MIN, shifts)).toBe(T0 + 60 * MIN);
  });
});

describe("upcomingOpenShifts", () => {
  it("hides shifts that have started", () => {
    const shifts = [{ startsAt: T0 }, { startsAt: T0 + MIN }];
    expect(upcomingOpenShifts(shifts, T0)).toEqual([{ startsAt: T0 + MIN }]);
    expect(upcomingOpenShifts(shifts, T0 - 1)).toEqual(shifts);
  });
});

describe("keepPreviousList", () => {
  const a = { shifts: ["a"] };
  const b = { shifts: ["b"] };

  it("shows and keeps a fresh list", () => {
    const out = keepPreviousList(a, null, "org1");
    expect(out).toEqual({ data: a, error: null, kept: { orgId: "org1", list: a } });
  });

  it("returns the same kept object when nothing changed", () => {
    const kept = { orgId: "org1", list: a };
    expect(keepPreviousList(a, kept, "org1").kept).toBe(kept);
    expect(keepPreviousList(b, kept, "org1").kept).toEqual({ orgId: "org1", list: b });
  });

  it("keeps the last list up while a new subscription loads", () => {
    expect(keepPreviousList(undefined, { orgId: "org1", list: a }, "org1").data).toBe(a);
  });

  it("never shows another org's list", () => {
    expect(keepPreviousList(undefined, { orgId: "org1", list: a }, "org2").data).toBeUndefined();
  });

  it("returns errors as values", () => {
    const error = new Error("nope");
    expect(keepPreviousList(error, { orgId: "org1", list: a }, "org1")).toMatchObject({
      data: undefined,
      error,
    });
  });
});
