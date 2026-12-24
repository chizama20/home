"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ClockIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import type { MyShiftAction, OpenShiftAction } from "@/features/shifts/lib/open-shifts-layout";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useCancelRequest, useClaimShift } from "../api/use-request-actions";
import { pendingLabel, spokenShift, type RequestKind } from "../lib/request-copy";
import { DropShiftDialog } from "./drop-shift-dialog";

export type RequestableShift = {
  _id: Id<"shifts">;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
  myRequestId: Id<"shiftRequests"> | null;
};

// What the control shows (openShiftAction / myShiftAction decide):
// - "request": one-tap Request (open shifts).
// - "clash": Request disabled, "You're working then".
// - "drop": "Can't make it", which opens a small dialog (My shifts).
// - "pending": "Requested · Cancel" or "Asked to drop · Cancel".
export type RequestControlState = Exclude<OpenShiftAction | MyShiftAction, "none">;

interface RequestControlProps {
  shift: RequestableShift;
  kind: RequestKind;
  state: RequestControlState;
  // Something the screen's live region says after an action.
  announce: (text: string) => void;
  // Where focus goes when the control's own button can't take it (e.g.
  // after cancelling on a shift that clashes): the row.
  fallbackFocus: RefObject<HTMLElement | null>;
}

// The one way a member asks about a shift and takes it back. One tap,
// no confirm: the row flips to its pending line and focus moves with it
// (Request → Cancel, Cancel → Request), so a keyboard or screen-reader user
// lands on the undo. A refusal (e.g. "You're already working Sat 11:00 PM
// – Sun 7:00 AM at Oak House.") shows under the control.
export const RequestControl = ({
  shift,
  kind,
  state,
  announce,
  fallbackFocus,
}: RequestControlProps) => {
  const { claimShift, isPending: claiming } = useClaimShift();
  const { cancelRequest, isPending: cancelling } = useCancelRequest();
  const [dropOpen, setDropOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Set just before a one-tap action; the effect moves focus once the row
  // has flipped (the live query updates before the mutation resolves).
  const focusNext = useRef<"action" | "cancel" | null>(null);

  useEffect(() => {
    const want = focusNext.current;
    if (want === null) return;
    focusNext.current = null;
    const target = want === "cancel" ? cancelRef.current : actionRef.current;
    if (target !== null && !target.disabled) target.focus();
    else fallbackFocus.current?.focus();
  }, [shift.myRequestId, fallbackFocus]);

  // If the shift leaves the list while its drop dialog is open (an admin
  // removed or changed it), the dialog goes with it and focus would fall to
  // the page: send it to the day's heading instead. The cleanup runs on
  // closing too; only a removed row (disconnected) moves focus.
  useEffect(() => {
    if (!dropOpen) return;
    const root = rootRef.current;
    const headingId = root?.closest("section[aria-labelledby]")?.getAttribute("aria-labelledby");
    return () => {
      if (root === null || root.isConnected || headingId == null) return;
      requestAnimationFrame(() => {
        const heading = document.getElementById(headingId);
        const lost = document.activeElement === null || document.activeElement === document.body;
        if (heading === null || !lost) return;
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
        heading.focus();
      });
    };
  }, [dropOpen]);

  const spoken = spokenShift(shift);
  const busy = claiming || cancelling;

  const onRequest = () => {
    setError(null);
    focusNext.current = "cancel";
    claimShift(shift._id).then(
      () => announce(`Requested the ${spoken}.`),
      (err: unknown) => {
        focusNext.current = null;
        setError(getErrorMessage(err, "Could not send your request. Try again."));
      },
    );
  };

  const onCancel = () => {
    if (shift.myRequestId === null) return;
    setError(null);
    focusNext.current = "action";
    cancelRequest(shift.myRequestId).then(
      () => announce(`Request cancelled for the ${spoken}.`),
      (err: unknown) => {
        focusNext.current = null;
        setError(getErrorMessage(err, "Could not cancel your request. Try again."));
      },
    );
  };

  // After "Ask to drop", land on its Cancel; if the dialog closed without
  // sending, back on "Can't make it".
  const dropFinalFocus = () => cancelRef.current ?? actionRef.current ?? true;

  const errorId = `request-error-${shift._id}`;
  const clashId = `request-clash-${shift._id}`;

  return (
    <div ref={rootRef} className="space-y-1">
      {state === "pending" ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{pendingLabel(kind)}</span>
          <span aria-hidden="true">·</span>
          <Button
            ref={cancelRef}
            variant="link"
            className="h-11 px-1 md:h-8"
            onClick={onCancel}
            disabled={busy}
            aria-label={`Cancel your request for the ${spoken}`}
            aria-describedby={error ? errorId : undefined}
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </Button>
        </p>
      ) : state === "drop" ? (
        <Button
          ref={actionRef}
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          onClick={() => {
            setError(null);
            setDropOpen(true);
          }}
          aria-label={`Can't make it to the ${spoken}`}
          aria-describedby={error ? errorId : undefined}
        >
          Can&apos;t make it
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            ref={actionRef}
            variant={state === "clash" ? "outline" : "default"}
            size="lg"
            className="h-11 min-w-24 md:h-8"
            onClick={onRequest}
            disabled={busy || state === "clash"}
            aria-label={`Request the ${spoken}`}
            aria-describedby={
              [state === "clash" && clashId, error && errorId].filter(Boolean).join(" ") ||
              undefined
            }
          >
            {claiming ? "Requesting…" : "Request"}
          </Button>
          {state === "clash" && (
            <p id={clashId} className="text-sm text-warning">
              You&apos;re working then
            </p>
          )}
        </div>
      )}
      {/* Outside the branches: sending flips the row to its pending line
          while the dialog is still closing, and it must stay mounted to
          hand focus to the new Cancel. */}
      {kind === "drop" && (
        <DropShiftDialog
          shift={shift}
          open={dropOpen}
          onOpenChange={setDropOpen}
          onDropped={() => announce(`Asked to drop the ${spoken}.`)}
          finalFocus={dropFinalFocus}
        />
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
    </div>
  );
};
