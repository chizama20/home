"use client";

import { useRef, useState } from "react";
import { CheckIcon, MailIcon, UserPlusIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/lib/use-now";
import type { Id } from "../../../../convex/_generated/dataModel";
import { INVITE_TTL_DAYS } from "../../../../convex/lib/inviteRules";
import { useInvites, type PendingInvite } from "../api/use-invites";
import { useResendInvite } from "../api/use-resend-invite";
import { formatInviteDate, ROLE_LABELS } from "../lib/invite-copy";
import { inviteActionError } from "./invite-action-error";
import { InviteDialog } from "./invite-dialog";
import { RevokeInviteDialog } from "./revoke-invite-dialog";

const SKELETON_ROWS = 2;
// How often "Expired" is re-checked while the page stays open.
const CLOCK_TICK_MS = 30_000;

type Notice = { tone: "success" | "error"; text: string };

// The Team page's invites: the Invite button, and every pending invite
// (expired ones included) with Resend and Revoke. Admin only; the server
// checks the role on every invites function.
//
// The invite and revoke dialogs live here, not in the rows: invites.list
// drops a revoked row before the revoke resolves, and a dialog inside that
// row would unmount with focus still in it. The revoke target is kept after
// close so the dialog's text doesn't change while it animates out.
export const PendingInvites = () => {
  const { data } = useInvites();
  const { resendInvite } = useResendInvite();
  const now = useNow(CLOCK_TICK_MS);

  const [inviting, setInviting] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<PendingInvite | null>(null);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [resending, setResending] = useState<ReadonlySet<Id<"invites">>>(new Set());
  // The last change (or failed resend) in words, next to the list it changed.
  const [notice, setNotice] = useState<Notice | null>(null);

  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  // The Revoke button that opened the dialog, and whether the revoke went
  // through (then its row is gone).
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const revokedRef = useRef(false);

  // Expired invites after live ones, each group in the server's order.
  const invites = data?.invites && [
    ...data.invites.filter((invite) => invite.expiresAt > now),
    ...data.invites.filter((invite) => invite.expiresAt <= now),
  ];

  const setResendingFor = (inviteId: Id<"invites">, on: boolean) =>
    setResending((current) => {
      const next = new Set(current);
      if (on) next.add(inviteId);
      else next.delete(inviteId);
      return next;
    });

  // From a row: failures show above the list, since a row can vanish (the
  // invite was accepted meanwhile) and take its error with it.
  const onRowResend = (invite: PendingInvite) => {
    setNotice(null);
    setResendingFor(invite._id, true);
    resendInvite(invite._id)
      .then(() => setNotice({ tone: "success", text: `Invite resent to ${invite.email}.` }))
      .catch((err: unknown) =>
        setNotice({
          tone: "error",
          text: `Couldn't resend the invite to ${invite.email}. ${inviteActionError(err, "Try again.")}`,
        }),
      )
      .finally(() => setResendingFor(invite._id, false));
  };

  // From the invite dialog ("already invited"): failures show in the form.
  const onDialogResend = async (invite: PendingInvite) => {
    await resendInvite(invite._id);
    setNotice({ tone: "success", text: `Invite resent to ${invite.email}.` });
  };

  const onRevoke = (invite: PendingInvite, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    revokedRef.current = false;
    setRevokeTarget(invite);
    setRevokeOpen(true);
  };

  // Revoked: the row is gone, so land on the Invite button. Cancelled: back
  // to the Revoke button that opened the dialog, if its row is still there.
  const revokeFinalFocus = () => {
    const trigger = triggerRef.current;
    if (!revokedRef.current && trigger?.isConnected) return trigger;
    return inviteButtonRef.current ?? true;
  };

  const inviteButton = (
    <Button
      ref={inviteButtonRef}
      size="lg"
      className="h-11 md:h-8"
      onClick={() => {
        setNotice(null);
        setInviting(true);
      }}
    >
      <UserPlusIcon aria-hidden="true" />
      Invite
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            Invite people by email. They join when they accept.
          </p>
          <div role="status">
            {notice?.tone === "success" && (
              <p className="flex items-center gap-1.5 text-sm break-words">
                <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                {notice.text}
              </p>
            )}
          </div>
        </div>
        {invites?.length !== 0 && inviteButton}
      </div>

      {notice?.tone === "error" && <FormAlert>{notice.text}</FormAlert>}

      <section aria-labelledby="pending-invites-heading" className="space-y-2">
        <h2 id="pending-invites-heading" className="text-sm font-medium">
          Pending invites
          {invites !== undefined && invites.length > 0 && (
            <span className="font-normal text-muted-foreground"> · {invites.length}</span>
          )}
        </h2>

        {invites === undefined ? (
          <PendingInvitesSkeleton />
        ) : invites.length === 0 ? (
          <Empty className="min-h-56 border border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MailIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No pending invites</EmptyTitle>
              <EmptyDescription>
                Invite staff and admins by email. Invites show here until they&apos;re
                accepted, and each link works for {INVITE_TTL_DAYS} days.
              </EmptyDescription>
            </EmptyHeader>
            {inviteButton}
          </Empty>
        ) : (
          <>
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {invites.map((invite) => (
                <InviteRow
                  key={invite._id}
                  invite={invite}
                  now={now}
                  resending={resending.has(invite._id)}
                  onResend={onRowResend}
                  onRevoke={onRevoke}
                />
              ))}
            </ul>
            {data?.truncated && (
              <p className="text-xs text-muted-foreground">
                Showing the newest {invites.length} pending invites.
              </p>
            )}
          </>
        )}
      </section>

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        pendingInvites={invites}
        onResend={onDialogResend}
        onSent={(email) => setNotice({ tone: "success", text: `Invite sent to ${email}.` })}
        finalFocus={inviteButtonRef}
      />
      {revokeTarget && (
        <RevokeInviteDialog
          invite={revokeTarget}
          open={revokeOpen}
          onOpenChange={setRevokeOpen}
          onRevoked={(email) => {
            revokedRef.current = true;
            setNotice({ tone: "success", text: `Invite for ${email} revoked.` });
          }}
          finalFocus={revokeFinalFocus}
        />
      )}
    </div>
  );
};

interface InviteRowProps {
  invite: PendingInvite;
  // The client clock: the server keeps expired invites pending, so expiry
  // is decided here.
  now: number;
  resending: boolean;
  onResend: (invite: PendingInvite) => void;
  onRevoke: (invite: PendingInvite, trigger: HTMLButtonElement) => void;
}

const InviteRow = ({ invite, now, resending, onResend, onRevoke }: InviteRowProps) => {
  const expired = invite.expiresAt <= now;
  const home = invite.primaryHome;
  const homeText =
    home === null ? "No primary home" : home.archived ? `${home.name} (archived)` : home.name;
  const expiry = formatInviteDate(invite.expiresAt, now);

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium break-all">{invite.firstName ?? invite.email}</span>
          {invite.firstName && (
            <span className="break-all text-muted-foreground">{invite.email}</span>
          )}
          {expired && <Badge variant="warning">Expired</Badge>}
        </p>
        <p className="text-xs break-words text-muted-foreground">
          {ROLE_LABELS[invite.role]} · {homeText}
        </p>
        <p className="text-xs break-words text-muted-foreground">
          Sent {formatInviteDate(invite.lastSentAt, now)}
          {invite.invitedByName && ` by ${invite.invitedByName}`} ·{" "}
          {expired ? `Expired ${expiry}` : `Expires ${expiry}`}
        </p>
      </div>
      <div className="flex gap-2 sm:shrink-0">
        <Button
          variant="outline"
          size="lg"
          className="h-11 flex-1 sm:flex-none md:h-8"
          disabled={resending}
          onClick={() => onResend(invite)}
        >
          {resending ? "Resending…" : "Resend"}
          <span className="sr-only"> invite to {invite.email}</span>
        </Button>
        <Button
          variant="outline"
          size="lg"
          className="h-11 flex-1 sm:flex-none md:h-8"
          onClick={(e) => onRevoke(invite, e.currentTarget)}
        >
          Revoke
          <span className="sr-only"> invite to {invite.email}</span>
        </Button>
      </div>
    </li>
  );
};

const PendingInvitesSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      Loading invites
    </span>
    {Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-56 max-w-full" />
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 flex-1 sm:w-20 sm:flex-none md:h-8" />
          <Skeleton className="h-11 flex-1 sm:w-20 sm:flex-none md:h-8" />
        </div>
      </div>
    ))}
  </div>
);
