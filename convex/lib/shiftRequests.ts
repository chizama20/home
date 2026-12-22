import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit, type AuditAction } from "./audit";
import { isEmailWorthy, isLive, requestOutcomeEmails } from "./notificationRules";
import { isNotifiable, type NewNotice } from "./notifications";

// Server helpers for shift requests (Step 6c), shared by
// convex/shiftRequests.ts, convex/shifts.ts (edits and removals resolve a
// shift's pending requests), lib/shifts.ts (unassignShift) and
// convex/members.ts (deactivation cancels a member's pending requests).
// Nothing here inserts notifications: functions return the notices and the
// calling mutation inserts them once (createNotifications).

// Pending requests one member may hold. Bounds every read of a member's
// pending range (duplicate check, "My requests", My shifts, deactivation)
// and stops one person flooding the admin queue.
export const MAX_PENDING_PER_MEMBER = 20;

// Pending claims one shift may hold. A shift never has a pending claim and
// a pending drop at once (claims need it open, a drop needs it assigned),
// and a drop is one per person, so a shift's pending requests number at
// most MAX_PENDING_PER_SHIFT + 1. Resolving them costs ~3 writes each
// (patch, audit row, notification), ~150 per shift: far inside 16,000.
export const MAX_PENDING_PER_SHIFT = 50;

// A drop's optional reason. Admins see it in the queue; it is never
// emailed, notified or audited.
export const REQUEST_REASON_MAX = 200;

type ActorCtx = MutationCtx & { orgId: Id<"orgs">; member: { _id: Id<"members"> } };

type ClosedStatus = Exclude<Doc<"shiftRequests">["status"], "pending" | "expired">;
type Outcome = Extract<NewNotice, { kind: "requestDecided" }>["outcome"];

// What the audit log records about a request: never the reason text, only
// whether there is one.
export function requestSnapshot(
  request: Pick<
    Doc<"shiftRequests">,
    "kind" | "shiftId" | "requesterId" | "status" | "startsAt" | "reason"
  >,
) {
  return {
    kind: request.kind,
    shiftId: request.shiftId,
    requesterId: request.requesterId,
    status: request.status,
    startsAt: request.startsAt,
    hasReason: request.reason !== undefined,
  };
}

// A shift's pending requests: all of them, by the bound above.
export async function pendingRequestsOfShift(
  ctx: QueryCtx,
  shiftId: Id<"shifts">,
): Promise<Doc<"shiftRequests">[]> {
  return await ctx.db
    .query("shiftRequests")
    .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", shiftId).eq("status", "pending"))
    .take(MAX_PENDING_PER_SHIFT + 1);
}

// A member's pending requests, soonest shift first: all of them, by
// MAX_PENDING_PER_MEMBER.
export async function pendingRequestsOf(
  ctx: QueryCtx,
  memberId: Id<"members">,
): Promise<Doc<"shiftRequests">[]> {
  return await ctx.db
    .query("shiftRequests")
    .withIndex("by_requesterId_and_status_and_startsAt", (q) =>
      q.eq("requesterId", memberId).eq("status", "pending"),
    )
    .take(MAX_PENDING_PER_MEMBER);
}

const ACTION_FOR_STATUS = {
  approved: "shiftRequests.approve",
  denied: "shiftRequests.deny",
  cancelled: "shiftRequests.cancel",
} as const satisfies Record<ClosedStatus, AuditAction>;

// Moves a pending request to `status`, decided by the acting member, with
// one audit row. `closedBecause` marks a side effect (not a direct
// decision); `via` names the change that caused it, for the audit row.
export async function closeRequest(
  ctx: ActorCtx,
  request: Doc<"shiftRequests">,
  status: ClosedStatus,
  extra: { closedBecause?: Doc<"shiftRequests">["closedBecause"]; via?: AuditAction } = {},
): Promise<void> {
  await ctx.db.patch("shiftRequests", request._id, {
    status,
    decidedBy: ctx.member._id,
    decidedAt: Date.now(),
    ...(extra.closedBecause === undefined ? {} : { closedBecause: extra.closedBecause }),
  });
  await writeAudit(ctx, {
    action: ACTION_FOR_STATUS[status],
    table: "shiftRequests",
    docId: request._id,
    before: requestSnapshot(request),
    after: {
      ...requestSnapshot({ ...request, status }),
      ...(extra.closedBecause === undefined ? {} : { closedBecause: extra.closedBecause }),
      ...(extra.via === undefined ? {} : { via: extra.via }),
    },
  });
}

// The requestDecided notice telling a requester how their request ended,
// or null when they shouldn't hear: the shift has ended, or they are the
// acting admin or no longer active (isNotifiable). Emailed only when
// `notify`, the outcome is one that is emailed (lib/notificationRules.ts
// requestOutcomeEmails) and the shift starts within 7 days. Never carries
// the reason.
export async function requestNotice(
  ctx: ActorCtx,
  request: Doc<"shiftRequests">,
  outcome: Outcome,
  now: number,
  notify = true,
): Promise<NewNotice | null> {
  if (!isLive(request, now) || !(await isNotifiable(ctx, request.requesterId))) return null;
  return {
    kind: "requestDecided",
    requestKind: request.kind,
    outcome,
    memberId: request.requesterId,
    homeId: request.homeId,
    startsAt: request.startsAt,
    endsAt: request.endsAt,
    email: notify && requestOutcomeEmails(request.kind, outcome) && isEmailWorthy(request, now),
  };
}

// Resolves a shift's pending requests after its member, home or times
// change (`after`) or it is removed (`after` null), so a pending request
// always matches its shift (schema.ts, shiftRequests). Returns the notices
// for the caller to insert. `notify` is the admin's "Email staff" choice,
// passed to every notice (today none of these outcomes is emailed, D3).
// Rules:
// - Removed: every pending request is cancelled (shiftRemoved). Claimers
//   get a "removed" notice; a dropper already gets shiftRemoved.
// - Assigned to someone (an open shift filled, or reassigned): that
//   person's own claim is approved; every other claim is denied
//   (shiftFilled) and its claimer notified; the previous member's drop is
//   approved (they no longer work it). The assignee and the previous member
//   already hear through shiftAssigned / shiftRemoved, so they get no
//   request notice on top.
// - Opened (member removed): the previous member's drop is approved, as
//   above.
// - Same member, home or times changed: every pending request is cancelled
//   (shiftChanged) and its requester told to ask again if they still need
//   to.
// - Note-only edits: nothing.
// shiftRequests.approve closes the approved request first and then calls
// this for the assignment, so it is never approved twice.
export async function resolveRequestsAfterShiftChange(
  ctx: ActorCtx,
  before: Doc<"shifts">,
  after: { homeId: Id<"homes">; memberId?: Id<"members">; startsAt: number; endsAt: number } | null,
  notify: boolean,
): Promise<NewNotice[]> {
  const pending = await pendingRequestsOfShift(ctx, before._id);
  if (pending.length === 0) return [];
  const now = Date.now();
  const via: AuditAction = after === null ? "shifts.remove" : "shifts.update";
  const notices: NewNotice[] = [];
  const tell = async (request: Doc<"shiftRequests">, outcome: Outcome) => {
    const notice = await requestNotice(ctx, request, outcome, now, notify);
    if (notice !== null) notices.push(notice);
  };

  if (after === null) {
    for (const request of pending) {
      await closeRequest(ctx, request, "cancelled", { closedBecause: "shiftRemoved", via });
      if (request.kind === "claim") await tell(request, "shiftRemoved");
    }
  } else if (after.memberId !== before.memberId) {
    for (const request of pending) {
      if (request.kind === "drop" || request.requesterId === after.memberId) {
        await closeRequest(ctx, request, "approved", { via });
      } else if (after.memberId !== undefined) {
        await closeRequest(ctx, request, "denied", { closedBecause: "shiftFilled", via });
        await tell(request, "denied");
      }
    }
  } else if (
    after.homeId !== before.homeId ||
    after.startsAt !== before.startsAt ||
    after.endsAt !== before.endsAt
  ) {
    for (const request of pending) {
      await closeRequest(ctx, request, "cancelled", { closedBecause: "shiftChanged", via });
      await tell(request, "shiftChanged");
    }
  }
  return notices;
}

// Cancels a member's pending requests when they are deactivated
// (members.deactivate), without notices (their access has ended). All of
// them, by MAX_PENDING_PER_MEMBER.
export async function cancelPendingRequestsOf(
  ctx: ActorCtx,
  memberId: Id<"members">,
): Promise<void> {
  for (const request of await pendingRequestsOf(ctx, memberId)) {
    await closeRequest(ctx, request, "cancelled", {
      closedBecause: "memberDeactivated",
      via: "members.deactivate",
    });
  }
}
