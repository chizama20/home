import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { appError } from "./errors";
import { memberName } from "./members";
import {
  EARLY_WINDOW_MS,
  formatPunchClock,
  isPastDue,
  punchSnapshot,
} from "./punchRules";
import { formatShiftRange } from "./shiftFormat";
import { clockOutSourceValidator } from "./validators";

// Server helpers for the time clock (Step 8a, docs/step-8-phase0-domain-
// model.md), shared by convex/punches.ts, convex/requests.ts (the
// "Clock-outs to check" group), convex/members.ts (deactivation flags an
// open punch) and convex/shifts.ts (the time-edit overlap rule). Nothing
// here deletes a punch: punches are never deleted (§9).

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };
type ActorCtx = MutationCtx & {
  orgId: Id<"orgs">;
  member: { _id: Id<"members"> };
};

// Rows each "Clock-outs to check" read takes; `truncated` says there are
// more. The open-punch read is wider: most open punches aren't past due.
export const REVIEW_LIMIT = 100;
const OPEN_SCAN = 200;

// Punches of one shift read per status for the overlap rule and Late (a
// shift's punches are a handful: clock-ins after mistaken clock-outs).
const SHIFT_PUNCH_SCAN = 10;

// The member's one open punch (at any home), or null. One index read.
export async function openPunchOf(
  ctx: QueryCtx,
  memberId: Id<"members">,
): Promise<Doc<"punches"> | null> {
  return await ctx.db
    .query("punches")
    .withIndex("by_memberId_and_status", (q) =>
      q.eq("memberId", memberId).eq("status", "open"),
    )
    .first();
}

// The shift a punch is tied to, or null (Unscheduled). A punched shift is
// never deleted, so a set shiftId always resolves.
export async function shiftOf(
  ctx: QueryCtx,
  punch: Doc<"punches">,
): Promise<Doc<"shifts"> | null> {
  return punch.shiftId === undefined
    ? null
    : await ctx.db.get("shifts", punch.shiftId);
}

// Schedules the missed clock-out check at the punch's due time (§4.2). The
// check is idempotent, so scheduling one more is always safe.
export async function scheduleMissedCheck(
  ctx: MutationCtx,
  punchId: Id<"punches">,
  due: number,
): Promise<void> {
  await ctx.scheduler.runAt(due, internal.punches.checkMissedClockOut, {
    punchId,
  });
}

// Records that an open punch missed its clock-out: missedClockOutAt (kept
// if already set: history is never overwritten) and reviewNeeded. Changes
// no times. Audited as punches.flagMissedClockOut with `via`; the caller
// sends any notices. `ctx.member` is the punch's member (auditLog.actorId
// must be a member; the 6c/7b expiry precedent).
export async function flagMissedClockOut(
  ctx: ActorCtx,
  punch: Doc<"punches">,
  now: number,
  via: "punches.checkMissedClockOut" | "members.deactivate",
): Promise<void> {
  const patch = {
    missedClockOutAt: punch.missedClockOutAt ?? now,
    reviewNeeded: true as const,
  };
  await ctx.db.patch("punches", punch._id, patch);
  await writeAudit(ctx, {
    action: "punches.flagMissedClockOut",
    table: "punches",
    docId: punch._id,
    before: punchSnapshot(punch),
    after: { ...punchSnapshot({ ...punch, ...patch }), via },
  });
}

// A shift's non-voided punches (open and closed), for Late and the
// time-edit overlap rule. Two index reads.
export async function punchesOfShift(
  ctx: QueryCtx,
  shiftId: Id<"shifts">,
): Promise<Doc<"punches">[]> {
  const read = (status: "open" | "closed") =>
    ctx.db
      .query("punches")
      .withIndex("by_shiftId_and_status", (q) =>
        q.eq("shiftId", shiftId).eq("status", status),
      )
      .take(SHIFT_PUNCH_SCAN);
  return [...(await read("open")), ...(await read("closed"))];
}

// Whether a punch still matches a shift at [startsAt, endsAt): the same
// rule clock-in links by. The shift's window opens EARLY_WINDOW_MS before
// its start; a closed punch must overlap it, an open one (which runs on)
// must have clocked in before its end and the window must have opened by
// `now`. So an early clock-in keeps matching its unchanged shift, and a
// shift moved to later in the week or next week no longer does.
export function punchMatches(
  punch: { clockInAt: number; clockOutAt?: number },
  startsAt: number,
  endsAt: number,
  now: number,
): boolean {
  const opens = startsAt - EARLY_WINDOW_MS;
  if (punch.clockInAt >= endsAt) return false;
  return punch.clockOutAt === undefined
    ? opens <= now
    : opens < punch.clockOutAt;
}

// The S3 rule for shifts.update: a punched shift's new times must still
// overlap at least one of its non-voided punches. Throws CONFLICT (field
// startTime) naming the punch otherwise. Returns the shift's open punch,
// if any, so the caller can schedule an earlier missed clock-out check.
export async function assertShiftStillMatchesPunches(
  ctx: OrgCtx,
  shift: Doc<"shifts">,
  startsAt: number,
  endsAt: number,
  now: number,
  timeZone: string,
): Promise<Doc<"punches"> | null> {
  const punches = await punchesOfShift(ctx, shift._id);
  const overlaps = punches.some((p) => punchMatches(p, startsAt, endsAt, now));
  if (!overlaps && punches.length > 0) {
    const first = punches.reduce((a, b) =>
      a.clockInAt <= b.clockInAt ? a : b,
    );
    const name = await memberName(ctx, first.memberId);
    const range =
      first.clockOutAt === undefined
        ? `since ${formatPunchClock(first.clockInAt, timeZone)}`
        : formatShiftRange(first.clockInAt, first.clockOutAt, timeZone);
    throw appError(
      "CONFLICT",
      `${name === null ? "The" : `${name}'s`} clock-in is ${range}, so the shift must still overlap it. Unlink the clock-in first to move it.`,
      "startTime",
    );
  }
  return punches.find((p) => p.status === "open") ?? null;
}

// Moved to lib/members.ts (shared); re-exported for the punch modules.
export { memberName };

// One "Clock-outs to check" row (§5.3). state: "open" (still clocked in:
// Set clock-out), "reported" (the person said when they left: Check),
// "clockedOutLate" (clocked out after the flag: Check).
export const needsReviewItemValidator = v.object({
  punchId: v.id("punches"),
  memberId: v.id("members"),
  name: v.union(v.string(), v.null()),
  // False: deactivated ("No access").
  active: v.boolean(),
  homeId: v.id("homes"),
  homeName: v.string(),
  timezone: v.string(),
  clockInAt: v.number(),
  clockOutAt: v.union(v.number(), v.null()),
  clockOutSource: v.union(clockOutSourceValidator, v.null()),
  shift: v.union(
    v.object({ startsAt: v.number(), endsAt: v.number() }),
    v.null(),
  ),
  state: v.union(
    v.literal("open"),
    v.literal("reported"),
    v.literal("clockedOutLate"),
  ),
  // Flagged as a missed clock-out (by the check or deactivation).
  missed: v.boolean(),
  // Still open and past due now (lib/punchRules.ts isPastDue).
  pastDue: v.boolean(),
});

// "Clock-outs to check" (§5.3, §5.7), oldest clock-in first: every punch
// with reviewNeeded (open or closed), plus open punches already past due
// whose check hasn't run yet (S1: the list never waits for the job). Two
// index reads; when either is full the list is cut after that read's last
// row (so nothing older is missing) and `truncated` is true.
export async function needsReviewList(ctx: OrgCtx, now: number) {
  const flagged = await ctx.db
    .query("punches")
    .withIndex("by_orgId_and_reviewNeeded_and_clockInAt", (q) =>
      q.eq("orgId", ctx.orgId).eq("reviewNeeded", true),
    )
    .take(REVIEW_LIMIT + 1);
  const open = await ctx.db
    .query("punches")
    .withIndex("by_orgId_and_status_and_clockInAt", (q) =>
      q.eq("orgId", ctx.orgId).eq("status", "open"),
    )
    .take(OPEN_SCAN + 1);

  const shifts = new Map<Id<"shifts">, Doc<"shifts"> | null>();
  const shiftFor = async (punch: Doc<"punches">) => {
    if (punch.shiftId === undefined) return null;
    if (!shifts.has(punch.shiftId))
      shifts.set(punch.shiftId, await ctx.db.get("shifts", punch.shiftId));
    return shifts.get(punch.shiftId) ?? null;
  };
  const unflaggedDue: Doc<"punches">[] = [];
  for (const punch of open.slice(0, OPEN_SCAN)) {
    if (
      punch.reviewNeeded !== true &&
      isPastDue(punch, await shiftFor(punch), now)
    )
      unflaggedDue.push(punch);
  }
  const rows = [...flagged.slice(0, REVIEW_LIMIT), ...unflaggedDue].sort(
    (a, b) => a.clockInAt - b.clockInAt,
  );
  // Open punches past OPEN_SCAN are the newest (the index sorts by
  // clockInAt), so they're the least likely to be past due; the cut is the
  // flagged read's only.
  const cut =
    flagged.length > REVIEW_LIMIT
      ? flagged[REVIEW_LIMIT - 1].clockInAt
      : Infinity;
  const kept = rows.filter((p) => p.clockInAt <= cut).slice(0, REVIEW_LIMIT);

  const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
  const items = [];
  for (const punch of kept) {
    if (!homes.has(punch.homeId))
      homes.set(punch.homeId, await ctx.db.get("homes", punch.homeId));
    const home = homes.get(punch.homeId);
    if (home === null || home === undefined || home.orgId !== ctx.orgId)
      continue;
    const member = await ctx.db.get("members", punch.memberId);
    const shift = await shiftFor(punch);
    items.push({
      punchId: punch._id,
      memberId: punch.memberId,
      name:
        member === null
          ? null
          : ((await ctx.db.get("users", member.userId))?.name ?? null),
      active: member?.status === "active",
      homeId: home._id,
      homeName: home.name,
      timezone: home.timezone,
      clockInAt: punch.clockInAt,
      clockOutAt: punch.clockOutAt ?? null,
      clockOutSource: punch.clockOutSource ?? null,
      shift:
        shift === null
          ? null
          : { startsAt: shift.startsAt, endsAt: shift.endsAt },
      state:
        punch.status === "open"
          ? ("open" as const)
          : punch.clockOutSource === "reported"
            ? ("reported" as const)
            : ("clockedOutLate" as const),
      missed: punch.missedClockOutAt !== undefined || punch.status === "open",
      pastDue: isPastDue(punch, shift, now),
    });
  }
  return {
    items,
    truncated: flagged.length > REVIEW_LIMIT || open.length > OPEN_SCAN,
  };
}
