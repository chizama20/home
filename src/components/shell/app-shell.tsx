"use client";

import type { ReactNode } from "react";
import { useSelectedLayoutSegments } from "next/navigation";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { SUB_PAGES, findSubPage, orgPath } from "@/features/orgs/sections";
import { AppHeader } from "./app-header";
import { AppRail } from "./app-rail";
import { MobileNav } from "./mobile-nav";
import { activeNavItem, mobileMenuItemsFor, mobileTabsFor, navItemsFor } from "./nav-items";
import { MAIN_CONTENT_ID, ShellFrame } from "./shell-frame";

// The frame around every /[orgSlug] page: navy rail (tablet and up), header,
// and the tab bar on phones.
export const AppShell = ({ children }: { children: ReactNode }) => {
  const { name, slug, role } = useCurrentOrg();
  const [segment, subSegment] = useSelectedLayoutSegments();

  const items = navItemsFor(role);
  const activeItem = activeNavItem(role, segment);
  const active = activeItem?.section ?? null;
  const subPage = findSubPage(segment, subSegment);
  const menuLinks = mobileMenuItemsFor(role).map((item) => ({
    href: orgPath(slug, item.section),
    label: item.label,
    icon: item.icon,
  }));

  return (
    <>
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to content
      </a>
      <ShellFrame
        rail={<AppRail orgName={name} slug={slug} items={items} active={active} />}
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
          />
        }
      >
        {children}
      </ShellFrame>
    </>
  );
};
