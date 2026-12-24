import { describe, expect, it } from "vitest";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import { fixFor, fixStatusText, type FixView } from "./fix-status";

const TZ = "America/Detroit";
const at = (time: string) => zonedWallToUtc("2026-12-01", time, TZ);

const fix = (extra: Partial<FixView> = {}): FixView => ({
  _id: "f1",
  punchId: "p1",
  timezone: TZ,
  status: "pending",
  punchBefore: { clockInAt: at("07:00"), clockOutAt: at("15:00") },
  requested: { clockInAt: at("06:58"), clockOutAt: at("15:30") },
  applied: null,
  closedBecause: null,
  ...extra,
});

describe("fixFor", () => {
  it("prefers the pending fix, then the newest answer", () => {
    const answered = fix({ _id: "f0", status: "denied" });
    expect(fixFor("p1", { pending: [fix()], recent: [answered] })?._id).toBe("f1");
    expect(fixFor("p1", { pending: [], recent: [answered, fix({ _id: "old", status: "approved" })] })?._id).toBe("f0");
    expect(fixFor("p2", { pending: [fix()], recent: [] })).toBeNull();
    expect(fixFor("p1", undefined)).toBeNull();
  });
});

describe("fixStatusText", () => {
  it("says which day when the asked-for clock-in is on another day", () => {
    const monNight = zonedWallToUtc("2026-11-30", "23:00", TZ);
    expect(fixStatusText(fix({ requested: { clockInAt: monNight, clockOutAt: at("07:00") } })).text).toBe(
      "You asked for Mon, Nov 30, 11:00 PM – Tue 7:00 AM · Waiting for admin",
    );
  });

  it("says each status in words", () => {
    expect(fixStatusText(fix()).text).toBe("You asked for 6:58 AM – 3:30 PM · Waiting for admin");
    expect(fixStatusText(fix({ status: "approved" }))).toEqual({
      text: "Fix approved: 6:58 AM – 3:30 PM",
      tone: "success",
    });
    expect(
      fixStatusText(fix({ status: "approved", applied: { clockInAt: at("07:00"), clockOutAt: at("15:15") } })).text,
    ).toBe("Fix approved with changes: 7:00 AM – 3:15 PM");
    expect(fixStatusText(fix({ status: "denied" })).text).toBe(
      "Fix not approved. Talk to your admin if it's still wrong.",
    );
    expect(fixStatusText(fix({ status: "cancelled" })).text).toBe("You took back your fix request.");
    expect(fixStatusText(fix({ status: "closed", closedBecause: "punchVoided" })).text).toBe(
      "An admin removed this punch, so your fix request closed.",
    );
    expect(fixStatusText(fix({ status: "closed", closedBecause: "punchEdited" })).text).toBe(
      "An admin edited this punch, so your fix request closed.",
    );
  });
});
