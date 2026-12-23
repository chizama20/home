import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { appError } from "./errors";
import { createNotifications, type NewNotice } from "./notifications";
import { SHIFT_LOOKBACK_MS } from "./shiftRules";
import { resolveRequestsAfterShiftChange } from "./shiftRequests";

// Server helpers shared by convex/shifts.ts, convex/members.ts (deactivation
// opens future shifts) and convex/homes.ts (archive is refused while a home
// has upcoming shifts).

// Not-started shifts of a deactivated member opened per mutation. Each costs
// one patch, one audit row and one index read, so a batch is ~400 writes,
// far inside Convex's 16,000; a bigger schedule continues in scheduled batches
// (members.openShiftsOfDeactivated).
export const OPEN_SHIFTS_BATCH = 200;

type OrgMutationCtx = MutationCtx & {
  orgId: Id<"orgs">;
  member: { _id: Id<"members"> };
};

// What the audit log records about a shift. Never the note text (it may
// contain something it shouldn't); only whether there is one.
export function shiftSnapshot(shift: {
  homeId: Id<"homes">;
  memberId?: Id<"members">;
  startsAt: number;
  endsAt: number;
  status: Doc<"shifts">["status"];
  note?: string;
  needsNewTime?: boolean;
}) {
  return {
    homeId: shift.homeId,
    memberId: shift.memberId,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    status: shift.status,
    hasNote: shift.note !== undefined,
    ...(shift.needsNewTime === true ? { needsNewTime: true } : {}),
  };
}

// A shift of `memberId` overlapping [startsAt, endsAt), or null. Spans every
// home in the org (memberId is per org) and includes drafts. `exceptShiftId`
// is the shift being edited. Intervals [s1,e1) and [s2,e2) overlap iff
// s1 < e2 && s2 < e1, so touching shifts (one ends as the next starts) don't.
//
// Reads at most 4 rows, relying on the invariant that a member's other
// shifts never overlap each other:
// - any shift starting in [startsAt, endsAt) overlaps;
// - of the shifts starting before startsAt, only the latest can reach past
//   startsAt (non-overlapping intervals sorted by start are sorted by end),
//   and SHIFT_LOOKBACK_MS bounds how far back it can start.
// Race-free: the scanned index ranges join the mutation's read set, so a
// concurrent insert into them makes one of the two mutations retry (OCC).
export async function findOverlappingShift(
  ctx: QueryCtx,
  memberId: Id<"members">,
  startsAt: number,
  endsAt: number,
  exceptShiftId?: Id<"shifts">,
): Promise<Doc<"shifts"> | null> {
  const startingInside = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q.eq("memberId", memberId).gte("startsAt", startsAt).lt("startsAt", endsAt),
    )
    .take(2);
  const inside = startingInside.find((s) => s._id !== exceptShiftId);
  if (inside !== undefined) return inside;

  const startingBefore = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q
        .eq("memberId", memberId)
        .gt("startsAt", startsAt - SHIFT_LOOKBACK_MS)
        .lt("startsAt", startsAt),
    )
    .order("desc")
    .take(2);
  const latest = startingBefore.find((s) => s._id !== exceptShiftId);
  return latest !== undefined && latest.endsAt > startsAt ? latest : null;
}

// Takes a shift's member off it, leaving an open shift with its status
// kept, with one shifts.update audit row (`auditAfter` adds why, e.g.
// deactivatedMemberId or requestId), and resolves its pending requests as
// lib/shiftRequests.ts describes (a pending drop by that member is
// approved). Returns the notices for the caller to insert once. Used by
// deactivation (openUpcomingShiftsOf), approving a drop, and approving
// time off (Step 7b, timeOff.approve). A shift someone clocked in to
// (hasPunches) is never opened: every caller skips those first, and this
// throws CONFLICT as the last line of defence (Step 8a).
export async function unassignShift(
  ctx: OrgMutationCtx,
  shift: Doc<"shifts">,
  auditAfter: Record<string, unknown>,
  notify: boolean,
): Promise<NewNotice[]> {
  if (shift.hasPunches === true) {
    throw appError("CONFLICT", "Someone clocked in to this shift, so it can't be opened.");
  }
  await ctx.db.patch("shifts", shift._id, { memberId: undefined, updatedAt: Date.now() });
  await writeAudit(ctx, {
    action: "shifts.update",
    table: "shifts",
    docId: shift._id,
    before: shiftSnapshot(shift),
    after: { ...shiftSnapshot({ ...shift, memberId: undefined }), ...auditAfter },
  });
  return await resolveRequestsAfterShiftChange(
    ctx,
    shift,
    { ...shift, memberId: undefined },
    notify,
  );
}

// Turns up to OPEN_SHIFTS_BATCH shifts of `memberId` that start after
// `since` (the moment of deactivation) into open shifts via unassignShift,
// recording deactivatedMemberId so the change traces back to the
// deactivation (the actor is the admin who deactivated). A shift already
// running then stays with them: they worked it. So does one they clocked
// in to early (hasPunches, Step 8a). Skipped shifts stay in the member's
// index range, so paging is a cursor: `nextAfter` is the last examined
// startsAt (a member's shifts never overlap, so starts strictly increase)
// and the next call reads from `after` (default `since`). `more` is true
// when such shifts remain (PLAN.md §11, Dec 21). Each shift adds one
// pending-requests index read; the member's own requests were cancelled
// first, so there is nothing to notify.
export async function openUpcomingShiftsOf(
  ctx: OrgMutationCtx,
  memberId: Id<"members">,
  since: number,
  after?: number,
): Promise<{ opened: number; more: boolean; nextAfter: number }> {
  const from = after ?? since;
  const upcoming = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q.eq("memberId", memberId).gt("startsAt", from),
    )
    .take(OPEN_SHIFTS_BATCH + 1);
  const batch = upcoming.slice(0, OPEN_SHIFTS_BATCH);
  const notices: NewNotice[] = [];
  let opened = 0;
  for (const shift of batch) {
    if (shift.hasPunches === true) continue;
    notices.push(...(await unassignShift(ctx, shift, { deactivatedMemberId: memberId }, false)));
    opened++;
  }
  await createNotifications(ctx, notices);
  return {
    opened,
    more: upcoming.length > OPEN_SHIFTS_BATCH,
    nextAfter: batch.length === 0 ? from : batch[batch.length - 1].startsAt,
  };
}

// Throws CONFLICT when `homeId` has a shift that hasn't ended by `now`
// (upcoming or in progress: both have endsAt > now), or someone is still
// clocked in there (an open punch, Step 8a: catches unscheduled ones). Two
// indexed reads. homes.archive calls it (PLAN.md §11, Dec 21).
export async function assertNoUpcomingShifts(
  ctx: QueryCtx,
  homeId: Id<"homes">,
  now: number,
): Promise<void> {
  const notEnded = await ctx.db
    .query("shifts")
    .withIndex("by_homeId_and_endsAt", (q) =>
      q.eq("homeId", homeId).gt("endsAt", now),
    )
    .first();
  if (notEnded !== null) {
    throw appError(
      "CONFLICT",
      "This home has upcoming shifts. Delete them or move them to another home first.",
    );
  }
  const clockedIn = await ctx.db
    .query("punches")
    .withIndex("by_homeId_and_status", (q) => q.eq("homeId", homeId).eq("status", "open"))
    .first();
  if (clockedIn !== null) {
    throw appError(
      "CONFLICT",
      "Someone is still clocked in at this home. Set their clock-out first, then archive it.",
    );
  }
}
