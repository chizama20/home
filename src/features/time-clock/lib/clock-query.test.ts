import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { MyClock } from "../types";
import { myClockEvents, nextClockQueryNow, REFRESH_MS, toMinute } from "./clock-query";

const MIN = 60_000;
const T = Date.UTC(2026, 11, 22, 12);

describe("nextClockQueryNow", () => {
  it("stays put while the client clock ticks", () => {
    expect(nextClockQueryNow(T, T + 4 * MIN + 59_000)).toBe(T);
  });

  it("moves to the whole minute once it's five minutes old", () => {
    expect(nextClockQueryNow(T, T + REFRESH_MS + 30_000)).toBe(T + 5 * MIN);
  });

  it("moves as soon as a time the answer depends on has passed", () => {
    expect(nextClockQueryNow(T, T + 2 * MIN + 10_000, [T + 2 * MIN])).toBe(T + 2 * MIN);
    // Already past when the query was sent, or still ahead: no move.
    expect(nextClockQueryNow(T, T + 2 * MIN, [T - MIN, T + 3 * MIN])).toBe(T);
  });
});

describe("toMinute", () => {
  it("rounds down to the minute", () => {
    expect(toMinute(T + 59_999)).toBe(T);
    expect(toMinute(T)).toBe(T);
  });
});

describe("myClockEvents", () => {
  it("lists when clock-in windows open and candidates end", () => {
    const clock: MyClock = {
      me: { name: null },
      open: null,
      candidates: [
        {
          shiftId: "s1" as Id<"shifts">,
          homeId: "h1" as Id<"homes">,
          homeName: "Maple House",
          timezone: "America/Detroit",
          startsAt: T,
          endsAt: T + 480 * MIN,
        },
      ],
      next: { shiftId: "s2" as Id<"shifts">, homeName: "Maple House", timezone: "America/Detroit", startsAt: T + 960 * MIN, endsAt: T + 1440 * MIN },
    };
    expect(myClockEvents(clock)).toEqual([T - 15 * MIN, T + 480 * MIN, T + 945 * MIN]);
    expect(myClockEvents(undefined)).toEqual([]);
  });
});
