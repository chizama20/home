"use client";

import { useRef, useState } from "react";
import { ClockIcon, PrinterIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  approveAllState,
  BLOCKER_TEXT,
  downloadedText,
  freezeApproval,
  goLiveNote,
  periodTitle,
  shortWeekNote,
  statusLine,
  TRUNCATED_TEXT,
  type BlockerLine,
  type FrozenApproval,
} from "../lib/timesheet-view";
import type { NoClockInItem, TimesheetPeriod, TimesheetRow } from "../types";
import { ApproveAllDialog } from "./approve-all-dialog";
import { BlockersCard } from "./blockers-card";
import { DownloadControls, type DownloadResult } from "./download-controls";
import { NoClockInList } from "./no-clock-in-list";
import { PeriodToolbar } from "./period-toolbar";
import { TimesheetRows } from "./timesheet-rows";
import { TONE_CLASS } from "./tone";

export type ApproveExpected = { memberId: string; checksum: string }[];

// Blockers whose fix is on each person's own timesheet.
type PeopleBlocker = "stillClockedIn" | "toCheck";

interface TimesheetsPeriodProps {
  // undefined while loading.
  data: TimesheetPeriod | undefined;
  // Already mapped to words.
  error: string | null;
  // The period was asked for by URL: an error then offers the latest one.
  canGoLatest: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onLatest: () => void;
  onOpenPerson: (memberId: string) => void;
  // One person's Approve and Approve all are the same call (§5.4), sent
  // in batches of at most 200 people.
  onApprove: (batches: ApproveExpected[]) => Promise<void>;
  // Hours fixes waiting: the Requests inbox.
  onReviewFixes: () => void;
  // The shifts-with-no-clock-in list, open from the page so it can come
  // back after an Add clock-in.
  reviewOpen: boolean;
  onReviewOpenChange: (open: boolean) => void;
  onAddClockIn: (item: NoClockInItem) => void;
  onLinkIt: (item: NoClockInItem) => void;
  onDidntWork: (item: NoClockInItem) => Promise<void>;
  onUndoDidntWork: (item: NoClockInItem) => Promise<void>;
  onDownload: () => Promise<DownloadResult>;
  onPrint: () => void;
  toMessage: (err: unknown) => string;
}

// The Timesheets page body (Time → Timesheets, admin; §11a): the period
// and its status in words, what must be fixed first, Approve all, Download
// for payroll and Print summary, then everyone's hours. Keyed by period,
// so nothing (a frozen approval, an open list) carries over to another.
export const TimesheetsPeriod = (props: TimesheetsPeriodProps) => {
  const { data, error, canGoLatest, onLatest } = props;
  if (error !== null) {
    return (
      <div className="space-y-3">
        <FormAlert>{error}</FormAlert>
        {canGoLatest && (
          <Button variant="outline" size="lg" className="h-11 md:h-8" onClick={onLatest}>
            Go to the latest period
          </Button>
        )}
      </div>
    );
  }
  if (data === undefined) return <TimesheetsPeriodSkeleton />;
  return <PeriodBody key={data.period.start} {...props} data={data} />;
};

const PeriodBody = ({
  data,
  onPrevious,
  onNext,
  onLatest,
  onOpenPerson,
  onApprove,
  onReviewFixes,
  reviewOpen,
  onReviewOpenChange,
  onAddClockIn,
  onLinkIt,
  onDidntWork,
  onUndoDidntWork,
  onDownload,
  onPrint,
  toMessage,
}: TimesheetsPeriodProps & { data: TimesheetPeriod }) => {
  // The list Approve all was pressed on (review M1): the confirm names and
  // sends exactly this, whatever the live page does meanwhile.
  const [frozen, setFrozen] = useState<FrozenApproval | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [people, setPeople] = useState<PeopleBlocker | null>(null);
  // Where focus lands after Approve all: its button is gone once everyone
  // is approved, and the status line then says so.
  const statusRef = useRef<HTMLParagraphElement>(null);

  const status = statusLine(data);
  const approveAll = approveAllState(data);
  const approvedCount = data.rows.filter((r) => r.approval.status === "approved").length;
  const goLive = goLiveNote(data, data.timezone);
  const notes = [
    ...(data.truncated ? [TRUNCATED_TEXT] : []),
    ...data.shortWeeks.map(shortWeekNote),
    ...(goLive === null ? [] : [goLive]),
  ];

  // Still clocked in and Check are settled on each person's timesheet: one
  // person opens it, several get a list.
  const openPeople = (code: PeopleBlocker) => {
    const affected = data.rows.filter((r) => r.blockers.includes(code));
    if (affected.length === 1) onOpenPerson(affected[0].memberId);
    else setPeople(code);
  };

  const blockerAction = (code: BlockerLine["code"]) => {
    if (code === "noClockIn") onReviewOpenChange(true);
    else if (code === "fixes") onReviewFixes();
    else if (code === "stillClockedIn" || code === "toCheck") openPeople(code);
  };

  // Close the list before a Step 8 dialog opens, so dialogs never stack.
  const leaveReview = (open: (item: NoClockInItem) => void) => (item: NoClockInItem) => {
    onReviewOpenChange(false);
    open(item);
  };

  const approveOne = (row: TimesheetRow) =>
    row.checksum === null ? Promise.resolve() : onApprove([[{ memberId: row.memberId, checksum: row.checksum }]]);

  const affected = people === null ? [] : data.rows.filter((r) => r.blockers.includes(people));

  return (
    <div className="space-y-4">
      <PeriodToolbar
        period={data.period}
        rulesLabel={data.rulesLabel}
        onPrevious={onPrevious}
        onNext={onNext}
        onLatest={onLatest}
      />

      <p ref={statusRef} tabIndex={-1} className="text-sm outline-none">
        <span className={cn("font-medium", TONE_CLASS[status.tone])}>{status.text}</span>
        {data.lastExport !== null && (
          <span className="text-muted-foreground"> · {downloadedText(data.lastExport, data.timezone)}</span>
        )}
      </p>

      {notes.map((note) => (
        <p key={note} className="flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {note}
        </p>
      ))}

      <BlockersCard blockers={data.blockers} onAction={blockerAction} />

      {data.rows.length === 0 ? (
        <Empty className="min-h-48 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClockIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No hours in {periodTitle(data.period)}</EmptyTitle>
            <EmptyDescription>
              When staff clock in during this pay period, their hours show here for approval.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="space-y-3">
            {approveAll.kind !== "done" && (
              <div className="space-y-1">
                <Button
                  size="lg"
                  className="h-11 md:h-8"
                  disabled={approveAll.kind !== "ready"}
                  aria-describedby={approveAll.reasons.length > 0 ? "approve-all-reasons" : undefined}
                  onClick={() => {
                    const next = freezeApproval(approveAll);
                    if (next === null) return;
                    setFrozen(next);
                    setConfirming(true);
                  }}
                >
                  Approve all
                </Button>
                {approveAll.reasons.length > 0 && (
                  <p id="approve-all-reasons" className="text-xs text-muted-foreground">
                    {approveAll.kind === "blocked" ? "Can't approve all yet: " : ""}
                    {approveAll.reasons.join(" · ")}
                  </p>
                )}
              </div>
            )}
            <DownloadControls
              approvedCount={approvedCount}
              notApprovedCount={data.truncated ? null : data.rows.length - approvedCount}
              primary={approveAll.kind === "done"}
              onDownload={onDownload}
              toMessage={toMessage}
            >
              <Button variant="outline" size="lg" className="h-11 md:h-8" onClick={onPrint}>
                <PrinterIcon aria-hidden="true" />
                Print summary
              </Button>
            </DownloadControls>
          </div>

          <TimesheetRows
            rows={data.rows}
            timezone={data.timezone}
            onOpenPerson={onOpenPerson}
            onApprove={approveOne}
            toMessage={toMessage}
          />
        </>
      )}

      {frozen !== null && (
        <ApproveAllDialog
          count={frozen.expected.length}
          period={data.period}
          open={confirming}
          onOpenChange={setConfirming}
          onApprove={() => onApprove(frozen.batches)}
          toMessage={toMessage}
          finalFocus={statusRef}
        />
      )}

      <Dialog open={people !== null} onOpenChange={(open) => !open && setPeople(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{people === null ? "" : BLOCKER_TEXT[people]}</DialogTitle>
            <DialogDescription>
              Open each person&apos;s timesheet to settle it.
            </DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {affected.map((row) => (
              <li key={row.memberId} className="flex items-center justify-between gap-3 py-2 pr-2 pl-4">
                <span className="min-w-0 text-sm">
                  <span className="font-medium break-words">{row.name}</span>
                  {people === "stillClockedIn" && row.openSince !== null && !row.openPastDue && (
                    <span className="block text-xs text-muted-foreground">Still on shift, nothing to do yet</span>
                  )}
                </span>
                <Button
                  variant="outline"
                  size="lg"
                  className="h-11 shrink-0 md:h-8"
                  aria-label={`Open ${row.name}'s timesheet`}
                  onClick={() => {
                    setPeople(null);
                    onOpenPerson(row.memberId);
                  }}
                >
                  Open
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={reviewOpen} onOpenChange={onReviewOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Shifts with no clock-in</DialogTitle>
            <DialogDescription>
              Add the clock-in if they worked, or mark that they didn&apos;t. Each one needs an answer before
              approval.
            </DialogDescription>
          </DialogHeader>
          <NoClockInList
            items={data.noClockIn}
            showNames
            onAddClockIn={leaveReview(onAddClockIn)}
            onLinkIt={leaveReview(onLinkIt)}
            onDidntWork={onDidntWork}
            onUndo={onUndoDidntWork}
            toMessage={toMessage}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
};

export const TimesheetsPeriodSkeleton = () => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      Loading timesheets
    </span>
    <div className="flex items-center gap-2">
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="size-11 md:size-8" />
      <Skeleton className="h-5 w-40" />
    </div>
    <Skeleton className="h-4 w-48" />
    <Skeleton className="h-11 w-32 md:h-8" />
    <div className="space-y-3 rounded-lg border border-border bg-card px-4 py-3">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex justify-between gap-3">
          <Skeleton className="h-4 w-40 max-w-full" />
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  </div>
);
