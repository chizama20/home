import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { adminQuery } from "./lib/access";
import { outsideHours, type ResolveCache } from "./lib/availabilityRules";
import { activeAvailability } from "./lib/scheduleWarnings";
import { needsReviewItemValidator, needsReviewList } from "./lib/punches";
import { affectedShiftsOf, timeOffFields, timeOffView } from "./lib/timeOff";
import { lockedFlags } from "./lib/timesheetLock";
import { fixTimesValidator, shiftRequestKindValidator } from "./lib/validators";

// The admin Requests inbox (Step 7b, docs/step-7-phase0-domain-model.md
// §5.2; PLAN.md §11 Dec 22): shift requests and time-off requests in one
// list, soonest first.

// Rows each pending read takes; `truncated` / `more` say there are more.
const INBOX_LIMIT = 100;

// A time-off item's affected shifts counted this far ("20+ shifts").
const AFFECTED_CAP = 21;

// The inbox's "Hours fixes" group: pending fixes, oldest first (one read
// of 100), with what each card shows. Names and homes come from the
// inbox's caches.
async function hoursFixesList(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  nameOf: (memberId: Id<"members">) => Promise<string | null>,
  homeOf: (homeId: Id<"homes">) => Promise<Doc<"homes"> | null>,
) {
  const rows = await ctx.db
    .query("punchCorrections")
    .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId).eq("status", "pending"))
    .take(INBOX_LIMIT + 1);
  const items = [];
  for (const fix of rows.slice(0, INBOX_LIMIT)) {
    const home = await homeOf(fix.homeId);
    const punch = await ctx.db.get("punches", fix.punchId);
    const member = await ctx.db.get("members", fix.memberId);
    // Never deleted; fail closed on anything unexpected.
    if (home === null || punch === null || member === null) continue;
    const shift = punch.shiftId === undefined ? null : await ctx.db.get("shifts", punch.shiftId);
    items.push({
      _id: fix._id,
      punchId: fix.punchId,
      requesterId: fix.memberId,
      requesterName: await nameOf(fix.memberId),
      active: member.status === "active",
      homeId: home._id,
      homeName: home.name,
      timezone: home.timezone,
      punch: fix.punchBefore,
      requested: fix.requested,
      scheduled: shift === null ? null : { startsAt: shift.startsAt, endsAt: shift.endsAt },
      reason: fix.reason ?? null,
      createdAt: fix._creationTime,
    });
  }
  const locked = await lockedFlags(
    ctx,
    items.map((item) => ({ memberId: item.requesterId, from: item.punch.clockInAt, to: item.punch.clockOutAt })),
  );
  return { items: items.map((item, i) => ({ ...item, locked: locked[i] })), truncated: rows.length > INBOX_LIMIT };
}

// The Requests inbox. Admin only. `now` is the client's clock rounded to
// the minute (queries can't read the clock). Items, merged by startsAt:
// - type "shift": a pending claim or drop on a shift that hasn't started,
//   with its home (format times in `timezone`), the requester and a drop's
//   reason. `outsideHours` (claims only): the claimer isn't free for part
//   of the shift by their availability, an info tag ("Outside their usual
//   hours"); always false for drops.
// - type "timeOff": a pending time-off request that hasn't ended (with its
//   note, admins only), the requester, and `affectedShiftCount`: their
//   assigned shifts overlapping it that haven't started, counted to 21
//   (show 21 as "20+ shifts").
// truncated: either read hit 100. The merged list is then cut after the
// last row read on the full side (items starting later are dropped), so
// what's shown is always the soonest pending requests, with none missing
// before the cut.
// clockOutsToCheck (Step 8a): its own group, outside the merged list and
// its cut (punch items are past and sort by clock-in): punches.needsReview's
// read and shape, with its own `truncated`.
// hoursFixes (Step 8b): pending "Ask for a fix" requests, oldest first,
// its own group like clockOutsToCheck (read of 100, `truncated`). Each:
// the requester (active false: deactivated, still approvable), the
// punch's home, its times when asked (`punch`) and the `requested` ones,
// the tied shift's times (scheduled vs actual) and the reason (admins
// only).
export const inbox = adminQuery({
  args: { now: v.number() },
  returns: v.object({
    items: v.array(
      v.union(
        v.object({
          type: v.literal("shift"),
          _id: v.id("shiftRequests"),
          kind: shiftRequestKindValidator,
          shiftId: v.id("shifts"),
          homeId: v.id("homes"),
          homeName: v.string(),
          timezone: v.string(),
          startsAt: v.number(),
          endsAt: v.number(),
          requesterId: v.id("members"),
          requesterName: v.union(v.string(), v.null()),
          createdAt: v.number(),
          reason: v.optional(v.string()),
          outsideHours: v.boolean(),
        }),
        v.object({
          type: v.literal("timeOff"),
          ...timeOffFields,
          requesterName: v.union(v.string(), v.null()),
          affectedShiftCount: v.number(),
        }),
      ),
    ),
    truncated: v.boolean(),
    clockOutsToCheck: v.object({ items: v.array(needsReviewItemValidator), truncated: v.boolean() }),
    hoursFixes: v.object({
      items: v.array(
        v.object({
          _id: v.id("punchCorrections"),
          punchId: v.id("punches"),
          requesterId: v.id("members"),
          requesterName: v.union(v.string(), v.null()),
          active: v.boolean(),
          homeId: v.id("homes"),
          homeName: v.string(),
          timezone: v.string(),
          punch: fixTimesValidator,
          requested: fixTimesValidator,
          scheduled: v.union(v.object({ startsAt: v.number(), endsAt: v.number() }), v.null()),
          reason: v.union(v.string(), v.null()),
          createdAt: v.number(),
          // The punch is in an approved timesheet (Step 9): "Approved
          // hours: reopen the timesheet to apply"; approving is refused.
          locked: v.boolean(),
        }),
      ),
      truncated: v.boolean(),
    }),
  }),
  handler: async (ctx, args) => {
    const clockOutsToCheck = await needsReviewList(ctx, args.now);
    const shiftRows = await ctx.db
      .query("shiftRequests")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending").gt("startsAt", args.now),
      )
      .take(INBOX_LIMIT + 1);
    const timeOffRows = await ctx.db
      .query("timeOff")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending"),
      )
      .take(INBOX_LIMIT + 1);

    const names = new Map<Id<"members">, string | null>();
    const nameOf = async (memberId: Id<"members">) => {
      if (!names.has(memberId)) {
        const member = await ctx.db.get("members", memberId);
        const user =
          member === null || member.orgId !== ctx.orgId ? null : await ctx.db.get("users", member.userId);
        names.set(memberId, user?.name ?? null);
      }
      return names.get(memberId) ?? null;
    };
    const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
    const homeOf = async (homeId: Id<"homes">) => {
      if (!homes.has(homeId)) {
        const home = await ctx.db.get("homes", homeId);
        homes.set(homeId, home !== null && home.orgId === ctx.orgId ? home : null);
      }
      return homes.get(homeId) ?? null;
    };
    const hoursFixes = await hoursFixesList(ctx, nameOf, homeOf);

    const shifts = shiftRows.slice(0, INBOX_LIMIT);
    // Availability is read once org-wide (two ranges) only when a claim
    // needs it.
    const byMember = shifts.some((r) => r.kind === "claim")
      ? (await activeAvailability(ctx)).byMember
      : new Map<Id<"members">, Doc<"availability">>();
    const cache: ResolveCache = new Map();

    const items = [];
    for (const r of shifts) {
      const home = await homeOf(r.homeId);
      if (home === null) continue;
      const availability = r.kind === "claim" ? byMember.get(r.requesterId) : undefined;
      items.push({
        type: "shift" as const,
        _id: r._id,
        kind: r.kind,
        shiftId: r.shiftId,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: r.startsAt,
        endsAt: r.endsAt,
        requesterId: r.requesterId,
        requesterName: await nameOf(r.requesterId),
        createdAt: r._creationTime,
        ...(r.reason === undefined ? {} : { reason: r.reason }),
        outsideHours:
          availability !== undefined && outsideHours(availability, r.startsAt, r.endsAt, cache).length > 0,
      });
    }
    // A pending row past its end is waiting for its expiry job.
    for (const row of timeOffRows.slice(0, INBOX_LIMIT).filter((t) => t.endsAt > args.now)) {
      // The same shifts approval would open (two index ranges).
      const { shifts: affected } = await affectedShiftsOf(ctx, row.memberId, row, args.now, AFFECTED_CAP);
      items.push({
        type: "timeOff" as const,
        ...timeOffView(row, args.now),
        requesterName: await nameOf(row.memberId),
        affectedShiftCount: Math.min(affected.length, AFFECTED_CAP),
      });
    }
    items.sort((a, b) => a.startsAt - b.startsAt);
    // Each side read in startsAt order; a full side may be missing rows
    // starting after its last row read.
    const cuts = [shiftRows, timeOffRows]
      .filter((rows) => rows.length > INBOX_LIMIT)
      .map((rows) => rows[INBOX_LIMIT - 1].startsAt);
    if (cuts.length === 0) return { items, truncated: false, clockOutsToCheck, hoursFixes };
    const cut = Math.min(...cuts);
    return { items: items.filter((i) => i.startsAt <= cut), truncated: true, clockOutsToCheck, hoursFixes };
  },
});

// The nav badge's count of pending requests (shift requests, time off,
// punches waiting for an admin's check, and hours fixes), so the shell
// doesn't subscribe to the whole inbox. Admin only. Four index reads of
// 100 each, no joins: `count` is at most 400 and `more` says a read was
// full ("99+"-style). It
// doesn't know the clock, so a request in the seconds between its
// start/end and its expiry job still counts, and an open punch past due
// counts once its check has flagged it (the inbox shows it sooner).
export const pendingCount = adminQuery({
  args: {},
  returns: v.object({ count: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const shiftRows = await ctx.db
      .query("shiftRequests")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending"),
      )
      .take(INBOX_LIMIT + 1);
    const timeOffRows = await ctx.db
      .query("timeOff")
      .withIndex("by_orgId_and_status_and_startsAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending"),
      )
      .take(INBOX_LIMIT + 1);
    const punchRows = await ctx.db
      .query("punches")
      .withIndex("by_orgId_and_reviewNeeded_and_clockInAt", (q) =>
        q.eq("orgId", ctx.orgId).eq("reviewNeeded", true),
      )
      .take(INBOX_LIMIT + 1);
    const fixRows = await ctx.db
      .query("punchCorrections")
      .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId).eq("status", "pending"))
      .take(INBOX_LIMIT + 1);
    const reads = [shiftRows, timeOffRows, punchRows, fixRows];
    return {
      count: reads.reduce((sum, rows) => sum + Math.min(rows.length, INBOX_LIMIT), 0),
      more: reads.some((rows) => rows.length > INBOX_LIMIT),
    };
  },
});
