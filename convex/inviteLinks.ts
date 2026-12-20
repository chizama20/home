import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
// Raw builders, allow-listed for this file only in eslint.config.mjs:
// preview is public (the token is the capability, no sign-in needed) and
// accept runs before the caller is a member, so the org wrappers can't
// apply. accept starts with requireUser; preview reveals nothing without a
// valid token for a pending invite in an approved org.
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { maskEmail, normalizeEmail } from "./lib/emailAddress";
import { appError } from "./lib/errors";
import { memberFirstName, spendInviteLimit } from "./lib/invites";
import { inviteTokenHash } from "./lib/inviteToken";
import { memberRoleValidator } from "./lib/validators";

// What the invite page shows to whoever holds the link. Public: no sign-in
// needed. Returns the same null for a malformed, unknown, revoked or
// accepted token and for an org that isn't approved, so a link reveals
// nothing unless it's live. Doesn't read the clock (queries can't): an
// expired invite still previews, and the client compares expiresAt.
// `email` is the full address only when the signed-in viewer's email equals
// the invite's; otherwise null and only maskedEmail is shown.
export const preview = query({
  args: { token: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      orgName: v.string(),
      role: memberRoleValidator,
      inviterFirstName: v.union(v.string(), v.null()),
      maskedEmail: v.string(),
      email: v.union(v.string(), v.null()),
      expiresAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const tokenHash = await inviteTokenHash(args.token);
    if (tokenHash === null) return null;
    const invite = await ctx.db
      .query("invites")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
      .unique();
    if (invite === null || invite.status !== "pending") return null;
    const org = await ctx.db.get("orgs", invite.orgId);
    if (org === null || org.status !== "approved") return null;

    const viewerId = await getAuthUserId(ctx);
    const viewer = viewerId === null ? null : await ctx.db.get("users", viewerId);
    const viewerMatches =
      viewer !== null && normalizeEmail(viewer.email) === invite.email;

    return {
      orgName: org.name,
      role: invite.role,
      inviterFirstName: await memberFirstName(ctx, invite.invitedBy),
      maskedEmail: maskEmail(invite.email),
      email: viewerMatches ? invite.email : null,
      expiresAt: invite.expiresAt,
    };
  },
});

// Joins the org an invite is for, as the signed-in user. Needs the token
// and a verified email equal to the invite's (PLAN.md §3 Step 5). Creates
// the membership, or reactivates a deactivated one (never a second row).
// Joining another org by invite is always allowed. Returns the org's slug.
// Unknown, revoked, accepted and expired tokens are all NOT_FOUND.
export const accept = mutation({
  args: { token: v.string() },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    await spendInviteLimit(
      ctx,
      "inviteAccept",
      userId,
      "Too many invites accepted. Try again later.",
    );

    const user = await ctx.db.get("users", userId);
    if (user === null) {
      throw appError("UNAUTHENTICATED", "You need to sign in");
    }
    if (user.emailVerificationTime === undefined) {
      throw appError("EMAIL_UNVERIFIED", "Verify your email to accept this invite");
    }

    const tokenHash = await inviteTokenHash(args.token);
    const invite =
      tokenHash === null
        ? null
        : await ctx.db
            .query("invites")
            .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
            .unique();
    const now = Date.now();
    if (invite === null || invite.status !== "pending" || invite.expiresAt <= now) {
      throw appError("NOT_FOUND", "This invite is no longer valid");
    }

    if (normalizeEmail(user.email) !== invite.email) {
      throw appError("FORBIDDEN", "This invite is for a different email address");
    }

    const org = await ctx.db.get("orgs", invite.orgId);
    if (org === null || org.status !== "approved") {
      throw appError("ORG_INACTIVE", "This organization isn't active");
    }

    const existing = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_userId", (q) =>
        q.eq("orgId", org._id).eq("userId", userId),
      )
      .unique();
    if (existing !== null && existing.status === "active") {
      throw appError("CONFLICT", "You're already a member of this organization");
    }

    // Cleared if archived (or gone) since the invite was sent (PLAN.md §11,
    // Dec 20).
    let primaryHomeId: Id<"homes"> | undefined;
    if (invite.primaryHomeId !== undefined) {
      const home = await ctx.db.get("homes", invite.primaryHomeId);
      if (home !== null && home.orgId === org._id && home.archivedAt === undefined) {
        primaryHomeId = home._id;
      }
    }

    const joined = { role: invite.role, status: "active" as const, primaryHomeId };
    let memberId: Id<"members">;
    if (existing === null) {
      memberId = await ctx.db.insert("members", {
        orgId: org._id,
        userId,
        role: invite.role,
        status: "active",
        ...(primaryHomeId === undefined ? {} : { primaryHomeId }),
      });
    } else {
      memberId = existing._id;
      // Explicit undefined clears a previous primary home.
      await ctx.db.patch("members", memberId, joined);
    }

    await ctx.db.patch("invites", invite._id, {
      status: "accepted",
      acceptedAt: now,
      acceptedBy: memberId,
    });

    // The joining member is the actor (ADR 0003). One row per changed doc,
    // as orgs.create does: the invite, then the membership. A reactivation
    // is recorded as members.reactivate so it reads the same as the admin's
    // Reactivate (Step 5.2) in a member's history. Both membership rows name
    // the invite and the admin who sent it, so a granted role traces back
    // to who authorized it.
    const auditCtx = { db: ctx.db, orgId: org._id, member: { _id: memberId } };
    const authorizedBy = { inviteId: invite._id, invitedBy: invite.invitedBy };
    await writeAudit(auditCtx, {
      action: "invites.accept",
      table: "invites",
      docId: invite._id,
      before: { status: invite.status },
      after: { status: "accepted", acceptedAt: now, acceptedBy: memberId },
    });
    if (existing === null) {
      await writeAudit(auditCtx, {
        action: "invites.accept",
        table: "members",
        docId: memberId,
        after: { orgId: org._id, userId, ...joined, ...authorizedBy },
      });
    } else {
      await writeAudit(auditCtx, {
        action: "members.reactivate",
        table: "members",
        docId: memberId,
        before: {
          role: existing.role,
          status: existing.status,
          primaryHomeId: existing.primaryHomeId,
        },
        after: { ...joined, ...authorizedBy },
      });
    }

    return { slug: org.slug };
  },
});
