"use client";

import { useState, type ComponentProps } from "react";

import { FormAlert } from "@/components/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getErrorMessage } from "@/lib/errors";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatShortDate } from "../../../../convex/lib/localTime";
import { useRemoveUpcoming } from "../api/use-remove-upcoming";

interface RemoveUpcomingDialogProps {
  // The upcoming change's first day ("YYYY-MM-DD").
  effectiveFrom: string;
  // Omitted: the caller's own.
  memberId?: Id<"members">;
  // True when the current hours are "free any time" (nothing saved before
  // the change), which the description says instead.
  freeAnyTime: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before dropping the upcoming change. Failures show here and
// the dialog stays open; it can't be dismissed while removing.
export const RemoveUpcomingDialog = ({
  effectiveFrom,
  memberId,
  freeAnyTime,
  open,
  onOpenChange,
  onRemoved,
  finalFocus,
}: RemoveUpcomingDialogProps) => {
  const { removeUpcoming, isPending } = useRemoveUpcoming();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    removeUpcoming(memberId)
      .then(() => {
        onOpenChange(false);
        onRemoved();
      })
      .catch((err: unknown) => {
        setError(getErrorMessage(err, "Could not remove the change. Try again."));
      });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove the change from {formatShortDate(effectiveFrom)}?</AlertDialogTitle>
          <AlertDialogDescription>
            {freeAnyTime
              ? "Nothing else is saved, so the hours go back to free any time."
              : "The current hours stay as they are."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Keep change
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Removing…" : "Remove change"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
