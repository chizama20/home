"use client";

import { useRef, useState, type RefObject } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/use-now";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { InviteList, PendingInvite } from "../api/use-invites";
import { useResendInvite } from "../api/use-resend-invite";
import { formatInviteDate, ROLE_LABELS } from "../lib/invite-copy";
import { inviteActionError } from "./invite-action-error";
import { RevokeInviteDialog } from "./revoke-invite-dialog";

// How often "Expired" is re-checked while the page stays open.
const CLOCK_TICK_MS = 30_000;

export type InviteNotice = { tone: "success" | "error"; text: string };

interface PendingInvitesProps {
  // From useInvites; the Team page loads it once for this list, the invite
  // dialog and the reactivate warning.
  data: InviteList;
  // The last change (or failed resend) in words; the Team page shows it.
  onNotice: (notice: InviteNotice | null) => void;
  // Where focus lands when a revoked invite's row is gone.
  fallbackFocusRef: RefObject<HTMLElement | null>;
}

// The Team page's pending invites (expired ones included) with Resend and
// Revoke, or nothing when there are none. Admin only; the server checks the
// role on every invites function.
//
// The revoke dialog lives here, not in the rows: invites.list drops a revoked
// row before the revoke resolves, and a dialog inside that row would unmount
// with focus still in it. The revoke target is kept after close so the
// dialog's text doesn't change while it animates out.
export const PendingInvites = ({ data, onNotice, fallbackFocusRef }: PendingInvitesProps) => {
  const { resendInvite } = useResendInvite();
  const now = useNow(CLOCK_TICK_MS);

  const [revokeTarget, setRevokeTarget] = useState<PendingInvite | null>(null);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [resending, setResending] = useState<ReadonlySet<Id<"invites">>>(new Set());

  // The Revoke button that opened the dialog, and whether the revoke went
  // through (then its row is gone).
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const revokedRef = useRef(false);

  // Expired invites after live ones, each group in the server's order.
  const invites = [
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

  // Failures show above the list, since a row can vanish (the invite was
  // accepted meanwhile) and take its error with it.
  const onResend = (invite: PendingInvite) => {
    onNotice(null);
    setResendingFor(invite._id, true);
    resendInvite(invite._id)
      .then(() => onNotice({ tone: "success", text: `Invite resent to ${invite.email}.` }))
      .catch((err: unknown) =>
        onNotice({
          tone: "error",
          text: `Couldn't resend the invite to ${invite.email}. ${inviteActionError(err, "Try again.")}`,
        }),
      )
      .finally(() => setResendingFor(invite._id, false));
  };

  const onRevoke = (invite: PendingInvite, trigger: HTMLButtonElement) => {
    onNotice(null);
    triggerRef.current = trigger;
    revokedRef.current = false;
    setRevokeTarget(invite);
    setRevokeOpen(true);
  };

  // Revoked: the row is gone, so land on the fallback (the Invite button).
  // Cancelled: back to the Revoke button that opened the dialog, if its row
  // is still there.
  const revokeFinalFocus = () => {
    const trigger = triggerRef.current;
    if (!revokedRef.current && trigger?.isConnected) return trigger;
    return fallbackFocusRef.current ?? true;
  };

  return (
    <>
      {invites.length > 0 && (
        <section aria-labelledby="pending-invites-heading" className="space-y-2">
          <h2 id="pending-invites-heading" className="text-sm font-medium">
            Pending invites
            <span className="font-normal text-muted-foreground tabular-nums">
              {" "}
              · {invites.length}
              {data.truncated && "+"}
            </span>
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {invites.map((invite) => (
              <InviteRow
                key={invite._id}
                invite={invite}
                now={now}
                resending={resending.has(invite._id)}
                onResend={onResend}
                onRevoke={onRevoke}
              />
            ))}
          </ul>
          {data.truncated && (
            <p className="text-xs text-muted-foreground">
              Showing the newest {invites.length} pending invites.
            </p>
          )}
        </section>
      )}

      {revokeTarget && (
        <RevokeInviteDialog
          invite={revokeTarget}
          open={revokeOpen}
          onOpenChange={setRevokeOpen}
          onRevoked={(email) => {
            revokedRef.current = true;
            onNotice({ tone: "success", text: `Invite for ${email} revoked.` });
          }}
          finalFocus={revokeFinalFocus}
        />
      )}
    </>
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
