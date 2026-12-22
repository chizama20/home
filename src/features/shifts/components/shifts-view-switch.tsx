"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Skeleton } from "@/components/ui/skeleton";
import { tabsListVariants } from "@/components/ui/tabs";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { cn } from "@/lib/utils";
import { WEEK_PARAM } from "../lib/week-param";

// Staff's Shifts tab has two views, each its own page: their own shifts
// (where the tab opens) and the whole home's published week. Open shifts
// (Step 6c) join here as a third view.
const VIEWS = [
  { section: "my-shifts", label: "My shifts" },
  { section: "shifts", label: "Home schedule" },
] as const;

type View = (typeof VIEWS)[number]["section"];

// Links styled like the Tabs list, since each view is a page (Back works,
// the URL can be shared). The viewed week carries over.
export const ShiftsViewSwitch = ({ current }: { current: View }) => {
  const { slug } = useCurrentOrg();
  const week = useSearchParams().get(WEEK_PARAM);
  const query = week === null ? "" : `?${WEEK_PARAM}=${encodeURIComponent(week)}`;

  return (
    <nav
      aria-label="Shifts views"
      className={cn(tabsListVariants(), "flex h-11 w-full sm:w-fit md:h-8")}
    >
      {VIEWS.map((view) => {
        const active = view.section === current;
        return (
          <Link
            key={view.section}
            href={`${orgPath(slug, view.section)}${query}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-full flex-1 items-center justify-center rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
              active
                ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
                : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
            )}
          >
            {view.label}
          </Link>
        );
      })}
    </nav>
  );
};

// Holds the switch's place while a staff Shifts view loads.
export const ShiftsViewSwitchSkeleton = () => (
  <Skeleton className="h-11 w-full sm:w-64 md:h-8" />
);
