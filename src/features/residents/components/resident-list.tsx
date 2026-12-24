"use client";

import { ChevronRightIcon, UsersIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formsDueBadge } from "../lib/compliance-view";
import { listBadges, listDetail, listName } from "../lib/resident-copy";
import type { ResidentListRow } from "../types";
import { ToneBadge } from "./resident-badges";

interface ResidentListProps {
  homeName: string;
  rows: readonly ResidentListRow[];
  // The home's local date, for ages.
  today: string;
  isAdmin: boolean;
  // The open resident (wide screens show the face sheet beside the list).
  openId: string | null;
  onOpen: (residentId: string) => void;
  // Admins: the "Add resident" button, shown in the empty state too.
  addAction?: ReactNode;
  // Admins: forms due per resident (the amber "2 forms due" badge).
  formsDue?: ReadonlyMap<string, number>;
}

// The residents living at one home, by the name they go by. One tap opens
// the face sheet. Each row: "Tess Person", "82 · Room 3", and a badge only
// when it matters (red DNR, amber Allergies, amber "2 forms due" for
// admins). Never the birth date.
export const ResidentList = ({ homeName, rows, today, isAdmin, openId, onOpen, addAction, formsDue }: ResidentListProps) => {
  if (rows.length === 0) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{isAdmin ? "Add your first resident" : `No residents at ${homeName} yet.`}</EmptyTitle>
          <EmptyDescription>
            {isAdmin
              ? `Staff at ${homeName} see each resident's face sheet: DNR, allergies, diet, mobility and who to call.`
              : "An admin adds residents. Their face sheets show up here."}
          </EmptyDescription>
        </EmptyHeader>
        {isAdmin && addAction}
      </Empty>
    );
  }

  return (
    <ul aria-label={`Residents at ${homeName}`} className="divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map((row) => {
        const open = row.residentId === openId;
        const due = formsDue?.get(row.residentId) ?? 0;
        return (
          <li key={row.residentId}>
            <button
              type="button"
              data-resident-id={row.residentId}
              aria-current={open ? "true" : undefined}
              onClick={() => onOpen(row.residentId)}
              className={cn(
                "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50",
                open && "bg-muted",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium break-words">{listName(row)}</span>
                <span className="block text-xs text-muted-foreground">{listDetail(row, today)}</span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1">
                {listBadges(row).map((badge) => (
                  <ToneBadge key={badge.label} tone={badge.tone}>
                    {badge.label}
                  </ToneBadge>
                ))}
                {due > 0 && <ToneBadge tone="warning">{formsDueBadge(due)}</ToneBadge>}
              </span>
              <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export const ResidentListLoading = () => (
  <ul aria-hidden="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    {[0, 1, 2, 3].map((i) => (
      <li key={i} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
        <span className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-20" />
        </span>
        <Skeleton className="h-5 w-10" />
      </li>
    ))}
  </ul>
);
