"use client";

import type { MouseEvent } from "react";
import { PlusIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  dayOfMonth,
  formatDuration,
  longDate,
  personName,
  weekdayShort,
} from "../lib/shift-format";
import { Badge } from "@/components/ui/badge";
import type { DayMarks, ShiftWarning } from "../lib/schedule-warnings";
import type { WeekRow, WeekShift } from "../lib/week-layout";
import { ShiftChip } from "./shift-chip";

export type AddTarget = { memberId: Id<"members"> | null; date: string };

interface WeekGridProps {
  caption: string;
  days: readonly string[];
  today: string;
  timeZone: string;
  rows: readonly WeekRow[];
  // Admins: availability and time-off marks per member and day, and the
  // warned shifts with their reason (Steps 7a, 7b). Null / empty for staff.
  markers: CellMarkers;
  shiftWarnings: ReadonlyMap<string, ShiftWarning>;
  // The viewer's row is marked "(you)".
  selfMemberId: Id<"members">;
  // Admins: add and edit. Staff get a read-only grid.
  editable: boolean;
  onAdd: (target: AddTarget, trigger: HTMLElement, cellKey: string) => void;
  onEdit: (shift: WeekShift, trigger: HTMLElement, cellKey: string) => void;
}

export type CellMarkers = ReadonlyMap<string, readonly DayMarks[]> | null;

// A row's marks for one day, if any.
export const marksFor = (markers: CellMarkers, row: Pick<WeekRow, "memberId">, dayIndex: number) =>
  row.memberId === null ? null : (markers?.get(row.memberId)?.[dayIndex] ?? null);

// What a cell shows besides its shifts: time off in any cell; free hours
// only in an empty one (a shift there already says it, with its icon).
const shownMarks = (marks: DayMarks | null, empty: boolean) => ({
  timeOff: marks?.timeOff ?? null,
  free: empty ? (marks?.free ?? null) : null,
});

// The marks spoken after a cell's add button label: ". Not free this day".
export const marksLabel = (marks: DayMarks | null, empty: boolean) => {
  const { timeOff, free } = shownMarks(marks, empty);
  return [timeOff?.spoken, free?.spoken].filter(Boolean).map((t) => `. ${t}`).join("");
};

// Below a cell's shifts, so rows line up: a time-off badge, then muted
// free hours ("Not free", "Free 7a–3p"). `spoken`: say them here too (off
// when the cell's add button already says them).
export const CellMarks = ({
  marks,
  empty,
  spoken,
}: {
  marks: DayMarks | null;
  empty: boolean;
  spoken: boolean;
}) => {
  const { timeOff, free } = shownMarks(marks, empty);
  if (timeOff === null && free === null) return null;
  return (
    <span className="flex flex-col items-start gap-0.5">
      {timeOff !== null && (
        <Badge
          variant={timeOff.kind === "approved" ? "secondary" : "outline"}
          className={cn(
            "h-auto max-w-full whitespace-normal break-words",
            timeOff.kind === "pending" && "border-dashed text-muted-foreground",
          )}
        >
          <span aria-hidden={spoken ? true : undefined}>{timeOff.text}</span>
          {spoken && <span className="sr-only">{timeOff.spoken}</span>}
        </Badge>
      )}
      {free !== null && (
        <span className="line-clamp-2 text-xs break-words text-muted-foreground">
          <span aria-hidden={spoken ? true : undefined}>{free.text}</span>
          {spoken && <span className="sr-only">{free.spoken}</span>}
        </span>
      )}
    </span>
  );
};

// Each cell's add button carries this, so focus can land back on the cell
// after a dialog whose trigger chip has gone (deleted or moved).
export const cellKeyOf = (rowKey: string, dayIndex: number) => `${rowKey}:${dayIndex}`;

export const rowLabel = (row: Pick<WeekRow, "memberId" | "name">) =>
  row.memberId === null ? "Open shift" : personName(row.name);

// Desktop week (md and up): people down the side, the 7 days across, open
// shifts in the top row, like Homebase's scheduler. Scrolls sideways when
// narrower than the 7 columns; the name column stays put.
export const WeekGrid = ({
  caption,
  days,
  today,
  timeZone,
  rows,
  markers,
  shiftWarnings,
  selfMemberId,
  editable,
  onAdd,
  onEdit,
}: WeekGridProps) => (
  <div className="overflow-x-auto rounded-lg border border-border bg-card">
    <table className="w-full min-w-4xl table-fixed border-collapse text-sm">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-44" />
        {days.map((day) => (
          <col key={day} />
        ))}
      </colgroup>
      <thead>
        <tr className="border-b border-border">
          <th
            scope="col"
            className="sticky left-0 z-10 border-r border-border bg-card px-3 py-2 text-left text-xs font-medium text-muted-foreground"
          >
            Person
          </th>
          {days.map((day) => {
            const isToday = day === today;
            return (
              <th
                key={day}
                scope="col"
                aria-current={isToday ? "date" : undefined}
                className={cn(
                  "px-2 py-2 text-left text-xs font-medium",
                  isToday ? "text-primary" : "text-muted-foreground",
                )}
              >
                <span className="sr-only">{longDate(day)}</span>
                <span aria-hidden="true">
                  {weekdayShort(day)}{" "}
                  <span className={cn("tabular-nums", isToday && "font-semibold")}>
                    {dayOfMonth(day)}
                  </span>
                </span>
                {isToday && <span className="sr-only"> (today)</span>}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-b border-border last:border-b-0">
            <th
              scope="row"
              className="sticky left-0 z-10 border-r border-border bg-card px-3 py-2 text-left align-top font-normal"
            >
              <span className="block truncate text-sm font-medium">
                {row.memberId === null ? "Open shifts" : personName(row.name)}
                {row.memberId === selfMemberId && <YouMark />}
              </span>
              <RowSummary row={row} editable={editable} />
            </th>
            {row.cells.map((cell, dayIndex) => {
              const date = days[dayIndex];
              const cellKey = cellKeyOf(row.key, dayIndex);
              const marks = marksFor(markers, row, dayIndex);
              const canAdd = editable && row.active;
              return (
                <td
                  key={date}
                  className="group border-l border-border p-1 align-top first-of-type:border-l-0"
                >
                  <div className="flex min-h-12 flex-col gap-1">
                    {cell.map((entry) => (
                      <ShiftChip
                        key={`${entry.kind}:${entry.shift._id}`}
                        entry={entry}
                        timeZone={timeZone}
                        density="compact"
                        personLabel={rowLabel(row)}
                        warning={shiftWarnings.get(entry.shift._id)}
                        onOpen={
                          editable
                            ? (shift, trigger) => onEdit(shift, trigger, cellKey)
                            : undefined
                        }
                      />
                    ))}
                    <CellMarks marks={marks} empty={cell.length === 0} spoken={!canAdd} />
                    {canAdd && (
                      <button
                        type="button"
                        data-add-cell={cellKey}
                        aria-label={`${addLabel(row, date)}${marksLabel(marks, cell.length === 0)}`}
                        onClick={(e: MouseEvent<HTMLButtonElement>) =>
                          onAdd({ memberId: row.memberId, date }, e.currentTarget, cellKey)
                        }
                        className={cn(
                          "flex w-full items-center justify-center rounded-md text-muted-foreground outline-none transition-[opacity,background-color]",
                          "opacity-0 group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:opacity-100",
                          cell.length === 0 ? "min-h-11 flex-1" : "h-6",
                        )}
                      >
                        <PlusIcon aria-hidden="true" className="size-4" />
                      </button>
                    )}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

// After the viewer's own name in the schedule.
export const YouMark = () => <span className="font-normal text-muted-foreground"> (you)</span>;

// "Add shift for Jo Park on Monday, Dec 22" / "Add open shift on …".
export const addLabel = (row: Pick<WeekRow, "memberId" | "name">, date: string) =>
  row.memberId === null
    ? `Add open shift on ${longDate(date)}`
    : `Add shift for ${personName(row.name)} on ${longDate(date)}`;

const RowSummary = ({ row, editable }: { row: WeekRow; editable: boolean }) => {
  if (row.memberId === null) {
    return row.shiftCount > 0 ? (
      <span className="block text-xs text-muted-foreground tabular-nums">
        {row.shiftCount} this week
      </span>
    ) : null;
  }
  if (!editable) return null;
  return (
    <span className="block text-xs text-muted-foreground tabular-nums">
      {row.scheduledMs > 0 ? formatDuration(row.scheduledMs) : "No shifts"}
      {!row.active && " · Deactivated"}
    </span>
  );
};
