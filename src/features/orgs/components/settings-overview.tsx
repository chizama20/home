"use client";

import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";

import { SectionEmpty } from "@/components/shell/section-empty";
import { SUB_PAGES, subPagePath, type SubPage } from "../sections";
import { useCurrentOrg } from "./current-org-provider";
import { WeekStartSetting } from "./week-start-setting";

const ADMIN_PAGES: readonly { page: SubPage; description: string }[] = [
  { page: "homes", description: "Names, time zones and addresses" },
  { page: "payroll", description: "Pay period for timesheets" },
  { page: "agencies", description: "Who funds residents' care, and rights office numbers" },
];

// The Settings landing page: admins pick an area and set org-wide options
// (the schedule's week start); staff get their profile here in a later step.
export const SettingsOverview = () => {
  const { role, slug } = useCurrentOrg();

  if (role !== "admin") {
    return (
      <SectionEmpty
        section="settings"
        title="No settings yet"
        description="Your profile will be here. To change the theme, open your account menu."
      />
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <nav aria-label="Settings">
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {ADMIN_PAGES.map(({ page, description }) => (
            <li key={page}>
              <Link
                href={subPagePath(slug, page)}
                className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{SUB_PAGES[page].label}</span>
                  <span title={description} className="block truncate text-xs text-muted-foreground">
                    {description}
                  </span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <section aria-labelledby="schedule-settings-heading" className="space-y-2">
        <h2 id="schedule-settings-heading" className="text-sm font-medium">
          Schedule
        </h2>
        <div className="rounded-lg border border-border bg-card">
          <WeekStartSetting />
        </div>
      </section>
      <p className="text-xs text-muted-foreground">
        To change the theme, open your account menu.
      </p>
    </div>
  );
};
