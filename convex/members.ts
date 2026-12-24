import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
// internalMutation only for openShiftsOfDeactivated, the scheduled
// continuation of deactivate: not client-callable, no caller identity to
// check, and it re-reads the member's org and status itself.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { normalizeEmail } from "./lib/emailAddress";
import { appError } from "./lib/errors";
import { revokeInvite } from "./lib/invites";
import { CREDENTIALS_MAX } from "./lib/members";
import { defaultSignerTitle } from "./lib/signatures";
import { flagMissedClockOut, openPunchOf } from "./lib/punches";
import { openUpcomingShiftsOf } from "./lib/shifts";
import { cancelPendingRequestsOf } from "./lib/shiftRequests";
import { cancelPendingTimeOffOf } from "./lib/timeOff";
import { memberRoleValidator, memberStatusValidator } from "./lib/validators";

// Members the Team page lists per tab (PLAN.md §11, Dec 20: capped at 500;
// paging is in Later).
const MAX_LISTED_MEMBERS = 500;

// At most one pending invite per (org, email) (invites.create); this only
// bounds the lookup in reactivate.
const MAX_PENDING_INVITES_PER_EMAIL = 10;

const LAST_ADMIN_MESSAGE =
  "An organization needs at least one admin. Make someone else an admin first.";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// Last-admin protection (PLAN.md §5 rule 7): throws CONFLICT when `target`
// is an active admin and no other active admin exists in ctx.orgId. Call it
// in the same mutation that demotes or deactivates `target`.
//
// Why this holds under concurrency: Convex mutations are serializable (OCC).
// This read records the index range [orgId, "admin", "active"] up to the
// rows it returned in the mutation's read set. If two admins demote or
// deactivate each other at once, each mutation's write moves a row out of
// the range the other one read, so whichever commits second fails its OCC
// check, is retried against the committed state, sees only one active admin
// and throws CONFLICT. Any concurrent outcome equals some serial order, and
// every serial step keeps at least one active admin.
async function assertNotLastAdmin(
  ctx: OrgCtx,
  target: Doc<"members">,
): Promise<void> {
  if (target.role !== "admin" || target.status !== "active") return;
  const admins = await ctx.db
    .query("members")
    .withIndex("by_orgId_and_role_and_status", (q) =>
      q.eq("orgId", ctx.orgId).eq("role", "admin").eq("status", "active"),
    )
    .take(2);
  if (!admins.some((admin) => admin._id !== target._id)) {
    throw appError("CONFLICT", LAST_ADMIN_MESSAGE);
  }
}

// getOwned, plus the member must be in `status` for the transition.
async function getOwnedMemberWithStatus(
  ctx: OrgCtx,
  memberId: Id<"members">,
  status: Doc<"members">["status"],
  message: string,
): Promise<Doc<"members">> {
  const member = await getOwned(ctx, "members", memberId);
  if (member.status !== status) {
    throw appError("CONFLICT", message);
  }
  return member;
}

// The org's members in one status (the Team page's Active or Deactivated
// tab), sorted by name, capped at 500; `truncated` is true when there are
// more. Admin only (PLAN.md §12 Step 5: team.list is an adminQuery).
export const list = adminQuery({
  args: { status: memberStatusValidator },
  returns: v.object({
    members: v.array(
      v.object({
        _id: v.id("members"),
        // null when the user has none (Convex Auth fields are optional).
        name: v.union(v.string(), v.null()),
        email: v.union(v.string(), v.null()),
        role: memberRoleValidator,
        status: memberStatusValidator,
        // null when unset. archived: readers treat it as unset; reactivating
        // a deactivated member clears it.
        primaryHome: v.union(
          v.null(),
          v.object({ _id: v.id("homes"), name: v.string(), archived: v.boolean() }),
        ),
        // The caller's own row, so the UI can label "You".
        isSelf: v.boolean(),
        // What an admin set (null = none).
        credentials: v.union(v.string(), v.null()),
        // Their title on signatures: credentials, else "DCW" (staff) or
        // "Administrator" (admins). lib/signatures.ts defaultSignerTitle.
        signerTitle: v.string(),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    // One past the cap tells whether there are more. Under truncation the
    // 500 returned are the oldest by creation (index order), then sorted by
    // name below; the newest members are the ones left out.
    const rows = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("status", args.status),
      )
      .take(MAX_LISTED_MEMBERS + 1);
    const members = rows.slice(0, MAX_LISTED_MEMBERS);

    // Few distinct homes; read each once.
    const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
    const result = [];
    for (const member of members) {
      const user = await ctx.db.get("users", member.userId);
      let home: Doc<"homes"> | null = null;
      if (member.primaryHomeId !== undefined) {
        if (!homes.has(member.primaryHomeId)) {
          homes.set(member.primaryHomeId, await ctx.db.get("homes", member.primaryHomeId));
        }
        home = homes.get(member.primaryHomeId) ?? null;
      }
      result.push({
        _id: member._id,
        name: user?.name ?? null,
        email: user?.email ?? null,
        role: member.role,
        status: member.status,
        primaryHome:
          home === null || home.orgId !== ctx.orgId
            ? null
            : { _id: home._id, name: home.name, archived: home.archivedAt !== undefined },
        isSelf: member._id === ctx.member._id,
        credentials: member.credentials ?? null,
        signerTitle: defaultSignerTitle(member),
      });
    }
    result.sort((a, b) => (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? ""));
    return { members: result, truncated: rows.length > MAX_LISTED_MEMBERS };
  },
});

// Changes an active member's role. Admin only. Demoting an admin (the
// caller included) needs another active admin. Unchanged role: no write, no
// audit row.
export const setRole = adminMutation({
  args: { memberId: v.id("members"), role: memberRoleValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    const target = await getOwnedMemberWithStatus(
      ctx,
      args.memberId,
      "active",
      "Reactivate this member before changing their role",
    );
    if (target.role === args.role) return null;
    if (args.role !== "admin") {
      await assertNotLastAdmin(ctx, target);
    }
    await ctx.db.patch("members", target._id, { role: args.role });
    await writeAudit(ctx, {
      action: "members.setRole",
      table: "members",
      docId: target._id,
      before: { role: target.role },
      after: { role: args.role },
    });
    return null;
  },
});

// Sets a member's credentials (their default signature title, ≤ 20, e.g.
// "DCW", "RN"); null or blank resets to the role default (DCW or
// Administrator). Admin only; any status. No
// change → no write. Audit names the field, not the value.
export const setCredentials = adminMutation({
  args: { memberId: v.id("members"), credentials: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const member = await getOwned(ctx, "members", args.memberId);
    const trimmed = args.credentials?.trim() ?? "";
    if (trimmed.length > CREDENTIALS_MAX) {
      throw appError("VALIDATION", `Keep it to ${CREDENTIALS_MAX} characters or fewer`, "credentials");
    }
    const next = trimmed === "" ? undefined : trimmed;
    if (next === member.credentials) return null;
    await ctx.db.patch("members", member._id, { credentials: next });
    await writeAudit(ctx, {
      action: "members.setCredentials",
      table: "members",
      docId: member._id,
      after: { memberId: member._id, changed: ["credentials"] },
    });
    return null;
  },
});

// Ends an active member's access to the org, immediately: requireMember
// refuses deactivated members on their next call, and reactive queries
// re-run. Keeps role and primary home for a later reactivate. Admin only;
// an admin may deactivate themselves while another active admin exists.
// Invites they sent stay valid (PLAN.md §11, Dec 20). Their shifts that
// haven't started become open shifts, each audited (PLAN.md §11, Dec 21),
// their pending shift requests are cancelled (Step 6c), and so is their
// pending time off (Step 7b).
// Time clock (Step 8a): a shift they already clocked in to stays theirs
// (skipped, never opened; the batches page past it by startsAt), and an
// open punch is flagged for an admin's check (missedClockOutAt now,
// reviewNeeded; audited with them as actor, via members.deactivate, no
// notices). punches.openOf tells the confirm dialog about it beforehand.
// Never refused for schedule size: the first OPEN_SHIFTS_BATCH are opened
// here and `openedShifts` says how many; `more: true` means the rest are
// being opened in scheduled batches right after (openShiftsOfDeactivated),
// so the UI can say "and more being opened".
export const deactivate = adminMutation({
  args: { memberId: v.id("members") },
  returns: v.object({ openedShifts: v.number(), more: v.boolean() }),
  handler: async (ctx, args) => {
    const target = await getOwnedMemberWithStatus(
      ctx,
      args.memberId,
      "active",
      "This member is already deactivated",
    );
    await assertNotLastAdmin(ctx, target);
    await ctx.db.patch("members", target._id, { status: "deactivated" });
    await writeAudit(ctx, {
      action: "members.deactivate",
      table: "members",
      docId: target._id,
      before: { role: target.role, status: target.status },
      after: { role: target.role, status: "deactivated" },
    });
    const since = Date.now();
    // Step 6c: their pending requests are cancelled first (opening their
    // shifts would otherwise approve their drops).
    await cancelPendingRequestsOf(ctx, target._id);
    // Step 7b: their pending time off is cancelled (no notices); approved
    // time off stays as history.
    await cancelPendingTimeOffOf(ctx, target._id);
    const { opened, more, nextAfter } = await openUpcomingShiftsOf(ctx, target._id, since);
    if (more) {
      await ctx.scheduler.runAfter(0, internal.members.openShiftsOfDeactivated, {
        orgId: ctx.orgId,
        memberId: target._id,
        actorId: ctx.member._id,
        since,
        after: nextAfter,
      });
    }
    // Step 8a: clocked in? Access ends anyway; the punch stays open and is
    // flagged for an admin to set the clock-out (no notices: the admin is
    // acting, the person has no access). Audited with the member as actor.
    const open = await openPunchOf(ctx, target._id);
    if (open !== null) {
      await flagMissedClockOut(
        { ...ctx, member: { _id: target._id } },
        open,
        since,
        "members.deactivate",
      );
    }
    return { openedShifts: opened, more };
  },
});

// Continues members.deactivate: opens the next batch of the member's shifts
// starting after `after` (the cursor; `since`, the deactivation, when a job
// queued before Step 8a has none), audited as `actorId` (the admin who
// deactivated), and schedules itself again while more remain. Stops if the
// member was reactivated meanwhile: their remaining shifts stay theirs.
export const openShiftsOfDeactivated = internalMutation({
  args: {
    orgId: v.id("orgs"),
    memberId: v.id("members"),
    actorId: v.id("members"),
    since: v.number(),
    after: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const member = await ctx.db.get("members", args.memberId);
    if (member === null || member.orgId !== args.orgId || member.status !== "deactivated") {
      return null;
    }
    const auditCtx = { ...ctx, orgId: args.orgId, member: { _id: args.actorId } };
    const { more, nextAfter } = await openUpcomingShiftsOf(auditCtx, member._id, args.since, args.after);
    if (more) {
      await ctx.scheduler.runAfter(0, internal.members.openShiftsOfDeactivated, {
        ...args,
        after: nextAfter,
      });
    }
    return null;
  },
});

// Gives a deactivated member access again with their previous role and
// primary home; the home is cleared if it has been archived since. Patches
// the existing row, never inserts. Also revokes any pending invite in this
// org for the member's email, so the Team page doesn't offer "Resend" to
// someone who is already a member. Admin only.
export const reactivate = adminMutation({
  args: { memberId: v.id("members") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const target = await getOwnedMemberWithStatus(
      ctx,
      args.memberId,
      "deactivated",
      "This member is already active",
    );

    let primaryHomeId: Id<"homes"> | undefined;
    if (target.primaryHomeId !== undefined) {
      const home = await ctx.db.get("homes", target.primaryHomeId);
      if (home !== null && home.orgId === ctx.orgId && home.archivedAt === undefined) {
        primaryHomeId = home._id;
      }
    }

    // Explicit undefined clears an archived primary home.
    await ctx.db.patch("members", target._id, { status: "active", primaryHomeId });
    await writeAudit(ctx, {
      action: "members.reactivate",
      table: "members",
      docId: target._id,
      before: {
        role: target.role,
        status: target.status,
        primaryHomeId: target.primaryHomeId,
      },
      after: { role: target.role, status: "active", primaryHomeId },
    });

    const user = await ctx.db.get("users", target.userId);
    const email = normalizeEmail(user?.email);
    if (email !== "") {
      const pending = await ctx.db
        .query("invites")
        .withIndex("by_orgId_and_email_and_status", (q) =>
          q.eq("orgId", ctx.orgId).eq("email", email).eq("status", "pending"),
        )
        .take(MAX_PENDING_INVITES_PER_EMAIL);
      for (const invite of pending) {
        await revokeInvite(ctx, invite, target._id);
      }
    }
    return null;
  },
});

// Sets or clears a member's primary home. Admin-only: primary home is an
// admin assignment, not a staff preference. The member must be active; the
// home must be active and in this org. Unchanged home (including clearing
// an already unset one): no write, no audit row.
export const setPrimaryHome = adminMutation({
  args: {
    memberId: v.id("members"),
    homeId: v.optional(v.id("homes")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const target = await getOwned(ctx, "members", args.memberId);
    if (target.status !== "active") {
      throw appError(
        "CONFLICT",
        "Cannot set a primary home for a deactivated member",
      );
    }
    if (args.homeId === target.primaryHomeId) return null;
    if (args.homeId !== undefined) {
      const home = await getOwned(ctx, "homes", args.homeId);
      if (home.archivedAt !== undefined) {
        throw appError("VALIDATION", "That home is archived", "primaryHomeId");
      }
    }
    await ctx.db.patch("members", target._id, { primaryHomeId: args.homeId });
    await writeAudit(ctx, {
      action: "members.setPrimaryHome",
      table: "members",
      docId: target._id,
      before: { primaryHomeId: target.primaryHomeId },
      after: { primaryHomeId: args.homeId },
    });
    return null;
  },
});
