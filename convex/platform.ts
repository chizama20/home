import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
// Raw builders only for grant and viewer. grant is internal (CLI/dashboard
// only, never client-callable) and bootstraps the first platform admin;
// viewer must answer for every signed-in user, so a guard that throws
// FORBIDDEN can't wrap it. Everything else uses the platform admin wrappers.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  getPlatformAdmin,
  platformAdminMutation,
  platformAdminQuery,
  requireUser,
} from "./lib/access";
import { appError } from "./lib/errors";
import {
  type OrgReviewState,
  type PlatformAuditAction,
  writePlatformAudit,
} from "./lib/platformAudit";
import { orgStatusValidator } from "./lib/validators";

// Orgs awaiting review stay a short list; this bounds the admin screen.
const MAX_ORGS_LISTED = 100;
const MAX_NOTE_LENGTH = 500;

// Trimmed review note, 1-500 chars.
function validateNote(note: string): string {
  const trimmed = note.trim();
  if (trimmed.length === 0) {
    throw appError("VALIDATION", "A note is required");
  }
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw appError(
      "VALIDATION",
      `Note must be at most ${MAX_NOTE_LENGTH} characters`,
    );
  }
  return trimmed;
}

async function getOrg(ctx: QueryCtx, orgId: Id<"orgs">): Promise<Doc<"orgs">> {
  const org = await ctx.db.get("orgs", orgId);
  if (org === null) {
    throw appError("NOT_FOUND", "Organization not found");
  }
  return org;
}

// Moves an org to its next review state, stamps the reviewer, and writes the
// platformAuditLog row in the same transaction. A missing note clears the
// stored one.
async function applyReview(
  ctx: Pick<MutationCtx, "db"> & { platformAdmin: Doc<"platformAdmins"> },
  org: Doc<"orgs">,
  action: PlatformAuditAction,
  after: OrgReviewState,
): Promise<void> {
  const before: OrgReviewState = {
    status: org.status,
    ...(org.reviewNote === undefined ? {} : { reviewNote: org.reviewNote }),
  };
  await ctx.db.patch("orgs", org._id, {
    status: after.status,
    reviewedBy: ctx.platformAdmin._id,
    reviewedAt: Date.now(),
    reviewNote: after.reviewNote,
  });
  await writePlatformAudit(ctx, { orgId: org._id, action, before, after });
}

// Makes a user a platform admin. Run from the CLI:
//   bunx convex run platform:grant '{"userId": "<users id>", "note": "..."}'
// Idempotent: returns the existing row's ID if the user is already one.
export const grant = internalMutation({
  args: { userId: v.id("users"), note: v.optional(v.string()) },
  returns: v.id("platformAdmins"),
  handler: async (ctx, args) => {
    const user = await ctx.db.get("users", args.userId);
    if (user === null) {
      throw appError("NOT_FOUND", "User not found");
    }
    const existing = await getPlatformAdmin(ctx, args.userId);
    if (existing !== null) {
      return existing._id;
    }
    return await ctx.db.insert("platformAdmins", {
      userId: args.userId,
      grantedAt: Date.now(),
      ...(args.note === undefined ? {} : { grantedByNote: validateNote(args.note) }),
    });
  },
});

// Whether the signed-in user is a platform admin, for showing the
// /admin/orgs entry point. UI only: the platform functions enforce access
// themselves through platformAdminQuery / platformAdminMutation.
export const viewer = query({
  args: {},
  returns: v.object({ isPlatformAdmin: v.boolean() }),
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const platformAdmin = await getPlatformAdmin(ctx, userId);
    return { isPlatformAdmin: platformAdmin !== null };
  },
});

// Orgs for the /admin/orgs screen, newest first, optionally by status.
export const listOrgs = platformAdminQuery({
  args: { status: v.optional(orgStatusValidator) },
  returns: v.array(
    v.object({
      _id: v.id("orgs"),
      name: v.string(),
      slug: v.string(),
      status: orgStatusValidator,
      reviewedAt: v.optional(v.number()),
      reviewNote: v.optional(v.string()),
      createdAt: v.number(),
      createdBy: v.object({
        name: v.optional(v.string()),
        email: v.optional(v.string()),
      }),
    }),
  ),
  handler: async (ctx, args) => {
    const { status } = args;
    const orgs =
      status === undefined
        ? await ctx.db.query("orgs").order("desc").take(MAX_ORGS_LISTED)
        : await ctx.db
            .query("orgs")
            .withIndex("by_status", (q) => q.eq("status", status))
            .order("desc")
            .take(MAX_ORGS_LISTED);
    const result = [];
    // One point read per org, bounded by MAX_ORGS_LISTED.
    for (const org of orgs) {
      const creator = await ctx.db.get("users", org.createdBy);
      result.push({
        _id: org._id,
        name: org.name,
        slug: org.slug,
        status: org.status,
        ...(org.reviewedAt === undefined ? {} : { reviewedAt: org.reviewedAt }),
        ...(org.reviewNote === undefined ? {} : { reviewNote: org.reviewNote }),
        createdAt: org._creationTime,
        createdBy: {
          ...(creator?.name === undefined ? {} : { name: creator.name }),
          ...(creator?.email === undefined ? {} : { email: creator.email }),
        },
      });
    }
    return result;
  },
});

// pending | rejected -> approved. Clears any earlier rejection note.
export const approveOrg = platformAdminMutation({
  args: { orgId: v.id("orgs") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const org = await getOrg(ctx, args.orgId);
    if (org.status !== "pending" && org.status !== "rejected") {
      throw appError(
        "CONFLICT",
        org.status === "approved"
          ? "This organization is already approved"
          : "A suspended organization must be reinstated, not approved",
      );
    }
    await applyReview(ctx, org, "platform.approveOrg", { status: "approved" });
    return null;
  },
});

// pending -> rejected, with a note shown to the org's admin.
export const rejectOrg = platformAdminMutation({
  args: { orgId: v.id("orgs"), note: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const note = validateNote(args.note);
    const org = await getOrg(ctx, args.orgId);
    if (org.status !== "pending") {
      throw appError("CONFLICT", "Only pending organizations can be rejected");
    }
    await applyReview(ctx, org, "platform.rejectOrg", {
      status: "rejected",
      reviewNote: note,
    });
    return null;
  },
});

// approved -> suspended, with a note that only platform admins see.
export const suspendOrg = platformAdminMutation({
  args: { orgId: v.id("orgs"), note: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const note = validateNote(args.note);
    const org = await getOrg(ctx, args.orgId);
    if (org.status !== "approved") {
      throw appError("CONFLICT", "Only approved organizations can be suspended");
    }
    await applyReview(ctx, org, "platform.suspendOrg", {
      status: "suspended",
      reviewNote: note,
    });
    return null;
  },
});

// suspended -> approved. Clears the suspension note.
export const reinstateOrg = platformAdminMutation({
  args: { orgId: v.id("orgs") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const org = await getOrg(ctx, args.orgId);
    if (org.status !== "suspended") {
      throw appError(
        "CONFLICT",
        "Only suspended organizations can be reinstated",
      );
    }
    await applyReview(ctx, org, "platform.reinstateOrg", { status: "approved" });
    return null;
  },
});
