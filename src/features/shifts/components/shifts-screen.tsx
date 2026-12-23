"use client";

import { useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import {
  CalendarDaysIcon,
  CheckIcon,
  CopyIcon,
  HouseIcon,
  PlusIcon,
  SendIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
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
import { orgPath } from "@/features/orgs/sections";
import { getErrorCode } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { addLocalDays, localDateString } from "../../../../convex/lib/localTime";
import { usePublishWeekPreview } from "../api/use-publish-week-preview";
import { useWeekMarkers } from "../api/use-schedule-warnings";
import { useWeek } from "../api/use-week";
import { useWeekNavigation } from "../hooks/use-week-navigation";
import { copySummaryText } from "../lib/copy-week-copy";
import {
  draftHint,
  publishButtonLabel,
  publishCounts,
  publishSummaryText,
} from "../lib/publish-copy";
import { shiftWarnings as warnedShifts, weekCellMarkers } from "../lib/schedule-warnings";
import { weekRangeLabel } from "../lib/shift-format";
import { buildWeekRows, isEmptyWeek, selfFirst, type WeekShift } from "../lib/week-layout";
import { WEEK_PARAM } from "../lib/week-param";
import { CopyWeekDialog } from "./copy-week-dialog";
import { PublishWeekDialog } from "./publish-week-dialog";
import { ShiftDialog, type ShiftDialogTarget } from "./shift-dialog";
import { ShiftsViewSwitch, ShiftsViewSwitchSkeleton } from "./shifts-view-switch";
import { WeekDayList } from "./week-day-list";
import { WeekGrid, type AddTarget } from "./week-grid";
import { WeekSkeleton } from "./week-skeleton";
import { WeekToolbar } from "./week-toolbar";

// Re-read the clock each minute so "today" rolls over at the home's midnight.
const CLOCK_TICK_MS = 60_000;

// The Shifts page: one home (the header's switcher), one week (in the URL).
// Admins build the week and publish it; staff read the published schedule,
// their own row first, as the second view of their Shifts tab.
export const ShiftsScreen = () => {
  const { role } = useCurrentOrg();
  if (role === "admin") return <ShiftsBody />;
  return (
    <div className="space-y-4">
      <ShiftsViewSwitch current="shifts" />
      <ShiftsBody />
    </div>
  );
};

const ShiftsBody = () => {
  const { homes, currentHome } = useCurrentHome();

  if (homes === undefined) return <WeekLoading />;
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

// The Suspense fallback: the staff view switch, then the week loading.
export const ShiftsLoading = () => {
  const { role } = useCurrentOrg();
  if (role === "admin") return <WeekLoading />;
  return (
    <div className="space-y-4">
      <ShiftsViewSwitchSkeleton />
      <WeekLoading />
    </div>
  );
};

// The first load: toolbar and week placeholders.
const WeekLoading = () => (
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
  const { role, weekStartDay, memberId, slug } = useCurrentOrg();
  const isAdmin = role === "admin";
  const now = useNow(CLOCK_TICK_MS);

  // Weeks are the home's local weeks, never the device's.
  const today = localDateString(now, home.timezone);
  const nav = useWeekNavigation(today, weekStartDay);
  const { weekStart } = nav;
  const { data: week, isStale, error } = useWeek(home._id, weekStart);
  // Availability / time-off marks and chip warnings (admins only; the hook skips
  // for staff). Used only once they match the week on screen.
  const markers = useWeekMarkers(home._id, weekStart);
  const cellMarkers = useMemo(
    () => (markers === undefined ? null : weekCellMarkers(markers, weekStart)),
    [markers, weekStart],
  );
  const shiftWarnings = useMemo(
    () => (markers === undefined ? new Map() : warnedShifts(markers, weekStart)),
    [markers, weekStart],
  );

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addLocalDays(weekStart, i)),
    [weekStart],
  );
  const rows = useMemo(() => {
    if (week === undefined) return [];
    const built = buildWeekRows(week, isAdmin);
    return isAdmin ? built : selfFirst(built, memberId);
  }, [week, isAdmin, memberId]);

  // Drafts in the week on screen (stale weeks don't count): they label the
  // Publish button and the hint.
  const counts = publishCounts(week !== undefined && !isStale ? week.shifts : []);

  // The phone list's day: today when it's in the week, else the first day,
  // until the person picks one.
  const [pickedDay, setPickedDay] = useState<{ weekStart: string; index: number } | null>(null);
  const selectedDay =
    pickedDay?.weekStart === weekStart ? pickedDay.index : Math.max(0, days.indexOf(today));

  const [shiftTarget, setShiftTarget] = useState<ShiftDialogTarget | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  // The clock as the publish confirm opened, held while it's open.
  const [publishNow, setPublishNow] = useState<number | null>(null);
  // What publishing would do, live only while the confirm is open.
  const { data: publishPreview, error: publishPreviewError } = usePublishWeekPreview(
    home._id,
    weekStart,
    publishNow,
    isAdmin && publishOpen,
  );
  // The last change in words, above the schedule.
  const [notice, setNotice] = useState<string | null>(null);
  const returnTo = useRef<ReturnFocus>({ el: null, cellKey: null });
  const copyButtonRef = useRef<HTMLButtonElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const publishButtonRef = useRef<HTMLButtonElement>(null);

  // Moving to another week clears the last change's line.
  const moveTo = (go: () => void) => () => {
    go();
    setNotice(null);
  };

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

  const openPublish = () => {
    setNotice(null);
    setPublishNow(Date.now());
    setPublishOpen(true);
  };

  // After publishing, the Publish button is gone (nothing left to publish):
  // land on Add shift instead.
  const publishFinalFocus = () => {
    const button = publishButtonRef.current;
    if (button !== null && isShown(button)) return button;
    return addButtonRef.current ?? true;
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
  const hint = isAdmin ? draftHint(counts) : null;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneHint =
    deviceZone !== home.timezone
      ? `Times are in ${home.name}'s time zone, ${timezoneLabel(home.timezone)}.`
      : null;

  // In the toolbar it's icon-only on phones, so Add shift and Publish fit
  // on one line at 375px; the label stays for screen readers.
  const copyButton = (compact: boolean) => (
    <Button
      ref={copyButtonRef}
      variant="outline"
      size="lg"
      className={cn("h-11 md:h-8", compact && "max-sm:w-11 max-sm:px-0")}
      onClick={openCopy}
    >
      <CopyIcon aria-hidden="true" />
      <span className={cn(compact && "max-sm:sr-only")}>Copy last week</span>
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
  const addButton = (label: string, variant: "default" | "outline", ref?: typeof addButtonRef) => (
    <Button ref={ref} variant={variant} size="lg" className="h-11 md:h-8" onClick={onAddFromButton}>
      <PlusIcon aria-hidden="true" />
      {label}
    </Button>
  );
  // Publish is the toolbar's main action while the week has drafts ready
  // (quiet when every draft needs a new time first); once everything is
  // out, a quiet line says so instead.
  const publishStatus =
    counts.drafts > 0 ? (
      <Button
        ref={publishButtonRef}
        variant={counts.ready > 0 ? "default" : "outline"}
        size="lg"
        className="h-11 md:h-8"
        onClick={openPublish}
      >
        <SendIcon aria-hidden="true" />
        {publishButtonLabel(counts.ready)}
      </Button>
    ) : counts.state === "published" ? (
      <p className="flex h-11 items-center gap-1.5 text-sm text-muted-foreground md:h-8">
        <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
        All shifts published
      </p>
    ) : null;

  return (
    <div className="space-y-4">
      <WeekToolbar
        weekStart={week !== undefined && !isStale ? week.weekStartDate : weekStart}
        onPrevious={moveTo(nav.goToPrevious)}
        onNext={moveTo(nav.goToNext)}
        onThisWeek={moveTo(nav.goToThisWeek)}
        actions={
          !isAdmin ? undefined : week === undefined ? (
            actionPlaceholders
          ) : !empty ? (
            <>
              {copyButton(true)}
              {addButton("Add shift", "outline", addButtonRef)}
              {publishStatus}
            </>
          ) : undefined
        }
      />

      {(hint !== null || zoneHint !== null || week?.truncated) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {(hint !== null || zoneHint !== null) && (
            <p>{[hint, zoneHint].filter(Boolean).join(" ")}</p>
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
            <EmptyTitle>No published shifts this week</EmptyTitle>
            <EmptyDescription>
              When an admin publishes the schedule for {home.name}, it shows here. Your own
              shifts at every home are on My shifts.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link
              href={`${orgPath(slug, "my-shifts")}?${WEEK_PARAM}=${weekStart}`}
              className={buttonVariants({ variant: "outline", size: "lg", className: "h-11" })}
            >
              See my shifts
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <div
          aria-busy={isStale}
          inert={isStale}
          // The grid needs 56rem; below that (tablets, the compact rail, 200%
          // zoom) the day list shows instead, so columns never squish.
          className={cn("@container/week space-y-4 transition-opacity", isStale && "opacity-60")}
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
                {copyButton(false)}
                {addButton("Add a shift", "default")}
              </EmptyContent>
            </Empty>
          )}
          <div className="hidden @4xl/week:block">
            <WeekGrid
              caption={`Shifts at ${home.name}, ${weekRangeLabel(weekStart)}`}
              days={week.days}
              today={today}
              timeZone={week.timezone}
              rows={rows}
              markers={cellMarkers}
              shiftWarnings={shiftWarnings}
              selfMemberId={memberId}
              editable={isAdmin}
              onAdd={onAdd}
              onEdit={onEdit}
            />
          </div>
          <div className="max-w-3xl @4xl/week:hidden">
            <WeekDayList
              days={week.days}
              today={today}
              timeZone={week.timezone}
              rows={rows}
              markers={cellMarkers}
              shiftWarnings={shiftWarnings}
              selectedDay={selectedDay}
              onSelectDay={(index) => setPickedDay({ weekStart, index })}
              selfMemberId={memberId}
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
      {isAdmin && (
        <PublishWeekDialog
          homeId={home._id}
          date={weekStart}
          preview={publishPreview}
          previewError={publishPreviewError}
          open={publishOpen}
          onOpenChange={setPublishOpen}
          onPublished={(result) => setNotice(publishSummaryText(result))}
          finalFocus={publishFinalFocus}
        />
      )}
    </div>
  );
};
