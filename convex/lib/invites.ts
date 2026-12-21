import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { rateLimitedError } from "./errors";
import { rateLimiter } from "./rateLimits";

// Server helpers shared by convex/invites.ts (admin functions),
// convex/inviteLinks.ts (preview and accept by token) and convex/members.ts.

// The display first name of an active member's user: firstName, else the
// first word of name, else null. Shown as the inviter in the invite email
// and preview; null (the email says "An admin") once the inviter is
// deactivated, so a removed admin's name isn't sent on the org's behalf.
export async function memberFirstName(
  ctx: QueryCtx,
  memberId: Id<"members">,
): Promise<string | null> {
  const member = await ctx.db.get("members", memberId);
  if (member === null || member.status !== "active") return null;
  const user = await ctx.db.get("users", member.userId);
  if (user === null) return null;
  const first = user.firstName ?? user.name?.trim().split(/\s+/)[0];
  return first === undefined || first === "" ? null : first;
}

// Spends one token of a per-key invite limit; throws RATE_LIMITED when out.
export async function spendInviteLimit(
  ctx: MutationCtx,
  name: "inviteSend" | "inviteResendCooldown" | "inviteResendDaily" | "inviteAccept",
  key: string,
  message: string,
): Promise<void> {
  const { ok, retryAfter } = await rateLimiter.limit(ctx, name, { key });
  if (!ok) throw rateLimitedError(message, retryAfter);
}

// Marks a pending invite revoked by the acting admin and audits it as
// invites.revoke. The caller has already checked the invite is pending and
// in ctx.orgId. `reactivatedMemberId` is set when members.reactivate revokes
// the invite (the person is a member again, so the invite is moot); it is
// recorded in the audit row so the revoke traces back to the reactivation.
export async function revokeInvite(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: { _id: Id<"members"> } },
  invite: Doc<"invites">,
  reactivatedMemberId?: Id<"members">,
): Promise<void> {
  const revokedAt = Date.now();
  await ctx.db.patch("invites", invite._id, {
    status: "revoked",
    revokedAt,
    revokedBy: ctx.member._id,
  });
  await writeAudit(ctx, {
    action: "invites.revoke",
    table: "invites",
    docId: invite._id,
    before: { status: invite.status },
    after: {
      status: "revoked",
      revokedAt,
      revokedBy: ctx.member._id,
      ...(reactivatedMemberId === undefined ? {} : { reactivatedMemberId }),
    },
  });
}
