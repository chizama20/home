"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { accessLine } from "../lib/resident-copy";
import type { ResidentAccessRow } from "../types";

interface RecentAccessProps {
  rows: readonly Pick<ResidentAccessRow, "accessId" | "at" | "memberName" | "kind">[];
  now: number;
  // The admin's zone, for "Today 2:14 PM".
  timeZone: string;
}

// Admins: who opened this resident's record, newest first. "Viewed by
// Jane D. · Today 2:14 PM". Every open is logged before the data is read.
export const RecentAccess = ({ rows, now, timeZone }: RecentAccessProps) => {
  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
        No access recorded yet. Each time someone opens this record, it shows here.
      </p>
    );
  }
  return (
    <ul aria-label="Recent access" className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
      {rows.map((row) => (
        <li key={row.accessId} className="px-4 py-2.5">
          {accessLine(row, now, timeZone)}
        </li>
      ))}
    </ul>
  );
};

export const RecentAccessLoading = () => (
  <div aria-hidden="true" className="space-y-2 rounded-lg border border-border bg-card p-4">
    {[0, 1, 2].map((i) => (
      <Skeleton key={i} className="h-4 w-full" />
    ))}
  </div>
);
