"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckIcon, ChevronLeftIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath, subPagePath } from "@/features/orgs/sections";
import { WEEK_PARAM } from "@/features/shifts/lib/week-param";
import { AddPunchController, EditPunchController, type PunchSaved } from "@/features/time-clock/components/punch-dialogs";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { usePayrollSettings, useTimesheetPeriod, useTimesheetPerson } from "../api/use-timesheet-queries";
import { useTimesheetActions } from "../api/use-timesheet-actions";
import { neighbourStarts, placeFromParams, placeHref, weekOfShift, type TimesheetsPlace } from "../lib/period-nav";
import type { PersonBlockerAction } from "../lib/person-actions";
import { periodTitle } from "../lib/timesheet-view";
import type { NoClockInItem } from "../types";
import { PERSON_HEADING_ID, PersonPeriod } from "./person-period";
import { ReviewPunchController } from "./review-punch-controller";
import { TimesheetsPeriod, type ApproveExpected } from "./timesheets-period";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const toMessage = (err: unknown) => getErrorMessage(err, "Could not do that. Try again.");

// "Jane Doe's punch is saved." after Edit punch from a timesheet.
const punchSavedText = (saved: PunchSaved) =>
  `${saved.name}'s punch is ${saved.kind === "voided" ? "removed" : "saved"}.${saved.hadFix ? " Their fix request is closed." : ""}`;

type Dialog =
  | { kind: "edit"; punchId: string }
  | { kind: "review"; punchId: string }
  // fromList: opened from the period's no-clock-in list, which comes back
  // after while shifts are left to settle.
  | { kind: "add"; item: NoClockInItem; fromList: boolean };

// Time → Timesheets (admin, Step 9a §11a): a pay period's hours for
// everyone, or one person's (?person=). The period is in ?period=; none
// opens the most recent period that has ended. The page wraps it in
// AdminOnly; the server checks the role on every timesheet function.
export const TimesheetsScreen = () => {
  const router = useRouter();
  const pathname = usePathname();
  const place = placeFromParams(useSearchParams());
  const { slug, weekStartDay } = useCurrentOrg();
  const now = useNow(60_000);
  const inPerson = place.person !== null && place.period !== null;

  const settings = usePayrollSettings();
  const period = useTimesheetPeriod(place.period, !inPerson);
  const person = useTimesheetPerson(place.person, place.period);
  const actions = useTimesheetActions();

  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // The confirmation line; dialogs opened from the list hand focus here.
  const noticeRef = useRef<HTMLDivElement>(null);
  // The person whose timesheet was just left, to put focus back on their row.
  const leftPerson = useRef<string | null>(null);
  // The person view was opened from the list: Back is the browser's Back.
  const openedFromList = useRef(false);

  const go = (next: TimesheetsPlace) => {
    setNotice(null);
    window.history.pushState(null, "", placeHref(pathname, next));
  };

  // Focus follows the view: the person's name when their timesheet opens,
  // their row (whichever copy is showing) when it closes.
  const showingPerson = inPerson && person.data !== undefined;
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

  const shownPeriod = inPerson ? person.data?.period : period.data?.period;

  const step = (direction: "previous" | "next") => {
    if (shownPeriod === undefined || settings.data === undefined) return;
    go({ period: neighbourStarts(settings.data.periods, shownPeriod)[direction], person: null });
  };

  // Batches go one after another (each all or nothing); if a later one
  // fails, the notice keeps what was approved before the error shows.
  const approve = async (periodStart: string, batches: ApproveExpected[]) => {
    setNotice(null);
    let approved = 0;
    try {
      for (const batch of batches) approved += await actions.approve(periodStart, batch);
    } finally {
      if (approved > 0) setNotice(`Approved ${plural(approved, "person's", "people's")} hours.`);
    }
  };

  const reviewFixes = () => router.push(subPagePath(slug, "requests"));

  const openDialog = (next: Dialog) => {
    setDialog(next);
    setDialogOpen(true);
  };

  const personAction = (action: PersonBlockerAction) => {
    if (action.kind === "review") openDialog({ kind: "review", punchId: action.punchId });
    else if (action.kind === "requests") reviewFixes();
    else router.push(`${orgPath(slug, "time")}?${WEEK_PARAM}=${action.week}`);
  };

  const linkIt = (item: NoClockInItem) => {
    if (item.unscheduledPunch !== null) openDialog({ kind: "edit", punchId: item.unscheduledPunch.punchId });
  };
  const didntWork = (item: NoClockInItem) => actions.markDidntWork(item.shiftId);
  const undoDidntWork = (item: NoClockInItem) => actions.undoDidntWork(item.shiftId);

  // After a dialog from the list: back to the list while shifts are left,
  // else the confirmation line. From the person view: their name.
  const dialogFinalFocus = () =>
    (inPerson ? document.getElementById(PERSON_HEADING_ID) : noticeRef.current) ?? true;

  const onDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
    if (open || dialog?.kind !== "add" || !dialog.fromList) return;
    const left = (period.data?.noClockIn ?? []).filter(
      (i) => !i.settled && !i.locked && i.shiftId !== dialog.item.shiftId,
    );
    if (left.length > 0) setReviewOpen(true);
  };

  const addingActive =
    dialog?.kind !== "add"
      ? true
      : inPerson
        ? (person.data?.active ?? true)
        : (period.data?.rows.find((r) => r.memberId === dialog.item.memberId)?.active ?? true);

  return (
    <div className="max-w-5xl space-y-4">
      <p aria-live="polite" className="sr-only">
        {shownPeriod === undefined ? "" : periodTitle(shownPeriod)}
      </p>
      <div ref={noticeRef} tabIndex={-1} role="status" className="outline-none">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>

      {inPerson ? (
        <div className="max-w-3xl space-y-4">
          <Button
            variant="ghost"
            size="lg"
            className="-ml-2 h-11 md:h-8"
            onClick={() => {
              leftPerson.current = place.person;
              setNotice(null);
              if (openedFromList.current) {
                openedFromList.current = false;
                window.history.back();
              } else {
                go({ period: place.period, person: null });
              }
            }}
          >
            <ChevronLeftIcon aria-hidden="true" />
            All people
          </Button>
          <div className={cn("transition-opacity", person.isStale && "opacity-60")}>
            <PersonPeriod
              data={person.data}
              error={person.error === null ? null : getErrorMessage(person.error, "Could not load this timesheet. Try again.")}
              now={now}
              weekStartDay={weekStartDay}
              onApprove={(expected) =>
                person.data === undefined ? Promise.resolve() : approve(person.data.period.start, [expected])
              }
              onReopen={async (note) => {
                if (person.data === undefined) return;
                setNotice(null);
                await actions.reopen(person.data.memberId, person.data.period.start, note);
                setNotice(`${person.data.name}'s timesheet is reopened. Approve it again once the hours are right.`);
              }}
              onBlockerAction={personAction}
              onEditPunch={(punchId) => openDialog({ kind: "edit", punchId })}
              onAddClockIn={(item) => openDialog({ kind: "add", item, fromList: false })}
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
            canGoLatest={place.period !== null}
            onPrevious={() => step("previous")}
            onNext={() => step("next")}
            onLatest={() => go({ period: null, person: null })}
            onOpenPerson={(memberId) => {
              if (period.data === undefined) return;
              openedFromList.current = true;
              go({ period: period.data.period.start, person: memberId });
            }}
            onApprove={(batches) => (period.data === undefined ? Promise.resolve() : approve(period.data.period.start, batches))}
            onReviewFixes={reviewFixes}
            reviewOpen={reviewOpen}
            onReviewOpenChange={setReviewOpen}
            onAddClockIn={(item) => openDialog({ kind: "add", item, fromList: true })}
            onLinkIt={linkIt}
            onDidntWork={didntWork}
            onUndoDidntWork={undoDidntWork}
            onDownload={() => {
              if (period.data === undefined) return Promise.reject(new Error("Timesheets haven't loaded yet."));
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

      {dialog?.kind === "edit" && (
        <EditPunchController
          key={dialog.punchId}
          punchId={dialog.punchId}
          open={dialogOpen}
          onOpenChange={onDialogOpenChange}
          onSaved={(saved) => setNotice(punchSavedText(saved))}
          finalFocus={dialogFinalFocus}
        />
      )}
      {dialog?.kind === "review" && (
        <ReviewPunchController
          key={dialog.punchId}
          punchId={dialog.punchId}
          open={dialogOpen}
          onOpenChange={onDialogOpenChange}
          onSaved={setNotice}
          finalFocus={dialogFinalFocus}
        />
      )}
      {dialog?.kind === "add" && (
        <AddPunchController
          key={dialog.item.shiftId}
          homeId={dialog.item.homeId}
          timezone={dialog.item.timezone}
          weekStart={weekOfShift(dialog.item, weekStartDay)}
          person={{ memberId: dialog.item.memberId, name: dialog.item.name, active: addingActive }}
          open={dialogOpen}
          onOpenChange={onDialogOpenChange}
          onAdded={setNotice}
          finalFocus={dialogFinalFocus}
        />
      )}
    </div>
  );
};
