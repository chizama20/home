"use client";

import { useState, type ReactNode } from "react";
import { ClockIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { WeekToolbar } from "@/features/shifts/components/week-toolbar";
import { shortDate } from "@/features/shifts/lib/shift-format";
import { formatPunchClock } from "../lib/clock-copy";
import {
  actualRange,
  clockOutText,
  formatHours,
  groupByPerson,
  punchDay,
  punchHours,
  scheduledRange,
  type PersonPunches,
} from "../lib/hours-layout";
import type { PunchList as PunchListData, PunchListRow } from "../types";
import { PunchTags } from "./punch-tags";

interface PunchListProps {
  // The home showing: the header's home switcher picks it (as on Shifts).
  homeName: string;
  // The org week showing (its first day, "YYYY-MM-DD").
  weekStart: string;
  onPrevious: () => void;
  onNext: () => void;
  onThisWeek: () => void;
  // undefined while loading.
  data: PunchListData | undefined;
  // Already mapped to words.
  error: string | null;
  // The row's review action (Set clock-out / Check), or nothing. The page
  // decides; this list only makes room for it.
  renderAction?: (row: PunchListRow) => ReactNode;
  // Toolbar actions (Add a punch).
  actions?: ReactNode;
}

// The admin punch list (Time page, Step 8a): the switcher's home, one
// week, grouped
// by person with their hours. Each punch shows its day, scheduled against
// actual, hours to 2 decimals and its labels, with room for a review
// action. A table on wide screens; cards on a phone.
export const PunchList = ({
  homeName,
  weekStart,
  onPrevious,
  onNext,
  onThisWeek,
  data,
  error,
  renderAction,
  actions,
}: PunchListProps) => {
  const [showRemoved, setShowRemoved] = useState(false);
  const removedCount = data?.rows.filter((r) => r.status === "voided").length ?? 0;
  const hasRemoved = removedCount > 0;
  const people =
    data === undefined ? [] : groupByPerson(data.rows, data.weekStartDate, data.timezone, showRemoved && hasRemoved);

  return (
    // The table needs about 56rem of its own width (not the screen's), so
    // it switches on this container: phones, tablets, the rail and 200%
    // zoom all get the cards. As the week grid on Shifts does.
    <div className="@container/punches space-y-4">
      <WeekToolbar
        weekStart={weekStart}
        onPrevious={onPrevious}
        onNext={onNext}
        onThisWeek={onThisWeek}
        actions={
          (actions !== undefined || hasRemoved) && (
            <>
              {hasRemoved && (
                <Button
                  variant="ghost"
                  size="lg"
                  className="h-11 md:h-8"
                  aria-pressed={showRemoved}
                  onClick={() => setShowRemoved((v) => !v)}
                >
                  Show removed
                </Button>
              )}
              {actions}
            </>
          )
        }
      />

      {error !== null ? (
        <FormAlert>{error}</FormAlert>
      ) : data === undefined ? (
        <PunchListSkeleton />
      ) : people.length === 0 ? (
        <Empty className="min-h-48 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClockIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No punches this week</EmptyTitle>
            <EmptyDescription>
              {removedCount > 0 && !showRemoved
                ? `${removedCount === 1 ? "1 removed punch" : `${removedCount} removed punches`}. Show removed to see ${removedCount === 1 ? "it" : "them"}.`
                : `When staff clock in and out at ${homeName}, their time shows here.`}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {data.truncated && (
            <p className="flex items-start gap-1.5 text-xs text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              There are more punches this week than can be shown at once. These are the earliest.
            </p>
          )}
          <PunchTable people={people} timeZone={data.timezone} renderAction={renderAction} />
          <div className="max-w-3xl space-y-4 @4xl/punches:hidden">
            {people.map((person) => (
              <PersonCards
                key={person.memberId}
                person={person}
                timeZone={data.timezone}
                renderAction={renderAction}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// A removed (voided) punch reads so and counts nothing.
const rowHours = (row: PunchListRow) => (row.status === "voided" ? "Removed" : punchHours(row, "decimal"));

// A removed punch says only that; its other labels no longer apply.
const RowTags = ({ row }: { row: PunchListRow }) =>
  row.status === "voided" ? (
    <Badge variant="outline" className="font-normal">
      Removed
    </Badge>
  ) : (
    <PunchTags flags={row} audience="admin" />
  );

// "Ann Kim · No access" for a deactivated member.
const personLabel = (person: PersonPunches) => `${person.name}${person.active ? "" : " · No access"}`;

interface ListPartProps {
  timeZone: string;
  renderAction?: (row: PunchListRow) => ReactNode;
  // Toolbar actions (Add a punch).
  actions?: ReactNode;
}

const PunchTable = ({ people, timeZone, renderAction }: ListPartProps & { people: PersonPunches[] }) => (
  <div className="hidden rounded-lg border border-border bg-card @4xl/punches:block">
    <table className="w-full text-sm">
      <caption className="sr-only">Punches by person</caption>
      <thead>
        <tr className="border-b border-border text-left text-xs text-muted-foreground">
          <th scope="col" className="px-4 py-2 font-medium">Day</th>
          <th scope="col" className="px-2 py-2 font-medium">Scheduled</th>
          <th scope="col" className="px-2 py-2 font-medium">Clock in</th>
          <th scope="col" className="px-2 py-2 font-medium">Clock out</th>
          <th scope="col" className="px-2 py-2 text-right font-medium">Hours</th>
          <th scope="col" className="px-2 py-2 font-medium">Labels</th>
          {renderAction !== undefined && (
            <th scope="col" className="px-4 py-2 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      {people.map((person) => (
        <tbody key={person.memberId} className="border-b border-border last:border-b-0">
          <tr className="bg-muted/50">
            <th scope="rowgroup" colSpan={4} className="px-4 py-2 text-left font-medium">
              {personLabel(person)}
            </th>
            <td className="px-2 py-2 text-right font-medium tabular-nums">{formatHours(person.totalMs, "decimal")}</td>
            <td colSpan={renderAction !== undefined ? 2 : 1} />
          </tr>
          {person.rows.map((row) => {
            const scheduled = scheduledRange(row.shift, timeZone);
            return (
              <tr key={row._id} className="align-top">
                <td className="px-4 py-2 whitespace-nowrap">{shortDate(punchDay(row, timeZone))}</td>
                <td className="px-2 py-2 whitespace-nowrap text-muted-foreground tabular-nums">
                  {scheduled ?? "Not scheduled"}
                </td>
                <td className="px-2 py-2 whitespace-nowrap tabular-nums">
                  {formatPunchClock(row.clockInAt, timeZone)}
                </td>
                <td className="px-2 py-2 whitespace-nowrap tabular-nums">{clockOutText(row, timeZone)}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{rowHours(row)}</td>
                <td className="px-2 py-2">
                  <RowTags row={row} />
                </td>
                {renderAction !== undefined && <td className="px-4 py-1 text-right">{renderAction(row)}</td>}
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  </div>
);

const PersonCards = ({ person, timeZone, renderAction }: ListPartProps & { person: PersonPunches }) => (
  <section aria-labelledby={`punches-${person.memberId}`} className="space-y-1.5">
    <h3
      id={`punches-${person.memberId}`}
      className="flex items-baseline justify-between gap-3 text-sm font-medium"
    >
      <span className="min-w-0 break-words">{personLabel(person)}</span>
      <span className="shrink-0 tabular-nums">{formatHours(person.totalMs, "decimal")}</span>
    </h3>
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {person.rows.map((row) => {
        const scheduled = scheduledRange(row.shift, timeZone);
        const action = renderAction?.(row);
        return (
          <li key={row._id} className="space-y-1 px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-sm break-words tabular-nums">
                <span className="font-medium">{shortDate(punchDay(row, timeZone))}</span>
                {" · "}
                {actualRange(row, timeZone)}
              </p>
              <p className="shrink-0 text-sm tabular-nums">{rowHours(row)}</p>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {scheduled === null ? "Not scheduled" : `Scheduled ${scheduled}`}
            </p>
            <RowTags row={row} />
            {action !== undefined && action !== null && <div className="pt-1">{action}</div>}
          </li>
        );
      })}
    </ul>
  </section>
);

const PunchListSkeleton = () => (
  <div aria-busy="true" className="max-w-3xl space-y-1.5">
    <span role="status" className="sr-only">
      Loading punches
    </span>
    <Skeleton className="h-4 w-32" />
    <div className="space-y-3 rounded-lg border border-border bg-card px-4 py-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex justify-between gap-3">
          <Skeleton className="h-4 w-56 max-w-full" />
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  </div>
);
