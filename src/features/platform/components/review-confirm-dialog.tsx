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
import type { PlatformOrg } from "../api/use-platform-orgs";
import { useReviewOrg } from "../api/use-review-org";
import { REVIEW_ACTIONS, type ConfirmAction } from "../review";
import { reviewErrorMessage } from "./review-error";

interface ReviewConfirmDialogProps {
  org: PlatformOrg;
  action: ConfirmAction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on success, so `finalFocus` can
  // already tell a confirm from a cancel.
  onDone: (message: string) => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Approve or reinstate: no input, one confirm. Failures show here and the
// dialog stays open; it can't be dismissed while the change is saving.
export const ReviewConfirmDialog = ({
  org,
  action,
  open,
  onOpenChange,
  onDone,
  finalFocus,
}: ReviewConfirmDialogProps) => {
  const { confirm, isPending } = useReviewOrg();
  const [error, setError] = useState<string | null>(null);
  const copy = REVIEW_ACTIONS[action];

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    confirm(action, org._id)
      .then(() => {
        onDone(copy.done(org.name));
        onOpenChange(false);
      })
      .catch((err: unknown) => setError(reviewErrorMessage(err)));
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title(org.name)}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? copy.pendingLabel : copy.label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
