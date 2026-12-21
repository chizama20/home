import { describe, expect, it } from "vitest";

import { pickRootRoute } from "./pick-root-route";

describe("pickRootRoute", () => {
  it("goes to the first active org without waiting for ended ones", () => {
    expect(pickRootRoute([{ slug: "maple" }, { slug: "oak" }], undefined)).toEqual({
      kind: "org",
      slug: "maple",
    });
  });

  it("waits for both lists before onboarding or access ended", () => {
    expect(pickRootRoute(undefined, undefined)).toEqual({ kind: "loading" });
    expect(pickRootRoute(undefined, [])).toEqual({ kind: "loading" });
    expect(pickRootRoute([], undefined)).toEqual({ kind: "loading" });
  });

  it("shows access ended when every membership was deactivated", () => {
    expect(pickRootRoute([], [{ name: "Maple Care" }, { name: "Oak AFC" }])).toEqual({
      kind: "accessEnded",
      orgNames: ["Maple Care", "Oak AFC"],
    });
  });

  it("goes to onboarding with no memberships at all", () => {
    expect(pickRootRoute([], [])).toEqual({ kind: "onboarding" });
  });

  it("prefers an active org over ended ones", () => {
    expect(pickRootRoute([{ slug: "oak" }], [{ name: "Maple Care" }])).toEqual({
      kind: "org",
      slug: "oak",
    });
  });
});
