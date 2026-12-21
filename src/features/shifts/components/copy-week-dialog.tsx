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
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useCopyWeek } from "../api/use-copy-week";
import { useCopyWeekPreview } from "../api/use-copy-week-preview";
import { copyConfirmText, type CopyConfirm, type CopyResult } from "../lib/copy-week-copy";

interface CopyWeekDialogProps {
  homeId: Id<"homes">;
  // Any day of the week to copy from; the copy lands in the week after.
  fromDate: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with what happened just before the dialog closes on success.
  onCopied: (result: CopyResult) => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// "Copy last week": one confirm that says what will happen, with both counts
// when this week already has shifts. The counts are live while it's open.
// If the week changes between the confirm and the copy, the server refuses
// (CONFLICT); its message shows here over the updated counts, and the admin
// confirms again. Once confirmed (or closing), the text holds still so the
// copies landing don't rewrite it mid-animation. If the counts can't be
// read, the dialog says why and offers only OK.
export const CopyWeekDialog = ({
  homeId,
  fromDate,
  open,
  onOpenChange,
  onCopied,
  finalFocus,
}: CopyWeekDialogProps) => {
  const { data: preview, error: previewError } = useCopyWeekPreview(homeId, fromDate, open);
  const { copyWeek, isPending } = useCopyWeek();
  const [error, setError] = useState<string | null>(null);
  // The text as it stood when confirmed or closed; cleared on the next open.
  const [frozen, setFrozen] = useState<CopyConfirm | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFrozen(null);
      setError(null);
    }
  }

  const live = preview === undefined ? null : copyConfirmText(preview);
  const text = frozen ?? live;

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setFrozen(text);
    onOpenChange(next);
  };

  const onConfirm = () => {
    if (preview === undefined || live === null) return;
    setError(null);
    setFrozen(live);
    copyWeek(homeId, fromDate, preview.targetCount)
      .then((result) => {
        onCopied(result);
        onOpenChange(false);
      })
      .catch((err: unknown) => {
        setFrozen(null);
        setError(getErrorMessage(err, "Could not copy the week. Try again."));
      });
  };

  const previewFailed = previewError !== null && frozen === null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          {previewFailed ? (
            <AlertDialogTitle>Copy last week</AlertDialogTitle>
          ) : text === null ? (
            <>
              <AlertDialogTitle>Copy last week</AlertDialogTitle>
              <div className="w-full space-y-2" aria-busy="true">
                <span role="status" className="sr-only">
                  Checking last week
                </span>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </>
          ) : (
            <>
              <AlertDialogTitle className="break-words">{text.title}</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {text.description}
              </AlertDialogDescription>
            </>
          )}
        </AlertDialogHeader>
        {previewFailed && (
          <FormAlert>
            {getErrorMessage(previewError, "Could not check last week. Try again.")}
          </FormAlert>
        )}
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          {previewFailed || (text !== null && !text.canCopy) ? (
            <AlertDialogCancel size="lg" className="h-11">
              OK
            </AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                size="lg"
                className="h-11"
                onClick={onConfirm}
                disabled={isPending || text === null}
              >
                {isPending ? "Copying…" : text?.canCopy ? text.confirmLabel : "Copy"}
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
