import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";

// The zone a member's availability (and, in Step 7b, time off) is written
// in (docs/step-7-phase0-domain-model.md §1.1):
// 1. their primary home's zone, if that home is active and in their org;
// 2. otherwise the zone of the org's oldest active home;
// 3. otherwise null: the org has no active home.
// At most one home read and one index read.
export async function findMemberZone(
  ctx: QueryCtx,
  member: Doc<"members">,
): Promise<string | null> {
  if (member.primaryHomeId !== undefined) {
    const home = await ctx.db.get("homes", member.primaryHomeId);
    if (home !== null && home.orgId === member.orgId && home.archivedAt === undefined) {
      return home.timezone;
    }
  }
  // Equal index keys sort by _creationTime, so first() is the oldest.
  const oldest = await ctx.db
    .query("homes")
    .withIndex("by_orgId_and_archivedAt", (q) =>
      q.eq("orgId", member.orgId).eq("archivedAt", undefined),
    )
    .first();
  return oldest?.timezone ?? null;
}

// findMemberZone for writes: CONFLICT "Add a home first" (no field) when the
// org has no active home. Unreachable while archiving the last home is
// refused, but it fails closed.
export async function memberZone(ctx: QueryCtx, member: Doc<"members">): Promise<string> {
  const zone = await findMemberZone(ctx, member);
  if (zone === null) throw appError("CONFLICT", "Add a home first");
  return zone;
}
