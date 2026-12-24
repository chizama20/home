"use client";

import { useState, type ComponentProps } from "react";
import { ClockIcon } from "lucide-react";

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
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import type { Member } from "../api/use-members";
import { useDeactivateMember } from "../api/use-deactivate-member";
import {
  clockedInWarning,
  memberName,
  type OpenedShifts,
  type OpenPunch,
} from "../lib/member-copy";

// Re-read the clock each minute so "since 6:58 AM" gains its date after
// midnight while the dialog is open.
const CLOCK_TICK_MS = 60_000;

interface DeactivateMemberDialogProps {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with how many upcoming shifts became open shifts, just before the
  // dialog closes on success, so `finalFocus` can already tell a deactivate
  // from a cancel.
  onDeactivated: (opened: OpenedShifts) => void;
  // Their open clock-in, if any (punches.openOf, Step 8): a warning above
  // the buttons. Deactivating still works; the clock-in is flagged for an
  // admin to close.
  openPunch?: OpenPunch | null;
  // Where focus goes when the dialog closes (Base UI AlertDialog.Popup).
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before deactivating a member, the caller included. The server
// refuses the last admin; that and any other failure show here, and the
// dialog stays open. It can't be dismissed while saving.
export const DeactivateMemberDialog = ({
  member,
  open,
  onOpenChange,
  onDeactivated,
  openPunch = null,
  finalFocus,
}: DeactivateMemberDialogProps) => {
  const now = useNow(CLOCK_TICK_MS);
  const { name: orgName } = useCurrentOrg();
  const { deactivateMember, isPending } = useDeactivateMember();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    deactivateMember(member._id)
      .then((opened) => {
        onDeactivated(opened);
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError(getErrorMessage(err, "Could not deactivate the member. Try again.")),
      );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            {member.isSelf ? "Deactivate yourself?" : `Deactivate ${memberName(member)}?`}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {member.isSelf
              ? `You'll lose access to ${orgName} right away. Your upcoming shifts become open shifts. Another admin can reactivate you.`
              : `They'll lose access to ${orgName} right away. Their upcoming shifts become open shifts. Their history is kept, and you can reactivate them from the Deactivated tab.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {openPunch !== null && (
          <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm break-words text-foreground">
            <ClockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            {clockedInWarning(member, openPunch, now)}
          </p>
        )}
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
            {isPending ? "Deactivating…" : member.isSelf ? "Deactivate me" : "Deactivate"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
