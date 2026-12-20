import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getActiveMember, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { sendInviteEmail } from "./lib/email";
import { isValidEmail, normalizeEmail } from "./lib/emailAddress";
import { appError } from "./lib/errors";
import { INVITE_TTL_MS, validateInviteFirstName } from "./lib/inviteRules";
import { memberFirstName, spendInviteLimit } from "./lib/invites";
import { generateInviteToken, inviteTokenHash } from "./lib/inviteToken";
import { memberRoleValidator } from "./lib/validators";

// Admin functions for an org's invites. Opening a link (preview) and
// joining (accept) are in convex/inviteLinks.ts: they can't use the org
// wrappers.

// Pending invites the admin list returns. Matches the Team page cap
// (PLAN.md §11, Dec 20); paging is in Later.
const MAX_PENDING_INVITES = 500;

// Users sharing one email (password + Google duplicates, PLAN.md §5 rule 8).
// A handful at most; this bounds the lookup.
const MAX_USERS_PER_EMAIL = 10;

const SEND_LIMIT_MESSAGE =
  "Your organization has sent too many invites. Try again later.";
const RESEND_TOO_SOON = "Wait a minute before resending this invite.";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// A fresh token plus the fields a send writes. The raw token goes only to
// emailInvite; the caller stores tokenHash.
async function mintToken(): Promise<{
  token: string;
  fields: { tokenHash: string; expiresAt: number; lastSentAt: number };
}> {
  const token = generateInviteToken();
  const tokenHash = await inviteTokenHash(token);
  if (tokenHash === null) {
    // Unreachable: generateInviteToken always produces a well-formed token.
    throw new Error("Generated an invalid invite token");
  }
  const now = Date.now();
  return {
    token,
    fields: { tokenHash, expiresAt: now + INVITE_TTL_MS, lastSentAt: now },
  };
}

// Enqueues the invite email in the caller's transaction. The inviter shown
// is the admin who created the invite, matching inviteLinks.preview.
async function emailInvite(
  ctx: MutationCtx & { org: Doc<"orgs"> },
  invite: Pick<Doc<"invites">, "_id" | "email" | "firstName" | "role" | "invitedBy" | "sendCount">,
  token: string,
): Promise<void> {
  await sendInviteEmail(ctx, {
    inviteId: invite._id,
    sendCount: invite.sendCount,
    to: invite.email,
    firstName: invite.firstName,
    orgName: ctx.org.name,
    inviterFirstName: await memberFirstName(ctx, invite.invitedBy),
    role: invite.role,
    token,
  });
}

// getOwned, plus only a pending invite (expired or not) can be changed.
async function getPendingInvite(
  ctx: OrgCtx,
  inviteId: Id<"invites">,
  action: string,
): Promise<Doc<"invites">> {
  const invite = await getOwned(ctx, "invites", inviteId);
  if (invite.status !== "pending") {
    throw appError("CONFLICT", `Only a pending invite can be ${action}`);
  }
  return invite;
}

// Invites an email address to the caller's org. Admin only. Returns the
// invite's ID (never the token).
export const create = adminMutation({
  args: {
    email: v.string(),
    role: memberRoleValidator,
    primaryHomeId: v.optional(v.id("homes")),
    firstName: v.optional(v.string()),
  },
  returns: v.id("invites"),
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    if (!isValidEmail(email)) {
      throw appError("VALIDATION", "Enter a valid email address", "email");
    }

    const trimmedFirstName = args.firstName?.trim();
    const firstName = trimmedFirstName === "" ? undefined : trimmedFirstName;
    if (firstName !== undefined) {
      const firstNameError = validateInviteFirstName(firstName);
      if (firstNameError !== null) {
        throw appError("VALIDATION", firstNameError, "firstName");
      }
    }

    // Required for staff (PLAN.md §11, Dec 20), optional for admins.
    if (args.role === "staff" && args.primaryHomeId === undefined) {
      throw appError(
        "VALIDATION",
        "Choose a primary home for this staff member",
        "primaryHomeId",
      );
    }
    if (args.primaryHomeId !== undefined) {
      const home = await getOwned(ctx, "homes", args.primaryHomeId, "primaryHomeId");
      if (home.archivedAt !== undefined) {
        throw appError("VALIDATION", "That home is archived", "primaryHomeId");
      }
    }

    // Already an active member: check every user with this email (never
    // .unique(), PLAN.md §5 rule 8). Deactivated members may be re-invited;
    // accepting reactivates their row.
    const users = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .take(MAX_USERS_PER_EMAIL);
    for (const user of users) {
      if ((await getActiveMember(ctx, ctx.orgId, user._id)) !== null) {
        throw appError(
          "CONFLICT",
          "This person is already a member of your organization",
          "email",
        );
      }
    }

    // At most one pending invite per (org, email); an expired one counts.
    const pending = await ctx.db
      .query("invites")
      .withIndex("by_orgId_and_email_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("email", email).eq("status", "pending"),
      )
      .first();
    if (pending !== null) {
      throw appError(
        "CONFLICT",
        "This email has already been invited. Use Resend instead.",
        "email",
      );
    }

    await spendInviteLimit(ctx, "inviteSend", ctx.orgId, SEND_LIMIT_MESSAGE);

    const { token, fields } = await mintToken();
    const invite = {
      orgId: ctx.orgId,
      email,
      role: args.role,
      ...(args.primaryHomeId === undefined ? {} : { primaryHomeId: args.primaryHomeId }),
      ...(firstName === undefined ? {} : { firstName }),
      status: "pending" as const,
      ...fields,
      invitedBy: ctx.member._id,
      sendCount: 1,
    };
    const inviteId = await ctx.db.insert("invites", invite);
    // Starts the resend cooldown, so create + an immediate resend can't send
    // two emails seconds apart. A new invite's bucket is full: never throws.
    await spendInviteLimit(ctx, "inviteResendCooldown", inviteId, RESEND_TOO_SOON);
    await emailInvite(ctx, { _id: inviteId, ...invite }, token);

    await writeAudit(ctx, {
      action: "invites.create",
      table: "invites",
      docId: inviteId,
      after: {
        email,
        role: args.role,
        primaryHomeId: args.primaryHomeId,
        firstName,
        status: "pending",
        expiresAt: fields.expiresAt,
      },
    });
    return inviteId;
  },
});

// Sends a pending invite again (expired is fine) with a new token and a new
// 7-day expiry. The old link stops working. Admin only.
export const resend = adminMutation({
  args: { inviteId: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const invite = await getPendingInvite(ctx, args.inviteId, "resent");

    await spendInviteLimit(ctx, "inviteResendCooldown", invite._id, RESEND_TOO_SOON);
    await spendInviteLimit(
      ctx,
      "inviteResendDaily",
      invite._id,
      "This invite has been resent too many times today. Try again tomorrow.",
    );
    await spendInviteLimit(ctx, "inviteSend", ctx.orgId, SEND_LIMIT_MESSAGE);

    const sendCount = invite.sendCount + 1;
    const { token, fields } = await mintToken();
    await ctx.db.patch("invites", invite._id, { ...fields, sendCount });
    await emailInvite(ctx, { ...invite, sendCount }, token);

    await writeAudit(ctx, {
      action: "invites.resend",
      table: "invites",
      docId: invite._id,
      before: {
        expiresAt: invite.expiresAt,
        lastSentAt: invite.lastSentAt,
        sendCount: invite.sendCount,
      },
      after: {
        expiresAt: fields.expiresAt,
        lastSentAt: fields.lastSentAt,
        sendCount,
      },
    });
    return null;
  },
});

// Withdraws a pending invite (expired or not). Its link stops working.
// Admin only.
export const revoke = adminMutation({
  args: { inviteId: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const invite = await getPendingInvite(ctx, args.inviteId, "revoked");
    const revokedAt = Date.now();
    await ctx.db.patch("invites", invite._id, {
      status: "revoked",
      revokedAt,
      revokedBy: ctx.member._id,
    });
    await writeAudit(ctx, {
      action: "invites.revoke",
      table: "invites",
      docId: invite._id,
      before: { status: invite.status },
      after: { status: "revoked", revokedAt, revokedBy: ctx.member._id },
    });
    return null;
  },
});

// The org's pending invites, newest first, capped at 500; `truncated` is
// true when there are more. Includes expired ones: the client compares
// expiresAt with its clock to show "Expired". Admin only.
export const list = adminQuery({
  args: {},
  returns: v.object({
    invites: v.array(
      v.object({
        _id: v.id("invites"),
        email: v.string(),
        firstName: v.union(v.string(), v.null()),
        role: memberRoleValidator,
        // null when none was set. archived: accepting will clear it.
        primaryHome: v.union(
          v.null(),
          v.object({ _id: v.id("homes"), name: v.string(), archived: v.boolean() }),
        ),
        invitedByName: v.union(v.string(), v.null()),
        expiresAt: v.number(),
        lastSentAt: v.number(),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx) => {
    // One past the cap tells whether there are more.
    const rows = await ctx.db
      .query("invites")
      .withIndex("by_orgId_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", "pending"),
      )
      .order("desc")
      .take(MAX_PENDING_INVITES + 1);
    const invites = rows.slice(0, MAX_PENDING_INVITES);

    // Few distinct homes and inviters; read each once.
    const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
    const inviterNames = new Map<Id<"members">, string | null>();
    const result = [];
    for (const invite of invites) {
      let home: Doc<"homes"> | null = null;
      if (invite.primaryHomeId !== undefined) {
        if (!homes.has(invite.primaryHomeId)) {
          homes.set(invite.primaryHomeId, await ctx.db.get("homes", invite.primaryHomeId));
        }
        home = homes.get(invite.primaryHomeId) ?? null;
      }
      if (!inviterNames.has(invite.invitedBy)) {
        const member = await ctx.db.get("members", invite.invitedBy);
        const user = member === null ? null : await ctx.db.get("users", member.userId);
        inviterNames.set(invite.invitedBy, user?.name ?? null);
      }
      result.push({
        _id: invite._id,
        email: invite.email,
        firstName: invite.firstName ?? null,
        role: invite.role,
        primaryHome:
          home === null || home.orgId !== ctx.orgId
            ? null
            : { _id: home._id, name: home.name, archived: home.archivedAt !== undefined },
        invitedByName: inviterNames.get(invite.invitedBy) ?? null,
        expiresAt: invite.expiresAt,
        lastSentAt: invite.lastSentAt,
      });
    }
    return { invites: result, truncated: rows.length > MAX_PENDING_INVITES };
  },
});
