import { describe, expect, it } from "vitest";

import {
  affectedShiftsLead,
  affectedSummary,
  approveTimeOffNote,
  approveTimeOffTitle,
  gapText,
  inboxCount,
  inboxExpiries,
  inboxItems,
  itemRequestIds,
  keepShiftsHint,
  liveInboxItems,
  markSelf,
  timeOffContext,
  timeOffDecideLabel,
  timeOffDecisionText,
  timeOffHeading,
  timeOffLine,
  clockedInShiftsLead,
} from "./inbox";

const HOUR = 3_600_000;

const shiftReq = (id: string, shiftId: string, startsAt: number, kind: "claim" | "drop" = "claim") => ({
  type: "shift" as const,
  _id: id,
  kind,
  shiftId,
  homeName: "Maple House",
  timezone: "America/Detroit",
  startsAt,
  endsAt: startsAt + 8 * HOUR,
});

const timeOff = (id: string, startsAt: number, endsAt: number) => ({
  type: "timeOff" as const,
  _id: id,
  startsAt,
  endsAt,
});

describe("inboxItems", () => {
  it("groups shift requests by shift and keeps time off on its own, soonest first", () => {
    const items = inboxItems([
      shiftReq("r1", "s1", 1 * HOUR),
      timeOff("t1", 2 * HOUR, 30 * HOUR),
      shiftReq("r2", "s1", 1 * HOUR),
      shiftReq("r3", "s2", 3 * HOUR, "drop"),
    ]);
    expect(items.map((i) => i.key)).toEqual(["shift-s1", "timeOff-t1", "shift-s2"]);
    expect(items.flatMap(itemRequestIds)).toEqual(["r1", "r2", "t1", "r3"]);
    const first = items[0];
    expect(first.kind === "shift" && first.group.requests.length).toBe(2);
  });

  it("is empty for an empty inbox", () => {
    expect(inboxItems([])).toEqual([]);
  });
});

describe("the inbox clock", () => {
  const items = [shiftReq("r1", "s1", 10 * HOUR), timeOff("t1", 5 * HOUR, 20 * HOUR)];

  it("drops shift requests at their start and time off at its end", () => {
    expect(liveInboxItems(items, 9 * HOUR).map((i) => i._id)).toEqual(["r1", "t1"]);
    expect(liveInboxItems(items, 10 * HOUR).map((i) => i._id)).toEqual(["t1"]);
    expect(liveInboxItems(items, 20 * HOUR)).toEqual([]);
  });

  it("gives each item's leaving time for the subscription clock", () => {
    expect(inboxExpiries(items)).toEqual([{ startsAt: 10 * HOUR }, { startsAt: 20 * HOUR }]);
  });

  it("counts what it holds", () => {
    expect(inboxCount({ items, truncated: false })).toEqual({ count: 2, more: false });
    expect(inboxCount({ items, truncated: true })).toEqual({ count: 2, more: true });
  });
});

describe("markSelf", () => {
  it("marks the admin's own shift requests and time off", () => {
    const items = [
      { type: "shift" as const, requesterId: "m1" },
      { type: "shift" as const, requesterId: "m2" },
      { type: "timeOff" as const, memberId: "m1" },
    ];
    expect(markSelf(items, "m1").map((i) => i.isSelf)).toEqual([true, false, true]);
  });
});

describe("time-off words", () => {
  const request = { requesterName: "Jo Park", when: "Dec 24–26" };
  const mine = { ...request, isSelf: true };

  it("heads a time-off request with the name first", () => {
    expect(timeOffHeading(request)).toBe("Jo Park · Time off");
    expect(timeOffHeading(mine)).toBe("You · Time off");
    expect(timeOffHeading({ requesterName: null })).toBe("Unnamed member · Time off");
    expect(timeOffContext(request)).toBe("Jo Park · Time off · Dec 24–26");
  });

  it("says when, all day, and what it affects", () => {
    expect(timeOffLine({ when: "Dec 24–26", allDay: true, affectedShiftCount: 2 })).toBe(
      "Dec 24–26 · All day · Affects 2 shifts",
    );
    expect(
      timeOffLine({ when: "Thu, Dec 24, 6:00 PM – 10:00 PM", allDay: false, affectedShiftCount: 0 }),
    ).toBe("Thu, Dec 24, 6:00 PM – 10:00 PM · No shifts affected");
  });

  it("says how many shifts it affects, with 21 as 20+", () => {
    expect(affectedSummary(0)).toBe("No shifts affected");
    expect(affectedSummary(1)).toBe("Affects 1 shift");
    expect(affectedSummary(3)).toBe("Affects 3 shifts");
    expect(affectedSummary(21)).toBe("Affects 20+ shifts");
  });

  it("names the buttons", () => {
    expect(timeOffDecideLabel("approve", request)).toBe("Approve Jo Park's time off Dec 24–26");
    expect(timeOffDecideLabel("deny", request)).toBe("Deny Jo Park's time off Dec 24–26");
    expect(timeOffDecideLabel("approve", mine)).toBe("Approve your time off Dec 24–26");
  });
});

describe("the approve dialog", () => {
  const jo = { requesterName: "Jo Park", when: "Dec 24–26" };
  const mine = { ...jo, isSelf: true };

  it("asks about the request, and says who hears unless it's yours", () => {
    expect(approveTimeOffTitle(jo)).toBe("Approve Jo Park's time off Dec 24–26?");
    expect(approveTimeOffTitle(mine)).toBe("Approve your time off Dec 24–26?");
    expect(approveTimeOffNote(jo)).toBe("Jo Park gets an email with your answer.");
    expect(approveTimeOffNote(mine)).toBeNull();
  });

  it("says what happens to their shifts", () => {
    expect(affectedShiftsLead(0, false, jo)).toBe(
      "Jo Park has no shifts then. Nothing on the schedule changes.",
    );
    expect(affectedShiftsLead(0, false, mine)).toBe(
      "You have no shifts then. Nothing on the schedule changes.",
    );
    expect(affectedShiftsLead(1, false, jo)).toBe("This shift becomes an open shift.");
    expect(affectedShiftsLead(2, false, jo)).toBe("These 2 shifts become open shifts.");
    expect(affectedShiftsLead(1, true, jo)).toBe("This shift stays assigned to Jo Park.");
    expect(affectedShiftsLead(2, true, mine)).toBe("These 2 shifts stay assigned to you.");
    expect(keepShiftsHint(jo)).toBe("Jo Park stays on these shifts. Find cover or change them yourself.");
    expect(keepShiftsHint(mine)).toBe("You stay on these shifts. Find cover or change them yourself.");
  });

  it("warns about a home left with nobody on duty", () => {
    expect(gapText({ homeName: "Maple House", when: "Sat, Dec 26, 7:00 AM – 3:00 PM" })).toBe(
      "Maple House would have no one on duty Sat, Dec 26, 7:00 AM – 3:00 PM.",
    );
  });

  it("confirms the decision with what it did", () => {
    const none = { openedShifts: 0, keptShifts: 0, cancelledClaims: 0 };
    expect(timeOffDecisionText("deny", jo, null)).toBe("Denied Jo Park's time off Dec 24–26.");
    expect(timeOffDecisionText("deny", mine, null)).toBe("Denied your time off Dec 24–26.");
    expect(timeOffDecisionText("approve", jo, none)).toBe("Approved. Jo Park is off Dec 24–26.");
    expect(timeOffDecisionText("approve", mine, none)).toBe("Approved. You're off Dec 24–26.");
    expect(timeOffDecisionText("approve", jo, { ...none, openedShifts: 2, cancelledClaims: 1 })).toBe(
      "Approved. Jo Park is off Dec 24–26. 2 shifts are now open. 1 open shift request was withdrawn.",
    );
    expect(timeOffDecisionText("approve", jo, { ...none, keptShifts: 1 })).toBe(
      "Approved. Jo Park is off Dec 24–26. 1 shift stays assigned to them.",
    );
    expect(timeOffDecisionText("approve", mine, { ...none, keptShifts: 2 })).toBe(
      "Approved. You're off Dec 24–26. 2 shifts stay assigned to you.",
    );
  });
});

describe("clockedInShiftsLead", () => {
  it("says clocked-in shifts stay assigned", () => {
    expect(clockedInShiftsLead(1)).toBe("This shift stays assigned (clocked in).");
    expect(clockedInShiftsLead(2)).toBe("These 2 shifts stay assigned (clocked in).");
  });
});
