"use client";

import { useState } from "react";
import { ClockIcon, EllipsisIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { WeekToolbar } from "@/features/shifts/components/week-toolbar";
import { longDate, shortDate } from "@/features/shifts/lib/shift-format";
import {
  actualRange,
  formatHours,
  groupByDay,
  punchDay,
  punchHours,
  scheduledRange,
  weekTotalText,
} from "../lib/hours-layout";
import { fixFor, fixStatusText, type FixView } from "../lib/fix-status";
import type { MyHours as MyHoursData, MyPunch } from "../types";
import { PunchTags } from "./punch-tags";

interface MyHoursProps {
  // The org week showing (its first day, "YYYY-MM-DD").
  weekStart: string;
  // undefined while loading.
  data: MyHoursData | undefined;
  // Already mapped to words.
  error: string | null;
  onPrevious: () => void;
  onNext: () => void;
  onThisWeek: () => void;
  // The caller's fix requests (punchCorrections.mine); undefined while
  // loading.
  fixes?: { pending: readonly FixView[]; recent: readonly FixView[] };
  // Open "Ask for a fix" for a closed punch.
  onAskFix?: (punch: MyPunch) => void;
  // Take back a pending fix. Rejects with the server error, shown on the row.
  onCancelFix?: (fix: FixView) => Promise<void>;
  toMessage?: (err: unknown) => string;
}

// Staff "My hours" (Time page, Step 8a): the week's punches by day, each
// with what was worked against what was planned, hours as "8 h 6 m" and
// its labels, then the week total. A closed punch has "Ask for a fix"
// behind More options, and shows its fix request's status.
export const MyHours = ({
  weekStart,
  data,
  error,
  onPrevious,
  onNext,
  onThisWeek,
  fixes,
  onAskFix,
  onCancelFix,
  toMessage = () => "Could not do that. Try again.",
}: MyHoursProps) => {
  const days = data === undefined ? [] : groupByDay(data.rows, data.weekStartDate);
  const openCount = data?.rows.filter((p) => p.status === "open").length ?? 0;

  return (
    <div className="max-w-3xl space-y-4">
      <WeekToolbar weekStart={weekStart} onPrevious={onPrevious} onNext={onNext} onThisWeek={onThisWeek} />
      {error !== null ? (
        <FormAlert>{error}</FormAlert>
      ) : data === undefined ? (
        <MyHoursSkeleton />
      ) : days.length === 0 ? (
        <Empty className="min-h-48 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClockIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No hours this week</EmptyTitle>
            <EmptyDescription>When you clock in and out, your time shows here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {data.truncated && (
            <p className="flex items-start gap-1.5 text-xs text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              This week has more punches than can be shown at once, so some are missing here.
            </p>
          )}
          {days.map((day) => (
            <section key={day.date} aria-labelledby={`hours-${day.date}`} className="space-y-1.5">
              <h3
                id={`hours-${day.date}`}
                className="flex items-baseline justify-between gap-3 text-xs font-medium text-muted-foreground"
              >
                <span>
                  <span aria-hidden="true">{shortDate(day.date)}</span>
                  <span className="sr-only">{longDate(day.date)}</span>
                </span>
                <span className="tabular-nums">{formatHours(day.totalMs, "hm")}</span>
              </h3>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {day.punches.map((punch) => (
                  <HoursRow
                    key={punch._id}
                    punch={punch}
                    fix={fixFor(punch._id, fixes)}
                    onAskFix={fixes === undefined ? undefined : onAskFix}
                    onCancelFix={onCancelFix}
                    toMessage={toMessage}
                  />
                ))}
              </ul>
            </section>
          ))}
          <p className="border-t border-border pt-3 text-sm font-semibold tabular-nums">
            {weekTotalText(data.totalMs, openCount)}
          </p>
        </>
      )}
    </div>
  );
};

interface HoursRowProps {
  punch: MyPunch;
  fix: FixView | null;
  onAskFix?: (punch: MyPunch) => void;
  onCancelFix?: (fix: FixView) => Promise<void>;
  toMessage: (err: unknown) => string;
}

const HoursRow = ({ punch, fix, onAskFix, onCancelFix, toMessage }: HoursRowProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scheduled = scheduledRange(punch.shift, punch.timezone);
  const range = actualRange(punch, punch.timezone);
  const pending = fix?.status === "pending";
  // Closed, not already with an admin, nothing asked yet, and under the
  // edit cap (past it only an admin can change the punch).
  const canAsk =
    onAskFix !== undefined && punch.status === "closed" && !punch.reviewNeeded && !punch.editCapReached && !pending;
  const status = fix === null ? null : fixStatusText(fix);

  const cancel = () => {
    if (fix === null || onCancelFix === undefined) return;
    setError(null);
    setBusy(true);
    onCancelFix(fix)
      .catch((err: unknown) => setError(toMessage(err)))
      .finally(() => setBusy(false));
  };

  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 py-0.5 text-sm font-medium break-words tabular-nums">{range}</p>
        <div className="flex shrink-0 items-start gap-1">
          <p className="py-0.5 text-sm tabular-nums">{punchHours(punch, "hm")}</p>
          {canAsk && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    data-fix-more={punch._id}
                    variant="ghost"
                    size="icon"
                    className="-my-2.5 -mr-2 size-11 md:-my-1 md:size-8"
                  >
                    <EllipsisIcon aria-hidden="true" />
                    <span className="sr-only">
                      More options for {shortDate(punchDay(punch, punch.timezone))}, {range}
                    </span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem className="min-h-11 md:min-h-8" onClick={() => onAskFix(punch)}>
                  Ask for a fix
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <p className="text-xs break-words text-muted-foreground tabular-nums">
        {punch.homeName}
        {scheduled !== null && ` · Scheduled ${scheduled}`}
      </p>
      <PunchTags flags={punch} />
      {status !== null && (
        <div className="flex flex-wrap items-center gap-x-3">
          <p className={cn("text-xs", status.tone === "success" ? "text-success" : "text-muted-foreground")}>
            {status.text}
          </p>
          {pending && onCancelFix !== undefined && (
            <Button
              data-fix-cancel={punch._id}
              variant="ghost"
              size="lg"
              className="-ml-2 h-11 md:h-7"
              disabled={busy}
              onClick={cancel}
            >
              {busy ? "Taking back…" : "Take back"}
            </Button>
          )}
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
};

const MyHoursSkeleton = () => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      Loading your hours
    </span>
    {Array.from({ length: 2 }, (_, i) => (
      <div key={i} className="space-y-1.5">
        <Skeleton className="h-3.5 w-24" />
        <div className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3">
          <div className="flex justify-between gap-3">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-14" />
          </div>
          <Skeleton className="h-3 w-48 max-w-full" />
        </div>
      </div>
    ))}
  </div>
);
