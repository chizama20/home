"use client";

import { useState, type ComponentProps } from "react";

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
import { FormAlert } from "@/components/form-alert";
import { getErrorMessage } from "@/lib/errors";
import { localDateString } from "../../../../convex/lib/localTime";
import { useRemoveShift } from "../api/use-remove-shift";
import { shiftRangeLabel, shortDate } from "../lib/shift-format";
import type { WeekShift } from "../lib/week-layout";

interface DeleteShiftDialogProps {
  shift: WeekShift;
  // "Jo Park" or "Open shift".
  who: string;
  timeZone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // True while the delete is in flight, so the edit dialog behind can't
  // close either.
  onBusyChange: (busy: boolean) => void;
  onDeleted: () => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before deleting a shift, opened from the edit dialog.
// Failures show here and the dialog stays open.
export const DeleteShiftDialog = ({
  shift,
  who,
  timeZone,
  open,
  onOpenChange,
  onBusyChange,
  onDeleted,
  finalFocus,
}: DeleteShiftDialogProps) => {
  const { removeShift, isPending } = useRemoveShift();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    onBusyChange(true);
    removeShift(shift._id)
      .then(() => {
        onBusyChange(false);
        onDeleted();
      })
      .catch((err: unknown) => {
        onBusyChange(false);
        setError(getErrorMessage(err, "Could not delete the shift. Try again."));
      });
  };

  const day = shortDate(localDateString(shift.startsAt, timeZone));

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this shift?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {who} · {day} · {shiftRangeLabel(shift.startsAt, shift.endsAt, timeZone)}. This
            can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Keep shift
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Deleting…" : "Delete shift"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
