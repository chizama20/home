import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  outsideHours,
  type Interval,
  type ResolveCache,
} from "./availabilityRules";
import { overlappingTimeOff } from "./timeOff";

// Availability warnings for the schedule (Step 7a, docs/step-7-phase0-
// domain-model.md §2.5–§2.6). Warn, never block: nothing here throws for
// unavailability, and shifts.create / update never call it. A deactivated
// member's availability and time off are ignored. Time off (Step 7b): an
// approved request is a conflict ("Assign anyway"), a pending one is
// information only.

// Active members and availability documents read by the org-wide reads;
// matches the Team page and week grid roster cap (members.list,
// shifts.listWeek).
export const MAX_ROSTER = 500;

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// "Is this member free in [startsAt, endsAt)?" (§2.5). `member` must
// already be known to belong to ctx.orgId (getOwned). A deactivated member
// gets no warnings (their availability is ignored and they can't be
// assigned).
// - availability: null when never saved (no availability warnings);
//   outsideHours: the parts outside their free hours (7a).
// - approvedTimeOff / pendingTimeOff: their requests overlapping the window
//   (7b); timeOffIncomplete: a read was full, which callers treat as an
//   approved conflict (fails safe).
// One availability read plus two time-off ranges. Callers bound the window
// (a shift is at most SHIFT_LOOKBACK_MS).
export async function checkMember(
  ctx: OrgCtx,
  member: Doc<"members">,
  startsAt: number,
  endsAt: number,
): Promise<{
  availability: Doc<"availability"> | null;
  outsideHours: Interval[];
  approvedTimeOff: Doc<"timeOff">[];
  pendingTimeOff: Doc<"timeOff">[];
  timeOffIncomplete: boolean;
}> {
  if (member.orgId !== ctx.orgId || member.status !== "active") {
    return {
      availability: null,
      outsideHours: [],
      approvedTimeOff: [],
      pendingTimeOff: [],
      timeOffIncomplete: false,
    };
  }
  const availability = await ctx.db
    .query("availability")
    .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
    .unique();
  const approved = await overlappingTimeOff(ctx, member._id, "approved", startsAt, endsAt);
  const pending = await overlappingTimeOff(ctx, member._id, "pending", startsAt, endsAt);
  return {
    availability,
    outsideHours: availability === null ? [] : outsideHours(availability, startsAt, endsAt),
    approvedTimeOff: approved.rows,
    pendingTimeOff: pending.rows,
    timeOffIncomplete: approved.incomplete || pending.incomplete,
  };
}

// Every active member's availability in the org (§2.6): two index ranges
// whatever the roster size. activeIds: the active members read; byMember:
// the documents of those who saved availability. truncated: either read hit
// MAX_ROSTER, so some members may be missing (their warnings are skipped).
export async function activeAvailability(ctx: OrgCtx): Promise<{
  activeIds: Id<"members">[];
  byMember: Map<Id<"members">, Doc<"availability">>;
  truncated: boolean;
}> {
  const active = await ctx.db
    .query("members")
    .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId).eq("status", "active"))
    .take(MAX_ROSTER + 1);
  const docs = await ctx.db
    .query("availability")
    .withIndex("by_orgId", (q) => q.eq("orgId", ctx.orgId))
    .take(MAX_ROSTER + 1);
  const activeIds = active.slice(0, MAX_ROSTER).map((m) => m._id);
  const isActive = new Set(activeIds);
  const byMember = new Map<Id<"members">, Doc<"availability">>();
  for (const doc of docs.slice(0, MAX_ROSTER)) {
    if (isActive.has(doc.memberId)) byMember.set(doc.memberId, doc);
  }
  return {
    activeIds,
    byMember,
    truncated: active.length > MAX_ROSTER || docs.length > MAX_ROSTER,
  };
}

// The assigned shifts among `shifts` whose member is outside their free
// hours for part of it, using availability already loaded by
// activeAvailability (no reads). Open shifts never warn.
export function shiftsOutsideHours(
  shifts: readonly Doc<"shifts">[],
  byMember: Map<Id<"members">, Doc<"availability">>,
  cache: ResolveCache,
): Doc<"shifts">[] {
  return shifts.filter((s) => {
    if (s.memberId === undefined) return false;
    const availability = byMember.get(s.memberId);
    return (
      availability !== undefined &&
      outsideHours(availability, s.startsAt, s.endsAt, cache).length > 0
    );
  });
}

// Each member's approved and pending requests among `rows` (from
// lib/timeOff.ts orgTimeOff), for active members only.
export function timeOffByMember(
  rows: readonly Doc<"timeOff">[],
  activeIds: readonly Id<"members">[],
): Map<Id<"members">, Doc<"timeOff">[]> {
  const active = new Set(activeIds);
  const byMember = new Map<Id<"members">, Doc<"timeOff">[]>();
  for (const row of rows) {
    if (!active.has(row.memberId)) continue;
    byMember.set(row.memberId, [...(byMember.get(row.memberId) ?? []), row]);
  }
  for (const list of byMember.values()) list.sort((a, b) => a.startsAt - b.startsAt);
  return byMember;
}

// The assigned shifts among `shifts` overlapping their member's approved
// time off, from rows already loaded (no reads).
export function shiftsDuringApprovedTimeOff(
  shifts: readonly Doc<"shifts">[],
  timeOff: Map<Id<"members">, Doc<"timeOff">[]>,
): Doc<"shifts">[] {
  return shifts.filter(
    (s) =>
      s.memberId !== undefined &&
      (timeOff.get(s.memberId) ?? []).some(
        (t) => t.status === "approved" && t.startsAt < s.endsAt && s.startsAt < t.endsAt,
      ),
  );
}
