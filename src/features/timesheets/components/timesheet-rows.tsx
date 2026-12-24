"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  BLOCKER_TEXT,
  canApprove,
  figuresText,
  hoursText,
  labelList,
  openSinceText,
  rowState,
  scheduleDiffText,
} from "../lib/timesheet-view";
import type { TimesheetRow } from "../types";
import { TONE_CLASS } from "./tone";

interface TimesheetRowsProps {
  rows: readonly TimesheetRow[];
  // The payroll zone.
  timezone: string;
  onOpenPerson: (memberId: string) => void;
  // One person's Approve. Rejects with the server error, shown on the row.
  onApprove: (row: TimesheetRow) => Promise<void>;
  // Already mapped to words, per member.
  toMessage: (err: unknown) => string;
}

// Everyone with hours in the period, by name (§11a): regular, overtime,
// total, scheduled against actual, labels and the state in words. A table
// once the list itself is 48rem wide (a container query, so the rail,
// zoom and the 768–1024 tablet widths all get the layout that fits);
// below that each person is a card (name and hours on one line, the rest
// below). Each clean row has its own Approve.
export const TimesheetRows = ({ rows, timezone, onOpenPerson, onApprove, toMessage }: TimesheetRowsProps) => {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  const approve = (row: TimesheetRow) => {
    setBusy((b) => new Set(b).add(row.memberId));
    setErrors((e) => {
      const next = { ...e };
      delete next[row.memberId];
      return next;
    });
    onApprove(row)
      .catch((err: unknown) => setErrors((e) => ({ ...e, [row.memberId]: toMessage(err) })))
      .finally(() =>
        setBusy((b) => {
          const next = new Set(b);
          next.delete(row.memberId);
          return next;
        }),
      );
  };

  const parts = { timezone, busy, errors, onOpenPerson, approve };

  return (
    <div className="@container">
      <div className="hidden rounded-lg border border-border bg-card @3xl:block">
        <table className="w-full text-sm">
          <caption className="sr-only">Hours by person</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2 font-medium">Name</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Regular</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Overtime</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Total</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Scheduled</th>
              <th scope="col" className="px-2 py-2 font-medium">Status</th>
              <th scope="col" className="px-4 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <TableRow key={row.memberId} row={row} {...parts} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card @3xl:hidden">
        {rows.map((row) => (
          <CardRow key={row.memberId} row={row} {...parts} />
        ))}
      </ul>
    </div>
  );
};

interface RowProps {
  row: TimesheetRow;
  timezone: string;
  busy: ReadonlySet<string>;
  errors: Readonly<Record<string, string>>;
  onOpenPerson: (memberId: string) => void;
  approve: (row: TimesheetRow) => void;
}

const NameButton = ({ row, onOpenPerson, className }: Pick<RowProps, "row" | "onOpenPerson"> & { className?: string }) => (
  <button
    type="button"
    data-person-open={row.memberId}
    onClick={() => onOpenPerson(row.memberId)}
    className={cn(
      "rounded-sm text-left font-medium break-words underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
      className,
    )}
  >
    {row.name}
    <span className="sr-only">: open timesheet</span>
  </button>
);

// Labels, the open punch and what blocks this person, in words.
const RowNotes = ({ row, timezone }: Pick<RowProps, "row" | "timezone">) => {
  const labels = labelList(row.labels);
  const blockers = row.blockers.filter((b) => b !== "inProgress" && b !== "stillClockedIn");
  if (labels.length === 0 && row.openSince === null && blockers.length === 0 && row.active) return null;
  return (
    <div className="mt-1 space-y-1">
      {row.openSince !== null && <p className="text-xs text-warning">{openSinceText(row.openSince, timezone)}</p>}
      {blockers.length > 0 && <p className="text-xs text-warning">{blockers.map((b) => BLOCKER_TEXT[b]).join(" · ")}</p>}
      {(labels.length > 0 || !row.active) && (
        <ul aria-label="Labels" className="flex flex-wrap gap-1">
          {!row.active && (
            <li>
              <Badge variant="outline" className="font-normal">
                No access
              </Badge>
            </li>
          )}
          {labels.map((label) => (
            <li key={label.label}>
              <Badge variant={label.tone === "warning" ? "warning" : "outline"} className="font-normal">
                {label.label}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const ApproveButton = ({ row, busy, approve }: Pick<RowProps, "row" | "busy" | "approve">) => {
  if (!canApprove(row)) return null;
  const working = busy.has(row.memberId);
  return (
    <Button
      variant="outline"
      size="lg"
      className="h-11 shrink-0 md:h-8"
      disabled={working}
      aria-label={`Approve ${row.name}'s hours`}
      onClick={() => approve(row)}
    >
      {working ? "Approving…" : "Approve"}
    </Button>
  );
};

const RowError = ({ row, errors }: Pick<RowProps, "row" | "errors">) =>
  errors[row.memberId] === undefined ? null : (
    <p role="alert" className="text-xs text-destructive">
      {errors[row.memberId]}
    </p>
  );

const TableRow = ({ row, timezone, busy, errors, onOpenPerson, approve }: RowProps) => {
  const f = figuresText(row);
  const diff = scheduleDiffText(row);
  const state = rowState(row);
  return (
    <tr className="align-top">
      <td className="px-4 py-2">
        <NameButton row={row} onOpenPerson={onOpenPerson} />
        <RowNotes row={row} timezone={timezone} />
        <RowError row={row} errors={errors} />
      </td>
      <td className="px-2 py-2 text-right tabular-nums">{f.regular}</td>
      <td className="px-2 py-2 text-right tabular-nums">{f.overtime}</td>
      <td className="px-2 py-2 text-right font-medium tabular-nums">{f.total}</td>
      <td className="px-2 py-2 text-right whitespace-nowrap text-muted-foreground tabular-nums">
        {row.scheduledMs > 0 ? hoursText(row.scheduledMs) : "None"}
        {diff !== null && diff !== "On schedule" && <span className="block text-xs">{diff}</span>}
      </td>
      <td className={cn("px-2 py-2 whitespace-nowrap", TONE_CLASS[state.tone])}>{state.label}</td>
      <td className="px-4 py-1.5 text-right">
        <ApproveButton row={row} busy={busy} approve={approve} />
      </td>
    </tr>
  );
};

const CardRow = ({ row, timezone, busy, errors, onOpenPerson, approve }: RowProps) => {
  const f = figuresText(row);
  const diff = scheduleDiffText(row);
  const state = rowState(row);
  const scheduled = row.scheduledMs > 0 ? hoursText(row.scheduledMs) : null;
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <NameButton row={row} onOpenPerson={onOpenPerson} className="min-h-11 min-w-0 py-2" />
        <p className="shrink-0 text-sm font-medium tabular-nums">{f.total} h</p>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {f.regular} regular · {f.overtime} OT
        {scheduled !== null && ` · Sched ${scheduled}`}
        {diff !== null && diff !== "On schedule" && ` · ${diff}`}
      </p>
      <p className={cn("text-xs font-medium", TONE_CLASS[state.tone])}>{state.label}</p>
      <RowNotes row={row} timezone={timezone} />
      <RowError row={row} errors={errors} />
      {canApprove(row) && (
        <div className="pt-1">
          <ApproveButton row={row} busy={busy} approve={approve} />
        </div>
      )}
    </li>
  );
};
