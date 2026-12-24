import {
  CalendarCheckIcon,
  CalendarDaysIcon,
  CalendarPlusIcon,
  ClockIcon,
  HeartHandshakeIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

import type { CurrentOrg } from "@/features/orgs/components/current-org-provider";
import type { OrgSection } from "@/features/orgs/sections";

type Role = CurrentOrg["role"];

export type NavItem = {
  // Where the item links; also its key within a role's rail.
  section: OrgSection;
  // Also the page title in the header and the browser tab.
  label: string;
  icon: LucideIcon;
  // The sections that light this item up (its own, plus any it stands for).
  activeOn: readonly OrgSection[];
};

// A count on a rail item or tab: `text` is what shows ("3", "99+"),
// `label` what screen readers hear after the item's name ("3 pending
// requests").
export type NavBadge = { text: string; label: string };

export type NavBadges = Partial<Record<OrgSection, NavBadge>>;

const item = (section: OrgSection, label: string, icon: LucideIcon): NavItem => ({
  section,
  label,
  icon,
  activeOn: [section],
});

const NAV_ITEMS: Record<OrgSection, NavItem> = {
  dash: item("dash", "Dash", LayoutDashboardIcon),
  shifts: item("shifts", "Shifts", CalendarDaysIcon),
  // Admins reach Open shifts from My shifts, which stays lit there.
  "my-shifts": { ...item("my-shifts", "My shifts", CalendarCheckIcon), activeOn: ["my-shifts", "open-shifts"] },
  "open-shifts": item("open-shifts", "Open shifts", CalendarPlusIcon),
  time: item("time", "Time", ClockIcon),
  residents: item("residents", "Residents", HeartHandshakeIcon),
  team: item("team", "Team", UsersIcon),
  settings: item("settings", "Settings", SettingsIcon),
};

// Staff get one Shifts item that opens on their own shifts (PLAN.md §7:
// "Staff: my shifts, open shifts"); open shifts and the home's week are a
// tap away inside it (ShiftsViewSwitch), and it stays lit on all three.
const STAFF_SHIFTS: NavItem = {
  section: "my-shifts",
  label: "Shifts",
  icon: CalendarDaysIcon,
  activeOn: ["my-shifts", "open-shifts", "shifts"],
};

// Rail order per role (PLAN.md §7). Admins get the week builder, with My
// shifts after it. Hiding admin items is convenience, not security.
const RAIL: Record<Role, readonly NavItem[]> = {
  admin: (["dash", "shifts", "my-shifts", "time", "residents", "team", "settings"] as const).map(
    (s) => NAV_ITEMS[s],
  ),
  staff: [NAV_ITEMS.dash, STAFF_SHIFTS, NAV_ITEMS.time, NAV_ITEMS.residents, NAV_ITEMS.settings],
};

// The phone tab bar holds at most five (PLAN.md §11, Oct 11), by the
// section each rail item links to. Everything else in the rail lives in
// the account menu on phones: Settings for everyone, and My shifts for
// admins.
const TABS: Record<Role, readonly OrgSection[]> = {
  admin: ["dash", "shifts", "time", "residents", "team"],
  staff: ["dash", "my-shifts", "time", "residents"],
};

export const MAX_MOBILE_TABS = 5;

export const navItemsFor = (role: Role): NavItem[] => [...RAIL[role]];

export const mobileTabsFor = (role: Role): NavItem[] =>
  RAIL[role].filter((i) => TABS[role].includes(i.section));

// Rail items that don't fit in the phone tab bar, for the account menu.
export const mobileMenuItemsFor = (role: Role): NavItem[] =>
  RAIL[role].filter((i) => !TABS[role].includes(i.section));

// The rail item lit for a URL segment, or null (e.g. outside the sections).
export const activeNavItem = (role: Role, segment: string | undefined): NavItem | null =>
  RAIL[role].find((i) => (i.activeOn as readonly string[]).includes(segment ?? "")) ?? null;

// A section's own item, for page metadata and section empty states.
export const navItem = (section: OrgSection): NavItem => NAV_ITEMS[section];
