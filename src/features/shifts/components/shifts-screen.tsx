"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  CalendarDaysIcon,
  CheckIcon,
  CopyIcon,
  HouseIcon,
  PlusIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { Home } from "@/features/homes/api/use-homes";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { timezoneLabel } from "@/features/homes/timezones";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { getErrorCode } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import {
  addLocalDays,
  localDateString,
  weekStartDate,
} from "../../../../convex/lib/localTime";
import { useWeek } from "../api/use-week";
import { copySummaryText } from "../lib/copy-week-copy";
import { weekRangeLabel } from "../lib/shift-format";
import { buildWeekRows, isEmptyWeek, type WeekShift } from "../lib/week-layout";
import { parseWeekParam, WEEK_PARAM } from "../lib/week-param";
import { CopyWeekDialog } from "./copy-week-dialog";
import { ShiftDialog, type ShiftDialogTarget } from "./shift-dialog";
import { WeekDayList } from "./week-day-list";
import { WeekGrid, type AddTarget } from "./week-grid";
import { WeekSkeleton } from "./week-skeleton";
import { WeekToolbar } from "./week-toolbar";

// Re-read the clock each minute so "today" rolls over at the home's midnight.
const CLOCK_TICK_MS = 60_000;

// The Shifts page: one home (the header's switcher), one week (in the URL).
// Admins build the week; staff read the published schedule.
export const ShiftsScreen = () => {
  const { homes, currentHome } = useCurrentHome();

  if (homes === undefined) return <ShiftsLoading />;
  if (currentHome === null) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HouseIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No homes yet</EmptyTitle>
          <EmptyDescription>
            Shifts show here once your organization adds a home.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return <HomeWeek home={currentHome} />;
};

// The Suspense fallback and the first load: toolbar and week placeholders.
export const ShiftsLoading = () => (
  <div className="space-y-4">
    <div className="flex items-center gap-2">
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="h-5 w-36" />
    </div>
    <WeekSkeleton />
  </div>
);

type ReturnFocus = { el: HTMLElement | null; cellKey: string | null };

const isShown = (el: Element) => el.isConnected && el.getClientRects().length > 0;

// The add button of a cell, in whichever layout (grid or day list) is shown.
const shownCellButton = (cellKey: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-add-cell="${CSS.escape(cellKey)}"]`)].find(
    isShown,
  ) ?? null;

const HomeWeek = ({ home }: { home: Home }) => {
  const { role, weekStartDay } = useCurrentOrg();
  const isAdmin = role === "admin";
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const now = useNow(CLOCK_TICK_MS);

  // Weeks are the home's local weeks, never the device's.
  const today = localDateString(now, home.timezone);
  const weekParam = searchParams.get(WEEK_PARAM);
  const parsedParam = parseWeekParam(weekParam);
  const requested = parsedParam ?? today;
  const weekStart = weekStartDate(requested, weekStartDay);
  const isThisWeek = weekStart === weekStartDate(today, weekStartDay);
  const { data: week, isStale, error } = useWeek(home._id, weekStart);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addLocalDays(weekStart, i)),
    [weekStart],
  );
  const rows = useMemo(() => (week ? buildWeekRows(week, isAdmin) : []), [week, isAdmin]);

  // The phone list's day: today when it's in the week, else the first day,
  // until the person picks one.
  const [pickedDay, setPickedDay] = useState<{ weekStart: string; index: number } | null>(null);
  const selectedDay =
    pickedDay?.weekStart === weekStart ? pickedDay.index : Math.max(0, days.indexOf(today));

  const [shiftTarget, setShiftTarget] = useState<ShiftDialogTarget | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  // The last change in words, above the schedule.
  const [notice, setNotice] = useState<string | null>(null);
  const returnTo = useRef<ReturnFocus>({ el: null, cellKey: null });
  const copyButtonRef = useRef<HTMLButtonElement>(null);

  const urlFor = (date: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (date === null) params.delete(WEEK_PARAM);
    else params.set(WEEK_PARAM, date);
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };

  const goToWeek = (date: string | null) => {
    window.history.pushState(null, "", urlFor(date));
    setNotice(null);
  };

  // A ?week= that isn't a real date (or is outside 2000–2100) shows this
  // week; drop it from the URL without adding a history entry.
  const invalidParam = weekParam !== null && parsedParam === null;
  const cleanUrl = invalidParam ? urlFor(null) : null;
  useEffect(() => {
    if (cleanUrl !== null) window.history.replaceState(null, "", cleanUrl);
  }, [cleanUrl]);

  const openShiftDialog = (target: ShiftDialogTarget, trigger: HTMLElement, cellKey: string | null) => {
    returnTo.current = { el: trigger, cellKey };
    setNotice(null);
    setShiftTarget(target);
    setShiftOpen(true);
  };

  const onAdd = (target: AddTarget, trigger: HTMLElement, cellKey: string) =>
    openShiftDialog({ mode: "add", ...target, fromCell: true }, trigger, cellKey);

  const onEdit = (shift: WeekShift, trigger: HTMLElement, cellKey: string) =>
    openShiftDialog({ mode: "edit", shift }, trigger, cellKey);

  const onAddFromButton = (e: MouseEvent<HTMLButtonElement>) =>
    openShiftDialog(
      { mode: "add", memberId: null, date: days[selectedDay], fromCell: false },
      e.currentTarget,
      null,
    );

  const openCopy = () => {
    setNotice(null);
    setCopyOpen(true);
  };

  // Back to what opened the dialog; if that chip is gone (deleted, or moved
  // to another day), to the cell it was in; else let the dialog decide.
  const shiftFinalFocus = () => {
    const { el, cellKey } = returnTo.current;
    if (el !== null && isShown(el)) return el;
    return (cellKey !== null && shownCellButton(cellKey)) || true;
  };

  if (error !== null) {
    if (getErrorCode(error) !== "NOT_FOUND") throw error;
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HouseIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>This home isn&apos;t available</EmptyTitle>
          <EmptyDescription>
            It may have been archived. Pick another home from the switcher at the top.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const empty = week !== undefined && isEmptyWeek(week);
  const draftCount = week?.shifts.filter((s) => s.status === "draft").length ?? 0;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const copyButton = (
    <Button ref={copyButtonRef} variant="outline" size="lg" className="h-11 md:h-8" onClick={openCopy}>
      <CopyIcon aria-hidden="true" />
      Copy last week
    </Button>
  );
  // Holds the admin buttons' place while the first week loads, so the
  // toolbar doesn't jump when they appear.
  const actionPlaceholders = (
    <>
      <Skeleton className="h-11 w-36 md:h-8" />
      <Skeleton className="h-11 w-28 md:h-8" />
    </>
  );
  const addButton = (label: string) => (
    <Button size="lg" className="h-11 md:h-8" onClick={onAddFromButton}>
      <PlusIcon aria-hidden="true" />
      {label}
    </Button>
  );

  return (
    <div className="space-y-4">
      <WeekToolbar
        weekStart={week !== undefined && !isStale ? week.weekStartDate : weekStart}
        onPrevious={() => goToWeek(addLocalDays(weekStart, -7))}
        onNext={() => goToWeek(addLocalDays(weekStart, 7))}
        onThisWeek={() => {
          if (!isThisWeek || searchParams.has(WEEK_PARAM)) goToWeek(null);
        }}
        actions={
          !isAdmin ? undefined : week === undefined ? (
            actionPlaceholders
          ) : !empty ? (
            <>
              {copyButton}
              {addButton("Add shift")}
            </>
          ) : undefined
        }
      />

      {(draftCount > 0 || deviceZone !== home.timezone || week?.truncated) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {(draftCount > 0 || deviceZone !== home.timezone) && (
            <p>
              {draftCount > 0 && "Dashed shifts are drafts. Only admins can see them."}
              {draftCount > 0 && deviceZone !== home.timezone && " "}
              {deviceZone !== home.timezone &&
                `Times are in ${home.name}'s time zone, ${timezoneLabel(home.timezone)}.`}
            </p>
          )}
          {week?.truncated && (
            <p className="flex items-start gap-1.5 text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              This week has more shifts than can be shown at once, so some are missing here.
            </p>
          )}
        </div>
      )}

      <div role="status">
        {notice && (
          <p className="flex items-center gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>

      {week === undefined ? (
        <WeekSkeleton />
      ) : empty && !isAdmin ? (
        <Empty className="min-h-64 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDaysIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No published shifts this week yet</EmptyTitle>
            <EmptyDescription>
              When the schedule for {home.name} is published, it shows here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div
          aria-busy={isStale}
          inert={isStale}
          className={cn("space-y-4 transition-opacity", isStale && "opacity-60")}
        >
          {empty && (
            <Empty className="border border-border bg-card p-4 md:p-6">
              <EmptyHeader>
                <EmptyTitle>No shifts this week</EmptyTitle>
                <EmptyDescription>
                  Add shifts one at a time, or start from last week&apos;s schedule.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center">
                {copyButton}
                {addButton("Add a shift")}
              </EmptyContent>
            </Empty>
          )}
          <div className="hidden md:block">
            <WeekGrid
              caption={`Shifts at ${home.name}, ${weekRangeLabel(weekStart)}`}
              days={week.days}
              today={today}
              timeZone={week.timezone}
              rows={rows}
              editable={isAdmin}
              onAdd={onAdd}
              onEdit={onEdit}
            />
          </div>
          <div className="md:hidden">
            <WeekDayList
              days={week.days}
              today={today}
              timeZone={week.timezone}
              rows={rows}
              selectedDay={selectedDay}
              onSelectDay={(index) => setPickedDay({ weekStart, index })}
              editable={isAdmin}
              onAdd={onAdd}
              onEdit={onEdit}
            />
          </div>
        </div>
      )}

      {isAdmin && shiftTarget && week && (
        <ShiftDialog
          target={shiftTarget}
          open={shiftOpen}
          onOpenChange={setShiftOpen}
          home={home}
          week={week}
          onDone={setNotice}
          finalFocus={shiftFinalFocus}
        />
      )}
      {isAdmin && (
        <CopyWeekDialog
          homeId={home._id}
          fromDate={addLocalDays(weekStart, -7)}
          open={copyOpen}
          onOpenChange={setCopyOpen}
          onCopied={(result) => setNotice(copySummaryText(result))}
          finalFocus={() => copyButtonRef.current ?? true}
        />
      )}
    </div>
  );
};
