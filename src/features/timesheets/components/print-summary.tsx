"use client";

import { PrinterIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shortName } from "@/features/time-clock/lib/clock-copy";
import { formatMonthDay, localDateString } from "../../../../convex/lib/localTime";
import { formatHundredths, roundedFigures } from "../../../../convex/lib/timesheetMath";
import {
  figuresText,
  goLiveNote,
  hoursText,
  periodTitle,
  printRulesLine,
  shortWeekNote,
  PRINT_TRUNCATED_TEXT,
} from "../lib/timesheet-view";
import type { PrintPerson, PrintSummaryData } from "../types";

interface PrintSummaryProps {
  // undefined while loading.
  data: PrintSummaryData | undefined;
  // Already mapped to words.
  error: string | null;
}

// "Approved by Ann K. on Jan 2", or NOT APPROVED in words on paper.
const approvalWords = (person: PrintPerson, timeZone: string) =>
  person.approval === null
    ? "NOT APPROVED"
    : `Approved by ${shortName(person.approval.byName)} on ${formatMonthDay(localDateString(person.approval.at, timeZone))}`;

// "Maple House 40.00 · Oak House 6.50 OT".
const homesWords = (person: PrintPerson) =>
  person.homes
    .map((h) => {
      const f = figuresText(h);
      return `${h.homeName} ${f.total}${h.overtimeMs > 0 ? ` (${f.overtime} OT)` : ""}`;
    })
    .join(" · ");

// The print summary of a period (§5.8): org, period, rules, then each
// person's regular, overtime, total, scheduled, homes and approval. On
// paper the app shell is hidden (print:hidden on the rail, header and tab
// bar) and the browser's "Save as PDF" makes the PDF. On paper, and on
// screen once the summary is 48rem wide, one table; narrower, a card each.
export const PrintSummary = ({ data, error }: PrintSummaryProps) => {
  if (error !== null) return <FormAlert>{error}</FormAlert>;
  if (data === undefined) return <PrintSummarySkeleton />;

  const notes = [
    ...(data.truncated ? [PRINT_TRUNCATED_TEXT] : []),
    ...data.shortWeeks.map(shortWeekNote),
    goLiveNote(data, data.timezone),
  ].filter((n): n is string => n !== null);
  // The total rounds the exact sum once, so it can differ from adding up
  // the rounded lines by a hundredth or two; the note says so.
  const sum = roundedFigures(
    data.people.reduce((ms, p) => ms + p.regularMs, 0),
    data.people.reduce((ms, p) => ms + p.overtimeMs, 0),
  );
  const notApproved = data.people.filter((p) => p.approval === null).length;

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 print:hidden">
        <Button size="lg" className="h-11 md:h-8" onClick={() => window.print()}>
          <PrinterIcon aria-hidden="true" />
          Print
        </Button>
        <p className="text-xs text-muted-foreground">To keep a copy, choose Save as PDF in the print window.</p>
      </div>

      <header className="space-y-0.5">
        <h2 className="text-base font-semibold">
          {data.orgName} · Hours for {periodTitle(data.period)}
        </h2>
        <p className="text-muted-foreground">{printRulesLine(data.rulesLabel, data.workweekStartDay, data.timezone)}</p>
        {notApproved > 0 && (
          <p className="font-medium">
            {notApproved === 1 ? "1 person is" : `${notApproved} people are`} not approved yet.
          </p>
        )}
      </header>

      {notes.map((note) => (
        <p key={note} className="text-xs">
          {note}
        </p>
      ))}

      {data.people.length === 0 ? (
        <p className="text-muted-foreground">No hours in {periodTitle(data.period)}.</p>
      ) : (
        <div className="@container">
          <table className="hidden w-full border-collapse @3xl:table print:table">
            <caption className="sr-only">Hours by person</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-2 font-medium">Name</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Regular</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Overtime</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Total</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Scheduled</th>
                <th scope="col" className="px-2 py-2 font-medium">Homes</th>
                <th scope="col" className="py-2 pl-2 font-medium">Approval</th>
              </tr>
            </thead>
            <tbody>
              {data.people.map((person) => {
                const f = figuresText(person);
                return (
                  <tr key={person.memberId} className="border-b border-border align-top break-inside-avoid">
                    <th scope="row" className="py-2 pr-2 text-left font-medium">{person.name}</th>
                    <td className="px-2 py-2 text-right tabular-nums">{f.regular}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{f.overtime}</td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{f.total}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {person.scheduledMs > 0 ? hoursText(person.scheduledMs) : "None"}
                    </td>
                    <td className="px-2 py-2 text-xs">{homesWords(person)}</td>
                    <td className="py-2 pl-2 text-xs font-medium">{approvalWords(person, data.timezone)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-medium">
                <th scope="row" className="py-2 pr-2 text-left">Total</th>
                <td className="px-2 py-2 text-right tabular-nums">{formatHundredths(sum.regular)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatHundredths(sum.overtime)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatHundredths(sum.total)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>

          <ul className="divide-y divide-border rounded-lg border border-border bg-card @3xl:hidden print:hidden">
            {data.people.map((person) => {
              const f = figuresText(person);
              return (
                <li key={person.memberId} className="space-y-0.5 px-4 py-3">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 font-medium break-words">{person.name}</span>
                    <span className="shrink-0 font-medium tabular-nums">{f.total} h</span>
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {f.regular} regular · {f.overtime} OT
                    {person.scheduledMs > 0 && ` · Sched ${hoursText(person.scheduledMs)}`}
                  </p>
                  {person.homes.length > 0 && <p className="text-xs text-muted-foreground">{homesWords(person)}</p>}
                  <p className="text-xs font-medium">{approvalWords(person, data.timezone)}</p>
                </li>
              );
            })}
            <li className="flex items-baseline justify-between gap-3 px-4 py-3 font-medium">
              <span>Total</span>
              <span className="tabular-nums">{formatHundredths(sum.total)} h</span>
            </li>
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Each line is rounded; the total is exact.</p>
        </div>
      )}
    </div>
  );
};

const PrintSummarySkeleton = () => (
  <div aria-busy="true" className="space-y-3">
    <span role="status" className="sr-only">
      Loading summary
    </span>
    <Skeleton className="h-5 w-64 max-w-full" />
    <Skeleton className="h-4 w-48" />
    <div className="space-y-2">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-4 w-full" />
      ))}
    </div>
  </div>
);
