import { describe, expect, test } from "vitest";
import { coverageGaps } from "./coverage";

const s = (id: string, homeId: string, startsAt: number, endsAt: number, memberId?: string) => ({
  _id: id,
  homeId,
  startsAt,
  endsAt,
  ...(memberId === undefined ? {} : { memberId }),
});

describe("coverageGaps", () => {
  test("the stretch nobody else covers, inside the opened shift", () => {
    const opening = [s("o1", "h1", 0, 100, "ann")];
    const home = [...opening, s("c1", "h1", 0, 40, "bea"), s("c2", "h1", 70, 200, "cal")];
    expect(coverageGaps(opening, home)).toEqual([{ homeId: "h1", startsAt: 40, endsAt: 70 }]);
  });

  test("open shifts don't cover; fully covered means no gap", () => {
    const opening = [s("o1", "h1", 0, 100, "ann")];
    expect(coverageGaps(opening, [s("x", "h1", 0, 100)])).toEqual([{ homeId: "h1", startsAt: 0, endsAt: 100 }]);
    expect(coverageGaps(opening, [s("c", "h1", -10, 110, "bea")])).toEqual([]);
  });

  test("back-to-back opened shifts merge; other homes don't cover", () => {
    const opening = [s("o1", "h1", 0, 100, "ann"), s("o2", "h1", 100, 200, "ann"), s("o3", "h2", 0, 50, "ann")];
    const home = [s("c", "h2", 0, 50, "bea"), s("elsewhere", "h2", 0, 200, "cal")];
    expect(coverageGaps(opening, home)).toEqual([{ homeId: "h1", startsAt: 0, endsAt: 200 }]);
  });

  test("two overlapping covers leave only what neither covers", () => {
    const opening = [s("o1", "h1", 0, 100, "ann")];
    const home = [s("c1", "h1", 10, 50, "bea"), s("c2", "h1", 30, 60, "cal")];
    expect(coverageGaps(opening, home)).toEqual([
      { homeId: "h1", startsAt: 0, endsAt: 10 },
      { homeId: "h1", startsAt: 60, endsAt: 100 },
    ]);
  });

  test("another opened shift doesn't count as cover", () => {
    const opening = [s("o1", "h1", 0, 100, "ann"), s("o2", "h1", 50, 150, "ann")];
    expect(coverageGaps(opening, opening)).toEqual([{ homeId: "h1", startsAt: 0, endsAt: 150 }]);
  });
});
