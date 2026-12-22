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
import type { WeekRow, WeekShift } from "../lib/week-layout";
import { ShiftChip } from "./shift-chip";

export type AddTarget = { memberId: Id<"members"> | null; date: string };

interface WeekGridProps {
  caption: string;
  days: readonly string[];
  today: string;
  timeZone: string;
  rows: readonly WeekRow[];
  // The viewer's row is marked "(you)".
  selfMemberId: Id<"members">;
  // Admins: add and edit. Staff get a read-only grid.
  editable: boolean;
  onAdd: (target: AddTarget, trigger: HTMLElement, cellKey: string) => void;
  onEdit: (shift: WeekShift, trigger: HTMLElement, cellKey: string) => void;
}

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
                        onOpen={
                          editable
                            ? (shift, trigger) => onEdit(shift, trigger, cellKey)
                            : undefined
                        }
                      />
                    ))}
                    {editable && row.active && (
                      <button
                        type="button"
                        data-add-cell={cellKey}
                        aria-label={addLabel(row, date)}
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
