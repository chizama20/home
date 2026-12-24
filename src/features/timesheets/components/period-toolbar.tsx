"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { periodTitle, TRANSITION_TEXT } from "../lib/timesheet-view";
import type { PeriodInfo } from "../types";

interface PeriodToolbarProps {
  period: Pick<PeriodInfo, "start" | "end" | "transition">;
  // "Twice a month".
  rulesLabel: string;
  onPrevious: () => void;
  onNext: () => void;
  // Back to the most recent period that has ended (the page's default).
  onLatest: () => void;
}

// Which pay period is showing and how to move, like the week toolbar on
// Shifts: arrows, the dates, and "Latest" to jump back. Every control
// stays enabled so focus never drops out from under a keyboard user; a
// period still running reads "In progress" on the page. The page
// announces the new period (its live region outlives this toolbar).
export const PeriodToolbar = ({ period, rulesLabel, onPrevious, onNext, onLatest }: PeriodToolbarProps) => (
  <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex shrink-0 items-center gap-1">
        <Button variant="outline" size="icon" className="size-11 md:size-8" onClick={onPrevious}>
          <ChevronLeftIcon aria-hidden="true" />
          <span className="sr-only">Previous pay period</span>
        </Button>
        <Button variant="outline" size="icon" className="size-11 md:size-8" onClick={onNext}>
          <ChevronRightIcon aria-hidden="true" />
          <span className="sr-only">Next pay period</span>
        </Button>
      </div>
      <h2 className="min-w-0 text-sm font-semibold tabular-nums sm:text-base">
        {periodTitle(period)}
      </h2>
      <span className="text-sm text-muted-foreground">{rulesLabel}</span>
      <Button variant="ghost" size="lg" className="h-11 shrink-0 md:h-8" onClick={onLatest}>
        Latest
      </Button>
    </div>
    {period.transition && <p className="text-xs text-muted-foreground">{TRANSITION_TEXT}</p>}
  </div>
);
