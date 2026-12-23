"use client";

import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type Ref } from "react";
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
import { firstGridPos, isGridKey, moveGridFocus, type GridPos } from "../lib/grid-focus";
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

// What can take focus in a cell: its chips (buttons, or note popovers) and
// its add button.
const FOCUSABLE = "button:not([disabled]), a[href]";

// Each body cell's focusable items, rows × days (the name column has none).
const gridItems = (table: HTMLTableElement): HTMLElement[][][] =>
  [...(table.tBodies[0]?.rows ?? [])].map((tr) =>
    [...tr.cells]
      .filter((cell) => cell.tagName === "TD")
      .map((td) => [...td.querySelectorAll<HTMLElement>(FOCUSABLE)]),
  );

const findPos = (items: HTMLElement[][][], el: EventTarget): GridPos | null => {
  for (let row = 0; row < items.length; row++) {
    for (let col = 0; col < items[row].length; col++) {
      const item = items[row][col].indexOf(el as HTMLElement);
      if (item >= 0) return { row, col, item };
    }
  }
  return null;
};

// Week grid (shown when its container is at least 56rem): people down the
// side, the 7 days across, open shifts in the top row, like Homebase's
// scheduler. One tab stop: arrows move between chips and add buttons
// (Home/End along the row, Ctrl+Home/End to the corners), Enter opens.
// The name column stays put if it ever scrolls sideways.
export const WeekGrid = (props: WeekGridProps) => {
  const tableRef = useRef<HTMLTableElement>(null);
  // The roving tab stop; null until the grid has been focused.
  const active = useRef<GridPos | null>(null);

  // Exactly one item is tabbable: the active one (or the first), kept in
  // step with every render (chips come and go as the week changes).
  const applyTabStop = (items: HTMLElement[][][]) => {
    const counts = items.map((row) => row.map((cell) => cell.length));
    const pos = active.current;
    const cell = pos === null ? undefined : items[pos.row]?.[pos.col];
    const first = firstGridPos(counts);
    const target =
      cell !== undefined && cell.length > 0
        ? cell[Math.min(pos!.item, cell.length - 1)]
        : first === null
          ? undefined
          : items[first.row][first.col][first.item];
    for (const el of items.flat(2)) el.tabIndex = el === target ? 0 : -1;
  };

  useEffect(() => {
    if (tableRef.current !== null) applyTabStop(gridItems(tableRef.current));
  });

  const onFocus = (e: FocusEvent<HTMLTableElement>) => {
    const items = gridItems(e.currentTarget);
    const pos = findPos(items, e.target);
    if (pos === null) return;
    active.current = pos;
    applyTabStop(items);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (!isGridKey(e.key)) return;
    const items = gridItems(e.currentTarget);
    const pos = findPos(items, e.target);
    if (pos === null) return;
    e.preventDefault();
    const next = moveGridFocus(
      items.map((row) => row.map((cell) => cell.length)),
      pos,
      e.key,
      e.ctrlKey || e.metaKey,
    );
    if (next === null) return;
    active.current = next;
    applyTabStop(items);
    items[next.row][next.col][next.item].focus();
  };

  return <WeekGridTable {...props} tableRef={tableRef} onFocus={onFocus} onKeyDown={onKeyDown} />;
};

const WeekGridTable = ({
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
  tableRef,
  onFocus,
  onKeyDown,
}: WeekGridProps & {
  tableRef: Ref<HTMLTableElement>;
  onFocus: (e: FocusEvent<HTMLTableElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTableElement>) => void;
}) => (
  <div className="overflow-x-auto rounded-lg border border-border bg-card">
    <table
      ref={tableRef}
      // A grid: one tab stop, arrows inside (see WeekGrid).
      role="grid"
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      className="w-full min-w-4xl table-fixed border-collapse text-sm"
    >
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
              <span
                className="block truncate text-sm font-medium"
                title={row.memberId === null ? undefined : personName(row.name)}
              >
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
                          // 44px on touch (the grid shows on landscape tablets).
                          cell.length === 0 ? "min-h-11 flex-1" : "h-6 pointer-coarse:h-11",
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
