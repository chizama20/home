"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarOffIcon,
  StickyNoteIcon,
  TriangleAlertIcon,
} from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { SUB_PAGES, subPagePath } from "@/features/orgs/sections";
import { MyRequestsSummary } from "@/features/requests/components/my-requests-summary";
import { RequestControl } from "@/features/requests/components/request-control";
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
import { myShiftAction } from "../lib/open-shifts-layout";
import {
  formatDuration,
  longDate,
  shiftRangeLabel,
  shiftSpokenRange,
  shortDate,
} from "../lib/shift-format";
import { ShiftsViewSwitch, ShiftsViewSwitchSkeleton } from "./shifts-view-switch";
import { WeekToolbar } from "./week-toolbar";

// The member's own pages under My shifts, linked beside the view switch.
const PERSONAL_PAGES = [
  { page: "availability", icon: CalendarClockIcon },
  { page: "time-off", icon: CalendarOffIcon },
] as const;

// Re-read the clock each minute so "Today" rolls over at midnight.
const CLOCK_TICK_MS = 60_000;

// My shifts: the signed-in member's own published shifts across every home,
// one week at a time (?week=, the link in schedule emails and
// notifications), as a list grouped by day. Each shift reads in its own
// home's time zone. Each shift that hasn't started offers "Can't make it"
// (a drop request an admin answers). For staff it's where the Shifts tab
// opens, with open shifts and the home's week one tap away; admins get
// Open shifts beside it.
export const MyShiftsScreen = () => {
  const { slug } = useCurrentOrg();
  const { homes, currentHome } = useCurrentHome();
  const [announcement, setAnnouncement] = useState("");
  // "Today" is read in the home being viewed (or the device's zone when the
  // org has no homes); each shift is still placed by its own home's zone.
  const zone = currentHome?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ShiftsViewSwitch current="my-shifts" />
        <nav aria-label="Your schedule settings" className="-ml-2 flex flex-wrap sm:ml-0">
          {PERSONAL_PAGES.map(({ page, icon: Icon }) => (
            <Link
              key={page}
              href={subPagePath(slug, page)}
              className={buttonVariants({ variant: "ghost", className: "h-11 text-primary md:h-8" })}
            >
              <Icon aria-hidden="true" />
              {SUB_PAGES[page].label}
            </Link>
          ))}
        </nav>
      </div>
      <MyRequestsSummary />
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {homes === undefined ? (
        <ListLoading />
      ) : (
        <MyWeek zone={zone} homeCount={homes.length} announce={setAnnouncement} />
      )}
    </div>
  );
};

interface MyWeekProps {
  zone: string;
  homeCount: number;
  announce: (text: string) => void;
}

const MyWeek = ({ zone, homeCount, announce }: MyWeekProps) => {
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
                  now={now}
                  announce={announce}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface DayGroupProps {
  day: MyDay;
  isToday: boolean;
  showHome: boolean;
  now: number;
  announce: (text: string) => void;
}

const DayGroup = ({ day, isToday, showHome, now, announce }: DayGroupProps) => {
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
          <ShiftRow
            key={entry.shift._id}
            entry={entry}
            showHome={showHome}
            now={now}
            announce={announce}
          />
        ))}
      </ul>
    </section>
  );
};

interface ShiftRowProps {
  entry: MyEntry;
  showHome: boolean;
  now: number;
  announce: (text: string) => void;
}

const ShiftRow = ({ entry, showHome, now, announce }: ShiftRowProps) => {
  const { shift, fromLastWeek } = entry;
  const rowRef = useRef<HTMLLIElement>(null);
  const action = myShiftAction(shift, now);
  return (
    <li
      ref={rowRef}
      tabIndex={-1}
      className="flex flex-col gap-2 px-4 py-3 outline-none sm:flex-row sm:items-start sm:justify-between sm:gap-4"
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium tabular-nums">
          <span aria-hidden="true">
            {shiftRangeLabel(shift.startsAt, shift.endsAt, shift.timezone)}
          </span>
          <span className="sr-only">
            {shiftSpokenRange(shift.startsAt, shift.endsAt, shift.timezone)}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">
          {[
            <span key="duration" className="tabular-nums">
              {formatDuration(shift.endsAt - shift.startsAt)}
            </span>,
            fromLastWeek && "From last week",
            showHome && shift.homeName,
          ]
            .filter(Boolean)
            .flatMap((part, i) => (i === 0 ? [part] : [" · ", part]))}
        </p>
        {shift.note !== undefined && (
          <p className="flex items-start gap-1.5 text-sm break-words whitespace-pre-wrap">
            <StickyNoteIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              <span className="sr-only">Note: </span>
              {shift.note}
            </span>
          </p>
        )}
      </div>
      {action !== "none" && (
        <div className="shrink-0">
          <RequestControl
            shift={shift}
            kind="drop"
            state={action}
            announce={announce}
            fallbackFocus={rowRef}
          />
        </div>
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

// The Suspense fallback: the view switch, then the list loading.
export const MyShiftsLoading = () => (
  <div className="max-w-3xl space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <ShiftsViewSwitchSkeleton />
      <Skeleton className="h-11 w-60 md:h-8" />
    </div>
    <ListLoading />
  </div>
);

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
