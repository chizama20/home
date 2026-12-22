"use client";

import { useRef, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useMyRequests, type MyRequest } from "../api/use-my-requests";
import { useCancelRequest } from "../api/use-request-actions";
import {
  kindLabel,
  pendingLabel,
  requestOutcome,
  shiftHeading,
  spokenShift,
  type Outcome,
  type OutcomeTone,
} from "../lib/request-copy";

// Answers shown before "Show more".
const RECENT_SHOWN = 5;

const TONE_CLASS: Record<OutcomeTone, string> = {
  success: "text-success",
  warning: "text-warning",
  muted: "text-muted-foreground",
};

// "Your requests" under the open shifts: what the member is still waiting
// on (each with Cancel) and how recent ones ended. Requests they cancelled
// themselves aren't repeated back to them.
export const MyRequests = ({ announce }: { announce: (text: string) => void }) => {
  const { data, error } = useMyRequests();
  const [showAll, setShowAll] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const answered =
    data?.recent.flatMap((request) => {
      const outcome = requestOutcome(request);
      return outcome === null ? [] : [{ request, outcome }];
    }) ?? [];
  const shown = showAll ? answered : answered.slice(0, RECENT_SHOWN);

  return (
    <section aria-labelledby="my-requests-heading" className="space-y-2">
      <h2
        id="my-requests-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-sm font-medium outline-none"
      >
        Your requests
      </h2>
      {error !== null ? (
        <FormAlert>{getErrorMessage(error, "Could not load your requests. Try again.")}</FormAlert>
      ) : data === undefined ? (
        <RequestsSkeleton />
      ) : data.pending.length === 0 && answered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          When you request an open shift or can&apos;t make one of yours, it shows here with the
          answer.
        </p>
      ) : (
        <div className="space-y-4">
          {data.pending.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">Pending requests</h3>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {data.pending.map((request) => (
                  <PendingRow
                    key={request._id}
                    request={request}
                    announce={announce}
                    onGone={() => headingRef.current?.focus()}
                  />
                ))}
              </ul>
            </div>
          )}
          {answered.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">Answered</h3>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {shown.map(({ request, outcome }) => (
                  <AnsweredRow key={request._id} request={request} outcome={outcome} />
                ))}
              </ul>
              {answered.length > RECENT_SHOWN && (
                <Button
                  variant="ghost"
                  className="-ml-2 h-11 text-primary md:h-8"
                  aria-expanded={showAll}
                  onClick={() => setShowAll((prev) => !prev)}
                >
                  {showAll ? "Show fewer" : `Show ${answered.length - RECENT_SHOWN} more`}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

// A request and how it ended: "Drop request · Approved · You're off this
// shift." Shared with the compact summary on My shifts.
export const AnsweredRow = ({ request, outcome }: { request: MyRequest; outcome: Outcome }) => (
  <li className="space-y-0.5 px-4 py-3">
    <p className="text-sm font-medium break-words tabular-nums">{shiftHeading(request)}</p>
    <p className="text-xs text-muted-foreground">
      {kindLabel(request.kind)} ·{" "}
      <span className={cn("font-medium", TONE_CLASS[outcome.tone])}>{outcome.label}</span>
      {outcome.detail !== null && <> · {outcome.detail}</>}
    </p>
  </li>
);

interface PendingRowProps {
  request: MyRequest;
  announce: (text: string) => void;
  // The row leaves once cancelled; focus goes to the section heading.
  onGone: () => void;
}

const PendingRow = ({ request, announce, onGone }: PendingRowProps) => {
  const { cancelRequest, isPending } = useCancelRequest();
  const [error, setError] = useState<string | null>(null);
  const spoken = spokenShift(request);

  const onCancel = () => {
    setError(null);
    cancelRequest(request._id).then(
      () => {
        announce(`Request cancelled for the ${spoken}.`);
        onGone();
      },
      (err: unknown) => setError(getErrorMessage(err, "Could not cancel your request. Try again.")),
    );
  };

  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium break-words tabular-nums">{shiftHeading(request)}</p>
        <p className="text-xs text-muted-foreground">
          {kindLabel(request.kind)} · {pendingLabel(request.kind)}
        </p>
        {error && (
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        )}
      </div>
      <Button
        variant="link"
        className="-mr-1 h-11 shrink-0 px-1 md:h-8"
        onClick={onCancel}
        disabled={isPending}
        aria-label={`Cancel your request for the ${spoken}`}
      >
        {isPending ? "Cancelling…" : "Cancel"}
      </Button>
    </li>
  );
};

const RequestsSkeleton = () => (
  <div aria-busy="true" className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3">
    <span role="status" className="sr-only">
      Loading your requests
    </span>
    <Skeleton className="h-4 w-56" />
    <Skeleton className="h-3 w-32" />
  </div>
);
