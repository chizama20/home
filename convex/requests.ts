import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { adminQuery } from "./lib/access";
import { outsideHours, type ResolveCache } from "./lib/availabilityRules";
import { activeAvailability } from "./lib/scheduleWarnings";
import { affectedShiftsOf, timeOffFields, timeOffView } from "./lib/timeOff";
import { shiftRequestKindValidator } from "./lib/validators";

// The admin Requests inbox (Step 7b, docs/step-7-phase0-domain-model.md
// §5.2; PLAN.md §11 Dec 22): shift requests and time-off requests in one
// list, soonest first.

// Rows each pending read takes; `truncated` / `more` say there are more.
const INBOX_LIMIT = 100;

// A time-off item's affected shifts counted this far ("20+ shifts").
const AFFECTED_CAP = 21;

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
  }),
  handler: async (ctx, args) => {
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
    if (cuts.length === 0) return { items, truncated: false };
    const cut = Math.min(...cuts);
    return { items: items.filter((i) => i.startsAt <= cut), truncated: true };
  },
});

// The nav badge's count of pending requests (shift requests plus time off),
// so the shell doesn't subscribe to the whole inbox. Admin only. Two index
// reads of 100 each, no joins: `count` is at most 200 and `more` says
// either read was full ("99+"-style). It doesn't know the clock, so a
// request in the seconds between its start/end and its expiry job still
// counts.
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
    return {
      count: Math.min(shiftRows.length, INBOX_LIMIT) + Math.min(timeOffRows.length, INBOX_LIMIT),
      more: shiftRows.length > INBOX_LIMIT || timeOffRows.length > INBOX_LIMIT,
    };
  },
});
