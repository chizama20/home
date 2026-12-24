import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { v } from "convex/values";
import { writeAudit, type AuditAction } from "./audit";
import { SHIFT_LOOKBACK_MS } from "./shiftRules";
import { TIME_OFF_LOOKBACK_MS, formatTimeOff } from "./timeOffRules";
import { timeOffClosedBecauseValidator, timeOffStatusValidator } from "./validators";

// Server helpers for time off (Step 7b), shared by convex/timeOff.ts,
// convex/requests.ts, lib/scheduleWarnings.ts, convex/shiftRequests.ts
// (claims during approved time off), convex/shifts.ts (copy week) and
// convex/members.ts (deactivation). Nothing here inserts notifications.

// Rows one member-and-status look-back range reads. Pending rows are all
// live (≤ 20, expired ones move out) and approved rows never overlap each
// other, so a 2-month window holds a handful; a full take counts as
// "check incomplete", which callers treat as a conflict (fails safe).
const MEMBER_SCAN = 50;

// Rows one org-wide status range reads (week grid, picker, publish
// preview); matches the roster cap.
export const ORG_TIME_OFF_SCAN = 500;

// Pending rows deactivation cancels: every live one (≤ 20) plus any in the
// seconds before their expiry job runs.
const DEACTIVATION_SCAN = 100;

type ActorCtx = MutationCtx & { orgId: Id<"orgs">; member: { _id: Id<"members"> } };

export type LiveStatus = "pending" | "approved";

// The member's assigned shifts (draft or published) overlapping
// [startsAt, endsAt) that haven't started by `now` (§5.4): what approving
// time off would open. Two index ranges:
// - the straddler: the latest shift starting in [max(now, startsAt −
//   SHIFT_LOOKBACK_MS), startsAt), counted when it ends after startsAt (a
//   member's shifts never overlap, so only the latest can reach in);
// - inside: shifts starting in [max(now, startsAt), endsAt), up to `cap`.
// Soonest first. Shifts the member already clocked in to (hasPunches,
// Step 8a) are never opened: they come back separately in `clockedIn`
// (treated as started; they stay theirs). `full`: the inside read hit
// `cap`, so more may exist.
export async function affectedShiftsOf(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  memberId: Id<"members">,
  span: { startsAt: number; endsAt: number },
  now: number,
  cap: number,
): Promise<{ shifts: Doc<"shifts">[]; clockedIn: Doc<"shifts">[]; full: boolean }> {
  const shifts: Doc<"shifts">[] = [];
  const straddleFrom = Math.max(now, span.startsAt - SHIFT_LOOKBACK_MS);
  if (straddleFrom < span.startsAt) {
    const straddler = await ctx.db
      .query("shifts")
      .withIndex("by_memberId_and_startsAt", (q) =>
        q.eq("memberId", memberId).gt("startsAt", straddleFrom).lt("startsAt", span.startsAt),
      )
      .order("desc")
      .first();
    if (straddler !== null && straddler.endsAt > span.startsAt) shifts.push(straddler);
  }
  const inside = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) => {
      const member = q.eq("memberId", memberId);
      // Not started: strictly after `now`.
      return (now < span.startsAt ? member.gte("startsAt", span.startsAt) : member.gt("startsAt", now)).lt(
        "startsAt",
        span.endsAt,
      );
    })
    .take(cap);
  shifts.push(...inside);
  const mine = shifts.filter((s) => s.orgId === ctx.orgId);
  return {
    shifts: mine.filter((s) => s.hasPunches !== true),
    clockedIn: mine.filter((s) => s.hasPunches === true),
    full: inside.length >= cap,
  };
}

// A request as every screen reads it (timeOff.mine / approvePreview,
// requests.inbox). `when` is its words in its own zone ("Dec 24–26",
// "Thu, Dec 24, 6:00 PM – Fri, Dec 25, 7:00 AM").
export const timeOffFields = {
  _id: v.id("timeOff"),
  memberId: v.id("members"),
  status: timeOffStatusValidator,
  allDay: v.boolean(),
  startDate: v.string(),
  endDate: v.string(),
  timezone: v.string(),
  startsAt: v.number(),
  endsAt: v.number(),
  when: v.string(),
  // Shown to admins and the requester only.
  note: v.optional(v.string()),
  createdAt: v.number(),
  decidedAt: v.union(v.number(), v.null()),
  closedBecause: v.union(timeOffClosedBecauseValidator, v.null()),
};

// `now` decides whether `when` shows the year (lib/timeOffRules.ts
// formatTimeOff).
export function timeOffView(row: Doc<"timeOff">, now: number) {
  return {
    _id: row._id,
    memberId: row.memberId,
    status: row.status,
    allDay: row.allDay,
    startDate: row.startDate,
    endDate: row.endDate,
    timezone: row.timezone,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    when: formatTimeOff(row, now),
    ...(row.note === undefined ? {} : { note: row.note }),
    createdAt: row._creationTime,
    decidedAt: row.decidedAt ?? null,
    closedBecause: row.closedBecause ?? null,
  };
}

// What the audit log records about a request: never the note text, only
// whether there is one.
export function timeOffSnapshot(row: {
  memberId: Id<"members">;
  status: Doc<"timeOff">["status"];
  allDay: boolean;
  startDate: string;
  endDate: string;
  startsAt: number;
  endsAt: number;
  note?: string;
}) {
  return {
    memberId: row.memberId,
    status: row.status,
    allDay: row.allDay,
    startDate: row.startDate,
    endDate: row.endDate,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    hasNote: row.note !== undefined,
  };
}

// `memberId`'s requests in `status` overlapping [startsAt, endsAt), by the
// look-back trick (§2.5 S2): anything overlapping started within
// TIME_OFF_LOOKBACK_MS before startsAt. One index range. incomplete: the
// take was full, so some may be missing.
export async function overlappingTimeOff(
  ctx: QueryCtx,
  memberId: Id<"members">,
  status: LiveStatus,
  startsAt: number,
  endsAt: number,
): Promise<{ rows: Doc<"timeOff">[]; incomplete: boolean }> {
  const rows = await ctx.db
    .query("timeOff")
    .withIndex("by_memberId_and_status_and_startsAt", (q) =>
      q
        .eq("memberId", memberId)
        .eq("status", status)
        .gt("startsAt", startsAt - TIME_OFF_LOOKBACK_MS)
        .lt("startsAt", endsAt),
    )
    .take(MEMBER_SCAN);
  return {
    rows: rows.filter((r) => r.endsAt > startsAt),
    incomplete: rows.length >= MEMBER_SCAN,
  };
}

// The org's approved and pending requests overlapping [from, to) (§2.6):
// two index ranges. truncated: a take was full.
export async function orgTimeOff(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  from: number,
  to: number,
): Promise<{ rows: Doc<"timeOff">[]; truncated: boolean }> {
  const rows: Doc<"timeOff">[] = [];
  let truncated = false;
  for (const status of ["approved", "pending"] as const) {
    const found = await ctx.db
      .query("timeOff")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q
          .eq("orgId", ctx.orgId)
          .eq("status", status)
          .gt("startsAt", from - TIME_OFF_LOOKBACK_MS)
          .lt("startsAt", to),
      )
      .take(ORG_TIME_OFF_SCAN + 1);
    if (found.length > ORG_TIME_OFF_SCAN) truncated = true;
    rows.push(...found.slice(0, ORG_TIME_OFF_SCAN).filter((r) => r.endsAt > from));
  }
  return { rows, truncated };
}

// Moves a request out of pending or approved, with one audit row.
// decidedBy/decidedAt record the acting member, except for expiry (no
// one decided). `via` names the change that caused a side-effect close.
export async function closeTimeOff(
  ctx: ActorCtx,
  row: Doc<"timeOff">,
  status: "approved" | "denied" | "cancelled" | "expired",
  extra: {
    closedBecause?: Doc<"timeOff">["closedBecause"];
    via?: AuditAction;
    auditExtra?: Record<string, unknown>;
  } = {},
): Promise<void> {
  const now = Date.now();
  await ctx.db.patch("timeOff", row._id, {
    status,
    ...(status === "expired" ? {} : { decidedBy: ctx.member._id, decidedAt: now }),
    ...(extra.closedBecause === undefined ? {} : { closedBecause: extra.closedBecause }),
  });
  const action: AuditAction =
    status === "approved"
      ? "timeOff.approve"
      : status === "denied"
        ? "timeOff.deny"
        : status === "expired"
          ? "timeOff.expire"
          : "timeOff.cancel";
  await writeAudit(ctx, {
    action,
    table: "timeOff",
    docId: row._id,
    before: timeOffSnapshot(row),
    after: {
      ...timeOffSnapshot({ ...row, status }),
      ...(extra.closedBecause === undefined ? {} : { closedBecause: extra.closedBecause }),
      ...(extra.via === undefined ? {} : { via: extra.via }),
      ...extra.auditExtra,
    },
  });
}

// Cancels a deactivated member's pending requests (members.deactivate):
// closedBecause memberDeactivated, audited, no notices (their access has
// ended). Approved time off stays as history. A scheduled expire for a
// cancelled row does nothing.
export async function cancelPendingTimeOffOf(ctx: ActorCtx, memberId: Id<"members">): Promise<void> {
  const pending = await ctx.db
    .query("timeOff")
    .withIndex("by_memberId_and_status_and_startsAt", (q) =>
      q.eq("memberId", memberId).eq("status", "pending"),
    )
    .take(DEACTIVATION_SCAN);
  for (const row of pending) {
    await closeTimeOff(ctx, row, "cancelled", {
      closedBecause: "memberDeactivated",
      via: "members.deactivate",
    });
  }
}
