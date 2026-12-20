import { describe, expect, it } from "vitest";

import type { InvitePreview } from "../api/use-invite-preview";
import { pickInviteView, type InviteViewInput } from "./pick-invite-view";

const NOW = 1_800_000_000_000;

const preview: InvitePreview = {
  orgName: "Maple Care",
  role: "staff",
  inviterFirstName: "Dana",
  maskedEmail: "j***@example.com",
  email: "jo@example.com",
  expiresAt: NOW + 60_000,
};

const verified = { email: "jo@example.com", emailVerified: true };

// Signed in with the invited, verified email; nothing clicked yet.
const base: InviteViewInput = {
  preview,
  viewer: verified,
  authLoading: false,
  accepting: null,
  joined: false,
  outcome: null,
  now: NOW,
};

const kindOf = (overrides: Partial<InviteViewInput>) =>
  pickInviteView({ ...base, ...overrides }).kind;

describe("pickInviteView", () => {
  it("offers accept to the invited, verified account", () => {
    expect(pickInviteView(base)).toEqual({
      kind: "accept",
      preview,
      email: "jo@example.com",
      error: null,
    });
  });

  it("shows joining once accepted, even after the preview turns null", () => {
    expect(kindOf({ accepting: "Maple Care", preview: null })).toBe("joining");
    expect(kindOf({ accepting: "Maple Care", joined: true, preview: null })).toBe("joining");
    expect(kindOf({ accepting: "Maple Care", joined: true, preview: undefined })).toBe(
      "joining",
    );
  });

  it("keeps the accept screen while the click is in flight and the preview is live", () => {
    expect(kindOf({ accepting: "Maple Care" })).toBe("accept");
  });

  it("puts joining before already a member", () => {
    expect(
      kindOf({
        accepting: "Maple Care",
        joined: true,
        outcome: { kind: "alreadyMember", orgName: "Maple Care" },
      }),
    ).toBe("joining");
  });

  it("puts already a member before loading and invalid", () => {
    const outcome = { kind: "alreadyMember", orgName: "Maple Care" } as const;
    expect(kindOf({ outcome, preview: undefined })).toBe("alreadyMember");
    expect(kindOf({ outcome, preview: null })).toBe("alreadyMember");
  });

  it("waits for the preview, auth and the user", () => {
    expect(kindOf({ preview: undefined })).toBe("loading");
    expect(kindOf({ authLoading: true })).toBe("loading");
    expect(kindOf({ viewer: undefined })).toBe("loading");
    expect(kindOf({ preview: null, viewer: undefined })).toBe("loading");
  });

  it("shows invalid for a dead link, signed in or out", () => {
    expect(kindOf({ preview: null })).toBe("invalid");
    expect(kindOf({ preview: null, viewer: null })).toBe("invalid");
  });

  it("puts invalid before expired", () => {
    expect(kindOf({ preview: null, outcome: { kind: "notFound" } })).toBe("invalid");
  });

  it("shows expired at the expiry instant, by the client clock", () => {
    expect(kindOf({ now: preview.expiresAt - 1 })).toBe("accept");
    expect(kindOf({ now: preview.expiresAt })).toBe("expired");
  });

  it("puts expired before signed out", () => {
    expect(kindOf({ viewer: null, now: preview.expiresAt + 1 })).toBe("expired");
  });

  it("shows expired when accept says not found but the preview is still live", () => {
    expect(kindOf({ outcome: { kind: "notFound" } })).toBe("expired");
  });

  it("asks a signed-out visitor to sign up or in", () => {
    expect(kindOf({ viewer: null })).toBe("signedOut");
  });

  it("puts other account before unverified", () => {
    expect(
      kindOf({
        preview: { ...preview, email: null },
        viewer: { email: "other@example.com", emailVerified: false },
      }),
    ).toBe("otherAccount");
  });

  it("asks an unverified account to verify", () => {
    expect(kindOf({ viewer: { ...verified, emailVerified: false } })).toBe("unverified");
    expect(kindOf({ outcome: { kind: "unverified" } })).toBe("unverified");
  });

  it("carries an accept error onto the accept screen", () => {
    expect(
      pickInviteView({ ...base, outcome: { kind: "error", message: "Try again." } }),
    ).toMatchObject({ kind: "accept", error: "Try again." });
  });
});
