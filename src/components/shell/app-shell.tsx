"use client";

import type { ReactNode } from "react";
import { useSelectedLayoutSegments } from "next/navigation";
import { CalendarClockIcon, CalendarOffIcon } from "lucide-react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useRequestsBadge } from "@/features/requests/api/use-requests-badge";
import { SUB_PAGES, findSubPage, orgPath, subPagePath } from "@/features/orgs/sections";
import { AppHeader } from "./app-header";
import { AppRail } from "./app-rail";
import { MobileNav } from "./mobile-nav";
import { activeNavItem, mobileMenuItemsFor, mobileTabsFor, navItemsFor, type NavItem } from "./nav-items";
import { MAIN_CONTENT_ID, ShellFrame } from "./shell-frame";

// The frame around every /[orgSlug] page: navy rail (tablet and up), header,
// and the tab bar on phones.
export const AppShell = ({ children }: { children: ReactNode }) => {
  const { name, slug, role } = useCurrentOrg();
  const [segment, subSegment] = useSelectedLayoutSegments();
  const badges = useRequestsBadge();

  const items = navItemsFor(role);
  const activeItem = activeNavItem(role, segment);
  const active = activeItem?.section ?? null;
  const subPage = findSubPage(segment, subSegment);
  const toLink = (item: NavItem) => ({
    href: orgPath(slug, item.section),
    label: item.label,
    icon: item.icon,
  });
  // In the account menu for everyone, rail and phone alike: personal
  // pages under My shifts, not worth a rail item or tab.
  const accountLinks = [
    { href: subPagePath(slug, "availability"), label: SUB_PAGES.availability.label, icon: CalendarClockIcon },
    { href: subPagePath(slug, "time-off"), label: SUB_PAGES["time-off"].label, icon: CalendarOffIcon },
  ];
  const menuLinks = [...mobileMenuItemsFor(role).map(toLink), ...accountLinks];
  const railMenuLinks = accountLinks;

  return (
    <>
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to content
      </a>
      <ShellFrame
        rail={
          <AppRail
            orgName={name}
            slug={slug}
            items={items}
            active={active}
            badges={badges}
            menuLinks={railMenuLinks}
          />
        }
        header={
          <AppHeader
            title={subPage ? SUB_PAGES[subPage].label : (activeItem?.label ?? "")}
            orgName={name}
            menuLinks={menuLinks}
            back={
              subPage && activeItem
                ? { href: orgPath(slug, activeItem.section), label: activeItem.label }
                : undefined
            }
          />
        }
        mobileNav={
          <MobileNav
            slug={slug}
            items={mobileTabsFor(role)}
            active={active}
            badges={badges}
          />
        }
      >
        {children}
      </ShellFrame>
    </>
  );
};
