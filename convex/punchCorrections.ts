import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { adminMutation, getOwned, orgMutation, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { spendMemberLimit, STAFF_REQUEST_LIMIT_MESSAGE } from "./lib/rateLimits";
import { createNotifications, type NewNotice } from "./lib/notifications";
import { applyPunchEdit, correctionSnapshot, findOverlappingPunch, noticeFixDecided } from "./lib/punchEdits";
import { punchMatches, shiftOf } from "./lib/punches";
import {
  MAX_PENDING_FIXES_PER_MEMBER,
  MAX_PUNCH_EDITS,
  PUNCH_NOTE_MAX,
  cleanPunchNote,
  formatPunchRange,
  nonVoidEditCount,
  validatePunchTimes,
} from "./lib/punchRules";
import { correctionStatusValidator, fixTimesValidator } from "./lib/validators";

// Staff "Ask for a fix" (Step 8b, docs/step-8-phase0-domain-model.md §4.3,
// §5.6): a member asks an admin to change the times of one of their own
// closed punches; staff never edit punches directly. An admin approves
// (the change goes through the same path as Edit punch, with a note) or
// denies. A fix never expires; an admin's direct edit or void closes it
// (lib/punchEdits.ts closePendingFix). The reason is admins only: never
// audited, notified or emailed, and not returned to staff. Fixes are never
// deleted. Another member's fix asked for by staff → NOT_FOUND.

// Admins told about a new fix request.
const MAX_ADMINS_NOTIFIED = 50;

// "Your requests": recent answered fixes shown after the pending ones.
const RECENT_LIMIT = 20;

const ANSWERED = "This request was already answered.";

// The member's optional reason, trimmed: at most 200 (VALIDATION, field
// reason); blank is none.
function cleanReason(reason: string | undefined): string | undefined {
  const trimmed = reason?.trim() ?? "";
  if (trimmed.length > PUNCH_NOTE_MAX) {
    throw appError("VALIDATION", `Keep the reason to ${PUNCH_NOTE_MAX} characters or fewer`, "reason");
  }
  return trimmed === "" ? undefined : trimmed;
}

// Ask for a fix (§5.6). Any active member, on their own closed punch that
// isn't waiting for review and has no pending fix. The times are UTC ms
// (the form resolves the home zone and the fall-back choice) and must
// differ from the punch's, still match its shift (if it has one), and not
// overlap their other punches: the checks approval would make, in staff
// words. Nothing about the punch changes. Tells active admins other than
// the caller (≤ 50, in-app; never the reason). Audit with hasReason.
// Errors: NOT_FOUND (another's punch); CONFLICT not closed ("Clock out
// first", or removed), "Your admin is already checking this one."
// (reviewNeeded), at the edit cap, already asked about, an overlap, or 20
// pending; VALIDATION clockInAt / clockOutAt / reason, "Change a time
// first.", outside the shift; RATE_LIMITED past the shared staffRequest
// limit (lib/rateLimits.ts).
export const request = orgMutation({
  args: {
    punchId: v.id("punches"),
    clockInAt: v.number(),
    clockOutAt: v.number(),
    reason: v.optional(v.string()),
  },
  returns: v.object({ correctionId: v.id("punchCorrections") }),
  handler: async (ctx, args) => {
    await spendMemberLimit(ctx, "staffRequest", ctx.member._id, STAFF_REQUEST_LIMIT_MESSAGE);
    const punch = await getOwned(ctx, "punches", args.punchId);
    if (punch.memberId !== ctx.member._id) throw appError("NOT_FOUND", "Not found");
    if (punch.status === "open") throw appError("CONFLICT", "Clock out first, then ask for a fix.");
    if (punch.status === "voided" || punch.clockOutAt === undefined) {
      throw appError("CONFLICT", "This clock-in was removed by an admin.");
    }
    if (punch.reviewNeeded === true) throw appError("CONFLICT", "Your admin is already checking this one.");
    if (nonVoidEditCount(punch.edits) >= MAX_PUNCH_EDITS) {
      throw appError("CONFLICT", "This one can't be changed here any more. Talk to your admin.");
    }
    const pendingHere = await ctx.db
      .query("punchCorrections")
      .withIndex("by_punchId_and_status", (q) => q.eq("punchId", punch._id).eq("status", "pending"))
      .first();
    if (pendingHere !== null) throw appError("CONFLICT", "You already asked to fix this one.");
    if (args.clockInAt === punch.clockInAt && args.clockOutAt === punch.clockOutAt) {
      throw appError("VALIDATION", "Change a time first.");
    }
    const now = Date.now();
    const requested = { clockInAt: args.clockInAt, clockOutAt: args.clockOutAt };
    const problem = validatePunchTimes(requested, now);
    if (problem !== null) throw appError("VALIDATION", problem.message, problem.field);
    const reason = cleanReason(args.reason);
    const shift = await shiftOf(ctx, punch);
    if (shift !== null && !punchMatches(requested, shift.startsAt, shift.endsAt, now)) {
      throw appError("VALIDATION", "Those times are outside your shift. Tell your admin instead.");
    }
    const other = await findOverlappingPunch(ctx, ctx.member._id, args.clockInAt, args.clockOutAt, punch._id);
    if (other !== null) {
      const home = await ctx.db.get("homes", other.homeId);
      const when =
        home === null ? "" : ` at ${home.name} (${formatPunchRange(other.clockInAt, other.clockOutAt, home.timezone)})`;
      throw appError("CONFLICT", `Those times overlap your clock-in${when}. Tell your admin instead.`);
    }
    const pending = await ctx.db
      .query("punchCorrections")
      .withIndex("by_memberId_and_status", (q) => q.eq("memberId", ctx.member._id).eq("status", "pending"))
      .take(MAX_PENDING_FIXES_PER_MEMBER);
    if (pending.length >= MAX_PENDING_FIXES_PER_MEMBER) {
      throw appError(
        "CONFLICT",
        `You have ${MAX_PENDING_FIXES_PER_MEMBER} fixes waiting. Wait for your admin to answer some first.`,
      );
    }

    const fields = {
      orgId: ctx.orgId,
      memberId: ctx.member._id,
      punchId: punch._id,
      homeId: punch.homeId,
      kind: "fix" as const,
      status: "pending" as const,
      punchBefore: { clockInAt: punch.clockInAt, clockOutAt: punch.clockOutAt },
      requested: { clockInAt: args.clockInAt, clockOutAt: args.clockOutAt },
      ...(reason === undefined ? {} : { reason }),
    };
    const correctionId = await ctx.db.insert("punchCorrections", fields);
    await writeAudit(ctx, {
      action: "punchCorrections.request",
      table: "punchCorrections",
      docId: correctionId,
      after: correctionSnapshot({ _id: correctionId, _creationTime: 0, ...fields }),
    });
    const admins = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_role_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("role", "admin").eq("status", "active"),
      )
      .take(MAX_ADMINS_NOTIFIED);
    const notices: NewNotice[] = admins
      .filter((admin) => admin._id !== ctx.member._id)
      .map((admin) => ({
        kind: "correctionRequested",
        memberId: admin._id,
        homeId: punch.homeId,
        correctionId,
        subjectId: ctx.member._id,
        clockInAt: punch.clockInAt,
        email: false,
      }));
    await createNotifications(ctx, notices);
    return { correctionId };
  },
});

// The requester's own fix: NOT_FOUND for anyone else's.
async function getMyFix(
  ctx: Parameters<typeof getOwned>[0] & { member: Doc<"members"> },
  correctionId: Id<"punchCorrections">,
): Promise<Doc<"punchCorrections">> {
  const fix = await getOwned(ctx, "punchCorrections", correctionId);
  if (fix.memberId !== ctx.member._id) throw appError("NOT_FOUND", "Not found");
  return fix;
}

// Cancels the caller's own pending fix. Audited; no notice. Errors:
// NOT_FOUND (another's); CONFLICT when no longer pending.
export const cancel = orgMutation({
  args: { correctionId: v.id("punchCorrections") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const fix = await getMyFix(ctx, args.correctionId);
    if (fix.status !== "pending") throw appError("CONFLICT", ANSWERED);
    const patch = { status: "cancelled" as const, decidedAt: Date.now() };
    await ctx.db.patch("punchCorrections", fix._id, patch);
    await writeAudit(ctx, {
      action: "punchCorrections.cancel",
      table: "punchCorrections",
      docId: fix._id,
      before: correctionSnapshot(fix),
      after: correctionSnapshot({ ...fix, ...patch }),
    });
    return null;
  },
});

// Approves a pending fix (§5.6). Admin only, with a note; the requester
// may since have been deactivated. clockInAt / clockOutAt: the admin's
// "Change times" (More options), each defaulting to the requested time.
// The punch must not be voided and still have the times it had when asked
// (else CONFLICT "This punch changed since. Review it again."). The change
// goes through Edit punch's path (lib/punchEdits.ts applyPunchEdit, action
// approveFix with the fix's id: same checks, a punches.edit audit row),
// keeping the punch's home and shift. The fix becomes approved (`applied`
// set when the admin's times differ from the request); audited; the
// requester is told (correctionDecided approved / changed). Errors:
// NOT_FOUND; CONFLICT already answered, punch changed, the times not
// matching the punch's shift ("Use Edit punch to unlink it."), the edit
// cap, an overlap; VALIDATION clockInAt / clockOutAt / note, "Nothing
// changed.".
export const approve = adminMutation({
  args: {
    correctionId: v.id("punchCorrections"),
    clockInAt: v.optional(v.number()),
    clockOutAt: v.optional(v.number()),
    note: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const fix = await getOwned(ctx, "punchCorrections", args.correctionId);
    if (fix.status !== "pending") throw appError("CONFLICT", ANSWERED);
    const punch = await getOwned(ctx, "punches", fix.punchId);
    if (
      punch.status !== "closed" ||
      punch.clockInAt !== fix.punchBefore.clockInAt ||
      punch.clockOutAt !== fix.punchBefore.clockOutAt
    ) {
      throw appError("CONFLICT", "This punch changed since. Review it again.");
    }
    const note = cleanPunchNote(args.note);
    const times = {
      clockInAt: args.clockInAt ?? fix.requested.clockInAt,
      clockOutAt: args.clockOutAt ?? fix.requested.clockOutAt,
    };
    const shift = await shiftOf(ctx, punch);
    if (shift !== null && !punchMatches(times, shift.startsAt, shift.endsAt, now)) {
      throw appError("CONFLICT", "These times don't match the shift. Use Edit punch to unlink it.");
    }
    const changed = times.clockInAt !== fix.requested.clockInAt || times.clockOutAt !== fix.requested.clockOutAt;
    const patch = {
      status: "approved" as const,
      decidedBy: ctx.member._id,
      decidedAt: now,
      ...(changed ? { applied: times } : {}),
    };
    // Marked approved first; applyPunchEdit doesn't touch fixes, and a
    // throw from it rolls this back too.
    await ctx.db.patch("punchCorrections", fix._id, patch);
    await applyPunchEdit(
      ctx,
      punch,
      { ...times, homeId: punch.homeId, shiftId: punch.shiftId ?? null },
      { action: "approveFix", note, correctionId: fix._id },
      now,
    );
    await writeAudit(ctx, {
      action: "punchCorrections.approve",
      table: "punchCorrections",
      docId: fix._id,
      before: correctionSnapshot(fix),
      after: { ...correctionSnapshot({ ...fix, ...patch }), hasNote: true },
    });
    await noticeFixDecided(ctx, fix, changed ? "changed" : "approved", times);
    return null;
  },
});

// Denies a pending fix. Admin only; the punch is unchanged. Audited; the
// requester is told (correctionDecided denied). Errors: NOT_FOUND;
// CONFLICT when no longer pending.
export const deny = adminMutation({
  args: { correctionId: v.id("punchCorrections") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const fix = await getOwned(ctx, "punchCorrections", args.correctionId);
    if (fix.status !== "pending") throw appError("CONFLICT", ANSWERED);
    const patch = { status: "denied" as const, decidedBy: ctx.member._id, decidedAt: Date.now() };
    await ctx.db.patch("punchCorrections", fix._id, patch);
    await writeAudit(ctx, {
      action: "punchCorrections.deny",
      table: "punchCorrections",
      docId: fix._id,
      before: correctionSnapshot(fix),
      after: correctionSnapshot({ ...fix, ...patch }),
    });
    await noticeFixDecided(ctx, fix, "denied", fix.punchBefore);
    return null;
  },
});

const fixView = v.object({
  _id: v.id("punchCorrections"),
  punchId: v.id("punches"),
  homeName: v.string(),
  timezone: v.string(),
  status: correctionStatusValidator,
  punchBefore: fixTimesValidator,
  requested: fixTimesValidator,
  // The admin's times when they approved with changes.
  applied: v.union(fixTimesValidator, v.null()),
  closedBecause: v.union(v.literal("punchEdited"), v.literal("punchVoided"), v.null()),
  createdAt: v.number(),
  decidedAt: v.union(v.number(), v.null()),
});

// "Your requests" (§5.6): the caller's pending fixes (oldest first; My
// hours shows "Waiting for admin" on those punches) and their 20 most
// recent answered ones (newest first). Any member, their own. No reason,
// note or admin names.
export const mine = orgQuery({
  args: {},
  returns: v.object({ pending: v.array(fixView), recent: v.array(fixView) }),
  handler: async (ctx) => {
    const pending = await ctx.db
      .query("punchCorrections")
      .withIndex("by_memberId_and_status", (q) => q.eq("memberId", ctx.member._id).eq("status", "pending"))
      .take(MAX_PENDING_FIXES_PER_MEMBER);
    // At most 20 rows are pending in all, so the newest 40 hold the 20 most
    // recent answered ones (or every answered one there is).
    const newest = await ctx.db
      .query("punchCorrections")
      .withIndex("by_memberId", (q) => q.eq("memberId", ctx.member._id))
      .order("desc")
      .take(MAX_PENDING_FIXES_PER_MEMBER + RECENT_LIMIT);
    const homes = new Map<Id<"homes">, Doc<"homes">>();
    const view = async (fix: Doc<"punchCorrections">) => {
      if (!homes.has(fix.homeId)) homes.set(fix.homeId, await getOwned(ctx, "homes", fix.homeId));
      const home = homes.get(fix.homeId)!;
      return {
        _id: fix._id,
        punchId: fix.punchId,
        homeName: home.name,
        timezone: home.timezone,
        status: fix.status,
        punchBefore: fix.punchBefore,
        requested: fix.requested,
        applied: fix.applied ?? null,
        closedBecause: fix.closedBecause ?? null,
        createdAt: fix._creationTime,
        decidedAt: fix.decidedAt ?? null,
      };
    };
    const recent = newest.filter((f) => f.orgId === ctx.orgId && f.status !== "pending").slice(0, RECENT_LIMIT);
    return {
      pending: await Promise.all(pending.filter((f) => f.orgId === ctx.orgId).map(view)),
      recent: await Promise.all(recent.map(view)),
    };
  },
});
