"use client";

import { CalendarCheckIcon, StickyNoteIcon, TriangleAlertIcon } from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import { useMyShifts } from "../api/use-my-shifts";
import { useWeekNavigation } from "../hooks/use-week-navigation";
import {
  groupMyShifts,
  showHomeNames,
  zoneNote,
  type MyDay,
  type MyEntry,
} from "../lib/my-shifts-layout";
import {
  formatDuration,
  longDate,
  shiftRangeLabel,
  shiftSpokenRange,
  shortDate,
} from "../lib/shift-format";
import { ShiftsViewSwitch, ShiftsViewSwitchSkeleton } from "./shifts-view-switch";
import { WeekToolbar } from "./week-toolbar";

// Re-read the clock each minute so "Today" rolls over at midnight.
const CLOCK_TICK_MS = 60_000;

// My shifts: the signed-in member's own published shifts across every home,
// one week at a time (?week=, the link in schedule emails and
// notifications), as a list grouped by day. Each shift reads in its own
// home's time zone. Read-only for everyone, admins included. For staff it's
// where the Shifts tab opens, with the home's week one tap away.
export const MyShiftsScreen = () => {
  const { role } = useCurrentOrg();
  const { homes, currentHome } = useCurrentHome();
  // "Today" is read in the home being viewed (or the device's zone when the
  // org has no homes); each shift is still placed by its own home's zone.
  const zone = currentHome?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="max-w-3xl space-y-4">
      {role === "staff" && <ShiftsViewSwitch current="my-shifts" />}
      {homes === undefined ? <ListLoading /> : <MyWeek zone={zone} homeCount={homes.length} />}
    </div>
  );
};

const MyWeek = ({ zone, homeCount }: { zone: string; homeCount: number }) => {
  const { weekStartDay } = useCurrentOrg();
  const now = useNow(CLOCK_TICK_MS);
  const today = localDateString(now, zone);
  const nav = useWeekNavigation(today, weekStartDay);
  const { data: week, isStale } = useMyShifts(nav.weekStart);

  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const days = week === undefined ? [] : groupMyShifts(week);
  const note = week === undefined || isStale ? null : zoneNote(week, deviceZone);

  return (
    <div className="space-y-4">
      <WeekToolbar
        weekStart={week !== undefined && !isStale ? week.weekStartDate : nav.weekStart}
        onPrevious={nav.goToPrevious}
        onNext={nav.goToNext}
        onThisWeek={nav.goToThisWeek}
      />

      {(note !== null || week?.truncated) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {note !== null && <p>{note}</p>}
          {week?.truncated && (
            <p className="flex items-start gap-1.5 text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              This week has more shifts than can be shown at once, so some are missing here.
            </p>
          )}
        </div>
      )}

      {week === undefined ? (
        <DaysSkeleton />
      ) : (
        <div
          aria-busy={isStale}
          className={cn("transition-opacity", isStale && "opacity-60")}
        >
          {days.length === 0 ? (
            <Empty className="min-h-64 border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarCheckIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No shifts this week</EmptyTitle>
                <EmptyDescription>
                  Your shifts show here, at every home, once an admin publishes the schedule.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="space-y-4">
              {days.map((day) => (
                <DayGroup
                  key={day.date}
                  day={day}
                  isToday={day.date === today}
                  showHome={showHomeNames(week, homeCount)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const DayGroup = ({ day, isToday, showHome }: { day: MyDay; isToday: boolean; showHome: boolean }) => {
  const headingId = `my-shifts-${day.date}`;
  return (
    <section aria-labelledby={headingId} className="space-y-1.5">
      <h3
        id={headingId}
        className={cn("text-xs font-medium", isToday ? "text-primary" : "text-muted-foreground")}
      >
        <span aria-hidden="true">{shortDate(day.date)}</span>
        <span className="sr-only">{longDate(day.date)}</span>
        {isToday && <span className="font-semibold"> · Today</span>}
      </h3>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {day.entries.map((entry) => (
          <ShiftRow key={entry.shift._id} entry={entry} showHome={showHome} />
        ))}
      </ul>
    </section>
  );
};

const ShiftRow = ({ entry, showHome }: { entry: MyEntry; showHome: boolean }) => {
  const { shift, fromLastWeek } = entry;
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-sm font-medium tabular-nums">
          <span aria-hidden="true">
            {shiftRangeLabel(shift.startsAt, shift.endsAt, shift.timezone)}
          </span>
          <span className="sr-only">
            {shiftSpokenRange(shift.startsAt, shift.endsAt, shift.timezone)}
          </span>
        </p>
        <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {formatDuration(shift.endsAt - shift.startsAt)}
        </p>
      </div>
      {(fromLastWeek || showHome) && (
        <p className="text-xs text-muted-foreground">
          {[fromLastWeek && "From last week", showHome && shift.homeName]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {shift.note !== undefined && (
        <p className="flex items-start gap-1.5 text-sm break-words whitespace-pre-wrap">
          <StickyNoteIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="sr-only">Note: </span>
            {shift.note}
          </span>
        </p>
      )}
    </li>
  );
};

const DaysSkeleton = () => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      Loading your shifts
    </span>
    {Array.from({ length: 2 }, (_, i) => (
      <div key={i} className="space-y-1.5">
        <Skeleton className="h-3.5 w-24" />
        <div className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
    ))}
  </div>
);

// The Suspense fallback: the staff view switch, then the list loading.
export const MyShiftsLoading = () => {
  const { role } = useCurrentOrg();
  return (
    <div className="max-w-3xl space-y-4">
      {role === "staff" && <ShiftsViewSwitchSkeleton />}
      <ListLoading />
    </div>
  );
};

// The first load: toolbar and list placeholders.
const ListLoading = () => (
  <div className="space-y-4">
    <div className="flex items-center gap-2">
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="h-5 w-36" />
    </div>
    <DaysSkeleton />
  </div>
);
