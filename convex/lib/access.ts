import { getAuthUserId } from "@convex-dev/auth/server";
import {
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import { v } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { appError, type AppErrorField } from "./errors";

// The single place for permission checks (PLAN.md §5 rule 2).
// MutationCtx extends QueryCtx, so every helper here works in both.

// The signed-in user's ID, derived from the auth token. Never from args.
export async function requireUser(ctx: QueryCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) {
    throw appError("UNAUTHENTICATED", "You need to sign in");
  }
  return userId;
}

// The user's active membership in the org, or null. Non-throwing so callers
// that must not reveal whether an org exists (orgs.resolveSlug) can use it.
export async function getActiveMember(
  ctx: QueryCtx,
  orgId: Id<"orgs">,
  userId: Id<"users">,
): Promise<Doc<"members"> | null> {
  const member = await ctx.db
    .query("members")
    .withIndex("by_orgId_and_userId", (q) =>
      q.eq("orgId", orgId).eq("userId", userId),
    )
    .unique();
  return member !== null && member.status === "active" ? member : null;
}

// Only approved orgs can be used. Call after membership is established, so
// the status of an org is only ever revealed to its own members.
export function assertOrgActive(org: Doc<"orgs">): void {
  if (org.status !== "approved") {
    throw appError("ORG_INACTIVE", "This organization isn't active");
  }
}

// Signed in -> active member -> org approved, in that order.
export async function requireMember(
  ctx: QueryCtx,
  orgId: Id<"orgs">,
): Promise<{ userId: Id<"users">; member: Doc<"members">; org: Doc<"orgs"> }> {
  const userId = await requireUser(ctx);
  const member = await getActiveMember(ctx, orgId, userId);
  if (member === null) {
    throw appError("FORBIDDEN", "You don't have access to this organization");
  }
  const org = await ctx.db.get("orgs", orgId);
  if (org === null) {
    // Unreachable while members are never orphaned; fail closed regardless.
    throw appError("FORBIDDEN", "You don't have access to this organization");
  }
  assertOrgActive(org);
  return { userId, member, org };
}

// requireMember plus role === "admin".
async function requireAdmin(
  ctx: QueryCtx,
  orgId: Id<"orgs">,
): Promise<{ userId: Id<"users">; member: Doc<"members">; org: Doc<"orgs"> }> {
  const access = await requireMember(ctx, orgId);
  if (access.member.role !== "admin") {
    throw appError("FORBIDDEN", "Only admins can do this");
  }
  return access;
}

// Function builders for org data. Each consumes `orgId` from args, verifies
// the caller through requireMember, and injects { userId, orgId, member, org }
// into ctx. Handlers never see `orgId` in args; use ctx.orgId.
const orgArgs = { orgId: v.id("orgs") };

export const orgQuery = customQuery(query, {
  args: orgArgs,
  input: async (ctx, { orgId }) => {
    const access = await requireMember(ctx, orgId);
    return { ctx: { ...access, orgId }, args: {} };
  },
});

export const orgMutation = customMutation(mutation, {
  args: orgArgs,
  input: async (ctx, { orgId }) => {
    const access = await requireMember(ctx, orgId);
    return { ctx: { ...access, orgId }, args: {} };
  },
});

export const adminQuery = customQuery(query, {
  args: orgArgs,
  input: async (ctx, { orgId }) => {
    const access = await requireAdmin(ctx, orgId);
    return { ctx: { ...access, orgId }, args: {} };
  },
});

export const adminMutation = customMutation(mutation, {
  args: orgArgs,
  input: async (ctx, { orgId }) => {
    const access = await requireAdmin(ctx, orgId);
    return { ctx: { ...access, orgId }, args: {} };
  },
});

// The user's platformAdmins row, or null. Non-throwing so platform.viewer can
// answer "am I a platform admin?" without erroring for everyone else.
export async function getPlatformAdmin(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<Doc<"platformAdmins"> | null> {
  return await ctx.db
    .query("platformAdmins")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

// The caller's platformAdmins row. Platform admin is independent of org
// membership: it grants nothing inside an org's data.
async function requirePlatformAdmin(
  ctx: QueryCtx,
): Promise<{ userId: Id<"users">; platformAdmin: Doc<"platformAdmins"> }> {
  const userId = await requireUser(ctx);
  const platformAdmin = await getPlatformAdmin(ctx, userId);
  if (platformAdmin === null) {
    throw appError("FORBIDDEN", "Platform admin access required");
  }
  return { userId, platformAdmin };
}

// Function builders for platform operations (convex/platform.ts). No orgId:
// they inject { userId, platformAdmin } into ctx.
export const platformAdminQuery = customQuery(query, {
  args: {},
  input: async (ctx) => {
    const access = await requirePlatformAdmin(ctx);
    return { ctx: access, args: {} };
  },
});

export const platformAdminMutation = customMutation(mutation, {
  args: {},
  input: async (ctx) => {
    const access = await requirePlatformAdmin(ctx);
    return { ctx: access, args: {} };
  },
});

// Tables whose documents carry an orgId.
type OrgOwnedTable = {
  [T in TableNames]: Doc<T> extends { orgId: Id<"orgs"> } ? T : never;
}[TableNames];

// Fetches a doc by ID and proves it belongs to ctx.orgId. Missing and
// other-org docs both throw NOT_FOUND so IDs can't be probed (ADR 0001).
// Pass `field` when the ID came from a form input, so the error points at it.
export async function getOwned<T extends OrgOwnedTable>(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  table: T,
  id: Id<T>,
  field?: AppErrorField,
): Promise<Doc<T>> {
  const doc = await ctx.db.get(table, id);
  // OrgOwnedTable guarantees orgId; TS can't narrow Doc<T> for a generic T.
  const owner = (doc as unknown as { orgId: Id<"orgs"> } | null)?.orgId;
  if (doc === null || owner !== ctx.orgId) {
    throw appError("NOT_FOUND", "Not found", field);
  }
  return doc;
}
