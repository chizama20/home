"use client";

import { TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { onNowEmptyText, onNowRowText, sortOnNow, type Tone } from "../lib/clock-copy";
import type { WhoIsOn } from "../types";

const TONE_CLASS: Record<Tone, string> = {
  success: "text-success",
  warning: "text-warning",
  muted: "text-muted-foreground",
};

interface OnNowCardProps {
  // null while the homes load (the card shows its skeleton).
  homeName: string | null;
  // undefined while loading.
  whoIsOn: WhoIsOn | undefined;
  // Already mapped to words.
  error: string | null;
}

// Admin Dash: who's on now at the home in the switcher (spec §11a). Each
// row says its state in words (colour only backs them up): missed
// clock-outs and shifts nobody clocked in to first. Red when a shift is
// running and nobody is clocked in (a home always needs someone on duty).
export const OnNowCard = ({ homeName, whoIsOn, error }: OnNowCardProps) => (
  <section aria-labelledby="on-now-heading" className="space-y-2">
    <h2 id="on-now-heading" className="text-sm font-medium">
      {homeName === null ? "On now" : `On now · ${homeName}`}
    </h2>
    {error !== null ? (
      <FormAlert>{error}</FormAlert>
    ) : homeName === null || whoIsOn === undefined ? (
      <OnNowSkeleton />
    ) : (
      <div className="space-y-2">
        {whoIsOn.shiftRunningNobodyIn && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
          >
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {onNowEmptyText(homeName, true)}
          </p>
        )}
        {whoIsOn.rows.length === 0 ? (
          !whoIsOn.shiftRunningNobodyIn && (
            <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
              {onNowEmptyText(homeName, false)}
            </p>
          )
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {sortOnNow(whoIsOn.rows).map((row) => {
              const { status, tone } = onNowRowText(row, whoIsOn.timezone);
              return (
                <li
                  key={`${row.memberId}:${row.state}`}
                  className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <span className="min-w-0 text-sm font-medium break-words">
                    {row.name ?? "Unnamed member"}
                  </span>
                  <span className={cn("text-sm", TONE_CLASS[tone])}>{status}</span>
                </li>
              );
            })}
          </ul>
        )}
        {whoIsOn.truncated && (
          <p className="text-xs text-warning">
            More people are on than can be shown at once, so some are missing here.
          </p>
        )}
      </div>
    )}
  </section>
);

const OnNowSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      Loading who&apos;s on now
    </span>
    {Array.from({ length: 2 }, (_, i) => (
      <div key={i} className="flex justify-between gap-4 px-4 py-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-4 w-36" />
      </div>
    ))}
  </div>
);
