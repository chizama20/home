import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { adminQuery, getOwned, orgMutation, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import {
  MAX_STARTS_ON_DAYS,
  nextVersions,
  normalizeRanges,
  normalizeVersions,
  type AvailabilityVersion,
} from "./lib/availabilityRules";
import { appError } from "./lib/errors";
import { addLocalDays, isLocalDate, localDateString } from "./lib/localTime";
import { findMemberZone, memberZone } from "./lib/memberZone";
import { availabilityRangeValidator, availabilityVersionValidator } from "./lib/validators";

// A member's weekly Availability (Step 7a, docs/step-7-phase0-domain-
// model.md §3.1, §4.1, §5.1). No approval; every write is audited; no
// notice is sent (R7). Staff see and set their own; admins anyone's in the
// org. Another member's id from staff is NOT_FOUND (§6), like a cross-org id.

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

// What the availability form shows.
const patternFields = {
  // null: never saved, so free at all times (the form starts every day at
  // "All day").
  availability: v.union(
    v.null(),
    v.object({
      // The zone every version's wall minutes are in.
      timezone: v.string(),
      // 1–2, sorted by effectiveFrom. The client labels them against its
      // own today in `timezone`: effectiveFrom ≤ today is current ("Applies
      // from today" after a save), a later one is upcoming ("From Mon,
      // Jan 5"). An upcoming date that has passed is simply the current
      // version; the next save drops the older one.
      versions: v.array(availabilityVersionValidator),
    }),
  ),
  // The zone a save would stamp (memberZone). When it differs from
  // availability.timezone the form says so (§8.8). null when the org has no
  // active home: saving is refused with CONFLICT "Add a home first".
  saveTimezone: v.union(v.string(), v.null()),
};

async function availabilityDoc(
  ctx: QueryCtx,
  memberId: Id<"members">,
): Promise<Doc<"availability"> | null> {
  return await ctx.db
    .query("availability")
    .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
    .unique();
}

async function patternOf(ctx: OrgCtx, member: Doc<"members">) {
  const doc = await availabilityDoc(ctx, member._id);
  return {
    availability: doc === null ? null : { timezone: doc.timezone, versions: doc.versions },
    saveTimezone: await findMemberZone(ctx, member),
  };
}

// The member a call is about: the caller when memberId is omitted or their
// own; otherwise admins only (staff get NOT_FOUND, as for another org's id).
async function targetMember(
  ctx: OrgCtx,
  memberId: Id<"members"> | undefined,
): Promise<Doc<"members">> {
  if (memberId === undefined || memberId === ctx.member._id) return ctx.member;
  if (ctx.member.role !== "admin") throw appError("NOT_FOUND", "Not found");
  return await getOwned(ctx, "members", memberId);
}

// The caller's own availability (My availability). Any member. No `now`:
// the client labels current and upcoming against its own today.
export const mine = orgQuery({
  args: {},
  returns: v.object(patternFields),
  handler: async (ctx) => {
    return await patternOf(ctx, ctx.member);
  },
});

// A member's availability for Team → a person → "Availability". Admin
// only; NOT_FOUND for another org's member. Deactivated members can be
// viewed (their document is kept) but not edited.
export const ofMember = adminQuery({
  args: { memberId: v.id("members") },
  returns: v.object({ ...patternFields, name: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const member = await getOwned(ctx, "members", args.memberId);
    const user = await ctx.db.get("users", member.userId);
    return { ...(await patternOf(ctx, member)), name: user?.name ?? null };
  },
});

// What the audit log records about a document: all of it but the ids, in a
// fixed key order (stored documents come back with their keys reordered), so
// two snapshots compare equal as JSON exactly when their content is equal.
function auditSnapshot(doc: { timezone: string; versions: AvailabilityVersion[] }) {
  return {
    timezone: doc.timezone,
    versions: doc.versions.map((version) => ({
      effectiveFrom: version.effectiveFrom,
      ranges: version.ranges.map((range) => ({
        weekday: range.weekday,
        startMin: range.startMin,
        endMin: range.endMin,
        kind: range.kind,
      })),
    })),
  };
}

// Inserts, replaces or (with no versions left) deletes the member's
// document, then writes one audit row. A write that changes nothing is
// skipped, with no audit row.
async function saveVersions(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  target: Doc<"members">,
  existing: Doc<"availability"> | null,
  timezone: string,
  versions: AvailabilityVersion[],
  action: "availability.set" | "availability.removeUpcoming",
  auditExtra: Record<string, unknown>,
): Promise<void> {
  const before = existing === null ? null : auditSnapshot(existing);
  const after = versions.length === 0 ? null : auditSnapshot({ timezone, versions });
  if (JSON.stringify(before) === JSON.stringify(after)) return;

  let docId: Id<"availability">;
  if (existing === null) {
    if (after === null) return;
    docId = await ctx.db.insert("availability", {
      orgId: ctx.orgId,
      memberId: target._id,
      ...after,
      updatedBy: ctx.member._id,
      updatedAt: Date.now(),
    });
  } else {
    docId = existing._id;
    if (after === null) {
      await ctx.db.delete("availability", existing._id);
    } else {
      await ctx.db.replace("availability", existing._id, {
        orgId: existing.orgId,
        memberId: existing.memberId,
        ...after,
        updatedBy: ctx.member._id,
        updatedAt: Date.now(),
      });
    }
  }
  await writeAudit(ctx, {
    action,
    table: "availability",
    docId,
    ...(before === null ? {} : { before }),
    after: { memberId: target._id, ...(after ?? { removed: true }), ...auditExtra },
  });
}

// An active target: deactivated members' availability is kept but frozen.
function requireActive(target: Doc<"members">): void {
  if (target.status !== "active") {
    throw appError("CONFLICT", "This person is deactivated. Reactivate them first.");
  }
}

// Saves a weekly pattern (§5.1). Any member for themselves (memberId
// omitted or their own); admins for any active member of the org.
// `ranges` are the free hours of every weekday (a weekday with none is "Not
// free"; every day "All day" is the same as free at all times). `startsOn`
// (More options → "Starts on") is a local date in the member's zone:
// omitted or today replaces the current pattern from today; a later date
// (≤ today + 365) sets or replaces the upcoming one, keeping the current.
// Every save re-stamps the zone of both versions to memberZone with the wall
// minutes kept, drops versions no longer needed, and writes one audit row
// (none when nothing changed).
// Returns the date the saved version applies from (an unchanged current
// version keeps its own, earlier date) and the zone it is in.
// Errors: NOT_FOUND (another org's member, or another member's from staff);
// CONFLICT (deactivated target; "Add a home first" when the org has no
// active home); VALIDATION ranges (normalizeRanges' sentence), startsOn
// (not a date, in the past, or over a year ahead).
export const set = orgMutation({
  args: {
    memberId: v.optional(v.id("members")),
    ranges: v.array(availabilityRangeValidator),
    startsOn: v.optional(v.string()),
  },
  returns: v.object({ effectiveFrom: v.string(), timezone: v.string() }),
  handler: async (ctx, args) => {
    const target = await targetMember(ctx, args.memberId);
    requireActive(target);
    const normalized = normalizeRanges(args.ranges);
    if ("error" in normalized) throw appError("VALIDATION", normalized.error, "ranges");
    const timezone = await memberZone(ctx, target);
    const today = localDateString(Date.now(), timezone);
    let effectiveFrom = today;
    if (args.startsOn !== undefined) {
      if (!isLocalDate(args.startsOn)) {
        throw appError("VALIDATION", "Enter a valid date", "startsOn");
      }
      if (args.startsOn < today) {
        throw appError("VALIDATION", "Pick today or a later date", "startsOn");
      }
      if (args.startsOn > addLocalDays(today, MAX_STARTS_ON_DAYS)) {
        throw appError("VALIDATION", "Pick a date within a year", "startsOn");
      }
      effectiveFrom = args.startsOn;
    }
    const existing = await availabilityDoc(ctx, target._id);
    const versions = nextVersions(existing?.versions ?? [], normalized.ranges, effectiveFrom, today);
    await saveVersions(ctx, target, existing, timezone, versions, "availability.set", {
      ...(args.startsOn === undefined ? {} : { startsOn: args.startsOn }),
    });
    // A "now" save is versions[0]: today, or the unchanged current version's
    // own date when the ranges were the same.
    return { effectiveFrom: effectiveFrom > today ? effectiveFrom : versions[0].effectiveFrom, timezone };
  },
});

// Removes the upcoming change (the "From Mon, Jan 5 … [Remove]" card). Same
// access as set. The current pattern stays; when there is none (the only
// version was the upcoming one) the document goes, so the member is free at
// all times again, as before they saved. Like set, it re-stamps the
// document's timezone to memberZone (wall minutes kept), so a member whose
// primary home moved zones has the kept version move with it; it also drops
// versions no longer needed. One audit row with the full before and after.
// Errors: NOT_FOUND as set; CONFLICT for a
// deactivated target, "Add a home first", or when there is no upcoming
// change (including one whose date has already arrived).
export const removeUpcoming = orgMutation({
  args: { memberId: v.optional(v.id("members")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const target = await targetMember(ctx, args.memberId);
    requireActive(target);
    const timezone = await memberZone(ctx, target);
    const today = localDateString(Date.now(), timezone);
    const existing = await availabilityDoc(ctx, target._id);
    const kept = normalizeVersions(existing?.versions ?? [], today);
    if (existing === null || !kept.some((version) => version.effectiveFrom > today)) {
      throw appError("CONFLICT", "There's no upcoming change to remove");
    }
    const versions = kept.filter((version) => version.effectiveFrom <= today);
    await saveVersions(ctx, target, existing, timezone, versions, "availability.removeUpcoming", {});
    return null;
  },
});
