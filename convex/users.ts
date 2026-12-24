import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
// Raw builders: current and sessionStartedAt are about the signed-in user
// (no org), and auditDuplicateEmails and clearStoredImages are internal,
// cross-org one-offs run from the dashboard, so the org wrappers can't
// apply.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, internalQuery, query } from "./_generated/server";
import { normalizeEmail } from "./lib/emailAddress";
import { memberRoleValidator, memberStatusValidator } from "./lib/validators";

// The signed-in user's public profile, or null when signed out. userId is
// the caller's own ID, for client-side per-device storage keys (the org
// picker's last org); the server never accepts it back as proof of anything.
export const current = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      userId: v.id("users"),
      name: v.union(v.string(), v.null()),
      firstName: v.union(v.string(), v.null()),
      lastName: v.union(v.string(), v.null()),
      email: v.union(v.string(), v.null()),
      // The invite page needs it: only a verified email can accept.
      emailVerified: v.boolean(),
    })
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      return null;
    }

    const user = await ctx.db.get(userId);
    if (user === null) {
      return null;
    }

    return {
      userId: user._id,
      name: user.name ?? null,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      email: user.email ?? null,
      emailVerified: user.emailVerificationTime !== undefined,
    };
  },
});

// When the caller's current auth session began (its _creationTime, UTC ms),
// or null when signed out or the session no longer exists. The idle
// sign-out counts a fresh sign-in as activity. Reads no clock.
export const sessionStartedAt = query({
  args: {},
  returns: v.union(v.number(), v.null()),
  handler: async (ctx) => {
    const sessionId = await getAuthSessionId(ctx);
    if (sessionId === null) return null;
    // The id comes from the token's subject; normalize before reading.
    const id = ctx.db.normalizeId("authSessions", sessionId);
    if (id === null) return null;
    const session = await ctx.db.get("authSessions", id);
    return session?._creationTime ?? null;
  },
});

// Upper bound for the one-off duplicate audit's scan of users.
const DUPLICATE_AUDIT_USER_CAP = 1000;

const auditedUserValidator = v.object({
  userId: v.id("users"),
  email: v.string(),
  name: v.union(v.string(), v.null()),
  createdAt: v.number(),
  emailVerified: v.boolean(),
  isPlatformAdmin: v.boolean(),
  // Auth providers only; never account secrets.
  providers: v.array(
    v.object({ provider: v.string(), emailVerified: v.boolean() }),
  ),
  memberships: v.array(
    v.object({
      orgId: v.id("orgs"),
      role: memberRoleValidator,
      status: memberStatusValidator,
    }),
  ),
});

// One-off audit before email verification goes live (research §2.3 step 5).
// Lists users whose emails match case-insensitively, plus users whose stored
// email isn't normalized (lowercase from Step 5 on, so their password login
// would no longer match). Reads only; deletes nothing. Run from the CLI:
//   bunx convex run users:auditDuplicateEmails
// Scans users because the "email" index is case-sensitive; capped, with
// `truncated` set when the cap is hit.
export const auditDuplicateEmails = internalQuery({
  args: {},
  returns: v.object({
    scanned: v.number(),
    truncated: v.boolean(),
    duplicateGroups: v.array(
      v.object({ email: v.string(), users: v.array(auditedUserValidator) }),
    ),
    nonNormalized: v.array(auditedUserValidator),
  }),
  handler: async (ctx) => {
    const users = await ctx.db.query("users").take(DUPLICATE_AUDIT_USER_CAP + 1);
    const truncated = users.length > DUPLICATE_AUDIT_USER_CAP;
    const scannedUsers = users.slice(0, DUPLICATE_AUDIT_USER_CAP);

    const describe = async (user: Doc<"users">) => {
      const accounts = await ctx.db
        .query("authAccounts")
        .withIndex("userIdAndProvider", (q) => q.eq("userId", user._id))
        .take(20);
      const members = await ctx.db
        .query("members")
        .withIndex("by_userId_and_status", (q) => q.eq("userId", user._id))
        .take(50);
      const platformAdmin = await ctx.db
        .query("platformAdmins")
        .withIndex("by_userId", (q) => q.eq("userId", user._id))
        .first();
      return {
        userId: user._id,
        email: user.email ?? "",
        name: user.name ?? null,
        createdAt: user._creationTime,
        emailVerified: user.emailVerificationTime !== undefined,
        isPlatformAdmin: platformAdmin !== null,
        providers: accounts.map((account) => ({
          provider: account.provider,
          emailVerified: account.emailVerified !== undefined,
        })),
        memberships: members.map((member) => ({
          orgId: member.orgId,
          role: member.role,
          status: member.status,
        })),
      };
    };

    const byEmail = new Map<string, Doc<"users">[]>();
    const nonNormalizedUsers: Doc<"users">[] = [];
    for (const user of scannedUsers) {
      if (user.email === undefined) continue;
      const key = normalizeEmail(user.email);
      byEmail.set(key, [...(byEmail.get(key) ?? []), user]);
      if (user.email !== key) nonNormalizedUsers.push(user);
    }

    const duplicateGroups = [];
    for (const [email, group] of byEmail) {
      if (group.length > 1) {
        duplicateGroups.push({
          email,
          users: await Promise.all(group.map(describe)),
        });
      }
    }

    return {
      scanned: scannedUsers.length,
      truncated,
      duplicateGroups,
      nonNormalized: await Promise.all(nonNormalizedUsers.map(describe)),
    };
  },
});

const CLEAR_IMAGES_BATCH = 200;

// One-off (Step 10c): removes the Google profile picture URL that sign-in
// used to store on users.image. Google sign-in no longer stores it and
// nothing reads it. Pages through users in creation order, CLEAR_IMAGES_BATCH
// per run, scheduling itself for the rest. Safe to re-run. Run from the
// dashboard with no arguments.
export const clearStoredImages = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("users")
      .paginate({ numItems: CLEAR_IMAGES_BATCH, cursor: args.cursor ?? null });
    for (const user of page.page) {
      if (user.image !== undefined) await ctx.db.patch("users", user._id, { image: undefined });
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.users.clearStoredImages, { cursor: page.continueCursor });
    }
    return null;
  },
});
