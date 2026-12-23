import { v } from "convex/values";
// Raw builders: orgs.create runs before the caller is a member,
// myMemberships/myEndedMemberships/resolveSlug run before an orgId is
// known (or for orgs the caller can no longer use), and resubmit
// targets a rejected org that requireMember rejects, so the org wrappers
// can't apply. Each handler still starts with requireUser.
// eslint-disable-next-line no-restricted-imports
import { mutation, query } from "./_generated/server";
import { adminMutation, getActiveMember, requireUser } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { isWeekStartDay, localDateString } from "./lib/localTime";
import { planWorkweekChange } from "./lib/payPeriods";
import { normalizeSlug, validateOrgName, validateSlug } from "./lib/slug";
import { assertAfterApprovals, hasApprovals, loadPayrollRules, saveRules } from "./lib/timesheets";
import { memberRoleValidator, orgStatusValidator } from "./lib/validators";

// A person belongs to a handful of orgs; this bounds the list query.
const MAX_MEMBERSHIPS = 50;

// Creates an org with the caller as its first active admin. Returns the slug.
export const create = mutation({
  args: { name: v.string(), slug: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const name = args.name.trim();
    const nameError = validateOrgName(name);
    if (nameError !== null) {
      throw appError("VALIDATION", nameError, "name");
    }

    const slug = normalizeSlug(args.slug);
    const slugError = validateSlug(slug);
    if (slugError !== null) {
      throw appError("VALIDATION", slugError, "slug");
    }

    // One org per person: any active membership blocks creating another.
    const existing = await ctx.db
      .query("members")
      .withIndex("by_userId_and_status", (q) =>
        q.eq("userId", userId).eq("status", "active"),
      )
      .first();
    if (existing !== null) {
      throw appError("CONFLICT", "You already belong to an organization");
    }

    const taken = await ctx.db
      .query("orgs")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (taken !== null) {
      throw appError("CONFLICT", "That URL is already taken", "slug");
    }

    // Unusable until a platform admin approves it (requireMember).
    const orgId = await ctx.db.insert("orgs", {
      name,
      slug,
      status: "pending",
      createdBy: userId,
    });
    const memberId = await ctx.db.insert("members", {
      orgId,
      userId,
      role: "admin",
      status: "active",
    });
    // No wrapper ctx yet; the new admin membership is the actor.
    const auditCtx = { db: ctx.db, orgId, member: { _id: memberId } };
    await writeAudit(auditCtx, {
      action: "orgs.create",
      table: "members",
      docId: memberId,
      after: { orgId, userId, role: "admin", status: "active" },
    });
    await writeAudit(auditCtx, {
      action: "orgs.create",
      table: "orgs",
      docId: orgId,
      after: { name, slug, status: "pending" },
    });
    return slug;
  },
});

// Sends a rejected org back for review (rejected -> pending), optionally
// renaming it. Admin of the org only. Keeps reviewNote so the platform admin
// sees why it was rejected last time. Returns null.
// Raw mutation, not adminMutation: requireMember throws ORG_INACTIVE for a
// rejected org, so this repeats its signed-in -> active member -> admin checks.
export const resubmit = mutation({
  args: { orgId: v.id("orgs"), name: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    const member = await getActiveMember(ctx, args.orgId, userId);
    if (member === null) {
      throw appError("FORBIDDEN", "You don't have access to this organization");
    }
    if (member.role !== "admin") {
      throw appError("FORBIDDEN", "Only admins can do this");
    }
    const org = await ctx.db.get("orgs", args.orgId);
    if (org === null) {
      // Unreachable while members are never orphaned; fail closed regardless.
      throw appError("FORBIDDEN", "You don't have access to this organization");
    }
    if (org.status !== "rejected") {
      throw appError(
        "CONFLICT",
        "Only a rejected organization can be resubmitted",
      );
    }

    let name: string | undefined;
    if (args.name !== undefined) {
      name = args.name.trim();
      const nameError = validateOrgName(name);
      if (nameError !== null) {
        throw appError("VALIDATION", nameError, "name");
      }
    }

    await ctx.db.patch("orgs", org._id, {
      status: "pending",
      ...(name === undefined ? {} : { name }),
    });
    await writeAudit(
      { db: ctx.db, orgId: org._id, member },
      {
        action: "orgs.resubmit",
        table: "orgs",
        docId: org._id,
        before: {
          status: org.status,
          ...(name === undefined ? {} : { name: org.name }),
        },
        after: { status: "pending", ...(name === undefined ? {} : { name }) },
      },
    );
    return null;
  },
});

// The caller's active memberships with the org fields the UI needs.
// Includes orgs that aren't approved, with their status, so `/` can show the
// pending screen.
export const myMemberships = query({
  args: {},
  returns: v.array(
    v.object({
      orgId: v.id("orgs"),
      name: v.string(),
      slug: v.string(),
      role: memberRoleValidator,
      status: orgStatusValidator,
    }),
  ),
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const memberships = await ctx.db
      .query("members")
      .withIndex("by_userId_and_status", (q) =>
        q.eq("userId", userId).eq("status", "active"),
      )
      .take(MAX_MEMBERSHIPS);

    const result = [];
    for (const membership of memberships) {
      const org = await ctx.db.get("orgs", membership.orgId);
      if (org === null) continue;
      result.push({
        orgId: org._id,
        name: org.name,
        slug: org.slug,
        role: membership.role,
        status: org.status,
      });
    }
    return result;
  },
});

// The names of orgs where the caller's membership has been deactivated, so
// `/` can say "You no longer have access to <org>" when myMemberships is
// empty (PLAN.md §11, Dec 20: access-ended screen). Names only: no orgId,
// slug, status or role, since the caller can no longer use the org.
export const myEndedMemberships = query({
  args: {},
  returns: v.array(v.object({ name: v.string() })),
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const memberships = await ctx.db
      .query("members")
      .withIndex("by_userId_and_status", (q) =>
        q.eq("userId", userId).eq("status", "deactivated"),
      )
      .take(MAX_MEMBERSHIPS);

    const result = [];
    for (const membership of memberships) {
      const org = await ctx.db.get("orgs", membership.orgId);
      if (org === null) continue;
      result.push({ name: org.name });
    }
    return result;
  },
});

// The org behind a URL slug, if the caller is an active member. Exact match
// only, so non-canonical URLs return null. Returns the same null for
// "no such org" and "not a member" so slugs can't be probed.
// Members of an org that isn't approved get
// { kind: "inactive", orgId, role, status, name } instead of an error, so the
// UI can render the pending screen (and an admin can resubmit by orgId); the
// org's status is only ever revealed to its own active members, and role is
// the caller's own. reviewNote is
// included only for a rejected org and only to its admins (so they can fix
// and resubmit); suspension notes are never exposed. Org functions still
// throw ORG_INACTIVE via requireMember.
// The active variant also carries the caller's own memberId and
// primaryHomeId (the home switcher's default), and the org's weekStartDay.
// primaryHomeId may point at a since-archived home; the client falls back
// when it isn't in homes.list.
// Never null for an org myMemberships lists (both require an active
// membership in an existing org), so `/` and `/[orgSlug]` can't loop.
export const resolveSlug = query({
  args: { slug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      kind: v.literal("active"),
      orgId: v.id("orgs"),
      name: v.string(),
      role: memberRoleValidator,
      memberId: v.id("members"),
      primaryHomeId: v.optional(v.id("homes")),
      // The org's week start, 0 (Sunday) to 6 (Saturday); defaults to 0.
      weekStartDay: v.number(),
    }),
    v.object({
      kind: v.literal("inactive"),
      orgId: v.id("orgs"),
      role: memberRoleValidator,
      status: orgStatusValidator,
      name: v.string(),
      reviewNote: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const org = await ctx.db
      .query("orgs")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (org === null) return null;

    const member = await getActiveMember(ctx, org._id, userId);
    if (member === null) return null;

    if (org.status !== "approved") {
      const showNote =
        org.status === "rejected" &&
        member.role === "admin" &&
        org.reviewNote !== undefined;
      return {
        kind: "inactive" as const,
        orgId: org._id,
        role: member.role,
        status: org.status,
        name: org.name,
        ...(showNote ? { reviewNote: org.reviewNote } : {}),
      };
    }
    return {
      kind: "active" as const,
      orgId: org._id,
      name: org.name,
      role: member.role,
      memberId: member._id,
      weekStartDay: org.weekStartDay ?? 0,
      ...(member.primaryHomeId === undefined
        ? {}
        : { primaryHomeId: member.primaryHomeId }),
    };
  },
});

// Sets the day the org's schedule week begins: 0 (Sunday) to 6 (Saturday).
// Admin only. Existing shifts don't change; week views regroup. Overtime's
// workweek (payrollSettings.workweeks, Step 9 §2.1.2) follows: before any
// approved timesheet at once; after, from the first new start day on or
// after the next workweek (`overtimeFrom`; null when it applied at once),
// never before the latest approval's end (S11; `today` from the server
// clock). Unchanged: no write, no audit row. Errors: VALIDATION
// weekStartDay; CONFLICT "That would change approved hours.", the version
// cap.
export const setWeekStartDay = adminMutation({
  args: { weekStartDay: v.number() },
  returns: v.object({ overtimeFrom: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    if (!isWeekStartDay(args.weekStartDay)) {
      throw appError(
        "VALIDATION",
        "Choose a day from Sunday to Saturday",
        "weekStartDay",
      );
    }
    const now = Date.now();
    const current = ctx.org.weekStartDay ?? 0;
    const approvals = await hasApprovals(ctx);
    const stored = await ctx.db
      .query("payrollSettings")
      .withIndex("by_orgId", (q) => q.eq("orgId", ctx.orgId))
      .unique();
    // Without a settings doc or approvals the default workweek follows the
    // org (lib/timesheets.ts loadPayrollRules): nothing else to write.
    let overtimeFrom: string | null = null;
    let saveWeeks: (() => Promise<unknown>) | null = null;
    if (stored !== null || approvals) {
      const rules = await loadPayrollRules(ctx);
      const plan = planWorkweekChange(
        rules.workweeks,
        localDateString(now, rules.timezone),
        args.weekStartDay,
        approvals,
      );
      overtimeFrom = plan.effectiveFrom;
      if (approvals && plan.effectiveFrom !== null) {
        await assertAfterApprovals(ctx, plan.effectiveFrom, rules.timezone);
      }
      if (plan.changed) {
        saveWeeks = () => saveRules(ctx, rules, { workweeks: plan.workweeks }, now);
      }
    }
    if (args.weekStartDay === current && saveWeeks === null) return { overtimeFrom };
    if (args.weekStartDay !== current) {
      await ctx.db.patch("orgs", ctx.orgId, { weekStartDay: args.weekStartDay });
    }
    if (saveWeeks !== null) await saveWeeks();
    await writeAudit(ctx, {
      action: "orgs.setWeekStartDay",
      table: "orgs",
      docId: ctx.orgId,
      before: { weekStartDay: current },
      after: { weekStartDay: args.weekStartDay, overtimeFrom },
    });
    return { overtimeFrom };
  },
});
