import { describe, expect, it } from "vitest";

import { invitePath, inviteTokenFromPath } from "./invite-path";

const TOKEN = "a".repeat(40) + "_-Z";

describe("inviteTokenFromPath", () => {
  it("reads the token from an invite path", () => {
    expect(inviteTokenFromPath(invitePath(TOKEN))).toBe(TOKEN);
  });

  it("ignores other paths and malformed tokens", () => {
    expect(inviteTokenFromPath(undefined)).toBeNull();
    expect(inviteTokenFromPath("/")).toBeNull();
    expect(inviteTokenFromPath("/invite/short")).toBeNull();
    expect(inviteTokenFromPath(`/invite/${TOKEN}/extra`)).toBeNull();
    expect(inviteTokenFromPath(`/invite/${TOKEN}?x=1`)).toBeNull();
    expect(inviteTokenFromPath(`/x/invite/${TOKEN}`)).toBeNull();
  });
});
