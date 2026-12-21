import { describe, expect, it } from "vitest";

import type { PendingInvite } from "@/features/invites/api/use-invites";
import { memberName, pendingInviteFor } from "./member-copy";

const invite = { email: "jo@example.com", role: "admin" } as PendingInvite;

describe("memberName", () => {
  it("prefers the name, then the email", () => {
    expect(memberName({ name: "Jo Park", email: "jo@example.com" })).toBe("Jo Park");
    expect(memberName({ name: null, email: "jo@example.com" })).toBe("jo@example.com");
    expect(memberName({ name: null, email: null })).toBe("Unnamed member");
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
