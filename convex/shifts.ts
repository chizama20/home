import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import {
  addLocalDays,
  isLocalDate,
  localDateString,
  localTimeString,
  resolveWallTime,
  startOfLocalDay,
  weekBounds,
  weekStartDate,
} from "./lib/localTime";
import {
  MAX_SHIFTS_PER_HOME_WEEK,
  SHIFT_LOOKBACK_MS,
  latestShiftEnd,
  resolveShiftTimes,
  validateShiftNote,
} from "./lib/shiftRules";
import { createNotifications, isNotifiable, type NewNotice } from "./lib/notifications";
import { publishedChangeNotices } from "./lib/notificationRules";
import { formatShiftRange } from "./lib/shiftFormat";
import {
  activeAvailability,
  shiftsDuringApprovedTimeOff,
  shiftsOutsideHours,
  timeOffByMember,
} from "./lib/scheduleWarnings";
import { orgTimeOff, overlappingTimeOff } from "./lib/timeOff";
import { assertShiftStillMatchesPunches, memberName, scheduleMissedCheck } from "./lib/punches";
import { missedClockOutDue } from "./lib/punchRules";
import { findOverlappingShift, shiftSnapshot } from "./lib/shifts";
import { pendingRequestsOf, resolveRequestsAfterShiftChange } from "./lib/shiftRequests";
import { shiftStatusValidator } from "./lib/validators";


// Active members scanned for a home's roster rows; matches the Team page cap
// (members.list).
const MAX_ROSTER = 500;

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// The org's week start; missing means Sunday (schema.ts, orgs).
function orgWeekStartDay(org: Doc<"orgs">): number {
  return org.weekStartDay ?? 0;
}

function requireDateArg(date: string): void {
  if (!isLocalDate(date)) {
    throw appError("VALIDATION", "Enter a valid date", "date");
  }
}

// A home shifts can be placed at: in this org (else NOT_FOUND) and not
// archived (else VALIDATION), both pointing at the home field.
async function getSchedulableHome(
  ctx: OrgCtx,
  homeId: Id<"homes">,
): Promise<Doc<"homes">> {
  const home = await getOwned(ctx, "homes", homeId, "homeId");
  if (home.archivedAt !== undefined) {
    throw appError("VALIDATION", "That home is archived", "homeId");
  }
  return home;
}

// Trimmed note, or undefined when blank; VALIDATION when too long.
function cleanNote(note: string | undefined): string | undefined {
  const trimmed = note?.trim();
  if (trimmed === undefined || trimmed === "") return undefined;
  const error = validateShiftNote(trimmed);
  if (error !== null) throw appError("VALIDATION", error, "note");
  return trimmed;
}

// Create/update form fields, in the home's wall time. Only home, day, start
// and end are required: no member means an open shift; endDate is only for
// shifts ending more than one night later (lib/shiftRules.ts).
const shiftFormFields = {
  homeId: v.id("homes"),
  memberId: v.optional(v.id("members")),
  date: v.string(),
  startTime: v.string(),
  endTime: v.string(),
  endDate: v.optional(v.string()),
  note: v.optional(v.string()),
};

type ShiftForm = {
  homeId: Id<"homes">;
  memberId?: Id<"members">;
  date: string;
  startTime: string;
  endTime: string;
  endDate?: string;
  note?: string;
};

// Validates a create/update form into stored fields. `existing` is the shift
// being updated. Throws VALIDATION or NOT_FOUND on a field, or CONFLICT on
// memberId when the member already has an overlapping shift at any home in
// the org.
//
// The member must be active, except on an update that keeps the shift's
// current member: admins correct started and past shifts (PLAN.md §11,
// Dec 21), including those of people deactivated since. Such a correction
// can't start in the future, which keeps the invariant that a deactivated
// member holds no shift that hasn't started (members.deactivate opens them).
async function prepareShift(
  ctx: OrgCtx,
  form: ShiftForm,
  existing?: Doc<"shifts">,
): Promise<{
  homeId: Id<"homes">;
  memberId?: Id<"members">;
  startsAt: number;
  endsAt: number;
  note?: string;
}> {
  const note = cleanNote(form.note);
  const home = await getSchedulableHome(ctx, form.homeId);
  const { startsAt, endsAt } = resolveShiftTimes(form, home.timezone);
  if (form.memberId !== undefined) {
    const member = await getOwned(ctx, "members", form.memberId, "memberId");
    if (member.status !== "active") {
      if (existing?.memberId !== member._id) {
        throw appError("VALIDATION", "That person is no longer active", "memberId");
      }
      // Only ever called from mutations, where the clock is allowed.
      if (startsAt > Date.now()) {
        throw appError(
          "VALIDATION",
          "That person is no longer active, so their shift can't be moved to the future. Leave it open or pick someone else.",
          "memberId",
        );
      }
    }
    const clash = await findOverlappingShift(ctx, member._id, startsAt, endsAt, existing?._id);
    if (clash !== null) {
      // The clash's times read in its own home's zone, which may differ
      // from this home's.
      const clashHome = await ctx.db.get("homes", clash.homeId);
      const when =
        clashHome === null
          ? "at that time"
          : `${formatShiftRange(clash.startsAt, clash.endsAt, clashHome.timezone)} at ${clashHome.name}`;
      throw appError("CONFLICT", `Already working ${when}`, "memberId");
    }
  }
  return {
    homeId: home._id,
    ...(form.memberId === undefined ? {} : { memberId: form.memberId }),
    startsAt,
    endsAt,
    ...(note === undefined ? {} : { note }),
  };
}

// A shift as the week grid draws it.
const weekShiftFields = {
  _id: v.id("shifts"),
  // null = open shift.
  memberId: v.union(v.id("members"), v.null()),
  startsAt: v.number(),
  endsAt: v.number(),
  status: shiftStatusValidator,
  note: v.optional(v.string()),
  needsNewTime: v.boolean(),
  // Admins only (Step 8a): someone clocked in to it, so it can't be
  // deleted, reassigned or moved home, and its times must keep overlapping
  // the clock-in. Absent for staff.
  hasPunches: v.optional(v.boolean()),
};

function toWeekShift(s: Doc<"shifts">, isAdmin: boolean) {
  return {
    _id: s._id,
    memberId: s.memberId ?? null,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    status: s.status,
    ...(s.note === undefined ? {} : { note: s.note }),
    needsNewTime: s.needsNewTime === true,
    ...(isAdmin ? { hasPunches: s.hasPunches === true } : {}),
  };
}

// One home's schedule week (the week grid). Any member.
// `date` is any local day in the week; the week containing it (per the org's
// week start) is returned, so the client can pass today's home-local date
// and step with weekStartDate ± 7 days.
// - `shifts`: shifts starting this week, each with the dayIndex it belongs
//   to (the local day of startsAt).
// - `continuing`: shifts that started before this week but end inside or
//   after it (overnight from the last day of the previous week, multi-day
//   stays). Same shape minus dayIndex: they belong to an earlier week, and
//   the grid draws them from day 0 to the day of endsAt.
// Admins: every shift (drafts included). Rows, each group sorted by name:
// active members whose primary home this is (primaryHere: true), then active
// members with no primary home, then anyone else on a shift in either list,
// deactivated people included (active: false). A primary home that has
// since been archived counts as another home.
// Staff: published shifts only (PLAN.md §11, Dec 21: coworkers at the home
// they're viewing); rows are the people on those shifts, with only _id and
// name: staff don't need, and aren't told, a coworker's primary home or
// whether they've been deactivated.
// Throws NOT_FOUND for an archived or other-org home, VALIDATION for a bad
// date. `truncated` is true when either list hit its 500-shift cap: past
// 500 shifts starting this week, or 500 starting in the 5 days before it
// (the continuing look-back; the earliest of those are dropped first).
export const listWeek = orgQuery({
  args: { homeId: v.id("homes"), date: v.string() },
  returns: v.object({
    weekStartDate: v.string(),
    // The 7 local dates, in order; shifts[].dayIndex points into it.
    days: v.array(v.string()),
    timezone: v.string(),
    members: v.array(
      v.object({
        _id: v.id("members"),
        name: v.union(v.string(), v.null()),
        // Admin rows only: this is their primary home.
        primaryHere: v.optional(v.boolean()),
        // Admin rows only: false for a deactivated member on a past shift.
        active: v.optional(v.boolean()),
      }),
    ),
    shifts: v.array(v.object({ ...weekShiftFields, dayIndex: v.number() })),
    continuing: v.array(v.object(weekShiftFields)),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    requireDateArg(args.date);
    const home = await getOwned(ctx, "homes", args.homeId);
    if (home.archivedAt !== undefined) {
      throw appError("NOT_FOUND", "Not found");
    }
    const isAdmin = ctx.member.role === "admin";
    const visible = (s: Doc<"shifts">) =>
      s.orgId === ctx.orgId && (isAdmin || s.status === "published");

    const startDate = weekStartDate(args.date, orgWeekStartDay(ctx.org));
    const bounds = weekBounds(startDate, home.timezone);
    const weekRows = await ctx.db
      .query("shifts")
      .withIndex("by_homeId_and_startsAt", (q) =>
        q.eq("homeId", home._id).gte("startsAt", bounds[0]).lt("startsAt", bounds[7]),
      )
      .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
    // A shift starting at or before bounds[0] - SHIFT_LOOKBACK_MS has ended
    // by bounds[0]. Newest first, so a
    // cap drops the oldest (least likely to still be running).
    const earlierRows = await ctx.db
      .query("shifts")
      .withIndex("by_homeId_and_startsAt", (q) =>
        q
          .eq("homeId", home._id)
          .gt("startsAt", bounds[0] - SHIFT_LOOKBACK_MS)
          .lt("startsAt", bounds[0]),
      )
      .order("desc")
      .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
    const inWeek = weekRows.slice(0, MAX_SHIFTS_PER_HOME_WEEK).filter(visible);
    const continuing = earlierRows
      .slice(0, MAX_SHIFTS_PER_HOME_WEEK)
      .filter((s) => s.endsAt > bounds[0] && visible(s))
      .reverse();

    // Roster rows, by group: 0 = this is their primary home, 1 = active
    // with no primary home (admins only), 2 = anyone else on a shift here.
    const roster = new Map<Id<"members">, { member: Doc<"members">; group: number }>();
    if (isAdmin) {
      const active = await ctx.db
        .query("members")
        .withIndex("by_orgId_and_status", (q) =>
          q.eq("orgId", ctx.orgId).eq("status", "active"),
        )
        .take(MAX_ROSTER);
      for (const member of active) {
        if (member.primaryHomeId === home._id) {
          roster.set(member._id, { member, group: 0 });
        } else if (member.primaryHomeId === undefined) {
          roster.set(member._id, { member, group: 1 });
        }
      }
    }
    for (const shift of [...continuing, ...inWeek]) {
      if (shift.memberId === undefined || roster.has(shift.memberId)) continue;
      const member = await ctx.db.get("members", shift.memberId);
      if (member !== null && member.orgId === ctx.orgId) {
        roster.set(member._id, { member, group: 2 });
      }
    }

    const rows = [];
    for (const { member, group } of roster.values()) {
      const user = await ctx.db.get("users", member.userId);
      rows.push({ member, group, name: user?.name ?? null });
    }
    rows.sort((a, b) => a.group - b.group || (a.name ?? "").localeCompare(b.name ?? ""));
    const members = rows.map(({ member, group, name }) =>
      isAdmin
        ? { _id: member._id, name, primaryHere: group === 0, active: member.status === "active" }
        : { _id: member._id, name },
    );

    const days = bounds.slice(0, 7).map((_, i) => addLocalDays(startDate, i));
    return {
      weekStartDate: startDate,
      days,
      timezone: home.timezone,
      members,
      shifts: inWeek.map((s) => ({
        ...toWeekShift(s, isAdmin),
        // The range guarantees bounds[0] <= startsAt < bounds[7].
        dayIndex: bounds.findIndex((_, i) => s.startsAt < bounds[i + 1]),
      })),
      continuing: continuing.map((s) => toWeekShift(s, isAdmin)),
      truncated:
        weekRows.length > MAX_SHIFTS_PER_HOME_WEEK ||
        earlierRows.length > MAX_SHIFTS_PER_HOME_WEEK,
    };
  },
});

// Adds a draft shift. Admin only. Simple path: homeId, date, startTime,
// endTime (+ memberId to assign). End at or before start = ends next day.
// Errors (field): NOT_FOUND homeId/memberId (other org or missing);
// VALIDATION homeId (archived), memberId (deactivated), date, startTime /
// endTime (malformed, or doesn't exist on a spring-forward night), endTime /
// endDate (not after start, over 4 days), note (over 500); CONFLICT memberId
// (overlaps another of their shifts at any home).
export const create = adminMutation({
  args: shiftFormFields,
  returns: v.id("shifts"),
  handler: async (ctx, args) => {
    const fields = await prepareShift(ctx, args);
    const shift = {
      orgId: ctx.orgId,
      ...fields,
      status: "draft" as const,
      createdBy: ctx.member._id,
      updatedAt: Date.now(),
    };
    const shiftId = await ctx.db.insert("shifts", shift);
    await writeAudit(ctx, {
      action: "shifts.create",
      table: "shifts",
      docId: shiftId,
      after: shiftSnapshot(shift),
    });
    return shiftId;
  },
});

// The notices for the people affected by an edit or removal (`after` null)
// of a published shift, as lib/notificationRules.ts publishedChangeNotices
// decides (Step 6b, PLAN.md §11 Dec 21): only active members other than the
// acting admin (isNotifiable); email too when `notify` and the shift starts
// within 7 days. The caller inserts them, with any request notices, in one
// createNotifications call.
async function publishedChangeNoticesFor(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  before: Doc<"shifts">,
  after: { homeId: Id<"homes">; memberId?: Id<"members">; startsAt: number; endsAt: number } | null,
  notify: boolean,
): Promise<NewNotice[]> {
  // A shift edit affects at most two people: the old and the new member.
  const notifiable = new Set<Id<"members">>();
  for (const memberId of [before.memberId, after?.memberId]) {
    if (memberId !== undefined && (await isNotifiable(ctx, memberId))) notifiable.add(memberId);
  }
  return publishedChangeNotices(before, after, {
    published: before.status === "published",
    now: Date.now(),
    notify,
    canNotify: (memberId) => notifiable.has(memberId),
  }).map(({ kind, memberId, shift, email }) => ({
    kind,
    memberId,
    homeId: shift.homeId,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    email,
  }));
}

// What a published shift's audit row records about its change notices.
function noticeAudit(notify: boolean, notices: NewNotice[]) {
  return {
    notify,
    notifiedMemberIds: notices.map((n) => n.memberId),
    emailMemberIds: notices.filter((n) => n.email).map((n) => n.memberId),
  };
}

// Edits and removals of a published shift take `notify` (default true):
// whether the people affected also get an email when the shift starts
// within 7 days. They always get the in-app notification.
const notifyArg = { notify: v.optional(v.boolean()) };

// Replaces a shift's home, member, times and note with the form's values:
// an omitted memberId opens the shift, an omitted note clears it. Status is
// kept (a published shift's edit goes live at once, PLAN.md §11 Dec 21).
// Admin only; started and past shifts can be edited too. Clears
// needsNewTime. Same errors as create, plus NOT_FOUND for the shift. No
// change: no write, no audit row, no notification.
// Published shift: notifies as publishedChangeNoticesFor describes; the
// audit row's `after` records notify, notifiedMemberIds and emailMemberIds.
// `notify` is ignored for drafts (staff can't see them). Pending shift
// requests follow the change (lib/shiftRequests.ts
// resolveRequestsAfterShiftChange, Step 6c).
// A shift someone clocked in to (hasPunches, Step 8a) keeps its member and
// home (CONFLICT, field memberId / homeId), and new times must still
// overlap one of its punches (CONFLICT, field startTime; lib/punches.ts
// assertShiftStillMatchesPunches). Ending an open punch's shift earlier
// schedules an earlier missed clock-out check.
export const update = adminMutation({
  args: { shiftId: v.id("shifts"), ...shiftFormFields, ...notifyArg },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { shiftId, notify: notifyArgValue, ...form } = args;
    const notify = notifyArgValue ?? true;
    const shift = await getOwned(ctx, "shifts", shiftId);
    const fields = await prepareShift(ctx, form, shift);
    const unchanged =
      fields.homeId === shift.homeId &&
      fields.memberId === shift.memberId &&
      fields.startsAt === shift.startsAt &&
      fields.endsAt === shift.endsAt &&
      fields.note === shift.note &&
      shift.needsNewTime !== true;
    if (unchanged) return null;
    if (shift.hasPunches === true) await guardPunchedShift(ctx, shift, fields);

    // Explicit undefined clears memberId, note and needsNewTime.
    await ctx.db.patch("shifts", shift._id, {
      homeId: fields.homeId,
      memberId: fields.memberId,
      startsAt: fields.startsAt,
      endsAt: fields.endsAt,
      note: fields.note,
      needsNewTime: undefined,
      updatedAt: Date.now(),
    });
    const changeNotices = await publishedChangeNoticesFor(ctx, shift, fields, notify);
    const requestNotices = await resolveRequestsAfterShiftChange(ctx, shift, fields, notify);
    await createNotifications(ctx, [...changeNotices, ...requestNotices]);
    await writeAudit(ctx, {
      action: "shifts.update",
      table: "shifts",
      docId: shift._id,
      before: shiftSnapshot(shift),
      after: {
        ...shiftSnapshot({ ...fields, status: shift.status }),
        // noteChanged: the note text itself is never audited.
        ...(fields.note === shift.note ? {} : { noteChanged: true }),
        ...(shift.status === "published" ? noticeAudit(notify, changeNotices) : {}),
      },
    });
    return null;
  },
});

// The Step 8a rules for editing a shift someone clocked in to (§6): same
// member and home; new times still overlapping a punch; an earlier end
// re-schedules the open punch's missed clock-out check.
async function guardPunchedShift(
  ctx: MemberCtx & MutationCtx,
  shift: Doc<"shifts">,
  fields: { homeId: Id<"homes">; memberId?: Id<"members">; startsAt: number; endsAt: number },
): Promise<void> {
  const moved = fields.memberId !== shift.memberId ? "memberId" : fields.homeId !== shift.homeId ? "homeId" : null;
  if (moved !== null) {
    const name = shift.memberId === undefined ? null : await memberName(ctx, shift.memberId);
    throw appError(
      "CONFLICT",
      `${name ?? "Someone"} clocked in to this shift, so it can't move to someone else or another home.`,
      moved,
    );
  }
  if (fields.startsAt === shift.startsAt && fields.endsAt === shift.endsAt) return;
  const home = await getOwned(ctx, "homes", shift.homeId);
  const now = Date.now();
  const open = await assertShiftStillMatchesPunches(ctx, shift, fields.startsAt, fields.endsAt, now, home.timezone);
  if (open !== null && fields.endsAt < shift.endsAt) {
    await scheduleMissedCheck(ctx, open._id, missedClockOutDue(open, { startsAt: fields.startsAt, endsAt: fields.endsAt }));
  }
}

// Deletes a shift, past or future. Admin only. NOT_FOUND for another org's.
// A shift someone clocked in to (hasPunches) can't be deleted (CONFLICT;
// punches are kept, so their shift must be too).
// Published shift: its member gets a shiftRemoved notification (and an
// email when `notify`, default true, and it starts within 7 days), as
// publishedChangeNoticesFor describes; the audit row's `after` records
// notify, notifiedMemberIds and emailMemberIds. Its pending shift requests
// are cancelled (Step 6c).
export const remove = adminMutation({
  args: { shiftId: v.id("shifts"), ...notifyArg },
  returns: v.null(),
  handler: async (ctx, args) => {
    const shift = await getOwned(ctx, "shifts", args.shiftId);
    if (shift.hasPunches === true) {
      throw appError(
        "CONFLICT",
        "Someone clocked in to this shift. Change its times instead, or unlink the clock-in first.",
      );
    }
    await ctx.db.delete("shifts", shift._id);
    const notify = args.notify ?? true;
    const changeNotices = await publishedChangeNoticesFor(ctx, shift, null, notify);
    const requestNotices = await resolveRequestsAfterShiftChange(ctx, shift, null, notify);
    await createNotifications(ctx, [...changeNotices, ...requestNotices]);
    await writeAudit(ctx, {
      action: "shifts.remove",
      table: "shifts",
      docId: shift._id,
      before: shiftSnapshot(shift),
      ...(shift.status === "published"
        ? { after: noticeAudit(notify, changeNotices) }
        : {}),
    });
    return null;
  },
});

// The source and target weeks of a copy: `fromDate` is any local day of the
// source week; the target is the week after it.
function copyWeeks(fromDate: string, org: Doc<"orgs">, tz: string) {
  requireDateArg(fromDate);
  const fromStart = weekStartDate(fromDate, orgWeekStartDay(org));
  const toStart = addLocalDays(fromStart, 7);
  return {
    fromStart,
    toStart,
    fromStartMs: startOfLocalDay(fromStart, tz),
    toStartMs: startOfLocalDay(toStart, tz),
    toEndMs: startOfLocalDay(addLocalDays(toStart, 7), tz),
  };
}

// Shifts at `homeId` starting in [startMs, endMs), counted up to
// MAX_SHIFTS_PER_HOME_WEEK + 1 (so a result over the cap means "more than
// 500").
async function countShifts(
  ctx: QueryCtx,
  homeId: Id<"homes">,
  startMs: number,
  endMs: number,
): Promise<number> {
  const rows = await ctx.db
    .query("shifts")
    .withIndex("by_homeId_and_startsAt", (q) =>
      q.eq("homeId", homeId).gte("startsAt", startMs).lt("startsAt", endMs),
    )
    .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
  return rows.length;
}

const WEEK_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// "Mar 8, 2026" for a "YYYY-MM-DD" local date.
function weekLabel(date: string): string {
  return WEEK_LABEL.format(new Date(`${date}T00:00:00Z`));
}

function shiftCount(n: number): string {
  if (n > MAX_SHIFTS_PER_HOME_WEEK) return `more than ${MAX_SHIFTS_PER_HOME_WEEK} shifts`;
  return `${n} ${n === 1 ? "shift" : "shifts"}`;
}

// What "Copy last week" would do, for its confirm dialog. Admin only.
// `fromDate` is any local day of the source week. Counts are capped at 501:
// sourceCount over 500 means copyWeek will refuse. Pass targetCount back to
// copyWeek as expectedTargetCount. Errors as copyWeek (NOT_FOUND / VALIDATION
// homeId, VALIDATION date).
export const copyWeekPreview = adminQuery({
  args: { homeId: v.id("homes"), fromDate: v.string() },
  returns: v.object({
    fromWeekStartDate: v.string(),
    toWeekStartDate: v.string(),
    sourceCount: v.number(),
    targetCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const home = await getSchedulableHome(ctx, args.homeId);
    const weeks = copyWeeks(args.fromDate, ctx.org, home.timezone);
    return {
      fromWeekStartDate: weeks.fromStart,
      toWeekStartDate: weeks.toStart,
      sourceCount: await countShifts(ctx, home._id, weeks.fromStartMs, weeks.toStartMs),
      targetCount: await countShifts(ctx, home._id, weeks.toStartMs, weeks.toEndMs),
    };
  },
});

// Why a copy was left open (recorded in its audit row).
type OpenedBecause = "gap" | "inactive" | "timeOff" | "clash";

// Copies one home's week into the next week as drafts ("Copy last week").
// Admin only. `fromDate` is any local day of the source week; the target is
// the week after it. Each copy keeps its wall times 7 local days later
// (never + 7 × 24 h) and its note. Never overwrites: a copy is left open
// (memberId unset) when
// - its time doesn't exist in the target week (spring-forward), no longer
//   makes a valid shift there, or its source still needs a new time: it gets
//   placeholder times (start moved past the gap, the source's duration) and
//   needsNewTime: true;
// - its member has been deactivated since;
// - its member has approved time off overlapping it (Step 7b; pending time
//   off and availability don't open a copy);
// - its member already has an overlapping shift (any home, or an earlier
//   copy).
// `expectedTargetCount` is copyWeekPreview's targetCount, the number the
// admin confirmed. If the target week now holds a different number, throws
// CONFLICT and copies nothing: a double click or a stale confirm can't copy
// twice (PLAN.md §11, Dec 21: warn with the count, then copy).
// Returns counts: `copied` is every shift created; the others are the
// disjoint subsets left open for each reason (openedDueToTimeOff: "1 opened
// because of time off"). An empty source week copies
// nothing. Over 500 source shifts: VALIDATION (one mutation's transaction
// budget, see MAX_SHIFTS_PER_HOME_WEEK).
export const copyWeek = adminMutation({
  args: {
    homeId: v.id("homes"),
    fromDate: v.string(),
    expectedTargetCount: v.number(),
  },
  returns: v.object({
    copied: v.number(),
    openedDueToClash: v.number(),
    needsNewTime: v.number(),
    openedInactive: v.number(),
    openedDueToTimeOff: v.number(),
  }),
  handler: async (ctx, args) => {
    const home = await getSchedulableHome(ctx, args.homeId);
    const tz = home.timezone;
    const { toStart, fromStartMs, toStartMs, toEndMs } = copyWeeks(args.fromDate, ctx.org, tz);

    const targetCount = await countShifts(ctx, home._id, toStartMs, toEndMs);
    if (targetCount !== args.expectedTargetCount) {
      throw appError(
        "CONFLICT",
        `The week of ${weekLabel(toStart)} has changed since you checked: it now has ${shiftCount(targetCount)}. Review it and copy again.`,
      );
    }

    const source = await ctx.db
      .query("shifts")
      .withIndex("by_homeId_and_startsAt", (q) =>
        q.eq("homeId", home._id).gte("startsAt", fromStartMs).lt("startsAt", toStartMs),
      )
      .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
    const summary = {
      copied: 0,
      openedDueToClash: 0,
      needsNewTime: 0,
      openedInactive: 0,
      openedDueToTimeOff: 0,
    };
    if (source.length === 0) return summary;
    if (source.length > MAX_SHIFTS_PER_HOME_WEEK) {
      throw appError(
        "VALIDATION",
        `A week with more than ${MAX_SHIFTS_PER_HOME_WEEK} shifts can't be copied at once`,
      );
    }

    const memberIsActive = new Map<Id<"members">, boolean>();
    // Each member's approved time off around the target week, read once
    // (one index range per distinct member). A full read counts as a clash
    // with every copy (fails safe).
    const approvedOff = new Map<Id<"members">, { rows: Doc<"timeOff">[]; incomplete: boolean }>();
    const now = Date.now();
    for (const src of source) {
      const duration = src.endsAt - src.startsAt;
      const date = addLocalDays(localDateString(src.startsAt, tz), 7);
      const startTime = localTimeString(src.startsAt, tz);
      const start = resolveWallTime(date, startTime, tz);
      const end = resolveWallTime(
        addLocalDays(localDateString(src.endsAt, tz), 7),
        localTimeString(src.endsAt, tz),
        tz,
      );
      const startsAt = start.ms;
      let endsAt = end.ms;
      let memberId = src.memberId;
      let openedBecause: OpenedBecause | undefined;

      // A source still waiting for a new time, a wall time in the gap, or a
      // fall-back fold that leaves the copy empty or over the max length:
      // keep the source's duration as a placeholder.
      if (
        src.needsNewTime === true ||
        start.inGap ||
        end.inGap ||
        endsAt <= startsAt ||
        endsAt > latestShiftEnd(date, startTime, tz)
      ) {
        endsAt = startsAt + duration;
        openedBecause = "gap";
      } else if (memberId !== undefined) {
        let active = memberIsActive.get(memberId);
        if (active === undefined) {
          const member = await ctx.db.get("members", memberId);
          active = member !== null && member.orgId === ctx.orgId && member.status === "active";
          memberIsActive.set(memberId, active);
        }
        let off = approvedOff.get(memberId);
        if (active && off === undefined) {
          off = await overlappingTimeOff(
            ctx,
            memberId,
            "approved",
            toStartMs,
            toEndMs + SHIFT_LOOKBACK_MS,
          );
          approvedOff.set(memberId, off);
        }
        if (!active) {
          openedBecause = "inactive";
        } else if (
          off !== undefined &&
          (off.incomplete || off.rows.some((t) => t.startsAt < endsAt && startsAt < t.endsAt))
        ) {
          openedBecause = "timeOff";
        } else if ((await findOverlappingShift(ctx, memberId, startsAt, endsAt)) !== null) {
          openedBecause = "clash";
        }
      }
      if (openedBecause !== undefined) memberId = undefined;

      const copy = {
        orgId: ctx.orgId,
        homeId: home._id,
        ...(memberId === undefined ? {} : { memberId }),
        startsAt,
        endsAt,
        status: "draft" as const,
        ...(src.note === undefined ? {} : { note: src.note }),
        ...(openedBecause === "gap" ? { needsNewTime: true } : {}),
        createdBy: ctx.member._id,
        updatedAt: now,
      };
      const copyId = await ctx.db.insert("shifts", copy);
      await writeAudit(ctx, {
        action: "shifts.copyWeek",
        table: "shifts",
        docId: copyId,
        after: {
          ...shiftSnapshot(copy),
          sourceShiftId: src._id,
          ...(openedBecause === undefined ? {} : { openedBecause }),
        },
      });

      summary.copied++;
      if (openedBecause === "gap") summary.needsNewTime++;
      if (openedBecause === "inactive") summary.openedInactive++;
      if (openedBecause === "clash") summary.openedDueToClash++;
      if (openedBecause === "timeOff") summary.openedDueToTimeOff++;
    }
    return summary;
  },
});

type MemberCtx = OrgCtx & { org: Doc<"orgs">; member: Doc<"members"> };

// What publishing one home-week would do. `date` is any local day of the
// week. `ready`: drafts starting that week that can be published;
// `needsNewTime`: drafts left out because copyWeek couldn't place their time
// (placeholder times, PLAN.md §12 Step 6); `recipients`: the distinct
// members to notify: on a `ready` shift that hasn't ended by `now`, active,
// and not the caller (publishing a past week tells nobody). Only the first
// 500 shifts of the week are considered; `truncated` says there are more
// (publishWeek then refuses).
async function publishPlan(ctx: MemberCtx, homeId: Id<"homes">, date: string, now: number) {
  requireDateArg(date);
  const home = await getSchedulableHome(ctx, homeId);
  const startDate = weekStartDate(date, orgWeekStartDay(ctx.org));
  const bounds = weekBounds(startDate, home.timezone);
  const rows = await ctx.db
    .query("shifts")
    .withIndex("by_homeId_and_startsAt", (q) =>
      q.eq("homeId", home._id).gte("startsAt", bounds[0]).lt("startsAt", bounds[7]),
    )
    .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
  const drafts = rows
    .slice(0, MAX_SHIFTS_PER_HOME_WEEK)
    .filter((s) => s.orgId === ctx.orgId && s.status === "draft");
  const ready = drafts.filter((s) => s.needsNewTime !== true);
  const recipients: Id<"members">[] = [];
  const seen = new Set<Id<"members">>();
  for (const shift of ready) {
    if (shift.memberId === undefined || shift.endsAt <= now || seen.has(shift.memberId)) continue;
    seen.add(shift.memberId);
    if (await isNotifiable(ctx, shift.memberId)) recipients.push(shift.memberId);
  }
  return {
    home,
    weekStartDate: startDate,
    ready,
    needsNewTime: drafts.length - ready.length,
    recipients,
    truncated: rows.length > MAX_SHIFTS_PER_HOME_WEEK,
  };
}

// For the "Publish week" confirm: "Publish 21 shifts? 8 people will be
// notified." Admin only. `date` is any local day of the week (as listWeek);
// `now` is the client's clock (rounded to the minute so the query stays
// cached; queries can't read the clock), used only to leave people whose
// shifts have all ended out of peopleToNotify.
// draftCount: drafts publishWeek would publish (open ones included); pass
// it back as publishWeek's expectedDraftCount. needsNewTimeCount: drafts it
// will skip until they get a real time. peopleToNotify: distinct active
// members on those drafts with a shift that hasn't ended, not counting the
// caller. truncated: the week has over 500 shifts and publishWeek will
// refuse. warningCount (Step 7a/7b): drafts publishWeek would publish whose
// active member is outside their free hours for part of the shift or has
// approved time off overlapping it, each counted once ("3 shifts have
// warnings"; the grid's weekMarkers flags the same chips). It never blocks
// publishing. Read org-wide (four index ranges, not one per member); it may
// undercount past 500 active members or time-off rows. Errors: NOT_FOUND /
// VALIDATION homeId (other org / archived), VALIDATION date.
export const publishWeekPreview = adminQuery({
  args: { homeId: v.id("homes"), date: v.string(), now: v.number() },
  returns: v.object({
    weekStartDate: v.string(),
    draftCount: v.number(),
    needsNewTimeCount: v.number(),
    peopleToNotify: v.number(),
    truncated: v.boolean(),
    warningCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const plan = await publishPlan(ctx, args.homeId, args.date, args.now);
    let warningCount = 0;
    const assigned = plan.ready.filter((s) => s.memberId !== undefined);
    if (assigned.length > 0) {
      const { activeIds, byMember } = await activeAvailability(ctx);
      const timeOff = await orgTimeOff(
        ctx,
        Math.min(...assigned.map((s) => s.startsAt)),
        Math.max(...assigned.map((s) => s.endsAt)),
      );
      const warned = new Set([
        ...shiftsOutsideHours(assigned, byMember, new Map()).map((s) => s._id),
        ...shiftsDuringApprovedTimeOff(assigned, timeOffByMember(timeOff.rows, activeIds)).map(
          (s) => s._id,
        ),
      ]);
      warningCount = warned.size;
    }
    return {
      weekStartDate: plan.weekStartDate,
      draftCount: plan.ready.length,
      needsNewTimeCount: plan.needsNewTime,
      peopleToNotify: plan.recipients.length,
      truncated: plan.truncated,
      warningCount,
    };
  },
});

// Publishes one home's week ("Publish week"). Admin only. `date` is any
// local day of the week. Every draft starting that week becomes published
// with one publishedAt, open and past shifts included; drafts that still
// need a new time are skipped and counted, never published. Each member
// with a newly published shift that hasn't ended (active, not the caller)
// gets one shiftsPublished notification and one digest email listing their
// upcoming published shifts at this home that week (PLAN.md §11, Dec 21).
// `expectedDraftCount` is publishWeekPreview's draftCount, the number the
// admin confirmed. If the week now has a different number of publishable
// drafts, throws CONFLICT and publishes nothing: a double click (the second
// sees 0) or a stale confirm can't publish what the admin didn't see. With
// a matching count of 0 it writes nothing and returns zeros
// (skippedNeedsNewTime still counts the skipped).
// Audit: one shifts.publishWeek row per published shift (before
// { status: "draft" }, after { status: "published", publishedAt }).
// Errors: as publishWeekPreview, plus CONFLICT (count changed) and
// VALIDATION when the week holds more than 500 shifts.
export const publishWeek = adminMutation({
  args: { homeId: v.id("homes"), date: v.string(), expectedDraftCount: v.number() },
  returns: v.object({
    published: v.number(),
    notified: v.number(),
    skippedNeedsNewTime: v.number(),
  }),
  handler: async (ctx, args) => {
    const publishedAt = Date.now();
    const plan = await publishPlan(ctx, args.homeId, args.date, publishedAt);
    if (plan.truncated) {
      throw appError(
        "VALIDATION",
        `A week with more than ${MAX_SHIFTS_PER_HOME_WEEK} shifts can't be published at once`,
      );
    }
    if (plan.ready.length !== args.expectedDraftCount) {
      throw appError(
        "CONFLICT",
        `The week of ${weekLabel(plan.weekStartDate)} has changed since you checked: it now has ${draftCount(plan.ready.length)} to publish. Review it and publish again.`,
      );
    }
    if (plan.ready.length === 0) {
      return { published: 0, notified: 0, skippedNeedsNewTime: plan.needsNewTime };
    }
    for (const shift of plan.ready) {
      await ctx.db.patch("shifts", shift._id, {
        status: "published",
        publishedAt,
        updatedAt: publishedAt,
      });
      await writeAudit(ctx, {
        action: "shifts.publishWeek",
        table: "shifts",
        docId: shift._id,
        before: { status: "draft" },
        after: { status: "published", publishedAt },
      });
    }
    await createNotifications(
      ctx,
      plan.recipients.map((memberId) => ({
        kind: "shiftsPublished" as const,
        memberId,
        homeId: plan.home._id,
        weekStartDate: plan.weekStartDate,
        email: true,
      })),
    );
    return {
      published: plan.ready.length,
      notified: plan.recipients.length,
      skippedNeedsNewTime: plan.needsNewTime,
    };
  },
});

function draftCount(n: number): string {
  return n === 0 ? "no draft shifts" : `${n} draft ${n === 1 ? "shift" : "shifts"}`;
}

// UTC offsets run from -12:00 to +14:00, so every zone's local midnight of a
// date D falls in [D 00:00Z - 14 h, D 00:00Z + 12 h].
const MAX_OFFSET_AHEAD_MS = 14 * 60 * 60 * 1000;
const MAX_OFFSET_BEHIND_MS = 12 * 60 * 60 * 1000;

// A shift on "My shifts".
const myShiftFields = {
  _id: v.id("shifts"),
  homeId: v.id("homes"),
  homeName: v.string(),
  // The home's zone: format startsAt/endsAt in it (lib/shiftFormat.ts).
  timezone: v.string(),
  startsAt: v.number(),
  endsAt: v.number(),
  note: v.optional(v.string()),
  // The caller's pending request about this shift, if any (Step 6c): a drop
  // on My shifts ("Asked to drop · Cancel"), a claim on open shifts
  // ("Requested · Cancel").
  myRequestId: v.union(v.id("shiftRequests"), v.null()),
};

// The caller's pending requests by shift (at most MAX_PENDING_PER_MEMBER).
async function myPendingByShift(ctx: MemberCtx) {
  const pending = await pendingRequestsOf(ctx, ctx.member._id);
  return new Map(pending.map((r) => [r.shiftId, r._id]));
}

// "My shifts": the caller's published shifts across every home in the org
// for one week. Any member (staff and admins alike). `date` is any local day
// of the week; the week (per the org's week start) is taken in each shift's
// own home zone, so a shift is in it when its home-local start day is.
// - `shifts`: starting this week, oldest first, with dayIndex into `days`.
// - `continuing`: started before the week (in its home's zone) and still
//   running at its start (an overnight from the last day of last week, a
//   multi-day stay).
// Drafts are never returned. Includes shifts at homes archived since.
// `truncated` is true past 500 shifts in the week's range. VALIDATION for a
// bad date.
export const mine = orgQuery({
  args: { date: v.string() },
  returns: v.object({
    weekStartDate: v.string(),
    days: v.array(v.string()),
    shifts: v.array(v.object({ ...myShiftFields, dayIndex: v.number() })),
    continuing: v.array(v.object(myShiftFields)),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    requireDateArg(args.date);
    const startDate = weekStartDate(args.date, orgWeekStartDay(ctx.org));
    const days = Array.from({ length: 7 }, (_, i) => addLocalDays(startDate, i));
    // Wide enough for the week in any zone; each shift is then placed by its
    // own home's bounds.
    const earliest = Date.parse(`${startDate}T00:00:00Z`) - MAX_OFFSET_AHEAD_MS;
    const latest = Date.parse(`${addLocalDays(startDate, 7)}T00:00:00Z`) + MAX_OFFSET_BEHIND_MS;
    const memberId = ctx.member._id;
    const rows = await ctx.db
      .query("shifts")
      .withIndex("by_memberId_and_startsAt", (q) =>
        q.eq("memberId", memberId).gte("startsAt", earliest).lt("startsAt", latest),
      )
      .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
    // Before `earliest`, a member's shifts never overlap, so only the latest
    // few can still be running at any home's week start (findOverlappingShift
    // relies on the same invariant).
    const before = await ctx.db
      .query("shifts")
      .withIndex("by_memberId_and_startsAt", (q) =>
        q
          .eq("memberId", memberId)
          .gt("startsAt", earliest - SHIFT_LOOKBACK_MS)
          .lt("startsAt", earliest),
      )
      .order("desc")
      .take(5);

    const myRequests = await myPendingByShift(ctx);
    const homes = new Map<Id<"homes">, { home: Doc<"homes">; bounds: number[] } | null>();
    const shifts = [];
    const continuing = [];
    for (const s of [...before.reverse(), ...rows.slice(0, MAX_SHIFTS_PER_HOME_WEEK)]) {
      if (s.orgId !== ctx.orgId || s.status !== "published") continue;
      if (!homes.has(s.homeId)) {
        const home = await ctx.db.get("homes", s.homeId);
        homes.set(
          s.homeId,
          home === null || home.orgId !== ctx.orgId
            ? null
            : { home, bounds: weekBounds(startDate, home.timezone) },
        );
      }
      const entry = homes.get(s.homeId);
      if (entry === null || entry === undefined) continue;
      const { home, bounds } = entry;
      const fields = {
        _id: s._id,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        ...(s.note === undefined ? {} : { note: s.note }),
        myRequestId: myRequests.get(s._id) ?? null,
      };
      if (s.startsAt >= bounds[0] && s.startsAt < bounds[7]) {
        shifts.push({ ...fields, dayIndex: bounds.findIndex((_, i) => s.startsAt < bounds[i + 1]) });
      } else if (s.startsAt < bounds[0] && s.endsAt > bounds[0]) {
        continuing.push(fields);
      }
    }
    return {
      weekStartDate: startDate,
      days,
      shifts,
      continuing,
      truncated: rows.length > MAX_SHIFTS_PER_HOME_WEEK,
    };
  },
});

// Open shifts listed at once; `truncated` says there are more.
const MAX_OPEN_SHIFTS = 100;

// The caller's shifts read for the `clash` hints in openShifts.
const MAX_CLASH_SCAN = 200;

// Open shifts (Step 6c, PLAN.md §11 Dec 21): the org's upcoming published
// open shifts at every home, labelled by home, soonest first, at most 100
// (`truncated` says there are more). Any member. `now` is the client's
// clock rounded to the minute (queries can't read the clock): shifts
// starting at or before it are left out. Per shift: `date` is its
// home-local start date (group by day with it), `myRequestId` the caller's
// pending claim ("Requested · Cancel"), and `clash` whether the caller
// already works an overlapping shift ("You're working then"). `clash` is a
// hint from one bounded read of the caller's shifts; claim re-checks.
export const openShifts = orgQuery({
  args: { now: v.number() },
  returns: v.object({
    shifts: v.array(v.object({ ...myShiftFields, date: v.string(), clash: v.boolean() })),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("shifts")
      .withIndex("by_orgId_and_status_and_memberId_and_startsAt", (q) =>
        q
          .eq("orgId", ctx.orgId)
          .eq("status", "published")
          .eq("memberId", undefined)
          .gt("startsAt", args.now),
      )
      .take(MAX_OPEN_SHIFTS + 1);
    const open = rows.slice(0, MAX_OPEN_SHIFTS);
    if (open.length === 0) return { shifts: [], truncated: false };

    // The caller's shifts that could overlap any listed one: a member's
    // shifts never overlap, and none runs longer than SHIFT_LOOKBACK_MS.
    const mineNearby = await ctx.db
      .query("shifts")
      .withIndex("by_memberId_and_startsAt", (q) =>
        q
          .eq("memberId", ctx.member._id)
          .gt("startsAt", open[0].startsAt - SHIFT_LOOKBACK_MS)
          .lt("startsAt", Math.max(...open.map((s) => s.endsAt))),
      )
      .take(MAX_CLASH_SCAN);
    const myRequests = await myPendingByShift(ctx);

    const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
    const shifts = [];
    for (const s of open) {
      if (!homes.has(s.homeId)) {
        const home = await ctx.db.get("homes", s.homeId);
        homes.set(s.homeId, home !== null && home.orgId === ctx.orgId ? home : null);
      }
      const home = homes.get(s.homeId);
      if (home === null || home === undefined) continue;
      shifts.push({
        _id: s._id,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        ...(s.note === undefined ? {} : { note: s.note }),
        myRequestId: myRequests.get(s._id) ?? null,
        date: localDateString(s.startsAt, home.timezone),
        clash: mineNearby.some((m) => m.startsAt < s.endsAt && s.startsAt < m.endsAt),
      });
    }
    return { shifts, truncated: rows.length > MAX_OPEN_SHIFTS };
  },
});
