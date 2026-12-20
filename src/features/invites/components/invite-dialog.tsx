"use client";

import { useRef, type ComponentProps } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { INVITE_TTL_DAYS } from "../../../../convex/lib/inviteRules";
import { useCreateInvite, type InviteInput } from "../api/use-create-invite";
import type { PendingInvite } from "../api/use-invites";
import { InviteForm } from "./invite-form";

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingInvites: readonly PendingInvite[] | undefined;
  // Sends an existing invite again ("already invited, use Resend").
  onResend: (invite: PendingInvite) => Promise<unknown>;
  // Called with the email just before the dialog closes on success.
  onSent: (email: string) => void;
  // Where focus goes when the dialog closes (Base UI Dialog.Popup).
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Invite someone by email. Focus starts in the email field. The form only
// mounts while open, so it starts fresh each time; on failure it stays open
// with the person's input. It can't be dismissed while a send is in flight.
export const InviteDialog = ({
  open,
  onOpenChange,
  pendingInvites,
  onResend,
  onSent,
  finalFocus,
}: InviteDialogProps) => {
  const { createInvite, isPending: isCreating } = useCreateInvite();
  const { homes, currentHome } = useCurrentHome();
  const emailRef = useRef<HTMLInputElement>(null);
  const isResendingRef = useRef(false);

  const onOpenChangeUnlessSending = (next: boolean) => {
    if (isCreating || isResendingRef.current) return;
    onOpenChange(next);
  };

  const onSubmit = async (input: InviteInput) => {
    await createInvite(input);
    onSent(input.email);
    onOpenChange(false);
  };

  const onResendExisting = async (invite: PendingInvite) => {
    isResendingRef.current = true;
    try {
      await onResend(invite);
    } finally {
      isResendingRef.current = false;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSending}>
      <DialogContent className="sm:max-w-md" initialFocus={emailRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Invite to your team</DialogTitle>
          <DialogDescription>
            They&apos;ll get an email with a link to join. The link works for{" "}
            {INVITE_TTL_DAYS} days.
          </DialogDescription>
        </DialogHeader>
        <InviteForm
          homes={homes}
          defaultHomeId={currentHome?._id ?? null}
          pendingInvites={pendingInvites}
          onSubmit={onSubmit}
          onResend={onResendExisting}
          emailRef={emailRef}
        />
      </DialogContent>
    </Dialog>
  );
};
