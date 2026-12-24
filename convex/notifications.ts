import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
// internalMutation only for sendEmails, the scheduled email run: it has no
// caller, so no org wrapper applies. Everything else here is wrapped.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type QueryCtx } from "./_generated/server";
import { getOwned, orgMutation, orgQuery } from "./lib/access";
import {
  sendPunchEmail,
  sendScheduleEmail,
  sendTimeOffEmail,
  type PunchEmail,
  type ScheduleEmail,
  type TimeOffEmail,
} from "./lib/email";
import { normalizeEmail } from "./lib/emailAddress";
import { appError } from "./lib/errors";
import { localDateString, weekBounds } from "./lib/localTime";
import {
  noticeLink,
  noticeText,
  noticeWeekDate,
  punchNoticeText,
  timeOffNoticeText,
  type NoticeFields,
  type PunchNoticeFields,
  type TimeOffNoticeFields,
} from "./lib/notificationText";
import { formatTimeOff } from "./lib/timeOffRules";

// A member's own in-app notifications (Step 6b). Every function here acts
// only on the caller's member row in ctx.orgId; nobody, admins included,
// reads or marks someone else's.
//
// Read state is the member's own inbox state, not org data, so marking read
// writes no audit row (the shift change that created the notification is
// audited, with who was notified).

// Rows notifications.list returns. Older ones stay stored; paging is later.
const LIST_LIMIT = 50;

// The unread badge counts this far, then shows "99+".
const UNREAD_CAP = 99;

// Unread rows markAllRead clears per call; `more` says to call again.
const MARK_ALL_BATCH = 500;

// Notifications emailed per sendEmails run; the rest go to a scheduled
// continuation. Each costs ~6 reads, one bounded shift range, two rate
// limiter calls and one Resend enqueue (~3 component writes), so a run stays
// far inside one mutation's limits.
const EMAIL_BATCH = 25;

// Shifts one digest lists. A member's shifts never overlap, so a week at
// one home rarely holds more than 7-14.
const DIGEST_SHIFT_CAP = 50;

const noticeKindValidator = v.union(
  v.literal("shiftsPublished"),
  v.literal("shiftAssigned"),
  v.literal("shiftChanged"),
  v.literal("shiftRemoved"),
  v.literal("requestDecided"),
  v.literal("dropRequested"),
  v.literal("timeOffRequested"),
  v.literal("timeOffCancelled"),
  v.literal("timeOffDecided"),
  v.literal("missedClockOut"),
  v.literal("missedClockOutAlert"),
  v.literal("punchEdited"),
  v.literal("correctionRequested"),
  v.literal("correctionDecided"),
);

// The caller's newest 50 notifications, newest first, as screen-ready text
// (shift kinds in the home's time zone, time-off kinds in the request's
// own). `href` is where a tap goes, a path under the site
// (lib/notificationText.ts noticeLink): My shifts on the notice's week for
// the member's shift kinds, /<slug>/my-shifts/time-off for timeOffDecided,
// the Requests inbox (/<slug>/dash/requests) for admin kinds. `opens` and
// `weekDate` are the older form of the same thing, kept for current
// clients: "myShifts" -> /[orgSlug]/my-shifts?week=<weekDate> (for
// timeOffDecided, the week the time off starts), "requests" -> the
// Requests inbox (dropRequested, timeOffRequested, timeOffCancelled).
// Punch kinds (Step 8a missedClockOut, missedClockOutAlert; Step 8b
// punchEdited, correctionRequested, correctionDecided) have no `opens`:
// clients navigate by `href` only (PLAN §12 drops `opens` once the bell
// uses href everywhere). Any member.
export const list = orgQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("notifications"),
      kind: noticeKindValidator,
      title: v.string(),
      body: v.string(),
      read: v.boolean(),
      createdAt: v.number(),
      weekDate: v.string(),
      opens: v.optional(v.union(v.literal("myShifts"), v.literal("requests"))),
      href: v.string(),
    }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_memberId", (q) => q.eq("memberId", ctx.member._id))
      .order("desc")
      .take(LIST_LIMIT);
    // Few distinct homes, requesters and requests; read each once.
    const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
    const names = new Map<Id<"members">, string | null>();
    const timeOffRows = new Map<Id<"timeOff">, Doc<"timeOff"> | null>();
    const nameOf = async (memberId: Id<"members">) => {
      if (!names.has(memberId)) names.set(memberId, await memberName(ctx, memberId));
      return names.get(memberId) ?? null;
    };
    const slug = ctx.org.slug;
    const result = [];
    for (const row of rows) {
      if (row.orgId !== ctx.orgId) continue;
      const common = {
        _id: row._id,
        kind: row.kind,
        read: row.readAt !== undefined,
        createdAt: row._creationTime,
      };
      // Time-off kinds: no home; the words come from the request row.
      if ("timeOffId" in row) {
        if (!timeOffRows.has(row.timeOffId)) {
          timeOffRows.set(row.timeOffId, await ctx.db.get("timeOff", row.timeOffId));
        }
        const request = timeOffRows.get(row.timeOffId);
        // Time-off rows are never deleted; fail closed on anything else.
        if (request === null || request === undefined || request.orgId !== ctx.orgId) continue;
        // The year shows when it isn't the year the notice was sent.
        const when = formatTimeOff(request, row._creationTime);
        const fields: TimeOffNoticeFields =
          row.kind === "timeOffDecided"
            ? {
                kind: row.kind,
                outcome: row.outcome,
                openedShiftCount: row.openedShiftCount,
                keptShiftCount: row.keptShiftCount,
                cancelledClaimCount: row.cancelledClaimCount,
                when,
              }
            : { kind: row.kind, requesterName: await nameOf(request.memberId), when };
        result.push({
          ...common,
          ...timeOffNoticeText(fields),
          weekDate: request.startDate,
          opens: row.kind === "timeOffDecided" ? ("myShifts" as const) : ("requests" as const),
          href: noticeLink({ kind: row.kind }, slug),
        });
        continue;
      }
      if (!homes.has(row.homeId)) homes.set(row.homeId, await ctx.db.get("homes", row.homeId));
      const home = homes.get(row.homeId);
      // Homes are never deleted; fail closed on anything unexpected.
      if (home === null || home === undefined || home.orgId !== ctx.orgId) continue;
      // Punch kinds (Steps 8a, 8b): the clock-in's local date; href only.
      if ("punchId" in row || "correctionId" in row) {
        let fields: PunchNoticeFields;
        switch (row.kind) {
          case "missedClockOut":
            fields = { kind: row.kind, clockInAt: row.clockInAt };
            break;
          case "missedClockOutAlert":
            fields = {
              kind: row.kind,
              subjectName: await nameOf(row.subjectId),
              clockInAt: row.clockInAt,
              shiftEndsAt: row.shiftEndsAt,
            };
            break;
          case "punchEdited":
            fields = { kind: row.kind, action: row.action, clockInAt: row.clockInAt, clockOutAt: row.clockOutAt };
            break;
          case "correctionRequested":
            fields = { kind: row.kind, subjectName: await nameOf(row.subjectId), clockInAt: row.clockInAt };
            break;
          case "correctionDecided":
            fields = { kind: row.kind, outcome: row.outcome, clockInAt: row.clockInAt, clockOutAt: row.clockOutAt };
            break;
        }
        const weekDate = localDateString(row.clockInAt, home.timezone);
        result.push({
          ...common,
          ...punchNoticeText(fields, home),
          weekDate,
          href:
            row.kind === "punchEdited" || row.kind === "correctionDecided"
              ? noticeLink({ kind: row.kind, weekDate }, slug)
              : noticeLink({ kind: row.kind }, slug),
        });
        continue;
      }
      const fields: NoticeFields =
        row.kind === "dropRequested"
          ? {
              kind: row.kind,
              requesterName: await nameOf(row.requesterId),
              startsAt: row.startsAt,
              endsAt: row.endsAt,
            }
          : row;
      const weekDate = noticeWeekDate(fields, home.timezone);
      result.push({
        ...common,
        ...noticeText(fields, home),
        weekDate,
        opens: row.kind === "dropRequested" ? ("requests" as const) : ("myShifts" as const),
        href:
          row.kind === "dropRequested"
            ? noticeLink({ kind: row.kind }, slug)
            : noticeLink({ kind: row.kind, weekDate }, slug),
      });
    }
    return result;
  },
});

// A member's display name, or null (another org's member reads as null).
async function memberName(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  memberId: Id<"members">,
): Promise<string | null> {
  const member = await ctx.db.get("members", memberId);
  if (member === null || member.orgId !== ctx.orgId) return null;
  return (await ctx.db.get("users", member.userId))?.name ?? null;
}

// The caller's unread count for the badge, at most 99; `more` is true past
// that ("99+"). Any member.
export const unreadCount = orgQuery({
  args: {},
  returns: v.object({ count: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_memberId_and_readAt", (q) =>
        q.eq("memberId", ctx.member._id).eq("readAt", undefined),
      )
      .take(UNREAD_CAP + 1);
    return { count: Math.min(unread.length, UNREAD_CAP), more: unread.length > UNREAD_CAP };
  },
});

// getOwned, plus it must be the caller's own: another member's notification
// is NOT_FOUND, exactly like another org's, so ids can't be probed.
async function getMine(
  ctx: QueryCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  notificationId: Id<"notifications">,
): Promise<Doc<"notifications">> {
  const row = await getOwned(ctx, "notifications", notificationId);
  if (row.memberId !== ctx.member._id) {
    // The same error getOwned throws for another org's row.
    throw appError("NOT_FOUND", "Not found");
  }
  return row;
}

// Marks one of the caller's notifications read. Already read: no write.
// NOT_FOUND for another member's or another org's. Any member.
export const markRead = orgMutation({
  args: { notificationId: v.id("notifications") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await getMine(ctx, args.notificationId);
    if (row.readAt === undefined) {
      await ctx.db.patch("notifications", row._id, { readAt: Date.now() });
    }
    return null;
  },
});

// Marks up to 500 of the caller's unread notifications read. `more` is true
// when unread ones remain (call again). Any member.
export const markAllRead = orgMutation({
  args: {},
  returns: v.object({ marked: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_memberId_and_readAt", (q) =>
        q.eq("memberId", ctx.member._id).eq("readAt", undefined),
      )
      .take(MARK_ALL_BATCH + 1);
    const batch = unread.slice(0, MARK_ALL_BATCH);
    const now = Date.now();
    for (const row of batch) {
      await ctx.db.patch("notifications", row._id, { readAt: now });
    }
    return { marked: batch.length, more: unread.length > MARK_ALL_BATCH };
  },
});

// Emails the given notifications, EMAIL_BATCH per run, scheduling itself for
// the rest. Scheduled by lib/notifications.ts after the change commits, so
// a publish digest lists the member's published shifts as they are now.
// Each one is skipped (never retried) unless, at send time, the member is
// still active, the org approved, and the user has a verified email. A
// digest lists only shifts that haven't ended, and is skipped when none are
// left. Time-off emails (Step 7b): a request is emailed to admins only
// while it is still pending and hasn't ended; an admin's cancellation only
// while the time off hasn't ended; an expiry never. A missed clock-out
// (Step 8a) only while the punch is still open; the admins' alert never.
// Sending rules (deliverability, rate limits, idempotency key) are in
// lib/email.ts sendScheduleEmail. Never prints a note or resident data.
export const sendEmails = internalMutation({
  args: { notificationIds: v.array(v.id("notifications")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const batch = args.notificationIds.slice(0, EMAIL_BATCH);
    const rest = args.notificationIds.slice(EMAIL_BATCH);
    const now = Date.now();
    for (const notificationId of batch) {
      const email = await scheduleEmailFor(ctx, notificationId, now);
      if (email === null) continue;
      // The rate limiter and Resend calls are component subtransactions: a
      // throw rolls back only that row's component writes, so one bad row
      // can't undo the batch's other sends. This mutation writes nothing
      // else per row.
      try {
        if (email.kind === "timeOff") await sendTimeOffEmail(ctx, email);
        else if (email.kind === "missedClockOut") await sendPunchEmail(ctx, email);
        else await sendScheduleEmail(ctx, email);
      } catch (error) {
        // The error's name only: its message or data can carry the address.
        const name = error instanceof Error ? error.name : "unknown";
        console.error(`Schedule email for notification ${notificationId} failed: ${name}`);
      }
    }
    if (rest.length > 0) {
      await ctx.scheduler.runAfter(0, internal.notifications.sendEmails, { notificationIds: rest });
    }
    return null;
  },
});

// The email for one notification, or null when it shouldn't be sent (see
// sendEmails).
async function scheduleEmailFor(
  ctx: QueryCtx,
  notificationId: Id<"notifications">,
  now: number,
): Promise<ScheduleEmail | TimeOffEmail | PunchEmail | null> {
  const row = await ctx.db.get("notifications", notificationId);
  if (row === null) return null;
  const member = await ctx.db.get("members", row.memberId);
  if (member === null || member.orgId !== row.orgId || member.status !== "active") return null;
  const org = await ctx.db.get("orgs", row.orgId);
  if (org === null || org.status !== "approved") return null;
  const user = await ctx.db.get("users", member.userId);
  if (user?.email === undefined || user.emailVerificationTime === undefined) return null;
  if ("timeOffId" in row) {
    const request = await ctx.db.get("timeOff", row.timeOffId);
    if (request === null || request.orgId !== row.orgId) return null;
    const ended = request.endsAt <= now;
    if (row.kind === "timeOffRequested" && (ended || request.status !== "pending")) return null;
    if (row.kind === "timeOffDecided" && row.outcome === "expired") return null;
    if (row.kind === "timeOffDecided" && row.outcome === "cancelled" && ended) return null;
    const when = formatTimeOff(request, now);
    let requesterName: string | null = null;
    if (row.kind !== "timeOffDecided") {
      const requester = await ctx.db.get("members", request.memberId);
      requesterName =
        requester === null ? null : ((await ctx.db.get("users", requester.userId))?.name ?? null);
    }
    return {
      kind: "timeOff",
      orgId: row.orgId,
      orgSlug: org.slug,
      memberId: member._id,
      to: normalizeEmail(user.email),
      notificationId: row._id,
      notice:
        row.kind === "timeOffDecided"
          ? {
              kind: row.kind,
              outcome: row.outcome,
              openedShiftCount: row.openedShiftCount,
              keptShiftCount: row.keptShiftCount,
              cancelledClaimCount: row.cancelledClaimCount,
              when,
            }
          : { kind: row.kind, requesterName, when },
    };
  }
  const home = await ctx.db.get("homes", row.homeId);
  if (home === null || home.orgId !== row.orgId) return null;
  // Admin drop notices are in-app only (never created with email: true).
  if (row.kind === "dropRequested") return null;
  // Only missedClockOut is ever emailed (8b punch notices are in-app only).
  if ("correctionId" in row) return null;
  if ("punchId" in row) {
    if (row.kind !== "missedClockOut") return null;
    const punch = await ctx.db.get("punches", row.punchId);
    if (punch === null || punch.orgId !== row.orgId || punch.status !== "open") return null;
    return {
      kind: row.kind,
      orgId: row.orgId,
      orgSlug: org.slug,
      memberId: member._id,
      to: normalizeEmail(user.email),
      home: { name: home.name, timezone: home.timezone },
      notificationId: row._id,
      clockInAt: row.clockInAt,
    };
  }

  const common = {
    orgId: row.orgId,
    orgSlug: org.slug,
    memberId: member._id,
    to: normalizeEmail(user.email),
    home: { name: home.name, timezone: home.timezone },
    notificationId: row._id,
  };
  if (row.kind === "requestDecided") {
    return {
      ...common,
      kind: row.kind,
      requestKind: row.requestKind,
      outcome: row.outcome,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      weekDate: noticeWeekDate(row, home.timezone),
    };
  }
  if (row.kind !== "shiftsPublished") {
    return {
      ...common,
      kind: row.kind,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      weekDate: noticeWeekDate(row, home.timezone),
    };
  }
  // The index is per member, so the home (and status) are filtered here. A
  // member's shifts never overlap, so one week across all their homes holds
  // only a handful of rows; DIGEST_SHIFT_CAP bounds the read regardless.
  const bounds = weekBounds(row.weekStartDate, home.timezone);
  const shifts = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q.eq("memberId", member._id).gte("startsAt", bounds[0]).lt("startsAt", bounds[7]),
    )
    .take(DIGEST_SHIFT_CAP);
  const upcoming = shifts.filter(
    (s) =>
      s.orgId === row.orgId &&
      s.homeId === home._id &&
      s.status === "published" &&
      s.endsAt > now,
  );
  if (upcoming.length === 0) return null;
  return {
    ...common,
    kind: row.kind,
    weekStartDate: row.weekStartDate,
    shifts: upcoming.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
  };
}
