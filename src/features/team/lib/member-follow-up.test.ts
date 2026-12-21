import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { memberChangeFollowUp } from "./member-follow-up";

const home = (archived: boolean) => ({
  _id: "home1" as Id<"homes">,
  name: "Merritt",
  archived,
});

const admin = { isSelf: false, role: "admin" as const, primaryHome: home(false) };
const staff = { isSelf: false, role: "staff" as const, primaryHome: home(false) };

describe("memberChangeFollowUp", () => {
  it("sends a self-deactivated admin to /", () => {
    expect(memberChangeFollowUp({ ...admin, isSelf: true }, { kind: "deactivate" })).toBe(
      "leaveOrg",
    );
  });

  it("stays after deactivating someone else", () => {
    expect(memberChangeFollowUp(staff, { kind: "deactivate" })).toBe("none");
  });

  it("sends a self-demoted admin to Dash, home or not", () => {
    const self = { ...admin, isSelf: true };
    expect(memberChangeFollowUp(self, { kind: "setRole", role: "staff" })).toBe("staffDash");
    expect(
      memberChangeFollowUp({ ...self, primaryHome: null }, { kind: "setRole", role: "staff" }),
    ).toBe("staffDash");
  });

  it("prompts for a home after demoting an admin without one", () => {
    const demote = { kind: "setRole", role: "staff" } as const;
    expect(memberChangeFollowUp({ ...admin, primaryHome: null }, demote)).toBe(
      "promptPrimaryHome",
    );
    expect(memberChangeFollowUp({ ...admin, primaryHome: home(true) }, demote)).toBe(
      "promptPrimaryHome",
    );
    expect(memberChangeFollowUp(admin, demote)).toBe("none");
  });

  it("does nothing more for a promotion or an unchanged role", () => {
    expect(
      memberChangeFollowUp({ ...staff, primaryHome: null }, { kind: "setRole", role: "admin" }),
    ).toBe("none");
    expect(
      memberChangeFollowUp({ ...admin, isSelf: true }, { kind: "setRole", role: "admin" }),
    ).toBe("none");
  });

  it("prompts for a home after reactivating staff without an active one", () => {
    const reactivate = { kind: "reactivate" } as const;
    expect(memberChangeFollowUp({ ...staff, primaryHome: null }, reactivate)).toBe(
      "promptPrimaryHome",
    );
    expect(memberChangeFollowUp({ ...staff, primaryHome: home(true) }, reactivate)).toBe(
      "promptPrimaryHome",
    );
    expect(memberChangeFollowUp(staff, reactivate)).toBe("none");
  });

  it("prompts after reactivating an admin only when their home was cleared", () => {
    const reactivate = { kind: "reactivate" } as const;
    expect(memberChangeFollowUp({ ...admin, primaryHome: home(true) }, reactivate)).toBe(
      "promptPrimaryHome",
    );
    expect(memberChangeFollowUp({ ...admin, primaryHome: null }, reactivate)).toBe("none");
  });
});
