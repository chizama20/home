"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, InboxIcon, TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { subPagePath } from "@/features/orgs/sections";
import { getErrorCode, getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { ClockOutsToCheck } from "@/features/time-clock/components/clock-outs-to-check";
import { HoursFixes } from "@/features/time-clock/components/hours-fixes";
import { useInbox, type ShiftRequestRow, type TimeOffRow } from "../api/use-inbox";
import { useDecideRequest } from "../api/use-request-actions";
import {
  useApproveTimeOff,
  useDenyTimeOff,
  type ApproveResult,
} from "../api/use-time-off-decisions";
import {
  inboxCount,
  inboxItems,
  itemRequestIds,
  timeOffDecideLabel,
  timeOffContext,
  timeOffDecisionText,
  timeOffHeading,
  timeOffLine,
  type ShiftGroup as Group,
} from "../lib/inbox";
import {
  approveLabel,
  askedAgo,
  decideLabel,
  decisionText,
  groupSummary,
  inboxTitle,
  requestContext,
  requesterLine,
  seeAllText,
  shiftHeading,
} from "../lib/request-copy";
import { ApproveTimeOffDialog } from "./approve-time-off-dialog";
import { DecisionRow } from "./decision-row";

// Re-read the clock each minute so "Asked 5 min ago" moves.
const CLOCK_TICK_MS = 60_000;

type ShiftGroup = Group<ShiftRequestRow>;
type Decision = "approve" | "deny";
// A refusal, keyed by request id, with which request it was about for when
// its row has gone.
type Refusal = { message: string; context: string };
type Refusals = Partial<Record<string, Refusal>>;

interface RequestsInboxProps {
  // The Dash card: a titled section showing the first `limit` items, with
  // a link to the full inbox when there are more. Without it, the whole
  // inbox (the Requests page, whose header already says "Requests"), with
  // its "Clock-outs to check" group above.
  limit?: number;
}

// "1 hours fix waiting", "2 hours fixes waiting", "25+ hours fixes waiting".
const hoursFixesWaiting = (count: number, more: boolean) =>
  `${count}${more ? "+" : ""} ${count === 1 && !more ? "hours fix" : "hours fixes"} waiting`;

// The inbox with its own subscription (the Requests page).
export const RequestsInbox = ({ limit }: RequestsInboxProps) => {
  const now = useNow(CLOCK_TICK_MS);
  const inbox = useInbox(now);
  return <RequestsInboxView limit={limit} now={now} inbox={inbox} />;
};

interface RequestsInboxViewProps extends RequestsInboxProps {
  // The page's clock and useInbox(now), so Dash can share one
  // subscription between this and its "Clock-outs to check" card.
  now: number;
  inbox: ReturnType<typeof useInbox>;
}

// The admin Requests inbox: every pending shift request (grouped by
// shift) and time-off request, soonest first. Shift requests and time-off
// denials are one tap; approving time off opens a dialog showing what it
// changes. Live: approving one claim fills the shift and the server denies
// the others, so the whole group leaves at once. A refusal shows on its
// row; if the row has gone meanwhile (someone else answered it), above the
// list with what it was about, until dismissed.
export const RequestsInboxView = ({ limit, now, inbox }: RequestsInboxViewProps) => {
  const { slug } = useCurrentOrg();
  const { data, error } = inbox;
  const [notice, setNotice] = useState<string | null>(null);
  const [refusals, setRefusals] = useState<Refusals>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const isCard = limit !== undefined;

  const items = data === undefined ? [] : inboxItems(data.items);
  const shown = isCard ? items.slice(0, limit) : items;
  const liveIds = new Set(items.flatMap(itemRequestIds));
  const orphaned = Object.entries(refusals).filter(
    (entry): entry is [string, Refusal] => entry[1] !== undefined && !liveIds.has(entry[0]),
  );

  // Where focus goes after a decision, once the live list has redrawn: the
  // next request's Approve button, or the inbox's heading / list / section
  // when none is left.
  const focusTarget = (index: number): HTMLElement | null => {
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("[data-decide-approve]");
    const next = buttons?.[Math.min(index, (buttons?.length ?? 1) - 1)];
    return next ?? headingRef.current ?? listRef.current ?? sectionRef.current;
  };
  const focusAfter = (index: number) => requestAnimationFrame(() => focusTarget(index)?.focus());

  const onDecided = (text: string, index: number) => {
    setNotice(text);
    setRefusals({});
    focusAfter(index);
  };

  const onRefused = (requestId: string, refusal: Refusal) => {
    setNotice(null);
    setRefusals((prev) => ({ ...prev, [requestId]: refusal }));
  };

  const dismiss = (requestId: string) =>
    setRefusals((prev) => {
      const next = { ...prev };
      delete next[requestId];
      return next;
    });

  // Each shown item's first request's place in the list, for focusing the
  // next one after a decision.
  const firstIndexes = shown.map((_, i) =>
    shown.slice(0, i).reduce((sum, item) => sum + itemRequestIds(item).length, 0),
  );

  const body =
    error !== null ? (
      <FormAlert>{getErrorMessage(error, "Could not load requests. Try again.")}</FormAlert>
    ) : data === undefined ? (
      <InboxSkeleton />
    ) : items.length === 0 &&
      !isCard &&
      (data.clockOutsToCheck.items.length > 0 || data.hoursFixes.items.length > 0) ? (
      // The clock-outs and hours fixes above are the work; no big empty
      // state under them.
      <p className="text-sm text-muted-foreground">No shift or time-off requests</p>
    ) : items.length === 0 && isCard && data.hoursFixes.items.length > 0 ? (
      // Only hours fixes wait: say so and link to them, not "No pending".
      <p className="flex flex-wrap items-center gap-x-1.5 text-sm">
        <span>{hoursFixesWaiting(data.hoursFixes.items.length, data.hoursFixes.truncated)}</span>
        <span aria-hidden="true" className="text-muted-foreground">
          ·
        </span>
        <Link
          href={subPagePath(slug, "requests")}
          className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline focus-visible:underline md:min-h-0"
        >
          Review
        </Link>
      </p>
    ) : items.length === 0 ? (
      <Empty className="border border-border bg-card p-6">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No pending requests</EmptyTitle>
          <EmptyDescription>
            When staff ask for an open shift, can&apos;t make one of theirs or ask for time off,
            it shows here for you to approve or deny.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    ) : (
      <div ref={listRef} tabIndex={-1} className="space-y-3 outline-none">
        {!isCard && data.truncated && (
          <p className="flex items-start gap-1.5 text-xs text-warning">
            <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            There are more requests than can be shown at once. These are the soonest; more
            appear as you answer them.
          </p>
        )}
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {shown.map((item, i) => {
            switch (item.kind) {
              case "shift":
                return (
                  <ShiftGroupItem
                    key={item.key}
                    group={item.group}
                    firstIndex={firstIndexes[i]}
                    now={now}
                    refusals={refusals}
                    onDecided={onDecided}
                    onRefused={onRefused}
                  />
                );
              case "timeOff":
                return (
                  <TimeOffItem
                    key={item.key}
                    request={item.request}
                    index={firstIndexes[i]}
                    now={now}
                    error={refusals[item.request._id]?.message ?? null}
                    onDecided={onDecided}
                    onRefused={onRefused}
                    focusTarget={focusTarget}
                  />
                );
              default: {
                const unhandled: never = item;
                return unhandled;
              }
            }
          })}
        </ul>
        {isCard && items.length > shown.length && (
          <Link
            href={subPagePath(slug, "requests")}
            className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 md:h-8" })}
          >
            {seeAllText(inboxCount(data))}
          </Link>
        )}
      </div>
    );

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby={isCard ? "requests-heading" : undefined}
      aria-label={isCard ? undefined : "Pending requests"}
      className="space-y-2 outline-none"
    >
      {isCard && (
        <h2
          id="requests-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          {data === undefined ? "Requests" : inboxTitle(inboxCount(data))}
        </h2>
      )}
      <div role="status">
        {notice && (
          <p className="flex items-start gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
      {orphaned.map(([id, refusal]) => (
        <FormAlert
          key={id}
          action={
            <Button
              variant="link"
              className="h-11 px-0 text-destructive md:h-auto"
              onClick={() => dismiss(id)}
              aria-label={`Dismiss: ${refusal.context}`}
            >
              Dismiss
            </Button>
          }
        >
          {`${refusal.context}: ${refusal.message}`}
        </FormAlert>
      ))}
      {!isCard && data !== undefined && (
        // Dash shows the same list in its own card.
        <ClockOutsToCheck
          items={data.clockOutsToCheck.items}
          truncated={data.clockOutsToCheck.truncated}
          error={null}
          now={now}
          fallbackFocus={() => sectionRef.current}
        />
      )}
      {!isCard && data !== undefined && (
        <HoursFixes
          items={data.hoursFixes.items}
          truncated={data.hoursFixes.truncated}
          fallbackFocus={() => sectionRef.current}
        />
      )}
      {body}
    </section>
  );
};

interface ShiftGroupProps {
  group: ShiftGroup;
  firstIndex: number;
  now: number;
  refusals: Refusals;
  onDecided: (text: string, index: number) => void;
  onRefused: (requestId: string, refusal: Refusal) => void;
}

// One shift and everyone who asked about it:
// "Sat, Dec 27 · 7:00 AM – 3:00 PM · Maple House", "3 people asked".
const ShiftGroupItem = ({ group, firstIndex, now, refusals, onDecided, onRefused }: ShiftGroupProps) => {
  const summary = groupSummary(group.requests);
  const headingId = `request-group-${group.shiftId}`;
  return (
    <li aria-labelledby={headingId} className="px-4 py-3">
      <p id={headingId} className="text-sm font-medium break-words tabular-nums">
        {shiftHeading(group)}
      </p>
      {summary !== null && <p className="text-xs text-muted-foreground">{summary}</p>}
      <ul className="mt-2 space-y-2">
        {group.requests.map((request, i) => (
          <RequestRow
            key={request._id}
            request={request}
            group={group}
            index={firstIndex + i}
            now={now}
            error={refusals[request._id]?.message ?? null}
            onDecided={onDecided}
            onRefused={onRefused}
          />
        ))}
      </ul>
    </li>
  );
};

interface RequestRowProps {
  request: ShiftRequestRow;
  group: ShiftGroup;
  index: number;
  now: number;
  error: string | null;
  onDecided: (text: string, index: number) => void;
  onRefused: (requestId: string, refusal: Refusal) => void;
}

const RequestRow = ({ request, group, index, now, error, onDecided, onRefused }: RequestRowProps) => {
  const { decide, isPending } = useDecideRequest();
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const otherClaims =
    request.kind === "claim"
      ? group.requests.filter((r) => r.kind === "claim" && r._id !== request._id).length
      : 0;

  const onDecide = (decision: Decision) => {
    setDeciding(decision);
    decide(request._id, decision).then(
      () => onDecided(decisionText(decision, request, group, otherClaims), index),
      (err: unknown) => {
        setDeciding(null);
        onRefused(request._id, {
          message: getErrorMessage(err, "Could not save your answer. Try again."),
          context: requestContext(request, group),
        });
      },
    );
  };

  return (
    <DecisionRow
      errorId={`decide-error-${request._id}`}
      error={error}
      approve={{ label: approveLabel(request.kind), ariaLabel: decideLabel("approve", request, group) }}
      denyAriaLabel={decideLabel("deny", request, group)}
      deciding={deciding}
      busy={isPending}
      onDecide={onDecide}
    >
      <p className="text-sm break-words">{requesterLine(request)}</p>
      {request.outsideHours && (
        <Badge variant="outline" className="font-normal text-muted-foreground">
          Outside their usual hours
        </Badge>
      )}
      {request.reason !== undefined && (
        <p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
          <span className="sr-only">Reason: </span>&ldquo;{request.reason}&rdquo;
        </p>
      )}
      <p className="text-xs text-muted-foreground">{askedAgo(request.createdAt, now, deviceZone)}</p>
    </DecisionRow>
  );
};

interface TimeOffItemProps {
  request: TimeOffRow;
  index: number;
  now: number;
  error: string | null;
  onDecided: (text: string, index: number) => void;
  onRefused: (requestId: string, refusal: Refusal) => void;
  focusTarget: (index: number) => HTMLElement | null;
}

// A time-off request: "Jo Park · Time off", then "Dec 24–26 · All day ·
// Affects 2 shifts" and their note (admins only). Deny is one tap. Approve
// is one tap too when no shift is affected; otherwise (or if the server
// says the schedule changed) it opens the dialog showing what it changes.
const TimeOffItem = ({
  request,
  index,
  now,
  error,
  onDecided,
  onRefused,
  focusTarget,
}: TimeOffItemProps) => {
  const { denyTimeOff, isPending: denyPending } = useDenyTimeOff();
  const { approveTimeOff, isPending: approvePending } = useApproveTimeOff();
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [session, setSession] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const approveRef = useRef<HTMLButtonElement>(null);
  const approvedRef = useRef(false);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const headingId = `request-timeoff-${request._id}`;
  const oneTap = request.affectedShiftCount === 0;

  const openDialog = (message: string | null) => {
    approvedRef.current = false;
    setNotice(message);
    setSession((n) => n + 1);
    setOpenedAt(Date.now());
  };

  const refuse = (err: unknown) => {
    setDeciding(null);
    onRefused(request._id, {
      message: getErrorMessage(err, "Could not save your answer. Try again."),
      context: timeOffContext(request),
    });
  };

  const onDecide = (decision: Decision) => {
    if (decision === "deny") {
      setDeciding("deny");
      denyTimeOff(request._id).then(
        () => onDecided(timeOffDecisionText("deny", request, null), index),
        refuse,
      );
      return;
    }
    if (!oneTap) {
      openDialog(null);
      return;
    }
    // Nothing on the schedule changes: answer at once. If shifts turned up
    // meanwhile (CONFLICT), show them in the dialog instead.
    setDeciding("approve");
    approveTimeOff(request._id, [], false).then(
      (result) => onDecided(timeOffDecisionText("approve", request, result), index),
      (err: unknown) => {
        if (getErrorCode(err) !== "CONFLICT") return refuse(err);
        setDeciding(null);
        openDialog(getErrorMessage(err, "The schedule changed. Review it before approving."));
      },
    );
  };

  const onApproved = (result: ApproveResult) => {
    approvedRef.current = true;
    onDecided(timeOffDecisionText("approve", request, result), index);
  };

  return (
    <li aria-labelledby={headingId} className="px-4 py-3">
      <p id={headingId} className="text-sm font-medium break-words">
        {timeOffHeading(request)}
      </p>
      <ul className="mt-2 space-y-2">
        <DecisionRow
          errorId={`decide-error-${request._id}`}
          error={error}
          approve={{ label: "Approve", ariaLabel: timeOffDecideLabel("approve", request) }}
          approveRef={approveRef}
          approveOpensDialog={!oneTap}
          denyAriaLabel={timeOffDecideLabel("deny", request)}
          deciding={deciding}
          busy={denyPending || approvePending}
          onDecide={onDecide}
        >
          <p className="text-sm break-words tabular-nums">{timeOffLine(request)}</p>
          {request.note !== undefined && (
            <p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
              <span className="sr-only">Note: </span>&ldquo;{request.note}&rdquo;
            </p>
          )}
          <p className="text-xs text-muted-foreground">{askedAgo(request.createdAt, now, deviceZone)}</p>
        </DecisionRow>
      </ul>
      <ApproveTimeOffDialog
        request={request}
        openedAt={openedAt}
        session={session}
        notice={notice}
        onClose={() => setOpenedAt(null)}
        onRefresh={() => setOpenedAt(Date.now())}
        onApproved={onApproved}
        finalFocus={() =>
          approvedRef.current ? (focusTarget(index) ?? true) : (approveRef.current ?? true)
        }
      />
    </li>
  );
};

const InboxSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      Loading requests
    </span>
    {Array.from({ length: 2 }, (_, i) => (
      <div key={i} className="space-y-2 px-4 py-3">
        <Skeleton className="h-4 w-64 max-w-full" />
        <Skeleton className="h-3 w-24" />
        <div className="flex flex-col gap-2 rounded-md bg-muted/50 px-3 py-2 sm:flex-row sm:justify-between">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-11 flex-1 sm:w-20 md:h-8" />
            <Skeleton className="h-11 flex-1 sm:w-16 md:h-8" />
          </div>
        </div>
      </div>
    ))}
  </div>
);
