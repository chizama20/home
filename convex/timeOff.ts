import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
// internalMutation only for expire, scheduled at each request's endsAt: it
// has no caller, so no org wrapper applies. It re-reads the request and acts
// only on one still pending whose time has passed.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned, orgMutation, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { coverageGaps } from "./lib/coverage";
import { appError } from "./lib/errors";
import { spendMemberLimit, STAFF_REQUEST_LIMIT_MESSAGE } from "./lib/rateLimits";
import { addLocalDays, localDateString } from "./lib/localTime";
import { findMemberZone, memberZone } from "./lib/memberZone";
import { CHANGE_EMAIL_WINDOW_MS } from "./lib/notificationRules";
import { createNotifications, isNotifiable, type NewNotice } from "./lib/notifications";
import { TIME_OFF_NOTE_MAX } from "./lib/requestRules";
import { formatShiftWhen } from "./lib/shiftFormat";
import { closeRequest, pendingRequestsOf } from "./lib/shiftRequests";
import { SHIFT_LOOKBACK_MS } from "./lib/shiftRules";
import { unassignShift } from "./lib/shifts";
import {
  affectedShiftsOf,
  closeTimeOff,
  overlappingTimeOff,
  timeOffFields,
  timeOffSnapshot,
  timeOffView as toView,
} from "./lib/timeOff";
import {
  MAX_DAYS_AHEAD,
  MAX_LIVE_TIME_OFF_PER_MEMBER,
  formatTimeOff,
  resolveTimeOff,
  type TimeOffInput,
} from "./lib/timeOffRules";
import { shiftStatusValidator } from "./lib/validators";

// Time-off requests (Step 7b, docs/step-7-phase0-domain-model.md §3.2, §4.2,
// §5.2, §5.4; PLAN.md §11 Dec 22). Any active member asks for time off for
// themselves (admins included; admins can't enter it for others in v1). An
// admin approves or denies. A request still pending at its end becomes
// "expired" (expire, scheduled at insert). Approving opens the requester's
// overlapping shifts that haven't started, unless "Keep assigned". Notes
// are shown to admins and the requester only: never notified, emailed or
// audited. Staff asking about another member's request get NOT_FOUND.

// Active admins told about a request or a staff cancellation.
const MAX_ADMINS_NOTIFIED = 50;

// Shifts one approval may open (≈850 writes at most, far under 16,000).
const MAX_APPROVE_SHIFTS = 200;

// Shifts read for the coverage check, across all homes; running out sets
// truncated.
const COVERAGE_BUDGET = 2000;

// "My time off": closed requests read for `recent`.
const RECENT_SCAN = 50;
const RECENT_LIMIT = 20;

const NOT_WAITING = "This request is no longer waiting for an answer.";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };
type MemberCtx = OrgCtx & { member: Doc<"members"> };

async function memberName(ctx: OrgCtx, memberId: Id<"members">): Promise<string | null> {
  const member = await ctx.db.get("members", memberId);
  if (member === null || member.orgId !== ctx.orgId) return null;
  return (await ctx.db.get("users", member.userId))?.name ?? null;
}

// The org's active admins other than the caller, for a notice.
async function adminsToNotify(ctx: MemberCtx): Promise<Id<"members">[]> {
  const admins = await ctx.db
    .query("members")
    .withIndex("by_orgId_and_role_and_status", (q) =>
      q.eq("orgId", ctx.orgId).eq("role", "admin").eq("status", "active"),
    )
    .take(MAX_ADMINS_NOTIFIED);
  return admins.filter((a) => a._id !== ctx.member._id).map((a) => a._id);
}

// Trimmed note, or undefined when blank; VALIDATION (field note) when long.
function cleanNote(note: string | undefined): string | undefined {
  const trimmed = note?.trim();
  if (trimmed === undefined || trimmed === "") return undefined;
  if (trimmed.length > TIME_OFF_NOTE_MAX) {
    throw appError("VALIDATION", `Keep the note under ${TIME_OFF_NOTE_MAX} characters`, "note");
  }
  return trimmed;
}

// The form's fields as a TimeOffInput: specific hours need both times;
// whole days take none.
function toInput(args: {
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
}): TimeOffInput {
  if (args.allDay) {
    if (args.startTime !== undefined) {
      throw appError("VALIDATION", "Whole days don't take a start time", "startTime");
    }
    if (args.endTime !== undefined) {
      throw appError("VALIDATION", "Whole days don't take an end time", "endTime");
    }
    return { allDay: true, startDate: args.startDate, endDate: args.endDate };
  }
  if (args.startTime === undefined) {
    throw appError("VALIDATION", "Enter a start time", "startTime");
  }
  if (args.endTime === undefined) throw appError("VALIDATION", "Enter an end time", "endTime");
  return {
    allDay: false,
    startDate: args.startDate,
    startTime: args.startTime,
    endDate: args.endDate,
    endTime: args.endTime,
  };
}

// Not-ended pending plus approved requests of `memberId` (M6), counted up
// to MAX_LIVE_TIME_OFF_PER_MEMBER + 1: every pending one still running,
// the approved ones starting after `now`, plus the latest approved one
// starting before `now` if it hasn't ended (approved requests never
// overlap, so only that one can still be running). Three index ranges.
async function liveCount(ctx: QueryCtx, memberId: Id<"members">, now: number): Promise<number> {
  const cap = MAX_LIVE_TIME_OFF_PER_MEMBER + 1;
  const pending = await ctx.db
    .query("timeOff")
    .withIndex("by_memberId_and_status_and_startsAt", (q) =>
      q.eq("memberId", memberId).eq("status", "pending"),
    )
    .take(cap);
  const upcoming = await ctx.db
    .query("timeOff")
    .withIndex("by_memberId_and_status_and_startsAt", (q) =>
      q.eq("memberId", memberId).eq("status", "approved").gt("startsAt", now),
    )
    .take(cap);
  const running = await ctx.db
    .query("timeOff")
    .withIndex("by_memberId_and_status_and_startsAt", (q) =>
      q.eq("memberId", memberId).eq("status", "approved").lte("startsAt", now),
    )
    .order("desc")
    .first();
  return (
    pending.filter((r) => r.endsAt > now).length +
    upcoming.length +
    (running !== null && running.endsAt > now ? 1 : 0)
  );
}

// Asks for time off (the request sheet). Any active member, for
// themselves. Whole days by default (`allDay` true, startDate and endDate
// inclusive); specific hours (More options) with startTime and endTime
// ("HH:mm", overnight allowed). Dates and times are in the member's zone
// (memberZone). `note` is optional (max 200; the form hints "Only admins
// see this. Don't include medical details or resident information.").
// Requests for today are allowed.
// Then: one audit row, the expiry scheduled at endsAt, and every other
// active admin gets a timeOffRequested notice, emailed (never the note).
// Errors: VALIDATION startDate / endDate / startTime / endTime (bad value,
// a time that doesn't exist on a spring-forward night, end not after start,
// over 60 days, start before today or over a year ahead, already ended),
// note (too long); CONFLICT when it overlaps the caller's own pending or
// approved time off ("You've already asked for time off then (Dec
// 24–26)."), when they hold 20 not-ended requests, or "Add a home first";
// RATE_LIMITED past the shared staffRequest limit (lib/rateLimits.ts).
export const request = orgMutation({
  args: {
    allDay: v.boolean(),
    startDate: v.string(),
    endDate: v.string(),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  returns: v.id("timeOff"),
  handler: async (ctx, args) => {
    await spendMemberLimit(ctx, "staffRequest", ctx.member._id, STAFF_REQUEST_LIMIT_MESSAGE);
    const note = cleanNote(args.note);
    const timezone = await memberZone(ctx, ctx.member);
    const span = resolveTimeOff(toInput(args), timezone);
    const now = Date.now();
    const today = localDateString(now, timezone);
    if (span.startDate < today) {
      throw appError("VALIDATION", "Pick today or a later date", "startDate");
    }
    if (span.startDate > addLocalDays(today, MAX_DAYS_AHEAD)) {
      throw appError("VALIDATION", "Pick a date within a year", "startDate");
    }
    if (span.endsAt <= now) {
      throw appError("VALIDATION", "That time has already passed", "endTime");
    }

    const memberId = ctx.member._id;
    for (const status of ["approved", "pending"] as const) {
      const overlap = await overlappingTimeOff(ctx, memberId, status, span.startsAt, span.endsAt);
      // A pending row past its end is waiting for its expiry job.
      const clash = overlap.rows.find((r) => status === "approved" || r.endsAt > now);
      if (clash !== undefined) {
        throw appError(
          "CONFLICT",
          `You've already asked for time off then (${formatTimeOff(clash, now)}).`,
        );
      }
      if (overlap.incomplete) {
        throw appError("CONFLICT", "You've already asked for time off around then.");
      }
    }
    if ((await liveCount(ctx, memberId, now)) >= MAX_LIVE_TIME_OFF_PER_MEMBER) {
      throw appError(
        "CONFLICT",
        `You have ${MAX_LIVE_TIME_OFF_PER_MEMBER} time-off requests waiting or coming up. Cancel one first.`,
      );
    }

    const row = {
      orgId: ctx.orgId,
      memberId,
      status: "pending" as const,
      allDay: args.allDay,
      startDate: span.startDate,
      endDate: span.endDate,
      timezone,
      startsAt: span.startsAt,
      endsAt: span.endsAt,
      ...(note === undefined ? {} : { note }),
    };
    const timeOffId = await ctx.db.insert("timeOff", row);
    await writeAudit(ctx, {
      action: "timeOff.request",
      table: "timeOff",
      docId: timeOffId,
      after: timeOffSnapshot(row),
    });
    await ctx.scheduler.runAt(span.endsAt, internal.timeOff.expire, { timeOffId });
    await createNotifications(
      ctx,
      (await adminsToNotify(ctx)).map((adminId) => ({
        kind: "timeOffRequested" as const,
        memberId: adminId,
        timeOffId,
        email: true,
      })),
    );
    return timeOffId;
  },
});

// Cancels a request.
// - The requester: a pending one (before it ends), or an approved one
//   before it starts. Cancelling approved time off tells every other active
//   admin (timeOffCancelled), emailed when it starts within 7 days. The
//   shifts its approval opened stay open.
// - An admin, on anyone's approved time off (their own included) until it
//   ends, started or not (Baba, Dec 22): the requester gets timeOffDecided
//   "cancelled", emailed. A pending request of someone else is answered
//   with deny, not cancel.
// One audit row. Errors: NOT_FOUND (another org's, or another member's
// from staff); CONFLICT when it can't be cancelled ("It has already
// started. Ask an admin." for the requester's started approved time off,
// "It's already over." once it has ended).
export const cancel = orgMutation({
  args: { timeOffId: v.id("timeOff") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await getOwned(ctx, "timeOff", args.timeOffId);
    const isOwn = row.memberId === ctx.member._id;
    const isAdmin = ctx.member.role === "admin";
    if (!isOwn && !isAdmin) throw appError("NOT_FOUND", "Not found");
    const now = Date.now();
    const notices: NewNotice[] = [];

    if (row.status === "pending") {
      if (!isOwn) throw appError("CONFLICT", "Deny this request instead.");
      if (row.endsAt <= now) throw appError("CONFLICT", NOT_WAITING);
      await closeTimeOff(ctx, row, "cancelled");
      return null;
    }
    if (row.status !== "approved") throw appError("CONFLICT", "This time off is already closed.");

    if (row.endsAt <= now) throw appError("CONFLICT", "It's already over.");
    if (isOwn && row.startsAt <= now && !isAdmin) {
      throw appError("CONFLICT", "It has already started. Ask an admin.");
    }
    await closeTimeOff(ctx, row, "cancelled");
    if (isOwn) {
      const email = row.endsAt > now && row.startsAt <= now + CHANGE_EMAIL_WINDOW_MS;
      for (const adminId of await adminsToNotify(ctx)) {
        notices.push({ kind: "timeOffCancelled", memberId: adminId, timeOffId: row._id, email });
      }
    } else if (await isNotifiable(ctx, row.memberId)) {
      notices.push({
        kind: "timeOffDecided",
        memberId: row.memberId,
        timeOffId: row._id,
        outcome: "cancelled",
        email: true,
      });
    }
    await createNotifications(ctx, notices);
    return null;
  },
});

// Closes a request still pending at its end as "expired" (M1). Scheduled
// at insert for endsAt; a request decided or cancelled earlier is left
// alone, and one run before its end is scheduled again for endsAt. Audited
// with the requester as actor (via timeOff.expire); the requester is told
// in-app only, never by email.
export const expire = internalMutation({
  args: { timeOffId: v.id("timeOff") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await ctx.db.get("timeOff", args.timeOffId);
    const now = Date.now();
    if (row === null || row.status !== "pending") return null;
    if (row.endsAt > now) {
      await ctx.scheduler.runAt(row.endsAt, internal.timeOff.expire, { timeOffId: row._id });
      return null;
    }
    const actorCtx = { ...ctx, orgId: row.orgId, member: { _id: row.memberId } };
    await closeTimeOff(actorCtx, row, "expired", { via: "timeOff.expire" });
    // isNotifiable needs an org ctx with a member; a job has neither, so its
    // check (same org, still active) is written out here.
    const requester = await ctx.db.get("members", row.memberId);
    if (requester !== null && requester.orgId === row.orgId && requester.status === "active") {
      await createNotifications(actorCtx, [
        {
          kind: "timeOffDecided",
          memberId: row.memberId,
          timeOffId: row._id,
          outcome: "expired",
          email: false,
        },
      ]);
    }
    return null;
  },
});

// "My time off" (any member, their own). No `now` argument, on purpose:
// the client splits approved rows that have ended (endsAt in the past) out
// of `upcoming` itself, so this query isn't re-subscribed every minute.
// Don't add a required clock argument.
// - upcoming: every pending request (one past its end reads as expired
//   once its job runs) and the latest 21 approved ones, soonest first.
// - recent: up to the 20 newest denied, cancelled or expired requests,
//   newest first.
// - timezone: the caller's zone (lib/memberZone.ts: their primary home's,
//   else the org's oldest active home's), the zone the request sheet's
//   dates and times are in; null when the org has no active home (asking
//   is refused with "Add a home first").
export const mine = orgQuery({
  args: {},
  returns: v.object({
    upcoming: v.array(v.object(timeOffFields)),
    recent: v.array(v.object(timeOffFields)),
    timezone: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const memberId = ctx.member._id;
    const pending = await ctx.db
      .query("timeOff")
      .withIndex("by_memberId_and_status_and_startsAt", (q) =>
        q.eq("memberId", memberId).eq("status", "pending"),
      )
      .take(MAX_LIVE_TIME_OFF_PER_MEMBER + RECENT_SCAN);
    const approved = await ctx.db
      .query("timeOff")
      .withIndex("by_memberId_and_status_and_startsAt", (q) =>
        q.eq("memberId", memberId).eq("status", "approved"),
      )
      .order("desc")
      .take(MAX_LIVE_TIME_OFF_PER_MEMBER + 1);
    const newest = await ctx.db
      .query("timeOff")
      .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
      .order("desc")
      .take(RECENT_SCAN);
    // Years in `when` are judged against the newest request's time (no
    // clock in a query).
    const asOf = newest[0]?._creationTime ?? 0;
    const view = (r: Doc<"timeOff">) => toView(r, asOf);
    const upcoming = [...pending, ...approved]
      .filter((r) => r.orgId === ctx.orgId)
      .sort((a, b) => a.startsAt - b.startsAt)
      .map(view);
    const recent = newest
      .filter((r) => r.orgId === ctx.orgId && r.status !== "pending" && r.status !== "approved")
      .slice(0, RECENT_LIMIT)
      .map(view);
    return { upcoming, recent, timezone: await findMemberZone(ctx, ctx.member) };
  },
});

// The requester's shifts approval would open, and those it keeps because
// they clocked in to them (lib/timeOff.ts affectedShiftsOf, two index
// ranges). tooMany: over MAX_APPROVE_SHIFTS in all (approve refuses).
async function affectedShifts(
  ctx: OrgCtx,
  row: Doc<"timeOff">,
  now: number,
): Promise<{ shifts: Doc<"shifts">[]; clockedIn: Doc<"shifts">[]; tooMany: boolean }> {
  const { shifts, clockedIn } = await affectedShiftsOf(ctx, row.memberId, row, now, MAX_APPROVE_SHIFTS + 1);
  return {
    shifts: shifts.slice(0, MAX_APPROVE_SHIFTS),
    clockedIn,
    tooMany: shifts.length + clockedIn.length > MAX_APPROVE_SHIFTS,
  };
}

// What approving would do, for the approve dialog. Admin only. `now` is the
// client's clock rounded to the minute (queries can't read the clock).
// - request: the request, with the requester's name.
// - decidable: still pending and not ended (Approve and Deny work).
// - shifts: the requester's assigned shifts overlapping it that haven't
//   started, soonest first ("These 2 shifts will become open shifts"),
//   each with its home and `when` in that home's zone. Pass their ids back
//   to approve as expectedShiftIds.
// - clockedInShifts (Step 8a): their shifts overlapping it that they've
//   already clocked in to; they stay theirs ("Jane is clocked in to 1 shift
//   then; it stays theirs") and count as kept. Same shape as shifts.
// - tooManyShifts: over 200 (approve refuses: "Approve a shorter
//   request").
// - coverageGaps: stretches inside those shifts when their home would have
//   nobody else assigned (lib/coverage.ts; drafts count as cover), merged
//   per home, each with `when` in the home's zone. Empty with no shifts.
// - truncated: the coverage reads hit their budget (2,000 shifts across
//   all homes), so gaps may be missing; homes past the budget show none.
// Errors: NOT_FOUND (another org's).
const affectedShiftValidator = v.object({
  _id: v.id("shifts"),
  homeId: v.id("homes"),
  homeName: v.string(),
  timezone: v.string(),
  startsAt: v.number(),
  endsAt: v.number(),
  status: shiftStatusValidator,
  when: v.string(),
});

export const approvePreview = adminQuery({
  args: { timeOffId: v.id("timeOff"), now: v.number() },
  returns: v.object({
    request: v.object({ ...timeOffFields, requesterName: v.union(v.string(), v.null()) }),
    decidable: v.boolean(),
    shifts: v.array(affectedShiftValidator),
    clockedInShifts: v.array(affectedShiftValidator),
    tooManyShifts: v.boolean(),
    coverageGaps: v.array(
      v.object({
        homeId: v.id("homes"),
        homeName: v.string(),
        timezone: v.string(),
        startsAt: v.number(),
        endsAt: v.number(),
        when: v.string(),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const row = await getOwned(ctx, "timeOff", args.timeOffId);
    const { shifts, clockedIn, tooMany } = await affectedShifts(ctx, row, args.now);
    const homes = new Map<Id<"homes">, Doc<"homes">>();
    for (const shift of [...shifts, ...clockedIn]) {
      if (!homes.has(shift.homeId)) homes.set(shift.homeId, await getOwned(ctx, "homes", shift.homeId));
    }
    // One range per home around the opened shifts, sharing one read budget.
    // A home whose read was cut short, or never made, isn't checked.
    let budget = COVERAGE_BUDGET;
    const checked = new Set<Id<"homes">>();
    const homeShifts: Doc<"shifts">[] = [];
    for (const homeId of homes.keys()) {
      if (budget === 0) break;
      const here = shifts.filter((s) => s.homeId === homeId);
      const from = Math.min(...here.map((s) => s.startsAt)) - SHIFT_LOOKBACK_MS;
      const to = Math.max(...here.map((s) => s.endsAt));
      const rows = await ctx.db
        .query("shifts")
        .withIndex("by_homeId_and_startsAt", (q) =>
          q.eq("homeId", homeId).gt("startsAt", from).lt("startsAt", to),
        )
        .take(budget);
      budget -= rows.length;
      if (budget > 0) checked.add(homeId);
      homeShifts.push(...rows);
    }
    const truncated = checked.size < homes.size;
    const opening = shifts.filter((s) => checked.has(s.homeId));
    const view = (s: Doc<"shifts">) => {
      const home = homes.get(s.homeId)!;
      return {
        _id: s._id,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        status: s.status,
        when: formatShiftWhen(s.startsAt, s.endsAt, home.timezone),
      };
    };
    const gaps = coverageGaps(opening, homeShifts).map((gap) => {
      const home = homes.get(gap.homeId)!;
      return {
        homeId: gap.homeId,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: gap.startsAt,
        endsAt: gap.endsAt,
        when: formatShiftWhen(gap.startsAt, gap.endsAt, home.timezone),
      };
    });
    return {
      request: { ...toView(row, args.now), requesterName: await memberName(ctx, row.memberId) },
      decidable: row.status === "pending" && row.endsAt > args.now,
      shifts: shifts.map(view),
      clockedInShifts: clockedIn.map(view),
      tooManyShifts: tooMany,
      coverageGaps: gaps,
      truncated,
    };
  },
});

// A pending, not-ended request of an active member, as approve and deny
// need it. Errors: NOT_FOUND; CONFLICT otherwise.
async function getDecidable(ctx: OrgCtx, timeOffId: Id<"timeOff">, now: number) {
  const row = await getOwned(ctx, "timeOff", timeOffId);
  if (row.status !== "pending") throw appError("CONFLICT", NOT_WAITING);
  if (row.endsAt <= now) throw appError("CONFLICT", "This request has ended without an answer.");
  return row;
}

// Approves a pending request (§5.4). Admin only (their own request too: an
// org may have one admin; audited). Re-checked here: still pending and not
// ended, the requester active, and the shifts to open exactly
// `expectedShiftIds` (approvePreview's shift ids, compared as sets: a
// schedule change since the dialog opened is CONFLICT, even a swap).
// Unless `keepShifts` ("Keep assigned", More options), each of those
// shifts becomes an open shift (status kept) through lib/shifts.ts
// unassignShift: one shifts.update audit row each with { timeOffId, via:
// "timeOff.approve" }, and the requester's pending drop on it approved. No
// shiftRemoved or drop notice: the decision notice speaks for them.
// Shifts they already clocked in to (hasPunches) are never opened: they
// stay theirs and count in keptShifts (Step 8a).
// Always: the requester's pending claims on shifts overlapping it are
// cancelled (closedBecause timeOffApproved, no requestDecided).
// The requester gets timeOffDecided "approved" with the counts, emailed.
// Returns the counts. Errors: NOT_FOUND; CONFLICT (not pending, ended,
// requester deactivated, schedule changed); VALIDATION (over 200 shifts).
export const approve = adminMutation({
  args: {
    timeOffId: v.id("timeOff"),
    expectedShiftIds: v.array(v.id("shifts")),
    keepShifts: v.optional(v.boolean()),
  },
  returns: v.object({
    openedShifts: v.number(),
    keptShifts: v.number(),
    cancelledClaims: v.number(),
  }),
  handler: async (ctx, args) => {
    const tooManyMessage = "Too many shifts in this range. Approve a shorter request.";
    if (args.expectedShiftIds.length > MAX_APPROVE_SHIFTS) {
      throw appError("VALIDATION", tooManyMessage);
    }
    const now = Date.now();
    const row = await getDecidable(ctx, args.timeOffId, now);
    const requester = await getOwned(ctx, "members", row.memberId);
    if (requester.status !== "active") throw appError("CONFLICT", "That person is no longer active.");
    const { shifts, clockedIn, tooMany } = await affectedShifts(ctx, row, now);
    if (tooMany) throw appError("VALIDATION", tooManyMessage);
    const expected = new Set<Id<"shifts">>(args.expectedShiftIds);
    if (expected.size !== shifts.length || shifts.some((s) => !expected.has(s._id))) {
      throw appError("CONFLICT", "The schedule changed since you opened this. Review it again.");
    }

    const keep = args.keepShifts === true;
    const notices: NewNotice[] = [];
    if (!keep) {
      for (const shift of shifts) {
        notices.push(
          ...(await unassignShift(ctx, shift, { timeOffId: row._id, via: "timeOff.approve" }, false)),
        );
      }
    }
    const claims = (await pendingRequestsOf(ctx, row.memberId)).filter(
      (r) => r.kind === "claim" && r.startsAt < row.endsAt && row.startsAt < r.endsAt,
    );
    for (const claim of claims) {
      await closeRequest(ctx, claim, "cancelled", {
        closedBecause: "timeOffApproved",
        via: "timeOff.approve",
      });
    }
    const counts = {
      openedShiftCount: keep ? 0 : shifts.length,
      // Shifts they clocked in to always stay theirs (Step 8a).
      keptShiftCount: (keep ? shifts.length : 0) + clockedIn.length,
      cancelledClaimCount: claims.length,
    };
    await closeTimeOff(ctx, row, "approved", { auditExtra: counts });
    if (await isNotifiable(ctx, row.memberId)) {
      notices.push({
        kind: "timeOffDecided",
        memberId: row.memberId,
        timeOffId: row._id,
        outcome: "approved",
        ...(counts.openedShiftCount > 0 ? { openedShiftCount: counts.openedShiftCount } : {}),
        ...(counts.keptShiftCount > 0 ? { keptShiftCount: counts.keptShiftCount } : {}),
        ...(counts.cancelledClaimCount > 0 ? { cancelledClaimCount: counts.cancelledClaimCount } : {}),
        email: true,
      });
    }
    await createNotifications(ctx, notices);
    return {
      openedShifts: counts.openedShiftCount,
      keptShifts: counts.keptShiftCount,
      cancelledClaims: counts.cancelledClaimCount,
    };
  },
});

// Denies a pending, not-ended request. Admin only. One audit row; the
// requester gets timeOffDecided "denied", emailed. Errors: NOT_FOUND;
// CONFLICT (not pending, or ended).
export const deny = adminMutation({
  args: { timeOffId: v.id("timeOff") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await getDecidable(ctx, args.timeOffId, Date.now());
    await closeTimeOff(ctx, row, "denied");
    const notices: NewNotice[] = [];
    if (await isNotifiable(ctx, row.memberId)) {
      notices.push({
        kind: "timeOffDecided",
        memberId: row.memberId,
        timeOffId: row._id,
        outcome: "denied",
        email: true,
      });
    }
    await createNotifications(ctx, notices);
    return null;
  },
});
