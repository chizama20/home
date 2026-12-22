import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
// internalMutation only for expire, scheduled at each request's shift
// start: it has no caller, so no org wrapper applies. It re-reads the
// request and acts only on a pending one whose shift has started.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned, orgMutation, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { CHANGE_EMAIL_WINDOW_MS } from "./lib/notificationRules";
import { createNotifications, isNotifiable, type NewNotice } from "./lib/notifications";
import { formatShiftRange } from "./lib/shiftFormat";
import {
  MAX_PENDING_PER_MEMBER,
  MAX_PENDING_PER_SHIFT,
  REQUEST_REASON_MAX,
  closeRequest,
  pendingRequestsOf,
  pendingRequestsOfShift,
  requestNotice,
  requestSnapshot,
  resolveRequestsAfterShiftChange,
} from "./lib/shiftRequests";
import { findOverlappingShift, shiftSnapshot, unassignShift } from "./lib/shifts";
import {
  shiftRequestClosedBecauseValidator,
  shiftRequestKindValidator,
  shiftRequestStatusValidator,
} from "./lib/validators";

// Shift requests (Step 6c, PLAN.md §11 Dec 21): staff ask to take an open
// shift (claim) or give up their own (drop); an admin approves or denies.
// - Only published shifts that haven't started can be requested. A request
//   still pending at the shift's start becomes "expired" (expire, scheduled
//   at insert); decisions refuse a started shift too.
// - One pending request per person per shift; several people may claim the
//   same shift. Caps: MAX_PENDING_PER_MEMBER, MAX_PENDING_PER_SHIFT.
// - Everything is re-checked at decision time. Approving a claim assigns
//   the shift and denies the other claims in the same mutation. Two admins
//   approving different claims at once both write the shift document, so
//   Convex's OCC makes one retry, and the retry sees the shift filled.
// - Reasons are shown to admins only: never notified, emailed or audited.
// Shift edits, removals and deactivation resolve pending requests too
// (lib/shiftRequests.ts).

// "My requests": closed requests shown under the pending ones.
const RECENT_LIMIT = 20;

// Pending requests the admin queue lists; `truncated` says there are more.
const QUEUE_LIMIT = 100;

// Active admins told about a new drop request (D4).
const MAX_ADMINS_NOTIFIED = 50;

const NOT_WAITING = "This request is no longer waiting for an answer.";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };
type OrgMutationCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

// A shift that can get a new request right now: in this org (else
// NOT_FOUND), published (a draft is NOT_FOUND: staff never learn drafts
// exist), and not started (else CONFLICT).
async function getRequestableShift(
  ctx: OrgCtx,
  shiftId: Id<"shifts">,
  now: number,
): Promise<Doc<"shifts">> {
  const shift = await getOwned(ctx, "shifts", shiftId);
  if (shift.status !== "published") throw appError("NOT_FOUND", "Not found");
  if (shift.startsAt <= now) {
    throw appError("CONFLICT", "This shift has already started, so it can't be requested.");
  }
  return shift;
}

// Throws CONFLICT when `memberId` already works a shift overlapping
// `shift` (any home in the org, drafts included). `who` starts the message.
async function assertFreeFor(
  ctx: OrgCtx,
  memberId: Id<"members">,
  shift: Doc<"shifts">,
  who: string,
): Promise<void> {
  const clash = await findOverlappingShift(ctx, memberId, shift.startsAt, shift.endsAt, shift._id);
  if (clash === null) return;
  const clashHome = await ctx.db.get("homes", clash.homeId);
  const when =
    clashHome === null
      ? "at that time"
      : `${formatShiftRange(clash.startsAt, clash.endsAt, clashHome.timezone)} at ${clashHome.name}`;
  throw appError("CONFLICT", `${who} already working ${when}.`);
}

// Refuses a second pending request for the same shift and a request past
// the member's cap.
async function assertCanRequest(
  ctx: OrgCtx,
  memberId: Id<"members">,
  shiftId: Id<"shifts">,
): Promise<void> {
  const pending = await pendingRequestsOf(ctx, memberId);
  if (pending.some((r) => r.shiftId === shiftId)) {
    throw appError("CONFLICT", "You've already asked about this shift.");
  }
  if (pending.length >= MAX_PENDING_PER_MEMBER) {
    throw appError(
      "CONFLICT",
      `You have ${MAX_PENDING_PER_MEMBER} requests waiting. Cancel one or wait for an answer first.`,
    );
  }
}

// Inserts a pending request for `shift` by the caller, with its audit row,
// and schedules its expiry at the shift's start.
async function insertRequest(
  ctx: OrgMutationCtx,
  shift: Doc<"shifts">,
  kind: "claim" | "drop",
  reason: string | undefined,
): Promise<Id<"shiftRequests">> {
  const request = {
    orgId: ctx.orgId,
    shiftId: shift._id,
    homeId: shift.homeId,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    kind,
    requesterId: ctx.member._id,
    status: "pending" as const,
    ...(reason === undefined ? {} : { reason }),
  };
  const requestId = await ctx.db.insert("shiftRequests", request);
  await writeAudit(ctx, {
    action: kind === "claim" ? "shiftRequests.claim" : "shiftRequests.drop",
    table: "shiftRequests",
    docId: requestId,
    after: requestSnapshot(request),
  });
  await ctx.scheduler.runAt(shift.startsAt, internal.shiftRequests.expire, { requestId });
  return requestId;
}

// Trimmed reason, or undefined when blank; VALIDATION (field reason) when
// too long.
function cleanReason(reason: string | undefined): string | undefined {
  const trimmed = reason?.trim();
  if (trimmed === undefined || trimmed === "") return undefined;
  if (trimmed.length > REQUEST_REASON_MAX) {
    throw appError(
      "VALIDATION",
      `Keep the reason under ${REQUEST_REASON_MAX} characters`,
      "reason",
    );
  }
  return trimmed;
}

// "Request" on an open shift. Any active member, for themselves.
// Errors: NOT_FOUND (another org's, missing, or a draft); CONFLICT when the
// shift has started, isn't open (someone, or the caller, works it), the
// caller already asked about it or has MAX_PENDING_PER_MEMBER requests
// waiting, it has MAX_PENDING_PER_SHIFT claims already, or the caller
// already works an overlapping shift (message names it).
export const claim = orgMutation({
  args: { shiftId: v.id("shifts") },
  returns: v.id("shiftRequests"),
  handler: async (ctx, args) => {
    const shift = await getRequestableShift(ctx, args.shiftId, Date.now());
    if (shift.memberId === ctx.member._id) {
      throw appError("CONFLICT", "You're already working this shift.");
    }
    if (shift.memberId !== undefined) {
      throw appError("CONFLICT", "Someone is already working this shift.");
    }
    await assertCanRequest(ctx, ctx.member._id, shift._id);
    if ((await pendingRequestsOfShift(ctx, shift._id)).length >= MAX_PENDING_PER_SHIFT) {
      throw appError("CONFLICT", "This shift already has a lot of requests. Ask an admin.");
    }
    await assertFreeFor(ctx, ctx.member._id, shift, "You're");
    return await insertRequest(ctx, shift, "claim", undefined);
  },
});

// "Can't make it" on the caller's own published shift. Any active member.
// `reason` is optional (max 200, admins only see it; the UI hints: no
// resident information). The caller stays on the shift until an admin
// approves. When the shift starts within 7 days, every other active admin
// gets an in-app dropRequested notice (no email). Errors: NOT_FOUND
// (another org's, missing, or a draft); VALIDATION reason (too long);
// CONFLICT when the shift has started, isn't the caller's, or the caller
// already asked about it or has MAX_PENDING_PER_MEMBER requests waiting.
export const drop = orgMutation({
  args: { shiftId: v.id("shifts"), reason: v.optional(v.string()) },
  returns: v.id("shiftRequests"),
  handler: async (ctx, args) => {
    const reason = cleanReason(args.reason);
    const now = Date.now();
    const shift = await getRequestableShift(ctx, args.shiftId, now);
    if (shift.memberId !== ctx.member._id) {
      throw appError("CONFLICT", "You're not working this shift.");
    }
    await assertCanRequest(ctx, ctx.member._id, shift._id);
    const requestId = await insertRequest(ctx, shift, "drop", reason);
    if (shift.startsAt <= now + CHANGE_EMAIL_WINDOW_MS) {
      const admins = await ctx.db
        .query("members")
        .withIndex("by_orgId_and_role_and_status", (q) =>
          q.eq("orgId", ctx.orgId).eq("role", "admin").eq("status", "active"),
        )
        .take(MAX_ADMINS_NOTIFIED);
      const notices: NewNotice[] = [];
      for (const admin of admins) {
        if (!(await isNotifiable(ctx, admin._id))) continue;
        notices.push({
          kind: "dropRequested",
          memberId: admin._id,
          homeId: shift.homeId,
          requesterId: ctx.member._id,
          startsAt: shift.startsAt,
          endsAt: shift.endsAt,
          email: false,
        });
      }
      await createNotifications(ctx, notices);
    }
    return requestId;
  },
});

// getOwned, plus it must be the caller's own: another member's request is
// NOT_FOUND, exactly like another org's.
async function getMyRequest(
  ctx: OrgCtx & { member: Doc<"members"> },
  requestId: Id<"shiftRequests">,
): Promise<Doc<"shiftRequests">> {
  const request = await getOwned(ctx, "shiftRequests", requestId);
  if (request.requesterId !== ctx.member._id) throw appError("NOT_FOUND", "Not found");
  return request;
}

// Withdraws the caller's own pending request. Any active member. Errors:
// NOT_FOUND (another member's or org's); CONFLICT when it isn't pending
// any more (answered, closed or expired).
export const cancel = orgMutation({
  args: { requestId: v.id("shiftRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const request = await getMyRequest(ctx, args.requestId);
    if (request.status !== "pending") throw appError("CONFLICT", NOT_WAITING);
    await closeRequest(ctx, request, "cancelled");
    return null;
  },
});

// Closes a request still pending when its shift starts, as "expired".
// Scheduled at insert for request.startsAt; a request closed earlier, or
// one whose time hasn't come, is left alone. Audited with the requester as
// actor (there is no acting person; it is their request lapsing). A drop's
// requester is told in-app that they are still on the shift; nothing for an
// expired claim (they were never on it).
export const expire = internalMutation({
  args: { requestId: v.id("shiftRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const request = await ctx.db.get("shiftRequests", args.requestId);
    const now = Date.now();
    if (request === null || request.status !== "pending" || request.startsAt > now) return null;
    await ctx.db.patch("shiftRequests", request._id, { status: "expired", decidedAt: now });
    const actorCtx = { ...ctx, orgId: request.orgId, member: { _id: request.requesterId } };
    await writeAudit(actorCtx, {
      action: "shiftRequests.expire",
      table: "shiftRequests",
      docId: request._id,
      before: requestSnapshot(request),
      after: requestSnapshot({ ...request, status: "expired" }),
    });
    const requester = await ctx.db.get("members", request.requesterId);
    if (
      request.kind === "drop" &&
      request.endsAt > now &&
      requester !== null &&
      requester.orgId === request.orgId &&
      requester.status === "active"
    ) {
      await createNotifications(actorCtx, [
        {
          kind: "requestDecided",
          requestKind: "drop",
          outcome: "expired",
          memberId: request.requesterId,
          homeId: request.homeId,
          startsAt: request.startsAt,
          endsAt: request.endsAt,
          email: false,
        },
      ]);
    }
    return null;
  },
});

// Homes read once per query.
function homeCache(ctx: OrgCtx) {
  const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
  return async (homeId: Id<"homes">) => {
    if (!homes.has(homeId)) {
      const home = await ctx.db.get("homes", homeId);
      homes.set(homeId, home !== null && home.orgId === ctx.orgId ? home : null);
    }
    return homes.get(homeId) ?? null;
  };
}

const myRequestFields = {
  _id: v.id("shiftRequests"),
  kind: shiftRequestKindValidator,
  status: shiftRequestStatusValidator,
  closedBecause: v.union(shiftRequestClosedBecauseValidator, v.null()),
  shiftId: v.id("shifts"),
  homeId: v.id("homes"),
  homeName: v.string(),
  // The home's zone: format startsAt/endsAt in it (lib/shiftFormat.ts).
  timezone: v.string(),
  startsAt: v.number(),
  endsAt: v.number(),
  createdAt: v.number(),
  decidedAt: v.union(v.number(), v.null()),
  reason: v.optional(v.string()),
};

// "My requests": the caller's pending requests (soonest shift first, all
// of them by the cap) and their 20 most recently closed ones (approved,
// denied, cancelled or expired; most recent first). Any member.
// `closedBecause` says why a request closed without a direct decision:
// shiftFilled (someone else got it), shiftChanged (its home or times
// changed), shiftRemoved (deleted), memberDeactivated. `reason` is the
// caller's own drop reason.
export const mine = orgQuery({
  args: {},
  returns: v.object({
    pending: v.array(v.object(myRequestFields)),
    recent: v.array(v.object(myRequestFields)),
  }),
  handler: async (ctx) => {
    const memberId = ctx.member._id;
    const pendingRows = await pendingRequestsOf(ctx, memberId);
    // decidedAt is set on every closed request; gte(0) skips pending ones.
    const recentRows = await ctx.db
      .query("shiftRequests")
      .withIndex("by_requesterId_and_decidedAt", (q) =>
        q.eq("requesterId", memberId).gte("decidedAt", 0),
      )
      .order("desc")
      .take(RECENT_LIMIT);

    const homeOf = homeCache(ctx);
    const views = async (rows: Doc<"shiftRequests">[]) => {
      const result = [];
      for (const r of rows) {
        const home = await homeOf(r.homeId);
        if (r.orgId !== ctx.orgId || home === null) continue;
        result.push({
          _id: r._id,
          kind: r.kind,
          status: r.status,
          closedBecause: r.closedBecause ?? null,
          shiftId: r.shiftId,
          homeId: home._id,
          homeName: home.name,
          timezone: home.timezone,
          startsAt: r.startsAt,
          endsAt: r.endsAt,
          createdAt: r._creationTime,
          decidedAt: r.decidedAt ?? null,
          ...(r.reason === undefined ? {} : { reason: r.reason }),
        });
      }
      return result;
    };
    return { pending: await views(pendingRows), recent: await views(recentRows) };
  },
});

// The approval queue (Dash): the org's pending requests grouped by shift,
// soonest shift first, so "3 people asked" reads off one group. Within a
// group, oldest request first. At most 100 requests (`truncated` says there
// are more). Admin only. `reason` is a drop's reason (admins only).
export const pending = adminQuery({
  args: {},
  returns: v.object({
    shifts: v.array(
      v.object({
        shiftId: v.id("shifts"),
        homeId: v.id("homes"),
        homeName: v.string(),
        timezone: v.string(),
        startsAt: v.number(),
        endsAt: v.number(),
        requests: v.array(
          v.object({
            _id: v.id("shiftRequests"),
            kind: shiftRequestKindValidator,
            requesterId: v.id("members"),
            requesterName: v.union(v.string(), v.null()),
            createdAt: v.number(),
            reason: v.optional(v.string()),
          }),
        ),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("shiftRequests")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending"),
      )
      .take(QUEUE_LIMIT + 1);
    const homeOf = homeCache(ctx);
    const names = new Map<Id<"members">, string | null>();
    type Group = {
      shiftId: Id<"shifts">;
      homeId: Id<"homes">;
      homeName: string;
      timezone: string;
      startsAt: number;
      endsAt: number;
      requests: {
        _id: Id<"shiftRequests">;
        kind: "claim" | "drop";
        requesterId: Id<"members">;
        requesterName: string | null;
        createdAt: number;
        reason?: string;
      }[];
    };
    // Rows come soonest shift first, so a group's first row fixes its place.
    const groups = new Map<Id<"shifts">, Group>();
    for (const r of rows.slice(0, QUEUE_LIMIT)) {
      const home = await homeOf(r.homeId);
      if (home === null) continue;
      if (!names.has(r.requesterId)) {
        const member = await ctx.db.get("members", r.requesterId);
        const user =
          member === null || member.orgId !== ctx.orgId
            ? null
            : await ctx.db.get("users", member.userId);
        names.set(r.requesterId, user?.name ?? null);
      }
      let group = groups.get(r.shiftId);
      if (group === undefined) {
        group = {
          shiftId: r.shiftId,
          homeId: home._id,
          homeName: home.name,
          timezone: home.timezone,
          startsAt: r.startsAt,
          endsAt: r.endsAt,
          requests: [],
        };
        groups.set(r.shiftId, group);
      }
      group.requests.push({
        _id: r._id,
        kind: r.kind,
        requesterId: r.requesterId,
        requesterName: names.get(r.requesterId) ?? null,
        createdAt: r._creationTime,
        ...(r.reason === undefined ? {} : { reason: r.reason }),
      });
    }
    for (const group of groups.values()) group.requests.sort((a, b) => a.createdAt - b.createdAt);
    return { shifts: [...groups.values()], truncated: rows.length > QUEUE_LIMIT };
  },
});

// A pending request in this org and its shift, as they must be for a
// decision. Errors: NOT_FOUND (another org's or missing); CONFLICT when it
// isn't pending or the shift has started.
async function getDecidable(ctx: OrgCtx, requestId: Id<"shiftRequests">, now: number) {
  const request = await getOwned(ctx, "shiftRequests", requestId);
  if (request.status !== "pending") throw appError("CONFLICT", NOT_WAITING);
  // Removal cancels a shift's requests, so a pending one's shift exists.
  const shift = await getOwned(ctx, "shifts", request.shiftId);
  if (shift.startsAt <= now || request.startsAt <= now) {
    throw appError("CONFLICT", "This shift has already started, so the request has expired.");
  }
  return { request, shift };
}

// Approves a pending request. Admin only. Re-checks everything in this one
// mutation:
// - claim: the shift is still published and open, and the requester is
//   active and works no overlapping shift (any home). Assigns it to them,
//   denies every other pending claim on it (each claimer told in-app), and
//   tells the requester (requestDecided approved, instead of
//   shiftAssigned).
// - drop: the requester still works it. Opens it (it stays published; the
//   admin can assign it next) via unassignShift, and tells the requester.
// The requester's notice is emailed when the shift starts within 7 days.
// Audit: one shiftRequests.approve row, one shifts.update row (with
// requestId), and a shiftRequests.deny row per auto-denied claim.
// Errors: NOT_FOUND; CONFLICT when no longer pending, started, the shift
// was filled or reassigned meanwhile, the requester was deactivated, or
// (claim) they now work an overlapping shift.
export const approve = adminMutation({
  args: { requestId: v.id("shiftRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const { request, shift } = await getDecidable(ctx, args.requestId, now);
    const requester = await getOwned(ctx, "members", request.requesterId);
    if (requester.status !== "active") {
      throw appError("CONFLICT", "That person is no longer active.");
    }

    const notices: NewNotice[] = [];
    if (request.kind === "claim") {
      if (shift.status !== "published" || shift.memberId !== undefined) {
        throw appError("CONFLICT", "Someone is already working this shift.");
      }
      const name = (await ctx.db.get("users", requester.userId))?.name;
      await assertFreeFor(ctx, requester._id, shift, name === undefined ? "They're" : `${name} is`);
      await closeRequest(ctx, request, "approved");
      await ctx.db.patch("shifts", shift._id, { memberId: requester._id, updatedAt: now });
      await writeAudit(ctx, {
        action: "shifts.update",
        table: "shifts",
        docId: shift._id,
        before: shiftSnapshot(shift),
        after: { ...shiftSnapshot({ ...shift, memberId: requester._id }), requestId: request._id },
      });
      // Denies the other claims (this one is no longer pending).
      notices.push(
        ...(await resolveRequestsAfterShiftChange(
          ctx,
          shift,
          { ...shift, memberId: requester._id },
          true,
        )),
      );
    } else {
      if (shift.memberId !== request.requesterId) {
        throw appError("CONFLICT", "That person no longer works this shift.");
      }
      await closeRequest(ctx, request, "approved");
      notices.push(...(await unassignShift(ctx, shift, { requestId: request._id }, true)));
    }
    const approved = await requestNotice(ctx, request, "approved", now);
    if (approved !== null) notices.push(approved);
    await createNotifications(ctx, notices);
    return null;
  },
});

// Denies a pending request. Admin only. The shift doesn't change; the
// requester is told in-app (a denied drop is also emailed when the shift
// starts within 7 days: they must still show up). Errors: NOT_FOUND;
// CONFLICT when no longer pending or the shift has started.
export const deny = adminMutation({
  args: { requestId: v.id("shiftRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const { request } = await getDecidable(ctx, args.requestId, now);
    await closeRequest(ctx, request, "denied");
    const notice = await requestNotice(ctx, request, "denied", now);
    await createNotifications(ctx, notice === null ? [] : [notice]);
    return null;
  },
});
