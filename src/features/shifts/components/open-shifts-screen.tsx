"use client";

import { useRef, useState } from "react";
import { CalendarPlusIcon, StickyNoteIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { MyRequests } from "@/features/requests/components/my-requests";
import { RequestControl } from "@/features/requests/components/request-control";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import { useOpenShifts } from "../api/use-open-shifts";
import { zonesNote } from "../lib/my-shifts-layout";
import {
  groupOpenShifts,
  openShiftAction,
  type OpenDay,
  type OpenShift,
} from "../lib/open-shifts-layout";
import { formatDuration, longDate, shiftRangeLabel, shiftSpokenRange, shortDate } from "../lib/shift-format";
import { ShiftsViewSwitch, ShiftsViewSwitchSkeleton } from "./shifts-view-switch";

const MINUTE_MS = 60_000;

// Open shifts: every upcoming published open shift at every home, soonest
// first, grouped by day, each with a one-tap Request (admins may ask too;
// they're members). Below, the member's own requests and how they ended.
export const OpenShiftsScreen = () => {
  const [announcement, setAnnouncement] = useState("");
  return (
    <div className="max-w-3xl space-y-6">
      <ShiftsViewSwitch current="open-shifts" />
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <OpenShiftList announce={setAnnouncement} />
      <MyRequests announce={setAnnouncement} />
    </div>
  );
};

const OpenShiftList = ({ announce }: { announce: (text: string) => void }) => {
  const { currentHome } = useCurrentHome();
  // Re-read each minute: shifts that have started drop off.
  const now = useNow(MINUTE_MS);
  const { data, error } = useOpenShifts(now);

  // "Today" in the home being viewed (each shift is still dated in its own
  // home's zone).
  const zone = currentHome?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = localDateString(now, zone);

  if (error !== null) {
    return <FormAlert>{getErrorMessage(error, "Could not load open shifts. Try again.")}</FormAlert>;
  }
  if (data === undefined) return <OpenShiftsSkeleton />;

  if (data.shifts.length === 0) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CalendarPlusIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No open shifts right now.</EmptyTitle>
          <EmptyDescription>
            When an admin posts a shift nobody is on yet, at any home, it shows here so you can
            ask for it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const note = zonesNote(data.shifts, Intl.DateTimeFormat().resolvedOptions().timeZone);

  return (
    <div className="space-y-4">
      <h2 className="sr-only">Open shifts</h2>
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>An admin approves each request. Until then, the shift stays open.</p>
        {note !== null && <p>{note}</p>}
        {data.truncated && (
          <p className="flex items-start gap-1.5 text-warning">
            <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            There are more open shifts than can be shown at once. These are the soonest.
          </p>
        )}
      </div>
      {groupOpenShifts(data.shifts).map((day) => (
        <OpenDayGroup key={day.date} day={day} isToday={day.date === today} announce={announce} />
      ))}
    </div>
  );
};

interface OpenDayGroupProps {
  day: OpenDay;
  isToday: boolean;
  announce: (text: string) => void;
}

const OpenDayGroup = ({ day, isToday, announce }: OpenDayGroupProps) => {
  const headingId = `open-shifts-${day.date}`;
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
        {day.shifts.map((shift) => (
          <OpenShiftRow key={shift._id} shift={shift} announce={announce} />
        ))}
      </ul>
    </section>
  );
};

const OpenShiftRow = ({ shift, announce }: { shift: OpenShift; announce: (text: string) => void }) => {
  const rowRef = useRef<HTMLLIElement>(null);
  return (
    <li
      ref={rowRef}
      tabIndex={-1}
      className="flex flex-col gap-2 px-4 py-3 outline-none sm:flex-row sm:items-start sm:justify-between sm:gap-4"
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium tabular-nums">
          <span aria-hidden="true">{shiftRangeLabel(shift.startsAt, shift.endsAt, shift.timezone)}</span>
          <span className="sr-only">{shiftSpokenRange(shift.startsAt, shift.endsAt, shift.timezone)}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          <span className="tabular-nums">{formatDuration(shift.endsAt - shift.startsAt)}</span>
          {" · "}
          {shift.homeName}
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
      <div className="shrink-0">
        <RequestControl
          shift={shift}
          kind="claim"
          state={openShiftAction(shift)}
          announce={announce}
          fallbackFocus={rowRef}
        />
      </div>
    </li>
  );
};

const OpenShiftsSkeleton = () => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      Loading open shifts
    </span>
    <Skeleton className="h-3.5 w-64" />
    {Array.from({ length: 2 }, (_, i) => (
      <div key={i} className="space-y-1.5">
        <Skeleton className="h-3.5 w-24" />
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:justify-between">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-11 w-24 md:h-8" />
        </div>
      </div>
    ))}
  </div>
);

// The Suspense fallback: the view switch, then the list loading.
export const OpenShiftsLoading = () => (
  <div className="max-w-3xl space-y-6">
    <ShiftsViewSwitchSkeleton />
    <OpenShiftsSkeleton />
  </div>
);
