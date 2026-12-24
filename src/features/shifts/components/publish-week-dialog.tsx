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
import { usePublishWeek } from "../api/use-publish-week";
import {
  publishConfirmText,
  type PublishConfirm,
  type PublishPreview,
  type PublishResult,
} from "../lib/publish-copy";

interface PublishWeekDialogProps {
  homeId: Id<"homes">;
  // Any day of the week to publish.
  date: string;
  // The live preview; the screen subscribes only while this is open.
  preview: PublishPreview | undefined;
  previewError: Error | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with what happened just before the dialog closes on success.
  onPublished: (result: PublishResult) => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// "Publish": one confirm that says how many shifts go out and how many
// people hear about it, plus any left out for a new time. The numbers are
// live while it's open. If the week changes between the confirm and the
// publish (or the confirm is clicked twice), the server refuses (CONFLICT);
// its message shows here over the updated numbers and the admin confirms
// again. Once confirmed (or closing), the text holds still so the shifts
// turning published don't rewrite it mid-animation. Same shape as
// CopyWeekDialog.
export const PublishWeekDialog = ({
  homeId,
  date,
  preview,
  previewError,
  open,
  onOpenChange,
  onPublished,
  finalFocus,
}: PublishWeekDialogProps) => {
  const { publishWeek, isPending } = usePublishWeek();
  const [error, setError] = useState<string | null>(null);
  // The text as it stood when confirmed or closed; cleared on the next open.
  const [frozen, setFrozen] = useState<PublishConfirm | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFrozen(null);
      setError(null);
    }
  }

  const live = preview === undefined ? null : publishConfirmText(preview);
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
    publishWeek(homeId, date, preview.draftCount)
      .then((result) => {
        onPublished(result);
        onOpenChange(false);
      })
      .catch((err: unknown) => {
        setFrozen(null);
        setError(getErrorMessage(err, "Could not publish the week. Try again."));
      });
  };

  const previewFailed = previewError !== null && frozen === null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          {previewFailed ? (
            <AlertDialogTitle>Publish week</AlertDialogTitle>
          ) : text === null ? (
            <>
              <AlertDialogTitle>Publish week</AlertDialogTitle>
              <div className="w-full space-y-2" aria-busy="true">
                <span role="status" className="sr-only">
                  Checking the week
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
            {getErrorMessage(previewError, "Could not check the week. Try again.")}
          </FormAlert>
        )}
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          {previewFailed || (text !== null && !text.canPublish) ? (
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
                {isPending ? "Publishing…" : text?.canPublish ? text.confirmLabel : "Publish"}
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
