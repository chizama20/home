"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Skeleton } from "@/components/ui/skeleton";
import { tabsListVariants } from "@/components/ui/tabs";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { cn } from "@/lib/utils";
import { WEEK_PARAM } from "../lib/week-param";

// The views of a member's shifts, each its own page. Staff: their own
// shifts (where the Shifts tab opens), open shifts at every home, and the
// home's published week. Admins build the week on their own Shifts page,
// so theirs is My shifts and Open shifts only.
const VIEWS = [
  { section: "my-shifts", label: "My shifts", week: true },
  { section: "open-shifts", label: "Open shifts", week: false },
  { section: "shifts", label: "Home schedule", week: true },
] as const;

type View = (typeof VIEWS)[number]["section"];

const viewsFor = (role: "admin" | "staff") =>
  role === "admin" ? VIEWS.filter((view) => view.section !== "shifts") : VIEWS;

// Links styled like the Tabs list, since each view is a page (Back works,
// the URL can be shared). The viewed week carries over between the week
// views.
export const ShiftsViewSwitch = ({ current }: { current: View }) => {
  const { slug, role } = useCurrentOrg();
  const week = useSearchParams().get(WEEK_PARAM);
  const query = week === null ? "" : `?${WEEK_PARAM}=${encodeURIComponent(week)}`;

  return (
    <nav
      aria-label="Shifts views"
      className={cn(tabsListVariants(), "flex h-11 w-full sm:w-fit md:h-8")}
    >
      {viewsFor(role).map((view) => {
        const active = view.section === current;
        return (
          <Link
            key={view.section}
            href={`${orgPath(slug, view.section)}${view.week ? query : ""}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center justify-center rounded-md border border-transparent px-1 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:px-3",
              active
                ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
                : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
            )}
          >
            <span className="truncate" title={view.label}>{view.label}</span>
          </Link>
        );
      })}
    </nav>
  );
};

// Holds the switch's place while a Shifts view loads.
export const ShiftsViewSwitchSkeleton = () => {
  const { role } = useCurrentOrg();
  return <Skeleton className={cn("h-11 w-full md:h-8", role === "admin" ? "sm:w-56" : "sm:w-80")} />;
};
