import { describe, expect, it } from "vitest";

import type { PendingInvite } from "@/features/invites/api/use-invites";
import { deactivatedNotice, memberName, pendingInviteFor } from "./member-copy";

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
