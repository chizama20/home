"use client";

import type { ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { weekRangeLabel } from "../lib/shift-format";

interface WeekToolbarProps {
  weekStart: string;
  onPrevious: () => void;
  onNext: () => void;
  onThisWeek: () => void;
  // Admin actions on the right (Copy last week, Add shift, Publish). They
  // wrap onto their own line on phones.
  actions?: ReactNode;
}

// Which week is showing and how to move: previous / next arrows, the week's
// dates, and "This week" to jump back. Used by Shifts and My shifts. Every control stays enabled, so
// focus never drops out from under a keyboard user.
export const WeekToolbar = ({
  weekStart,
  onPrevious,
  onNext,
  onThisWeek,
  actions,
}: WeekToolbarProps) => (
  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
    <div className="flex min-w-0 items-center gap-2">
      <div className="flex shrink-0 items-center gap-1">
        <Button variant="outline" size="icon" className="size-11 md:size-8" onClick={onPrevious}>
          <ChevronLeftIcon aria-hidden="true" />
          <span className="sr-only">Previous week</span>
        </Button>
        <Button variant="outline" size="icon" className="size-11 md:size-8" onClick={onNext}>
          <ChevronRightIcon aria-hidden="true" />
          <span className="sr-only">Next week</span>
        </Button>
      </div>
      <h2 aria-live="polite" className="min-w-0 text-sm font-semibold tabular-nums sm:text-base">
        {weekRangeLabel(weekStart)}
      </h2>
      <Button
        variant="ghost"
        size="lg"
        className="h-11 shrink-0 md:h-8"
        onClick={onThisWeek}
      >
        This week
      </Button>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
