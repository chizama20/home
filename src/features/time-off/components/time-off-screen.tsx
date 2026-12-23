"use client";

import { useRef, useState } from "react";
import { CalendarOffIcon, CheckIcon, PlusIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import { useCancelTimeOff } from "../api/use-cancel-time-off";
import { useMyTimeOff, type MyTimeOffItem } from "../api/use-my-time-off";
import {
  cancelAction,
  sentText,
  splitTimeOff,
  statusView,
  type StatusTone,
} from "../lib/time-off-form";
import { CancelTimeOffDialog } from "./cancel-time-off-dialog";
import { RequestTimeOffDialog } from "./request-time-off-dialog";

// Re-read the clock each minute so requests move from Upcoming to Recent
// as they end, and "today" rolls over at midnight.
const CLOCK_TICK_MS = 60_000;

// Closed requests shown before "Show more".
const RECENT_SHOWN = 5;

const TONE_CLASS: Record<StatusTone, string> = {
  success: "text-success",
  muted: "text-muted-foreground",
};

// Time off (any member, their own): "Request time off", what's coming up
// (asked or approved, each with Cancel) and how recent requests ended.
// Dates are picked in the member's own zone (their primary home's), which
// timeOff.mine reports; null means the org has no home yet, so nothing can
// be requested.
export const TimeOffScreen = () => {
  const { data } = useMyTimeOff();
  const isAdmin = useCurrentOrg().role === "admin";
  const now = useNow(CLOCK_TICK_MS);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zone = data?.timezone ?? null;
  const today = localDateString(now, zone ?? deviceZone);
  const noHome = data !== undefined && zone === null;

  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Approved time off being cancelled. Kept after close so the dialog's
  // text doesn't change while it animates out; the dialog lives here, not
  // in the row, because the row leaves Upcoming as soon as it's cancelled.
  const [confirmItem, setConfirmItem] = useState<MyTimeOffItem | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirmTriggerRef = useRef<HTMLButtonElement | null>(null);
  const requestRef = useRef<HTMLButtonElement>(null);
  const upcomingRef = useRef<HTMLHeadingElement>(null);

  const lists = data === undefined ? null : splitTimeOff(data, now);
  const recentShown = lists === null ? [] : showAll ? lists.recent : lists.recent.slice(0, RECENT_SHOWN);

  return (
    <div className="max-w-2xl space-y-4">
      {/* The button wraps under the text once both can't share a line
          (about 420px), instead of squeezing the text into a narrow column. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Ask for days or hours off. An admin approves or denies it in Requests."
              : "Ask for days or hours off. Your admin approves or denies it."}
          </p>
          <div role="status">
            {notice !== null && (
              <p className="flex items-center gap-1.5 text-sm break-words">
                <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                {notice}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Button
            ref={requestRef}
            size="lg"
            className="h-11 md:h-8"
            disabled={data === undefined || noHome}
            aria-describedby={noHome ? "time-off-no-home" : undefined}
            onClick={() => {
              setNotice(null);
              setRequesting(true);
            }}
          >
            <PlusIcon aria-hidden="true" />
            Request time off
          </Button>
          {noHome && (
            <p id="time-off-no-home" className="text-right text-xs text-muted-foreground">
              {isAdmin ? "Add a home first" : "Your organization needs a home first"}
            </p>
          )}
        </div>
      </div>

      {lists === null ? (
        <ListSkeleton />
      ) : lists.upcoming.length === 0 && lists.recent.length === 0 ? (
        <Empty className="min-h-56 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarOffIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No time off requested</EmptyTitle>
            <EmptyDescription>
              Use Request time off for a day, a few days or some hours. It shows here with your
              admin&apos;s answer.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="time-off-upcoming" className="space-y-2">
            <h2
              id="time-off-upcoming"
              ref={upcomingRef}
              tabIndex={-1}
              className="text-sm font-medium outline-none"
            >
              Upcoming
            </h2>
            {lists.upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing coming up.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {lists.upcoming.map((item) => (
                  <TimeOffRow
                    key={item._id}
                    item={item}
                    now={now}
                    isAdmin={isAdmin}
                    onCancelled={(text) => {
                      setNotice(text);
                      upcomingRef.current?.focus();
                    }}
                    onConfirmCancel={(trigger) => {
                      confirmTriggerRef.current = trigger;
                      setNotice(null);
                      setConfirmItem(item);
                      setConfirmOpen(true);
                    }}
                  />
                ))}
              </ul>
            )}
          </section>

          {lists.recent.length > 0 && (
            <section aria-labelledby="time-off-recent" className="space-y-2">
              <h2 id="time-off-recent" className="text-sm font-medium">
                Recent
              </h2>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {recentShown.map((item) => (
                  <TimeOffRow key={item._id} item={item} now={now} isAdmin={isAdmin} />
                ))}
              </ul>
              {lists.recent.length > RECENT_SHOWN && (
                <Button
                  variant="ghost"
                  className="-ml-2 h-11 text-primary md:h-8"
                  aria-expanded={showAll}
                  onClick={() => setShowAll((prev) => !prev)}
                >
                  {showAll ? "Show fewer" : `Show ${lists.recent.length - RECENT_SHOWN} more`}
                </Button>
              )}
            </section>
          )}
        </div>
      )}

      <RequestTimeOffDialog
        open={requesting}
        onOpenChange={setRequesting}
        today={today}
        isAdmin={isAdmin}
        onSent={() => setNotice(sentText(isAdmin))}
        finalFocus={requestRef}
      />

      {confirmItem && (
        <CancelTimeOffDialog
          key={confirmItem._id}
          timeOffId={confirmItem._id}
          when={confirmItem.when}
          isAdmin={isAdmin}
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          onCancelled={() =>
            setNotice(
              isAdmin
                ? `Time off for ${confirmItem.when} cancelled.`
                : `Time off for ${confirmItem.when} cancelled. Your admin was told.`,
            )
          }
          finalFocus={() =>
            confirmTriggerRef.current?.isConnected
              ? confirmTriggerRef.current
              : (upcomingRef.current ?? true)
          }
        />
      )}
    </div>
  );
};

interface TimeOffRowProps {
  item: MyTimeOffItem;
  now: number;
  isAdmin: boolean;
  // Upcoming rows only. A pending request cancels here and reports the
  // confirmation (the row then moves to Recent); approved time off asks
  // the screen to confirm first, passing the row's Cancel for focus.
  onCancelled?: (text: string) => void;
  onConfirmCancel?: (trigger: HTMLButtonElement | null) => void;
}

// One request: when, whether it's all day, its state in words, the note
// the member wrote, and Cancel while it can still be cancelled.
const TimeOffRow = ({ item, now, isAdmin, onCancelled, onConfirmCancel }: TimeOffRowProps) => {
  const status = statusView(item, now, isAdmin);
  const action = onCancelled === undefined ? "none" : cancelAction(item, now, isAdmin);
  const { cancelTimeOff, isPending } = useCancelTimeOff();
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const onCancel = () => {
    if (action === "confirm") {
      onConfirmCancel?.(cancelRef.current);
      return;
    }
    setError(null);
    cancelTimeOff(item._id).then(
      () => onCancelled?.(`Request for ${item.when} cancelled.`),
      (err: unknown) => setError(getErrorMessage(err, "Could not cancel your request. Try again.")),
    );
  };

  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium break-words tabular-nums">
          {item.when}
          {item.allDay && <span className="font-normal text-muted-foreground"> · All day</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          <span className={cn("font-medium", TONE_CLASS[status.tone])}>{status.label}</span>
          {status.detail !== null && <> · {status.detail}</>}
        </p>
        {item.note !== undefined && (
          <p className="text-xs break-words whitespace-pre-wrap text-muted-foreground">
            Your note: {item.note}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        )}
      </div>
      {action !== "none" && (
        <Button
          ref={cancelRef}
          variant="link"
          className="-mr-1 h-11 shrink-0 px-1 md:h-8"
          onClick={onCancel}
          disabled={isPending}
          aria-label={`Cancel your time off for ${item.when}`}
        >
          {isPending ? "Cancelling…" : "Cancel"}
        </Button>
      )}
    </li>
  );
};

// Loading rows shaped like the list.
const ListSkeleton = () => (
  <div aria-busy="true" className="space-y-2">
    <span role="status" className="sr-only">
      Loading your time off
    </span>
    <Skeleton className="h-4 w-20" />
    <div className="divide-y divide-border rounded-lg border border-border bg-card">
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="space-y-1.5 px-4 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
      ))}
    </div>
  </div>
);
