import { describe, expect, it } from "vitest";

import {
  activeNavItem,
  MAX_MOBILE_TABS,
  mobileMenuItemsFor,
  mobileTabsFor,
  navItemsFor,
} from "./nav-items";

const sections = (items: { section: string }[]) => items.map((item) => item.section);
const labels = (items: { label: string }[]) => items.map((item) => item.label);

describe("navigation per role", () => {
  it("gives staff one Shifts tab that opens on their own shifts", () => {
    expect(labels(mobileTabsFor("staff"))).toEqual(["Dash", "Shifts", "Time", "Residents"]);
    expect(sections(mobileTabsFor("staff"))[1]).toBe("my-shifts");
    expect(labels(navItemsFor("staff"))).not.toContain("My shifts");
    expect(sections(navItemsFor("staff"))).not.toContain("open-shifts");
  });

  it("keeps the week builder and My shifts apart for admins", () => {
    expect(sections(navItemsFor("admin")).slice(1, 3)).toEqual(["shifts", "my-shifts"]);
  });

  it("lights the staff Shifts tab on all three of its pages", () => {
    expect(activeNavItem("staff", "my-shifts")?.label).toBe("Shifts");
    expect(activeNavItem("staff", "open-shifts")?.label).toBe("Shifts");
    expect(activeNavItem("staff", "shifts")?.label).toBe("Shifts");
    expect(activeNavItem("staff", "shifts")?.section).toBe("my-shifts");
  });

  it("lights each admin item on its own pages only", () => {
    expect(activeNavItem("admin", "shifts")?.label).toBe("Shifts");
    expect(activeNavItem("admin", "my-shifts")?.label).toBe("My shifts");
    expect(activeNavItem("admin", "open-shifts")?.label).toBe("My shifts");
    expect(activeNavItem("admin", undefined)).toBeNull();
    expect(activeNavItem("staff", "team")).toBeNull();
  });

  it("keeps Team for admins only", () => {
    expect(sections(navItemsFor("staff"))).not.toContain("team");
    expect(sections(navItemsFor("admin"))).toContain("team");
  });

  it("fits the phone tab bar and moves the rest to the account menu", () => {
    for (const role of ["admin", "staff"] as const) {
      const rail = sections(navItemsFor(role));
      const tabs = sections(mobileTabsFor(role));
      const menu = sections(mobileMenuItemsFor(role));
      expect(tabs.length).toBeLessThanOrEqual(MAX_MOBILE_TABS);
      expect([...tabs, ...menu].sort()).toEqual([...rail].sort());
    }
    expect(sections(mobileMenuItemsFor("admin"))).toEqual(["my-shifts", "settings"]);
    expect(sections(mobileMenuItemsFor("staff"))).toEqual(["settings"]);
  });
});
