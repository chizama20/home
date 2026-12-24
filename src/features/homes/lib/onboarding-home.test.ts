import { describe, expect, it } from "vitest";

import { onboardingHomePath, pickOnboardingOrg } from "./onboarding-home";

const adminOf = (slug: string, status: "pending" | "approved" | "rejected" | "suspended" = "approved") =>
  ({ slug, role: "admin", status }) as const;
const staffOf = (slug: string) => ({ slug, role: "staff", status: "approved" }) as const;

describe("pickOnboardingOrg", () => {
  it("waits for memberships", () => {
    expect(pickOnboardingOrg(undefined, "maple")).toEqual({ kind: "loading" });
  });

  it("uses the requested org when the person is its admin and it is approved", () => {
    expect(pickOnboardingOrg([adminOf("maple"), adminOf("oak")], "oak")).toEqual({
      kind: "org",
      slug: "oak",
    });
  });

  it("falls back to the single approved admin org without a slug", () => {
    expect(pickOnboardingOrg([staffOf("maple"), adminOf("oak")], undefined)).toEqual({
      kind: "org",
      slug: "oak",
    });
  });

  it("sends an explicit slug that doesn't qualify back to /, even with one obvious org", () => {
    const memberships = [staffOf("maple"), adminOf("oak"), adminOf("pine", "pending")];
    for (const slug of ["maple", "pine", "elsewhere", ""]) {
      expect(pickOnboardingOrg(memberships, slug)).toEqual({ kind: "root" });
    }
  });

  it("refuses to guess between several approved admin orgs", () => {
    expect(pickOnboardingOrg([adminOf("maple"), adminOf("oak")], undefined)).toEqual({
      kind: "root",
    });
    expect(pickOnboardingOrg([adminOf("maple"), adminOf("oak")], "elsewhere")).toEqual({
      kind: "root",
    });
  });

  it("sends anyone without an approved admin org back to /", () => {
    expect(pickOnboardingOrg([], "maple")).toEqual({ kind: "root" });
    expect(pickOnboardingOrg([staffOf("maple")], "maple")).toEqual({ kind: "root" });
    expect(
      pickOnboardingOrg([adminOf("maple", "rejected"), adminOf("oak", "suspended")], "maple"),
    ).toEqual({ kind: "root" });
  });
});

describe("onboardingHomePath", () => {
  it("passes the org as ?org=", () => {
    expect(onboardingHomePath("maple-care")).toBe("/onboarding/home?org=maple-care");
  });
});
