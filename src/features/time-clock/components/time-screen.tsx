"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, HouseIcon, PlusIcon } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Home } from "@/features/homes/api/use-homes";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { subPagePath } from "@/features/orgs/sections";
import { useWeekNavigation } from "@/features/shifts/hooks/use-week-navigation";
import { shortDate } from "@/features/shifts/lib/shift-format";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { localDateString } from "../../../../convex/lib/localTime";
import { useMyHours, usePunchList } from "../api/use-punch-hours";
import { useFixRequests, useMyFixes } from "../api/use-punch-fixes";
import { usePunchReview } from "../api/use-punch-review";
import { actualRange, punchDay } from "../lib/hours-layout";
import { LOCKED_TEXT } from "../lib/punch-edit";
import { rowControl, toCheckItem } from "../lib/punch-review";
import type { ClockOutToCheck, MyPunch, PunchListRow } from "../types";
import { AskFixDialog } from "./ask-fix-dialog";
import { ReviewDialog } from "./clock-outs-to-check";
import { MyHours } from "./my-hours";
import { AddPunchController, EditPunchController, PunchHistoryController, type PunchSaved } from "./punch-dialogs";
import { PunchList } from "./punch-list";

// Re-read the clock each minute: "past due" and "this week" move with it.
const CLOCK_TICK_MS = 60_000;

// The Time page (Step 8a). Staff: My hours. Admins: "My hours | Team",
// opening on Team, the punch list for the home picked in the header. The
// week lives in ?week= (any day of it), as on My shifts, and is shared by
// both views.
export const TimeScreen = () => {
  const { role, slug } = useCurrentOrg();
  if (role !== "admin") return <MyHoursView />;
  return (
    <Tabs defaultValue="team" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <TabsList aria-label="Whose hours" className="w-full sm:w-fit">
          <TabsTrigger value="mine" className="h-11 flex-auto sm:flex-none md:h-8">
            My hours
          </TabsTrigger>
          <TabsTrigger value="team" className="h-11 flex-auto sm:flex-none md:h-8">
            Team
          </TabsTrigger>
        </TabsList>
        <Link
          href={subPagePath(slug, "timesheets")}
          className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 md:h-8" })}
        >
          Timesheets
        </Link>
      </div>
      <TabsContent value="mine">
        <MyHoursView />
      </TabsContent>
      <TabsContent value="team">
        <TeamView />
      </TabsContent>
    </Tabs>
  );
};

// "This week" reads in the home being viewed (each punch still reads in
// its own home's zone), or the device's zone with no homes.
const useTimeWeek = () => {
  const { weekStartDay } = useCurrentOrg();
  const { currentHome } = useCurrentHome();
  const now = useNow(CLOCK_TICK_MS);
  const zone = currentHome?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return { now, nav: useWeekNavigation(localDateString(now, zone), weekStartDay) };
};

// Staff hours, with "Ask for a fix" on a closed punch (Step 8b §5.6).
const MyHoursView = () => {
  const { nav } = useTimeWeek();
  const { data, isStale, error } = useMyHours(nav.weekStart);
  const fixes = useMyFixes();
  const { request, cancel } = useFixRequests();
  const [asking, setAsking] = useState<MyPunch | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Where focus goes once the row has redrawn: its Take back after sending,
  // its More options after taking back. A new object each time.
  const [focusRequest, setFocusRequest] = useState<{ selector: string } | null>(null);

  useEffect(() => {
    if (focusRequest === null) return;
    const el = document.querySelector<HTMLElement>(focusRequest.selector);
    if (el !== null && el.checkVisibility()) el.focus();
  }, [focusRequest, fixes]);

  return (
    <>
      <div role="status">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
      <MyHours
        weekStart={data !== undefined && !isStale ? data.weekStartDate : nav.weekStart}
        data={data}
        error={error === null ? null : getErrorMessage(error, "Could not load your hours. Try again.")}
        onPrevious={nav.goToPrevious}
        onNext={nav.goToNext}
        onThisWeek={nav.goToThisWeek}
        fixes={fixes}
        onAskFix={(punch) => {
          setNotice(null);
          setAsking(punch);
          setAskOpen(true);
        }}
        onCancelFix={async (fix) => {
          setNotice(null);
          await cancel(fix._id);
          setNotice("You took back your fix request.");
          setFocusRequest({ selector: `[data-fix-more="${CSS.escape(fix.punchId)}"]` });
        }}
        toMessage={(err) => getErrorMessage(err, "Could not take it back. Try again.")}
      />
      {asking !== null && asking.clockOutAt !== null && (
        <AskFixDialog
          key={asking._id}
          punch={{
            punchId: asking._id,
            clockInAt: asking.clockInAt,
            clockOutAt: asking.clockOutAt,
            timezone: asking.timezone,
            homeName: asking.homeName,
          }}
          open={askOpen}
          onOpenChange={setAskOpen}
          onSend={async (args) => {
            await request(args);
            setNotice("Sent to your admin.");
            setFocusRequest({ selector: `[data-fix-cancel="${CSS.escape(args.punchId)}"]` });
          }}
          // Back to the row's More options; once sent, the effect above
          // moves on to its Take back when it appears.
          finalFocus={() =>
            document.querySelector<HTMLElement>(`[data-fix-more="${CSS.escape(asking._id)}"]`) ?? true
          }
        />
      )}
    </>
  );
};

const TeamView = () => {
  const { homes, currentHome } = useCurrentHome();
  if (homes !== undefined && currentHome === null) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HouseIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No homes yet</EmptyTitle>
          <EmptyDescription>Hours show here once your organization adds a home.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return <HomePunches home={currentHome} />;
};

interface HomePunchesProps {
  // The header's home; null while homes load.
  home: Home | null;
}

// One home's punches that week, each with its review action (Set
// clock-out on an open punch past due, Check on one waiting for an admin:
// the review dialog Dash uses) and Edit (Step 8b, any punch not removed).
// "Add a punch" in the toolbar for someone who forgot to clock in.
const HomePunches = ({ home }: HomePunchesProps) => {
  const { now, nav } = useTimeWeek();
  const { data, isStale, error } = usePunchList(home?._id ?? null, nav.weekStart);
  const { setClockOut, confirm, changeClockOut } = usePunchReview();
  const [active, setActive] = useState<ClockOutToCheck | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // What the last edit, add or void did, in words (it stays after the
  // dialog closes); a void moves focus here, as its row is gone.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const lastSaved = useRef<PunchSaved["kind"] | null>(null);

  const renderAction = (row: PunchListRow) => {
    if (home === null || data === undefined) return null;
    const where = `${row.name ?? "Unnamed member"}, ${shortDate(punchDay(row, data.timezone))}, ${actualRange(row, data.timezone)}`;
    const control = rowControl(row, now);
    if (control.kind === "locked") return <p className="text-xs text-muted-foreground">{LOCKED_TEXT}</p>;
    if (control.kind === "history") {
      return (
        <Button
          data-punch-history={row._id}
          variant="ghost"
          size="lg"
          className="h-11 flex-1 sm:flex-none md:h-8"
          aria-label={`History: removed punch, ${where}`}
          onClick={() => {
            setViewing(row._id);
            setHistoryOpen(true);
          }}
        >
          History
        </Button>
      );
    }
    const action = control.review;
    const edit = (
      <Button
        data-punch-edit={row._id}
        variant="outline"
        size="lg"
        className="h-11 flex-1 sm:flex-none md:h-8"
        aria-label={`Edit punch: ${where}`}
        onClick={() => {
          setNotice(null);
          lastSaved.current = null;
          setEditing(row._id);
          setEditOpen(true);
        }}
      >
        Edit
      </Button>
    );
    const label = action === "setClockOut" ? "Set clock-out" : "Check";
    return (
      <div className="flex gap-2 sm:justify-end">
        {action !== null && (
          <Button
            data-punch-action={row._id}
            variant={action === "setClockOut" ? "default" : "outline"}
            size="lg"
            className="h-11 flex-1 sm:flex-none md:h-8"
            aria-label={`${label}: ${where}`}
            onClick={() => {
              setActive(toCheckItem(row, home, data.timezone, now));
              setOpen(true);
            }}
          >
            {label}
          </Button>
        )}
        {edit}
      </div>
    );
  };

  return (
    <>
      <div ref={noticeRef} tabIndex={-1} role="status" className="outline-none">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
      <PunchList
        homeName={home?.name ?? "this home"}
        weekStart={data !== undefined && !isStale ? data.weekStartDate : nav.weekStart}
        onPrevious={nav.goToPrevious}
        onNext={nav.goToNext}
        onThisWeek={nav.goToThisWeek}
        data={data}
        error={error === null ? null : getErrorMessage(error, "Could not load punches. Try again.")}
        renderAction={renderAction}
        actions={
          home !== null && (
            <Button
              id="add-punch-trigger"
              variant="outline"
              size="lg"
              className="h-11 md:h-8"
              onClick={() => {
                setNotice(null);
                setAdding(true);
              }}
            >
              <PlusIcon aria-hidden="true" />
              Add a punch
            </Button>
          )
        }
      />
      {active !== null && (
        <ReviewDialog
          key={active.punchId}
          item={active}
          now={now}
          open={open}
          onOpenChange={setOpen}
          onSetClockOut={setClockOut}
          onConfirm={confirm}
          onChangeClockOut={changeClockOut}
          // Back to the row's button (it stays: the punch is still listed).
          finalFocus={() => visibleControl("data-punch-action", active.punchId) ?? true}
        />
      )}
      {editing !== null && (
        <EditPunchController
          key={editing}
          punchId={editing}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={(saved) => {
            lastSaved.current = saved.kind;
            setNotice(
              saved.kind === "voided"
                ? `Voided ${saved.name}'s punch. Show removed to see it.`
                : `Saved ${saved.name}'s punch.`,
            );
          }}
          // Back to the row's Edit; after a void its row is gone, so the
          // line saying so.
          finalFocus={() =>
            lastSaved.current === "voided"
              ? (noticeRef.current ?? true)
              : (visibleControl("data-punch-edit", editing) ?? true)
          }
        />
      )}
      {viewing !== null && (
        <PunchHistoryController
          key={viewing}
          punchId={viewing}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          finalFocus={() => visibleControl("data-punch-history", viewing) ?? true}
        />
      )}
      {home !== null && (
        <AddPunchController
          homeId={home._id}
          timezone={data?.timezone ?? home.timezone}
          weekStart={data !== undefined && !isStale ? data.weekStartDate : nav.weekStart}
          person={null}
          open={adding}
          onOpenChange={setAdding}
          onAdded={(text) => setNotice(text)}
          finalFocus={() => document.getElementById("add-punch-trigger") ?? true}
        />
      )}
    </>
  );
};

// The list renders each action twice (the wide table and the phone cards,
// one hidden by CSS), so focus goes back to whichever copy is showing.
const visibleControl = (attribute: "data-punch-action" | "data-punch-edit" | "data-punch-history", punchId: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(`[${attribute}="${CSS.escape(punchId)}"]`)).find((el) =>
    el.checkVisibility(),
  );

// The Suspense fallback while ?week= is read: the week bar, then a list.
export const TimeLoading = () => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      Loading hours
    </span>
    <Skeleton className="h-11 w-64 max-w-full md:h-8" />
    <Skeleton className="h-24 w-full max-w-3xl" />
  </div>
);
