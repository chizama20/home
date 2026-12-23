"use client";

import { useState, type MouseEvent } from "react";
import { ChevronDownIcon, PlusIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import { dayOfMonth, formatDuration, longDate, personName, weekdayShort } from "../lib/shift-format";
import type { ShiftWarning } from "../lib/schedule-warnings";
import type { WeekRow, WeekShift } from "../lib/week-layout";
import { ShiftChip } from "./shift-chip";
import {
  addLabel,
  cellKeyOf,
  CellMarks,
  marksFor,
  marksLabel,
  rowLabel,
  YouMark,
  type AddTarget,
  type CellMarkers,
} from "./week-grid";

interface WeekDayListProps {
  days: readonly string[];
  today: string;
  timeZone: string;
  rows: readonly WeekRow[];
  // Admins: availability and time-off marks, and warned shifts (see
  // WeekGrid).
  markers: CellMarkers;
  shiftWarnings: ReadonlyMap<string, ShiftWarning>;
  selectedDay: number;
  onSelectDay: (dayIndex: number) => void;
  // The viewer's row is marked "(you)".
  selfMemberId: Id<"members">;
  editable: boolean;
  onAdd: (target: AddTarget, trigger: HTMLElement, cellKey: string) => void;
  onEdit: (shift: WeekShift, trigger: HTMLElement, cellKey: string) => void;
}

// Phones: a strip of the 7 days, then the chosen day's shifts grouped by
// person. Admins see open shifts and the people working that day first,
// then everyone else (with + to add) behind "Not scheduled (N)", collapsed
// by default; staff see only the people working that day.
export const WeekDayList = ({
  days,
  today,
  timeZone,
  rows,
  markers,
  shiftWarnings,
  selectedDay,
  onSelectDay,
  selfMemberId,
  editable,
  onAdd,
  onEdit,
}: WeekDayListProps) => {
  const [showUnscheduled, setShowUnscheduled] = useState(false);

  const renderRow = (row: WeekRow, day: string, dayIndex: number) => {
    const cell = row.cells[dayIndex];
    const cellKey = cellKeyOf(row.key, dayIndex);
    const marks = marksFor(markers, row, dayIndex);
    const canAdd = editable && row.active;
    return (
      <li key={row.key} className="flex items-start gap-2 py-3 pr-2 pl-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="flex items-baseline gap-2">
            <span className="min-w-0 text-sm font-medium break-words">
              {row.memberId === null ? "Open shifts" : personName(row.name)}
              {row.memberId === selfMemberId && <YouMark />}
            </span>
            {editable && row.memberId !== null && row.scheduledMs > 0 && (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatDuration(row.scheduledMs)} this week
              </span>
            )}
          </p>
          {cell.length === 0 ? (
            <p className="text-xs text-muted-foreground">No shift</p>
          ) : (
            cell.map((entry) => (
              <ShiftChip
                key={`${entry.kind}:${entry.shift._id}`}
                entry={entry}
                timeZone={timeZone}
                density="full"
                personLabel={rowLabel(row)}
                warning={shiftWarnings.get(entry.shift._id)}
                onOpen={editable ? (shift, trigger) => onEdit(shift, trigger, cellKey) : undefined}
              />
            ))
          )}
          <CellMarks marks={marks} empty={cell.length === 0} spoken={!canAdd} />
        </div>
        {canAdd && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            data-add-cell={cellKey}
            aria-label={`${addLabel(row, day)}${marksLabel(marks, cell.length === 0)}`}
            onClick={(e: MouseEvent<HTMLButtonElement>) =>
              onAdd({ memberId: row.memberId, date: day }, e.currentTarget, cellKey)
            }
          >
            <PlusIcon aria-hidden="true" />
          </Button>
        )}
      </li>
    );
  };

  return (
    <Tabs value={selectedDay} onValueChange={(value: number) => onSelectDay(value)}>
      <TabsList aria-label="Day" className="grid w-full grid-cols-7 group-data-horizontal/tabs:h-14">
        {days.map((day, dayIndex) => {
          const count = rows.reduce((sum, row) => sum + row.cells[dayIndex].length, 0);
          return (
            <TabsTrigger
              key={day}
              value={dayIndex}
              aria-label={`${longDate(day)}${day === today ? " (today)" : ""}, ${count} ${count === 1 ? "shift" : "shifts"}`}
              className="h-full flex-col gap-0 px-0"
            >
              <span className={cn("text-xs font-normal", day === today && "text-primary")}>
                {weekdayShort(day)}
              </span>
              <span className={cn("text-sm tabular-nums", day === today && "font-semibold text-primary")}>
                {dayOfMonth(day)}
              </span>
            </TabsTrigger>
          );
        })}
      </TabsList>
      {days.map((day, dayIndex) => {
        const scheduled = rows.filter(
          (row) => row.cells[dayIndex].length > 0 || (editable && row.memberId === null),
        );
        const unscheduled = editable
          ? rows.filter(
              (row) => row.memberId !== null && row.active && row.cells[dayIndex].length === 0,
            )
          : [];
        const groupId = `unscheduled-${dayIndex}`;
        return (
          <TabsContent key={day} value={dayIndex} className="space-y-2 pt-1">
            <h3 className="sr-only">{longDate(day)}</h3>
            {scheduled.length === 0 && unscheduled.length === 0 ? (
              <p className="rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
                {editable ? "No shifts" : "No published shifts"} on {longDate(day)}.
              </p>
            ) : (
              scheduled.length > 0 && (
                <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                  {scheduled.map((row) => renderRow(row, day, dayIndex))}
                </ul>
              )
            )}
            {unscheduled.length > 0 && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  className="-ml-2 h-11 text-muted-foreground"
                  aria-expanded={showUnscheduled}
                  aria-controls={groupId}
                  onClick={() => setShowUnscheduled((prev) => !prev)}
                >
                  Not scheduled ({unscheduled.length})
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn("transition-transform", showUnscheduled && "rotate-180")}
                  />
                </Button>
                {showUnscheduled && (
                  <ul
                    id={groupId}
                    className="mt-1 divide-y divide-border rounded-lg border border-border bg-card"
                  >
                    {unscheduled.map((row) => renderRow(row, day, dayIndex))}
                  </ul>
                )}
              </div>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
};
