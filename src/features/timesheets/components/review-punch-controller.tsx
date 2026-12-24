"use client";

import { usePunch } from "@/features/time-clock/api/use-punch-edit";
import { usePunchReview } from "@/features/time-clock/api/use-punch-review";
import { ReviewDialog } from "@/features/time-clock/components/clock-outs-to-check";
import { useNow } from "@/lib/use-now";
import { checkItemOf } from "../lib/person-actions";

type ReviewKind = "set" | "confirm" | "change";

const SAVED_TEXT: Record<ReviewKind, (name: string) => string> = {
  set: (name) => `${name}'s clock-out is set.`,
  confirm: (name) => `${name}'s clock-out is checked.`,
  change: (name) => `${name}'s clock-out is changed.`,
};

interface ReviewPunchControllerProps {
  punchId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The confirmation in words, just before the dialog closes.
  onSaved: (text: string) => void;
  finalFocus: () => HTMLElement | true;
}

// Check / Set clock-out from a timesheet (review M3): the Step 8 review
// dialog on one punch, loaded with punches.get. Opens once the punch has
// loaded; a removed punch has nothing to review.
export const ReviewPunchController = ({ punchId, open, onOpenChange, onSaved, finalFocus }: ReviewPunchControllerProps) => {
  const { data } = usePunch(punchId);
  const now = useNow(60_000);
  const { setClockOut, confirm, changeClockOut } = usePunchReview();
  if (data === undefined || data.status === "voided") return null;
  const name = data.name ?? "Their";
  return (
    <ReviewDialog
      key={data.punchId}
      item={checkItemOf(data, now)}
      now={now}
      open={open}
      onOpenChange={onOpenChange}
      onSetClockOut={setClockOut}
      onConfirm={confirm}
      onChangeClockOut={changeClockOut}
      onSaved={(kind) => onSaved(SAVED_TEXT[kind](name))}
      finalFocus={finalFocus}
    />
  );
};
