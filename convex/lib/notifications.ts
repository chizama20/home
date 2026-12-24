import type { WithoutSystemFields } from "convex/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

// The only inserter of notification rows (Step 6b; readAt is set by
// notifications.markRead / markAllRead). Called from
// convex/shifts.ts (publishWeek, update, remove), convex/shiftRequests.ts
// and lib/shiftRequests.ts (Step 6c).

type ActorCtx = { orgId: Id<"orgs">; member: { _id: Id<"members"> } };

// Whether `memberId` should hear about a schedule change: an active member
// of the caller's org, other than the caller (an admin doesn't need a notice
// of their own edit).
export async function isNotifiable(
  ctx: QueryCtx & ActorCtx,
  memberId: Id<"members">,
): Promise<boolean> {
  if (memberId === ctx.member._id) return false;
  const member = await ctx.db.get("members", memberId);
  return member !== null && member.orgId === ctx.orgId && member.status === "active";
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

// A notification row as stored, minus what createNotifications sets.
export type NewNotice = DistributiveOmit<
  WithoutSystemFields<Doc<"notifications">>,
  "orgId" | "readAt"
> & {
  // Also email it (notifications.sendEmails decides at send time whether it
  // can: verified address, deliverable, rate limits).
  email: boolean;
};

// Inserts one row per notice in ctx.orgId and schedules a single email run
// for those with email: true. The caller has checked isNotifiable and
// bounds the list: one per member of a home-week (publish), at most two (a
// shift edit), or one per pending request on a shift plus two (a request
// decision or a shift edit with requests, lib/shiftRequests.ts
// MAX_PENDING_PER_SHIFT), one per active admin up to 50 (a drop request, a
// time-off request or cancellation), or one (a time-off decision).
export async function createNotifications(
  ctx: MutationCtx & ActorCtx,
  notices: NewNotice[],
): Promise<void> {
  const toEmail: Id<"notifications">[] = [];
  for (const { email, ...fields } of notices) {
    const notificationId = await ctx.db.insert("notifications", { orgId: ctx.orgId, ...fields });
    if (email) toEmail.push(notificationId);
  }
  if (toEmail.length > 0) {
    await ctx.scheduler.runAfter(0, internal.notifications.sendEmails, {
      notificationIds: toEmail,
    });
  }
}
