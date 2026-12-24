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
import { useNow } from "@/lib/use-now";
import { localDateString } from "../../../../convex/lib/localTime";
import { useRemoveShift } from "../api/use-remove-shift";
import { changeNotice, NO_NOTICE, notifiedText } from "../lib/notify-window";
import { shiftRangeLabel, shortDate } from "../lib/shift-format";
import type { WeekShift } from "../lib/week-layout";
import { NotifyOption } from "./notify-option";

// Re-read the clock each minute for the 7-day email window.
const CLOCK_TICK_MS = 60_000;

interface DeleteShiftDialogProps {
  shift: WeekShift;
  // "Jo Park" or "Open shift".
  who: string;
  homeId: string;
  timeZone: string;
  // "Jo Park" for a member id, for the notify line.
  nameOf: (memberId: string) => string;
  // Whether a member can be told (active, not the acting admin).
  canNotify: (memberId: string) => boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // True while the delete is in flight, so the edit dialog behind can't
  // close either.
  onBusyChange: (busy: boolean) => void;
  // `notified`: " Jo Park notified.", or "" when nobody was told.
  onDeleted: (notified: string) => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before deleting a shift, opened from the edit dialog.
// Failures show here and the dialog stays open. For a published shift
// that reaches someone, "Email Jo Park about this change" (on again each
// time it opens) sits above the buttons when it starts within 7 days.
export const DeleteShiftDialog = ({
  shift,
  who,
  homeId,
  timeZone,
  nameOf,
  canNotify,
  open,
  onOpenChange,
  onBusyChange,
  onDeleted,
  finalFocus,
}: DeleteShiftDialogProps) => {
  const { removeShift, isPending } = useRemoveShift();
  const [error, setError] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setNotify(true);
  }
  const now = useNow(CLOCK_TICK_MS);
  const notice =
    shift.status === "published"
      ? changeNotice({ ...shift, homeId }, null, now, canNotify)
      : NO_NOTICE;

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    onBusyChange(true);
    removeShift(shift._id, notice.kind === "email" ? notify : false)
      .then(() => {
        onBusyChange(false);
        onDeleted(notifiedText(notice, nameOf));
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
        <NotifyOption
          id="delete-shift-notify"
          notice={notice}
          nameOf={nameOf}
          checked={notify}
          onCheckedChange={setNotify}
          disabled={isPending}
        />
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
