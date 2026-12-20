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
import type { PendingInvite } from "../api/use-invites";
import { useRevokeInvite } from "../api/use-revoke-invite";
import { inviteActionError } from "./invite-action-error";

interface RevokeInviteDialogProps {
  invite: PendingInvite;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on success, so `finalFocus` can
  // already tell a revoke from a cancel.
  onRevoked: (email: string) => void;
  // Where focus goes when the dialog closes (Base UI AlertDialog.Popup).
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before revoking. Failures show here and the dialog stays
// open; it can't be dismissed while the revoke is saving.
export const RevokeInviteDialog = ({
  invite,
  open,
  onOpenChange,
  onRevoked,
  finalFocus,
}: RevokeInviteDialogProps) => {
  const { revokeInvite, isPending } = useRevokeInvite();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    revokeInvite(invite._id)
      .then(() => {
        onRevoked(invite.email);
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError(inviteActionError(err, "Could not revoke the invite. Try again.")),
      );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Revoke the invite for <span className="break-all">{invite.email}</span>?
          </AlertDialogTitle>
          <AlertDialogDescription>
            The link in their email stops working. You can invite them again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Revoking…" : "Revoke invite"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
