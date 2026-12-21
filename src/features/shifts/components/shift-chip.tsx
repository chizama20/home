"use client";

import type { MouseEvent } from "react";
import { StickyNoteIcon, TriangleAlertIcon } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { localDateString, localTimeString } from "../../../../convex/lib/localTime";
import {
  clock,
  compactClock,
  formatDuration,
  longDate,
  shiftChipLabel,
  shiftRangeLabel,
  shiftSpokenRange,
} from "../lib/shift-format";
import type { CellEntry, WeekShift } from "../lib/week-layout";

interface ShiftChipProps {
  entry: CellEntry;
  timeZone: string;
  // "compact" in the desktop grid, "full" in the phone day list.
  density: "compact" | "full";
  // Who it's for, for the spoken label ("Open shift" for the open row).
  personLabel: string;
  // Admins: opens the shift to edit. Staff get a read-only chip; one with a
  // note opens a popover to read it (click, tap or Enter).
  onOpen?: (shift: WeekShift, trigger: HTMLElement) => void;
}

// A chip that opens something (edit dialog or note popover).
const interactive =
  "outline-none transition-colors hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50";

// One shift in a day cell. Drafts are dashed (only admins see them); a copy
// that landed on a time that doesn't exist is amber with "Needs a new
// time". A shift still running from an earlier day is a muted "until 7a" /
// "all day" bar so the person reads as busy.
export const ShiftChip = ({ entry, timeZone, density, personLabel, onOpen }: ShiftChipProps) => {
  const { shift } = entry;
  const isStart = entry.kind === "start";
  const isDraft = shift.status === "draft";
  const compact = density === "compact";

  const startDate = localDateString(shift.startsAt, timeZone);
  const spoken = [
    personLabel,
    `${isStart ? "" : "started "}${longDate(startDate)}, ${shiftSpokenRange(shift.startsAt, shift.endsAt, timeZone)}`,
    isDraft && "draft",
    shift.needsNewTime && "needs a new time",
    shift.note !== undefined && "has a note",
  ]
    .filter(Boolean)
    .join(", ");

  const className = cn(
    "flex w-full min-w-0 flex-col items-start gap-0.5 rounded-md border text-left",
    compact ? "px-1.5 py-1 text-xs" : "px-2.5 py-2 text-sm",
    !isStart
      ? "border-transparent bg-muted text-muted-foreground"
      : shift.needsNewTime
        ? "border-warning/60 bg-warning/10 text-foreground"
        : isDraft
          ? "border-dashed border-primary/50 bg-card text-foreground"
          : "border-transparent bg-accent text-accent-foreground",
  );

  const body = (
    <span aria-hidden="true" className="flex w-full min-w-0 flex-col gap-0.5">
      {isStart ? (
        <StartLines shift={shift} timeZone={timeZone} compact={compact} />
      ) : (
        <ContinuedLines entry={entry} timeZone={timeZone} compact={compact} />
      )}
    </span>
  );

  if (onOpen === undefined) {
    if (!isStart || shift.note === undefined) {
      return (
        <div className={className}>
          <span className="sr-only">{spoken}</span>
          {body}
        </div>
      );
    }
    return (
      <Popover>
        <PopoverTrigger className={cn(className, interactive)} aria-label={`${spoken}. Show note`}>
          {body}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64">
          <PopoverHeader>
            <PopoverTitle className="tabular-nums">
              {longDate(startDate)}, {shiftRangeLabel(shift.startsAt, shift.endsAt, timeZone)}
            </PopoverTitle>
            <PopoverDescription className="break-words whitespace-pre-wrap text-foreground">
              {shift.note}
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <button
      type="button"
      className={cn(className, interactive)}
      aria-label={`Edit shift: ${spoken}`}
      onClick={(e: MouseEvent<HTMLButtonElement>) => onOpen(shift, e.currentTarget)}
    >
      {body}
    </button>
  );
};

const StartLines = ({
  shift,
  timeZone,
  compact,
}: {
  shift: WeekShift;
  timeZone: string;
  compact: boolean;
}) => (
  <>
    <span className="flex w-full min-w-0 items-center gap-1">
      <span className="truncate font-medium tabular-nums">
        {compact
          ? shiftChipLabel(shift.startsAt, shift.endsAt, timeZone)
          : shiftRangeLabel(shift.startsAt, shift.endsAt, timeZone)}
      </span>
      {shift.note !== undefined && (
        <StickyNoteIcon className="size-3 shrink-0 text-muted-foreground" />
      )}
    </span>
    {!compact && (
      <span className="text-xs text-muted-foreground">
        {formatDuration(shift.endsAt - shift.startsAt)}
        {shift.status === "draft" && " · Draft"}
      </span>
    )}
    {shift.needsNewTime && (
      <span className="flex items-center gap-1 text-xs font-medium text-warning">
        <TriangleAlertIcon className="size-3 shrink-0" />
        Needs a new time
      </span>
    )}
    {!compact && shift.note !== undefined && (
      <span className="line-clamp-2 text-xs text-muted-foreground">{shift.note}</span>
    )}
  </>
);

const ContinuedLines = ({
  entry,
  timeZone,
  compact,
}: {
  entry: Extract<CellEntry, { kind: "continued" }>;
  timeZone: string;
  compact: boolean;
}) => {
  const end = localTimeString(entry.shift.endsAt, timeZone);
  const until = compact ? `Until ${compactClock(end)}` : `Until ${clock(end)}`;
  return (
    <>
      <span className="truncate font-medium tabular-nums">{entry.endsHere ? until : "All day"}</span>
      <span className="truncate text-xs">
        {entry.fromLastWeek ? "From last week" : "Continued"}
      </span>
    </>
  );
};
