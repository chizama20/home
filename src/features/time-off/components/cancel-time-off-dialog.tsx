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
import { useCancelTimeOff } from "../api/use-cancel-time-off";

interface CancelTimeOffDialogProps {
  timeOffId: Id<"timeOff">;
  // "Dec 24–26".
  when: string;
  // An admin cancelling their own: other admins are told, if any.
  isAdmin: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCancelled: () => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before cancelling approved time off (pending requests cancel
// in one tap). Failures show here and the dialog stays open; it can't be
// dismissed while cancelling.
export const CancelTimeOffDialog = ({
  timeOffId,
  when,
  isAdmin,
  open,
  onOpenChange,
  onCancelled,
  finalFocus,
}: CancelTimeOffDialogProps) => {
  const { cancelTimeOff, isPending } = useCancelTimeOff();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    cancelTimeOff(timeOffId)
      .then(() => {
        onOpenChange(false);
        onCancelled();
      })
      .catch((err: unknown) => {
        setError(getErrorMessage(err, "Could not cancel your time off. Try again."));
      });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">Cancel your time off for {when}?</AlertDialogTitle>
          <AlertDialogDescription>
            {isAdmin ? "Other admins will be told." : "Your admin will be told."} Shifts that were
            opened for it stay open.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Keep time off
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Cancelling…" : "Cancel time off"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
