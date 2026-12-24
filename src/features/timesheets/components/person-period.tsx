"use client";

import { useId, useState } from "react";
import { CheckIcon, ChevronDownIcon, LockIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { timezoneLabel } from "@/features/homes/timezones";
import { PunchTags } from "@/features/time-clock/components/punch-tags";
import { shortDate } from "@/features/shifts/lib/shift-format";
import { cn } from "@/lib/utils";
import { personBlockers, type PersonBlockerAction } from "../lib/person-actions";
import {
  approvalText,
  canApprove,
  dayTotalMs,
  earlierPunchText,
  figuresText,
  historyLine,
  hoursText,
  lockedByText,
  openSinceText,
  periodTitle,
  rowState,
  scheduleDiffText,
  segmentScheduleText,
  segmentText,
  weekLabel,
} from "../lib/timesheet-view";
import type { NoClockInItem, PersonPeriod as PersonPeriodData, PersonSegment } from "../types";
import { NoClockInList } from "./no-clock-in-list";
import { ReopenDialog } from "./reopen-dialog";
import { TONE_CLASS } from "./tone";

// The person's name: focus moves here when their timesheet opens, and
// back here after Approve, Reopen and the review dialog.
export const PERSON_HEADING_ID = "timesheet-person-heading";

const focusHeading = () => document.getElementById(PERSON_HEADING_ID)?.focus();

interface PersonPeriodProps {
  // undefined while loading.
  data: PersonPeriodData | undefined;
  // Already mapped to words.
  error: string | null;
  // The client clock: whether an open punch is past due (review M4).
  now: number;
  // The org week (the Time page fallback's ?week=).
  weekStartDay: number;
  onApprove: (expected: { memberId: string; checksum: string }[]) => Promise<void>;
  onReopen: (note: string) => Promise<void>;
  // A blocker's action: the Step 8 review dialog in place, Requests, or
  // the Time page's week.
  onBlockerAction: (action: PersonBlockerAction) => void;
  // Step 8 Edit punch, offered while the punch isn't locked.
  onEditPunch: (punchId: string) => void;
  onAddClockIn: (item: NoClockInItem) => void;
  onLinkIt: (item: NoClockInItem) => void;
  onDidntWork: (item: NoClockInItem) => Promise<void>;
  onUndoDidntWork: (item: NoClockInItem) => Promise<void>;
  toMessage: (err: unknown) => string;
}

// One person's pay period (§5.3): totals, what blocks approval, shifts
// with no clock-in, each day's punches in their home's time, workweeks
// and the approval history. Approve when clean; Reopen (with a note)
// under More options once approved. Keyed by person and period, so no
// state carries over to another timesheet.
export const PersonPeriod = (props: PersonPeriodProps) => {
  if (props.error !== null) return <FormAlert>{props.error}</FormAlert>;
  if (props.data === undefined) return <PersonPeriodSkeleton />;
  return <PersonBody key={`${props.data.memberId}:${props.data.period.start}`} {...props} data={props.data} />;
};

const PersonBody = ({
  data,
  now,
  weekStartDay,
  onApprove,
  onReopen,
  onBlockerAction,
  onEditPunch,
  onAddClockIn,
  onLinkIt,
  onDidntWork,
  onUndoDidntWork,
  toMessage,
}: PersonPeriodProps & { data: PersonPeriodData }) => {
  const moreId = useId();
  const [more, setMore] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);

  const f = figuresText(data);
  const diff = scheduleDiffText(data);
  const state = rowState(data);
  const approval = approvalText(data.approval, data.timezone);
  const approvable = canApprove(data);
  const approved = data.approval.status === "approved";
  const blockers = personBlockers(data, now, weekStartDay);
  const otherZone = data.days.some((d) => d.segments.some((s) => s.timezone !== data.timezone));
  const anyLocked = data.days.some((d) => d.segments.some((s) => s.locked));

  const approve = () => {
    if (data.checksum === null) return;
    setApproveError(null);
    setBusy(true);
    onApprove([{ memberId: data.memberId, checksum: data.checksum }])
      .then(focusHeading)
      .catch((err: unknown) => setApproveError(toMessage(err)))
      .finally(() => setBusy(false));
  };

  const waitReason = data.blockers.includes("inProgress")
    ? `Approve once the period ends on ${shortDate(data.period.end)}.`
    : data.blockers.length > 0
      ? "Fix what's listed first."
      : null;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 id={PERSON_HEADING_ID} tabIndex={-1} className="text-base font-semibold break-words outline-none">
          {data.name}
          {!data.active && <span className="font-normal text-muted-foreground"> · No access</span>}
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">{periodTitle(data.period)}</p>
        <p className="text-sm">
          <span className={cn("font-medium", TONE_CLASS[state.tone])}>{state.label}</span>
          {approval !== null && <span className="text-muted-foreground"> · {approval}</span>}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:flex sm:flex-wrap">
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Total</dt>
          <dd className="font-medium tabular-nums">{f.total} h</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Regular</dt>
          <dd className="tabular-nums">{f.regular}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Overtime</dt>
          <dd className="tabular-nums">{f.overtime}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Scheduled</dt>
          <dd className="tabular-nums">
            {data.scheduledMs > 0 ? hoursText(data.scheduledMs) : "None"}
            {diff !== null && diff !== "On schedule" && ` (${diff})`}
          </dd>
        </div>
      </dl>

      {(data.openSince !== null || data.lockedByLabel !== null) && (
        <div className="space-y-1">
          {data.openSince !== null && (
            <p className="flex items-start gap-1.5 text-xs text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              {openSinceText(data.openSince, data.timezone)}. Those hours count once they clock out.
            </p>
          )}
          {data.lockedByLabel !== null && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <LockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              {lockedByText(data.lockedByLabel)}
            </p>
          )}
        </div>
      )}

      {blockers.length > 0 && (
        <section aria-labelledby="person-blockers" className="space-y-2 rounded-md bg-warning/10 p-3">
          <h3 id="person-blockers" className="flex items-center gap-1.5 text-sm font-medium">
            <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning" />
            Before approving
          </h3>
          <ul className="space-y-1">
            {blockers.map((blocker) => (
              <li key={blocker.code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="text-sm">{blocker.text}</span>
                {blocker.action !== null && (
                  <Button
                    variant="outline"
                    size="lg"
                    className="h-11 shrink-0 bg-background md:h-8"
                    aria-label={`${blocker.action.label}: ${blocker.text}`}
                    onClick={() => blocker.action !== null && onBlockerAction(blocker.action)}
                  >
                    {blocker.action.label}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {!approved && (
            <Button
              size="lg"
              className="h-11 md:h-8"
              disabled={!approvable || busy}
              aria-describedby={waitReason !== null ? "person-approve-reason" : undefined}
              onClick={approve}
            >
              {busy ? "Approving…" : "Approve"}
            </Button>
          )}
          {approved && (
            <p role="status" className="flex items-center gap-1.5 text-sm">
              <CheckIcon aria-hidden="true" className="size-4 text-success" />
              Hours approved and locked
            </p>
          )}
          {approved && (
            <Button
              variant="ghost"
              size="lg"
              className="h-11 md:h-8"
              aria-expanded={more}
              aria-controls={more ? moreId : undefined}
              onClick={() => setMore((m) => !m)}
            >
              More options
              <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", more && "rotate-180")} />
            </Button>
          )}
        </div>
        {!approved && waitReason !== null && (
          <p id="person-approve-reason" className="text-xs text-muted-foreground">
            {waitReason}
          </p>
        )}
        {approveError !== null && <FormAlert>{approveError}</FormAlert>}
        {approved && more && (
          <div id={moreId} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card p-3">
            <Button variant="outline" size="lg" className="h-11 md:h-8" onClick={() => setReopening(true)}>
              Reopen
            </Button>
            <p className="text-xs text-muted-foreground">To change approved hours. Needs a note.</p>
          </div>
        )}
      </div>

      {data.noClockIn.length > 0 && (
        <section aria-labelledby="person-no-clock-in" className="space-y-2">
          <h3 id="person-no-clock-in" className="text-sm font-medium">
            Shifts with no clock-in
          </h3>
          <NoClockInList
            items={data.noClockIn}
            showNames={false}
            onAddClockIn={onAddClockIn}
            onLinkIt={onLinkIt}
            onDidntWork={onDidntWork}
            onUndo={onUndoDidntWork}
            toMessage={toMessage}
          />
        </section>
      )}

      <section aria-labelledby="person-days" className="space-y-2">
        <h3 id="person-days" className="text-sm font-medium">
          Days
        </h3>
        {otherZone && (
          <p className="text-xs text-muted-foreground">
            Days in {timezoneLabel(data.timezone)} time (payroll). Times show in each home&apos;s own time.
          </p>
        )}
        {approved && anyLocked && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <LockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            These hours are approved. Reopen the timesheet first to change them.
          </p>
        )}
        {data.days.length === 0 ? (
          <p className="text-sm text-muted-foreground">No clock-ins in this pay period.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {data.days.map((day) => (
              <li key={day.date} className="space-y-2 px-4 py-3">
                <p className="flex items-baseline justify-between gap-3 text-sm font-medium">
                  <span>{shortDate(day.date)}</span>
                  <span className="tabular-nums">{hoursText(dayTotalMs(day.segments))} h</span>
                </p>
                <ul className="space-y-2">
                  {day.segments.map((seg) => (
                    <SegmentRow key={`${seg.punchId}-${seg.countedFrom}`} seg={seg} onEditPunch={onEditPunch} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.earlierInWorkweek.length > 0 && (
        <section aria-labelledby="person-earlier" className="space-y-2">
          <h3 id="person-earlier" className="text-sm font-medium">
            Earlier in the workweek (counts toward overtime)
          </h3>
          <p className="text-xs text-muted-foreground">
            Worked before this pay period, so paid in the last one. They count toward this period&apos;s first
            workweek.
          </p>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {data.earlierInWorkweek.map((punch) => (
              <li
                key={punch.punchId}
                className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm break-words tabular-nums">{earlierPunchText(punch)}</p>
                  <PunchTags flags={punch.flags} audience="admin" />
                </div>
                {punch.locked ? (
                  <p className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <LockIcon aria-hidden="true" className="size-3.5" />
                    Locked
                  </p>
                ) : (
                  <Button
                    variant="outline"
                    size="lg"
                    className="h-11 shrink-0 self-start md:h-8"
                    aria-label={`Edit punch: ${earlierPunchText(punch)}`}
                    onClick={() => onEditPunch(punch.punchId)}
                  >
                    Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.weeks.length > 0 && (
        <section aria-labelledby="person-weeks" className="space-y-2">
          <h3 id="person-weeks" className="text-sm font-medium">
            Workweeks
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {data.weeks.map((week) => {
              const wf = figuresText(week);
              return (
                <li key={week.start} className="space-y-0.5 px-4 py-3 text-sm">
                  <p className="font-medium">{weekLabel(week)}</p>
                  <p className="text-muted-foreground tabular-nums">
                    {wf.regular} regular · {wf.overtime} OT
                    {week.carriedInMs > 0 && ` · ${hoursText(week.carriedInMs)} from the last pay period count toward the 40`}
                  </p>
                  {week.short && (
                    <p className="text-xs text-warning">Short week: the workweek start changed. Check overtime with your payroll provider.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {data.history.length > 0 && (
        <section aria-labelledby="person-history" className="space-y-2">
          <h3 id="person-history" className="text-sm font-medium">
            Approval history
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {[...data.history].reverse().map((v) => {
              const line = historyLine(v, data.timezone);
              return (
                <li key={v.version} className="space-y-0.5 px-4 py-3 text-sm">
                  <p className="font-medium">{line.title}</p>
                  <p className="text-muted-foreground tabular-nums">{line.detail}</p>
                  {line.reopened !== null && <p className="text-muted-foreground">{line.reopened}</p>}
                  {v.reopenNote !== undefined && <p className="break-words">Note: {v.reopenNote}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ReopenDialog
        name={data.name}
        period={data.period}
        lastExport={data.lastExport}
        timezone={data.timezone}
        open={reopening}
        onOpenChange={setReopening}
        onReopen={onReopen}
        toMessage={toMessage}
        finalFocus={() => document.getElementById(PERSON_HEADING_ID) ?? true}
      />
    </div>
  );
};

// One punch's part of a day: home, the counted time in the home's zone,
// hours, labels, the scheduled shift, and Edit or Locked.
const SegmentRow = ({ seg, onEditPunch }: { seg: PersonSegment; onEditPunch: (punchId: string) => void }) => {
  const text = segmentText(seg);
  const sf = figuresText(seg);
  return (
    <li className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 space-y-1">
        <p className="text-sm break-words tabular-nums">
          {seg.homeName} · {text.range}
          <span className="text-muted-foreground">
            {" · "}
            {sf.total} h{seg.overtimeMs > 0 && ` (${sf.overtime} OT)`}
          </span>
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">{segmentScheduleText(seg)}</p>
        {(text.continued || text.continues) && (
          <ul aria-label="Over midnight" className="flex flex-wrap gap-1">
            {text.continued && (
              <li>
                <Badge variant="outline" className="font-normal">
                  Continued from the day before
                </Badge>
              </li>
            )}
            {text.continues && (
              <li>
                <Badge variant="outline" className="font-normal">
                  Continues next day
                </Badge>
              </li>
            )}
          </ul>
        )}
        <PunchTags flags={seg.flags} audience="admin" />
      </div>
      {seg.locked ? (
        <p className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <LockIcon aria-hidden="true" className="size-3.5" />
          Locked
        </p>
      ) : (
        <Button
          variant="outline"
          size="lg"
          className="h-11 shrink-0 self-start md:h-8"
          aria-label={`Edit punch: ${seg.homeName}, ${text.range}`}
          onClick={() => onEditPunch(seg.punchId)}
        >
          Edit
        </Button>
      )}
    </li>
  );
};

export const PersonPeriodSkeleton = () => (
  <div aria-busy="true" className="space-y-6">
    <span role="status" className="sr-only">
      Loading timesheet
    </span>
    <div className="space-y-2">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-4 w-32" />
    </div>
    <Skeleton className="h-4 w-72 max-w-full" />
    <Skeleton className="h-11 w-28 md:h-8" />
    <div className="space-y-3 rounded-lg border border-border bg-card px-4 py-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex justify-between gap-3">
          <Skeleton className="h-4 w-56 max-w-full" />
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  </div>
);
