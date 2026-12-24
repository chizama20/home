import { describe, expect, it } from "vitest";

import { pickRootRoute } from "./pick-root-route";

const maple = { orgId: "org-maple", slug: "maple" };
const oak = { orgId: "org-oak", slug: "oak" };

const route = (input: Partial<Parameters<typeof pickRootRoute>[0]>) =>
  pickRootRoute({
    memberships: undefined,
    ended: undefined,
    lastOrgId: null,
    pick: false,
    ...input,
  });

describe("pickRootRoute", () => {
  describe("one active membership", () => {
    it("goes to that org without waiting for ended orgs or the last org", () => {
      expect(route({ memberships: [oak], lastOrgId: undefined })).toEqual({
        kind: "org",
        slug: "oak",
      });
    });

    it("ignores a remembered org that is no longer a membership", () => {
      expect(route({ memberships: [oak], lastOrgId: maple.orgId })).toEqual({
        kind: "org",
        slug: "oak",
      });
    });

    it("skips the picker even when asked for it", () => {
      expect(route({ memberships: [oak], pick: true })).toEqual({ kind: "org", slug: "oak" });
    });

    it("prefers the active org over ended ones", () => {
      expect(route({ memberships: [oak], ended: [{ name: "Maple Care" }] })).toEqual({
        kind: "org",
        slug: "oak",
      });
    });
  });

  describe("several active memberships", () => {
    it("goes to the last org used on this device", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: oak.orgId })).toEqual({
        kind: "org",
        slug: "oak",
      });
    });

    it("goes to a remembered org that isn't approved; its own screen explains", () => {
      for (const status of ["pending", "rejected", "suspended"] as const) {
        const memberships = [
          { ...maple, status: "approved" },
          { ...oak, status },
        ];
        expect(route({ memberships, lastOrgId: oak.orgId })).toEqual({ kind: "org", slug: "oak" });
      }
    });

    it("shows the picker when no org is remembered", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: null })).toEqual({ kind: "picker" });
    });

    it("shows the picker when the remembered org is no longer a membership", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: "org-gone" })).toEqual({
        kind: "picker",
      });
    });

    it("shows the picker when asked for it, even with a remembered org", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: oak.orgId, pick: true })).toEqual({
        kind: "picker",
      });
    });

    it("waits for the remembered org before choosing", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: undefined })).toEqual({
        kind: "loading",
      });
    });

    it("shows the picker straight away when asked, before the last org is read", () => {
      expect(route({ memberships: [maple, oak], lastOrgId: undefined, pick: true })).toEqual({
        kind: "picker",
      });
    });
  });

  describe("no active memberships", () => {
    it("waits for both lists before onboarding or access ended", () => {
      expect(route({})).toEqual({ kind: "loading" });
      expect(route({ ended: [] })).toEqual({ kind: "loading" });
      expect(route({ memberships: [] })).toEqual({ kind: "loading" });
    });

    it("shows access ended when every membership was deactivated", () => {
      expect(
        route({ memberships: [], ended: [{ name: "Maple Care" }, { name: "Oak AFC" }] }),
      ).toEqual({ kind: "accessEnded", orgNames: ["Maple Care", "Oak AFC"] });
    });

    it("goes to onboarding with no memberships at all", () => {
      expect(route({ memberships: [], ended: [] })).toEqual({ kind: "onboarding" });
    });

    it("goes to onboarding when asked for the picker with nothing to pick", () => {
      expect(route({ memberships: [], ended: [], pick: true, lastOrgId: oak.orgId })).toEqual({
        kind: "onboarding",
      });
    });
  });
});
