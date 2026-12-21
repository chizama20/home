"use client";

import { useState, type ComponentProps } from "react";
import { TriangleAlertIcon } from "lucide-react";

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
import type { PendingInvite } from "@/features/invites/api/use-invites";
import { ROLE_PHRASES } from "@/features/invites/lib/invite-copy";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import type { Member } from "../api/use-members";
import { useReactivateMember } from "../api/use-reactivate-member";
import { memberName } from "../lib/member-copy";

interface ReactivateMemberDialogProps {
  member: Member;
  // The pending invite for the member's email, if any; reactivating revokes
  // it (PLAN.md §11, Dec 20).
  pendingInvite: PendingInvite | undefined;
  // The invite list was capped, so a missing match doesn't mean there's none.
  invitesTruncated: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on success.
  onReactivated: () => void;
  // Where focus goes when the dialog closes (Base UI AlertDialog.Popup).
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// What they come back with: the previous role, and the previous primary home
// unless it was archived since (members.reactivate clears it).
function restoresText(member: Member): string {
  const role = ROLE_PHRASES[member.role];
  const home = member.primaryHome;
  if (home === null) return `They'll get access again as ${role}.`;
  if (home.archived) {
    return `They'll get access again as ${role}. Their primary home, ${home.name}, was archived, so they'll have none.`;
  }
  return `They'll get access again as ${role}, with ${home.name} as their primary home.`;
}

// Which invite reactivating revokes, in words: "pending" or "expired" by the
// client clock (the server keeps expired invites pending), with its role
// when that differs from the role they come back with. When the list was
// capped and has no match, there may still be one.
function inviteWarning(
  member: Member,
  invite: PendingInvite | undefined,
  invitesTruncated: boolean,
  now: number,
): string | null {
  if (invite === undefined) {
    return invitesTruncated && member.email
      ? "Any pending invite for their email will be revoked."
      : null;
  }
  const kind = invite.expiresAt <= now ? "expired" : "pending";
  return invite.role === member.role
    ? `Their ${kind} invite will be revoked.`
    : `Their ${kind} invite as ${ROLE_PHRASES[invite.role]} will be revoked.`;
}

// How often "expired" is re-checked while the dialog is open.
const CLOCK_TICK_MS = 30_000;

// Confirm step before reactivating a deactivated member. Warns when an
// invite for their email will be revoked. Failures show here, and
// the dialog stays open. It can't be dismissed while saving.
export const ReactivateMemberDialog = ({
  member,
  pendingInvite,
  invitesTruncated,
  open,
  onOpenChange,
  onReactivated,
  finalFocus,
}: ReactivateMemberDialogProps) => {
  const { reactivateMember, isPending } = useReactivateMember();
  const [error, setError] = useState<string | null>(null);
  const now = useNow(CLOCK_TICK_MS);
  const warning = inviteWarning(member, pendingInvite, invitesTruncated, now);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    reactivateMember(member._id)
      .then(() => {
        onReactivated();
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError(getErrorMessage(err, "Could not reactivate the member. Try again.")),
      );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Reactivate {memberName(member)}?
          </AlertDialogTitle>
          {/* One description, so screen readers hear the warning on open. */}
          <AlertDialogDescription render={<div />} className="space-y-3 break-words">
            <p>{restoresText(member)}</p>
            {warning && (
              <p className="flex items-start gap-2 text-left text-foreground">
                <TriangleAlertIcon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                {warning}
              </p>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction size="lg" className="h-11" onClick={onConfirm} disabled={isPending}>
            {isPending ? "Reactivating…" : "Reactivate"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
