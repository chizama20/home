import { describe, expect, test } from "vitest";
import { noticeLink, timeOffNoticeText } from "./notificationText";

describe("timeOffNoticeText", () => {
  const when = "Dec 24–26";
  test("admin kinds name the requester", () => {
    expect(timeOffNoticeText({ kind: "timeOffRequested", requesterName: "Ann", when })).toEqual({
      title: "Time-off request",
      body: "Ann asked for Dec 24–26 off.",
    });
    expect(timeOffNoticeText({ kind: "timeOffCancelled", requesterName: null, when }).body).toBe(
      "Someone cancelled their time off for Dec 24–26.",
    );
  });

  test("approved says what happened to the schedule", () => {
    const decided = (counts: object) =>
      timeOffNoticeText({ kind: "timeOffDecided", outcome: "approved", when, ...counts }).body;
    expect(decided({})).toBe("Your time off Dec 24–26 is approved.");
    expect(decided({ openedShiftCount: 1, cancelledClaimCount: 2 })).toBe(
      "Your time off Dec 24–26 is approved. 1 shift was taken off your schedule. " +
        "Your request for 2 open shifts then was withdrawn.",
    );
    expect(decided({ keptShiftCount: 3 })).toBe(
      "Your time off Dec 24–26 is approved. You're still scheduled for 3 shifts then; talk to your admin.",
    );
  });

  test("the other outcomes", () => {
    const body = (outcome: "denied" | "cancelled" | "expired") =>
      timeOffNoticeText({ kind: "timeOffDecided", outcome, when }).body;
    expect(body("denied")).toBe("Your time off request for Dec 24–26 wasn't approved.");
    expect(body("cancelled")).toBe("An admin cancelled your time off for Dec 24–26.");
    expect(body("expired")).toBe("Your time off request for Dec 24–26 expired without an answer.");
  });
});

describe("noticeLink", () => {
  test("each kind opens its page", () => {
    expect(noticeLink({ kind: "shiftChanged", weekDate: "2026-12-20" }, "acme")).toBe(
      "/acme/my-shifts?week=2026-12-20",
    );
    expect(noticeLink({ kind: "dropRequested" }, "acme")).toBe("/acme/dash/requests");
    expect(noticeLink({ kind: "timeOffRequested" }, "acme")).toBe("/acme/dash/requests");
    expect(noticeLink({ kind: "timeOffCancelled" }, "acme")).toBe("/acme/dash/requests");
    expect(noticeLink({ kind: "timeOffDecided" }, "acme")).toBe("/acme/my-shifts/time-off");
  });
});
