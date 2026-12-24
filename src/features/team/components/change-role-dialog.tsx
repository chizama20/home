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
import type { Member } from "../api/use-members";
import { useSetMemberRole } from "../api/use-set-member-role";
import { memberName } from "../lib/member-copy";

type Role = Member["role"];

interface ChangeRoleDialogProps {
  // The member as listed when the dialog opened; the new role is the other one.
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with the new role just before the dialog closes on success.
  onChanged: (role: Role) => void;
  // Where focus goes when the dialog closes (Base UI AlertDialog.Popup).
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

function copyFor(member: Member, role: Role) {
  const name = memberName(member);
  if (role === "admin") {
    return {
      title: `Make ${name} an admin?`,
      description: "They'll be able to manage the team, homes, schedules and settings.",
      action: "Make admin",
    };
  }
  if (member.isSelf) {
    return {
      title: "Make yourself staff?",
      description:
        "You'll lose access to Team and to org and home settings right away, and only another admin can make you an admin again.",
      action: "Make me staff",
    };
  }
  return {
    title: `Make ${name} staff?`,
    description: "They'll lose access to Team and to org and home settings.",
    action: "Make staff",
  };
}

// Confirm step for a role change. There are two roles, so the change is
// always to the other one. The server refuses to demote the last admin;
// that and any other failure show here, and the dialog stays open. It can't
// be dismissed while saving.
export const ChangeRoleDialog = ({
  member,
  open,
  onOpenChange,
  onChanged,
  finalFocus,
}: ChangeRoleDialogProps) => {
  const { setMemberRole, isPending } = useSetMemberRole();
  const [error, setError] = useState<string | null>(null);
  const role: Role = member.role === "admin" ? "staff" : "admin";
  const copy = copyFor(member, role);
  const selfDemote = member.isSelf && role === "staff";

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    setMemberRole(member._id, role)
      .then(() => {
        onChanged(role);
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError(getErrorMessage(err, "Could not change the role. Try again.")),
      );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant={selfDemote ? "destructive" : "default"}
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Saving…" : copy.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
