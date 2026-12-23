import { describe, expect, it } from "vitest";

import type { PendingInvite } from "@/features/invites/api/use-invites";
import { clockedInWarning, deactivatedNotice, memberName, pendingInviteFor } from "./member-copy";

const invite = { email: "jo@example.com", role: "admin" } as PendingInvite;

describe("memberName", () => {
  it("prefers the name, then the email", () => {
    expect(memberName({ name: "Jo Park", email: "jo@example.com" })).toBe("Jo Park");
    expect(memberName({ name: null, email: "jo@example.com" })).toBe("jo@example.com");
    expect(memberName({ name: null, email: null })).toBe("Unnamed member");
  });
});

describe("deactivatedNotice", () => {
  const jo = { name: "Jo Park", email: "jo@example.com" };

  it("says how many upcoming shifts became open shifts", () => {
    expect(deactivatedNotice(jo, { openedShifts: 0, more: false })).toBe("Jo Park deactivated.");
    expect(deactivatedNotice(jo, { openedShifts: 1, more: false })).toBe(
      "Jo Park deactivated. 1 upcoming shift is now an open shift.",
    );
    expect(deactivatedNotice(jo, { openedShifts: 3, more: false })).toBe(
      "Jo Park deactivated. 3 upcoming shifts are now open shifts.",
    );
  });

  it("adds that more are being opened", () => {
    expect(deactivatedNotice(jo, { openedShifts: 1, more: true })).toBe(
      "Jo Park deactivated. 1 upcoming shift is now an open shift. More are being opened.",
    );
    expect(deactivatedNotice(jo, { openedShifts: 200, more: true })).toBe(
      "Jo Park deactivated. 200 upcoming shifts are now open shifts. More are being opened.",
    );
  });
});

describe("pendingInviteFor", () => {
  it("matches the member's email after normalizing it", () => {
    expect(pendingInviteFor({ email: " Jo@Example.com " }, [invite])).toBe(invite);
  });

  it("finds nothing without an email or a match", () => {
    expect(pendingInviteFor({ email: null }, [invite])).toBeUndefined();
    expect(pendingInviteFor({ email: "kim@example.com" }, [invite])).toBeUndefined();
    expect(pendingInviteFor({ email: "jo@example.com" }, undefined)).toBeUndefined();
  });
});

describe("clockedInWarning", () => {
  const tz = "America/Detroit";
  // 6:58 AM EST on Tue, Dec 22, 2026.
  const clockInAt = Date.UTC(2026, 11, 22, 11, 58);
  const punch = { homeName: "Maple House", clockInAt, timezone: tz };
  const jo = { name: "Jo Park", email: "jo@example.com", isSelf: false };

  it("names the home and time for a clock-in today", () => {
    expect(clockedInWarning(jo, punch, clockInAt + 3 * 3_600_000)).toBe(
      "Jo Park is clocked in at Maple House since 6:58 AM. Deactivating flags this for you to close. Any shift they're clocked in to stays theirs.",
    );
  });

  it("adds the date for an earlier day, in the home's zone", () => {
    // 1:00 AM EST on Wed, Dec 23.
    expect(clockedInWarning(jo, punch, Date.UTC(2026, 11, 23, 6))).toBe(
      "Jo Park is clocked in at Maple House since Tue, Dec 22, 6:58 AM. Deactivating flags this for you to close. Any shift they're clocked in to stays theirs.",
    );
  });

  it("speaks to the caller deactivating themselves", () => {
    expect(clockedInWarning({ ...jo, isSelf: true }, punch, clockInAt)).toBe(
      "You're clocked in at Maple House since 6:58 AM. Deactivating flags this for another admin to close. Any shift you're clocked in to stays yours.",
    );
  });
});
