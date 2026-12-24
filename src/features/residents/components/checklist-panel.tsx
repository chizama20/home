"use client";

import { recordRows } from "../lib/compliance-view";
import type { ChecklistRecord } from "../../../../convex/lib/residentCompliance";
import { ToneBadge } from "./resident-badges";

// Admins: what the record still needs and its due dates, each in words with
// a chip ("Missing", "Due soon", "Overdue"). Due dates only apply while a
// resident lives at a home.
export const ChecklistPanel = ({ record, today }: { record: ChecklistRecord; today: string }) => {
  const rows = recordRows(record, today);
  const open = rows.filter((row) => row.chip.label !== "Done").length;
  return (
    <section aria-labelledby="resident-checklist" className="space-y-2">
      <h3 id="resident-checklist" className="text-sm font-semibold">
        Checklist{" "}
        <span className="font-normal text-muted-foreground">
          {open === 0 ? "· Everything is in place" : `· ${open} to do`}
        </span>
      </h3>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
        {rows.map((row) => (
          <li key={row.item} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
            <span className="min-w-0">
              <span className="block font-medium">{row.label}</span>
              {row.text && <span className="block text-xs text-muted-foreground">{row.text}</span>}
            </span>
            <ToneBadge tone={row.chip.tone}>{row.chip.label}</ToneBadge>
          </li>
        ))}
      </ul>
    </section>
  );
};
