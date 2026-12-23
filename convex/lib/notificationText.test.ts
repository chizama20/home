import { describe, expect, test } from "vitest";
import { zonedWallToUtc } from "./localTime";
import { noticeLink, punchNoticeText, timeOffNoticeText } from "./notificationText";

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
    expect(noticeLink({ kind: "missedClockOut" }, "acme")).toBe("/acme/dash");
    expect(noticeLink({ kind: "missedClockOutAlert" }, "acme")).toBe("/acme/dash/requests");
    expect(noticeLink({ kind: "correctionRequested" }, "acme")).toBe("/acme/dash/requests");
    expect(noticeLink({ kind: "punchEdited", weekDate: "2026-12-13" }, "acme")).toBe("/acme/time?week=2026-12-13");
    expect(noticeLink({ kind: "correctionDecided", weekDate: "2026-12-13" }, "acme")).toBe(
      "/acme/time?week=2026-12-13",
    );
  });
});

describe("punchNoticeText", () => {
  const home = { name: "Merritt", timezone: "America/Detroit" };
  const clockInAt = zonedWallToUtc("2026-12-15", "07:00", home.timezone);
  test("the person and the admins' alert", () => {
    expect(punchNoticeText({ kind: "missedClockOut", clockInAt }, home)).toEqual({
      title: "Still clocked in",
      body: "You're still clocked in at Merritt since Tue 7:00 AM. Clock out, or tell us when you left.",
    });
    expect(
      punchNoticeText(
        {
          kind: "missedClockOutAlert",
          subjectName: "Jane Doe",
          clockInAt,
          shiftEndsAt: zonedWallToUtc("2026-12-15", "15:00", home.timezone),
        },
        home,
      ).body,
    ).toBe("Jane Doe is still clocked in at Merritt since Tue 7:00 AM (shift ended 3:00 PM).");
    expect(
      punchNoticeText({ kind: "missedClockOutAlert", subjectName: null, clockInAt }, home).body,
    ).toBe("Someone is still clocked in at Merritt since Tue 7:00 AM.");
    // An overnight shift that ended the next day names that day.
    expect(
      punchNoticeText(
        {
          kind: "missedClockOutAlert",
          subjectName: "Jane Doe",
          clockInAt,
          shiftEndsAt: zonedWallToUtc("2026-12-16", "07:00", home.timezone),
        },
        home,
      ).body,
    ).toBe("Jane Doe is still clocked in at Merritt since Tue 7:00 AM (shift ended Wed 7:00 AM).");
  });
});

describe("8b punch notices", () => {
  const home = { name: "Merritt", timezone: "America/Detroit" };
  const clockInAt = zonedWallToUtc("2026-12-01", "06:58", home.timezone);
  const clockOutAt = zonedWallToUtc("2026-12-01", "15:40", home.timezone);
  const body = (fields: Parameters<typeof punchNoticeText>[0]) => punchNoticeText(fields, home).body;
  test("punchEdited, correctionRequested, correctionDecided", () => {
    expect(body({ kind: "punchEdited", action: "edited", clockInAt, clockOutAt })).toBe(
      "An admin changed your hours for Tue, Dec 1 at Merritt: 6:58 AM – 3:40 PM.",
    );
    expect(body({ kind: "punchEdited", action: "checked", clockInAt, clockOutAt })).toBe(
      "An admin checked your hours for Tue, Dec 1 at Merritt: 6:58 AM – 3:40 PM.",
    );
    expect(body({ kind: "punchEdited", action: "edited", clockInAt })).toBe(
      "An admin changed your hours for Tue, Dec 1 at Merritt: from 6:58 AM.",
    );
    expect(body({ kind: "punchEdited", action: "voided", clockInAt, clockOutAt })).toBe(
      "An admin removed your clock-in for Tue, Dec 1 at Merritt.",
    );
    expect(body({ kind: "correctionRequested", subjectName: "Jane Doe", clockInAt })).toBe(
      "Jane Doe asked to fix their hours for Tue, Dec 1 at Merritt.",
    );
    expect(body({ kind: "correctionDecided", outcome: "approved", clockInAt, clockOutAt })).toBe(
      "Your hours for Tue, Dec 1 at Merritt were approved: 6:58 AM – 3:40 PM.",
    );
    expect(body({ kind: "correctionDecided", outcome: "changed", clockInAt, clockOutAt })).toBe(
      "Your hours for Tue, Dec 1 at Merritt were set to 6:58 AM – 3:40 PM by an admin.",
    );
    expect(body({ kind: "correctionDecided", outcome: "denied", clockInAt })).toBe(
      "Your fix for Tue, Dec 1 at Merritt wasn't approved.",
    );
    expect(body({ kind: "correctionDecided", outcome: "closed", clockInAt })).toBe(
      "Your fix for Tue, Dec 1 at Merritt was closed because an admin changed that punch.",
    );
  });
});
