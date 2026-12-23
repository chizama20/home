"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckIcon, ChevronLeftIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath, subPagePath } from "@/features/orgs/sections";
import { WEEK_PARAM } from "@/features/shifts/lib/week-param";
import { AddPunchController, EditPunchController } from "@/features/time-clock/components/punch-dialogs";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { usePayrollSettings, useTimesheetPeriod, useTimesheetPerson } from "../api/use-timesheet-queries";
import { useTimesheetActions } from "../api/use-timesheet-actions";
import { neighbourStarts, placeFromParams, placeHref, weekOfShift, type TimesheetsPlace } from "../lib/period-nav";
import type { BlockerLine } from "../lib/timesheet-view";
import type { NoClockInItem } from "../types";
import { PERSON_HEADING_ID, PersonPeriod } from "./person-period";
import { TimesheetsPeriod, type ApproveExpected } from "./timesheets-period";

type ActionCode = Exclude<BlockerLine["code"], "noClockIn" | "shiftRunning">;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const toMessage = (err: unknown) => getErrorMessage(err, "Could not do that. Try again.");

// Time → Timesheets (admin, Step 9a §11a): a pay period's hours for
// everyone, or one person's (?person=). The period is in ?period=; none
// opens the most recent period that has ended. The page wraps it in
// AdminOnly; the server checks the role on every timesheet function.
export const TimesheetsScreen = () => {
  const router = useRouter();
  const pathname = usePathname();
  const place = placeFromParams(useSearchParams());
  const { slug, weekStartDay } = useCurrentOrg();

  const settings = usePayrollSettings();
  const period = useTimesheetPeriod(place.period);
  const person = useTimesheetPerson(place.person, place.period);
  const actions = useTimesheetActions();

  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<NoClockInItem | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // The person whose timesheet was just left, to put focus back on their row.
  const leftPerson = useRef<string | null>(null);

  const go = (next: TimesheetsPlace) => {
    setNotice(null);
    window.history.pushState(null, "", placeHref(pathname, next));
  };

  // Focus follows the view: the person's name when their timesheet opens,
  // their row (whichever copy is showing) when it closes.
  const showingPerson = place.person !== null && person.data !== undefined;
  useEffect(() => {
    if (showingPerson) {
      document.getElementById(PERSON_HEADING_ID)?.focus();
      return;
    }
    const memberId = leftPerson.current;
    if (memberId === null || period.data === undefined) return;
    leftPerson.current = null;
    Array.from(document.querySelectorAll<HTMLElement>(`[data-person-open="${CSS.escape(memberId)}"]`))
      .find((el) => el.checkVisibility())
      ?.focus();
  }, [showingPerson, period.data]);

  const shownPeriod = period.data?.period ?? person.data?.period;

  const step = (direction: "previous" | "next") => {
    if (shownPeriod === undefined || settings.data === undefined) return;
    go({ period: neighbourStarts(settings.data.periods, shownPeriod)[direction], person: null });
  };

  const approve = async (periodStart: string, expected: ApproveExpected) => {
    setNotice(null);
    const approved = await actions.approve(periodStart, expected);
    setNotice(`Approved ${plural(approved, "person's", "people's")} hours.`);
  };

  // Set clock-out and Check are on the Time page's punch list (that week);
  // waiting hours fixes are in Requests.
  const blockerAction = (code: ActionCode) => {
    if (code === "fixes") router.push(subPagePath(slug, "requests"));
    else {
      const week = shownPeriod === undefined ? "" : `?${WEEK_PARAM}=${shownPeriod.start}`;
      router.push(`${orgPath(slug, "time")}${week}`);
    }
  };

  const openEdit = (punchId: string) => {
    setAdding(null);
    setEditing(punchId);
    setDialogOpen(true);
  };
  const openAdd = (item: NoClockInItem) => {
    setEditing(null);
    setAdding(item);
    setDialogOpen(true);
  };
  const linkIt = (item: NoClockInItem) => {
    if (item.unscheduledPunch !== null) openEdit(item.unscheduledPunch.punchId);
  };
  const didntWork = (item: NoClockInItem) => actions.markDidntWork(item.shiftId);
  const undoDidntWork = (item: NoClockInItem) => actions.undoDidntWork(item.shiftId);

  const addingActive = adding !== null && (period.data?.rows.find((r) => r.memberId === adding.memberId)?.active ?? true);

  return (
    <div className="max-w-5xl space-y-4">
      <div role="status">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>

      {place.person !== null && place.period !== null ? (
        <div className="max-w-3xl space-y-4">
          <Button
            variant="ghost"
            size="lg"
            className="-ml-2 h-11 md:h-8"
            onClick={() => {
              leftPerson.current = place.person;
              go({ period: place.period, person: null });
            }}
          >
            <ChevronLeftIcon aria-hidden="true" />
            All people
          </Button>
          <div className={cn("transition-opacity", person.isStale && "opacity-60")}>
            <PersonPeriod
              data={person.data}
              error={person.error === null ? null : getErrorMessage(person.error, "Could not load this timesheet. Try again.")}
              onApprove={(expected) => (person.data === undefined ? Promise.resolve() : approve(person.data.period.start, expected))}
              onReopen={async (note) => {
                if (person.data === undefined) return;
                setNotice(null);
                await actions.reopen(person.data.memberId, person.data.period.start, note);
                setNotice(`${person.data.name}'s timesheet is reopened. Approve it again once the hours are right.`);
              }}
              onBlockerAction={blockerAction}
              onEditPunch={openEdit}
              onAddClockIn={openAdd}
              onLinkIt={linkIt}
              onDidntWork={didntWork}
              onUndoDidntWork={undoDidntWork}
              toMessage={toMessage}
            />
          </div>
        </div>
      ) : (
        <div className={cn("transition-opacity", period.isStale && "opacity-60")}>
          <TimesheetsPeriod
            data={period.data}
            error={period.error === null ? null : getErrorMessage(period.error, "Could not load timesheets. Try again.")}
            onPrevious={() => step("previous")}
            onNext={() => step("next")}
            onLatest={() => go({ period: null, person: null })}
            onOpenPerson={(memberId) => {
              if (period.data !== undefined) go({ period: period.data.period.start, person: memberId });
            }}
            onApprove={(expected) => (period.data === undefined ? Promise.resolve() : approve(period.data.period.start, expected))}
            onBlockerAction={blockerAction}
            onAddClockIn={openAdd}
            onLinkIt={linkIt}
            onDidntWork={didntWork}
            onUndoDidntWork={undoDidntWork}
            onDownload={() => {
              if (period.data === undefined) return Promise.reject(new Error("Not loaded"));
              setNotice(null);
              return actions.exportApproved(period.data.period.start);
            }}
            onPrint={() => {
              if (period.data !== undefined) router.push(`${pathname}/print?period=${period.data.period.start}`);
            }}
            toMessage={toMessage}
          />
        </div>
      )}

      {editing !== null && (
        <EditPunchController key={editing} punchId={editing} open={dialogOpen} onOpenChange={setDialogOpen} />
      )}
      {adding !== null && (
        <AddPunchController
          key={adding.shiftId}
          homeId={adding.homeId}
          timezone={adding.timezone}
          weekStart={weekOfShift(adding, weekStartDay)}
          person={{ memberId: adding.memberId, name: adding.name, active: addingActive }}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
        />
      )}
    </div>
  );
};
