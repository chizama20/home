"use client";

import { BookOpenIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { calendarDate, registerLines } from "../lib/resident-copy";
import type { RegisterRow } from "../types";

interface RegisterListProps {
  homeName: string;
  // Newest admission first, as residents.register returns them.
  rows: readonly RegisterRow[];
  onOpen: (residentId: string) => void;
  // More rows to load (the query paginates).
  onLoadMore?: () => void;
  loadingMore?: boolean;
}

// The home's Resident Register: every stay, newest first, with birth date,
// move-in, and move-out with where they went. A table when its column is
// wide (a container query, so a narrow column or 200% zoom gets rows) and
// stacked rows otherwise; the same data either way.
export const RegisterList = ({ homeName, rows, onOpen, onLoadMore, loadingMore }: RegisterListProps) => {
  if (rows.length === 0) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookOpenIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No one in the register yet</EmptyTitle>
          <EmptyDescription>
            Everyone who lives at {homeName} is listed here, and stays listed after they move out.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="@container space-y-3">
      <table className="hidden w-full rounded-lg border border-border bg-card text-sm @xl:table">
        <caption className="sr-only">Resident register for {homeName}, newest first</caption>
        <thead className="border-b border-border text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 font-medium">Name</th>
            <th scope="col" className="px-4 py-2 font-medium">Born</th>
            <th scope="col" className="px-4 py-2 font-medium">Moved in</th>
            <th scope="col" className="px-4 py-2 font-medium">Left</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => {
            const lines = registerLines(row);
            return (
              <tr key={row.stayId}>
                <td className="px-4 py-2">
                  <button
                    type="button"
                    data-resident-id={row.residentId}
                    onClick={() => onOpen(row.residentId)}
                    className="min-h-11 rounded-md text-left font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {row.name}
                  </button>
                </td>
                <td className="px-4 py-2 text-muted-foreground">{calendarDate(row.dob)}</td>
                <td className="px-4 py-2">{lines.admitted}</td>
                <td className="px-4 py-2">{lines.left}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <ul aria-label={`Resident register for ${homeName}`} className="divide-y divide-border rounded-lg border border-border bg-card @xl:hidden">
        {rows.map((row) => {
          const lines = registerLines(row);
          return (
            <li key={row.stayId}>
              <button
                type="button"
                data-resident-id={row.residentId}
                onClick={() => onOpen(row.residentId)}
                className="block min-h-14 w-full px-4 py-2.5 text-left outline-none first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="block text-sm font-medium">{row.name}</span>
                <span className="block text-xs text-muted-foreground">Born {calendarDate(row.dob)}</span>
                <span className="block text-xs">{lines.admitted}</span>
                <span className="block text-xs">{lines.left}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {onLoadMore && (
        <Button variant="outline" className="h-11 w-full md:h-8" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Show earlier stays"}
        </Button>
      )}
    </div>
  );
};

export const RegisterLoading = () => (
  <div aria-hidden="true" className="space-y-2 rounded-lg border border-border bg-card p-4">
    {[0, 1, 2, 3].map((i) => (
      <Skeleton key={i} className="h-5 w-full" />
    ))}
  </div>
);
