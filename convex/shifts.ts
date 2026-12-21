import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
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
  SHIFT_LOOKBACK_MS,
  latestShiftEnd,
  resolveShiftTimes,
  validateShiftNote,
} from "./lib/shiftRules";
import { formatShiftRange } from "./lib/shiftFormat";
import { findOverlappingShift, shiftSnapshot } from "./lib/shifts";
import { shiftStatusValidator } from "./lib/validators";

// Shifts one home-week can hold for listWeek and copyWeek. A home runs ~3
// shifts a day (~21 a week). copyWeek's cost per shift is at most 1 member
// read, 2 overlap index ranges, 1 insert and 1 audit row, so 500 shifts is
// ~1,500 index ranges (limit 4,096) and ~1,000 writes (limit 16,000).
const MAX_SHIFTS_PER_HOME_WEEK = 500;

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
};

function toWeekShift(s: Doc<"shifts">) {
  return {
    _id: s._id,
    memberId: s.memberId ?? null,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    status: s.status,
    ...(s.note === undefined ? {} : { note: s.note }),
    needsNewTime: s.needsNewTime === true,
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
        ...toWeekShift(s),
        // The range guarantees bounds[0] <= startsAt < bounds[7].
        dayIndex: bounds.findIndex((_, i) => s.startsAt < bounds[i + 1]),
      })),
      continuing: continuing.map(toWeekShift),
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

// Replaces a shift's home, member, times and note with the form's values:
// an omitted memberId opens the shift, an omitted note clears it. Status is
// kept (a published shift's edit goes live at once, PLAN.md §11 Dec 21).
// Admin only; started and past shifts can be edited too. Clears
// needsNewTime. Same errors as create, plus NOT_FOUND for the shift. No
// change: no write, no audit row.
export const update = adminMutation({
  args: { shiftId: v.id("shifts"), ...shiftFormFields },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { shiftId, ...form } = args;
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
    const after = shiftSnapshot({ ...fields, status: shift.status });
    await writeAudit(ctx, {
      action: "shifts.update",
      table: "shifts",
      docId: shift._id,
      before: shiftSnapshot(shift),
      // noteChanged: the note text itself is never audited.
      after: fields.note === shift.note ? after : { ...after, noteChanged: true },
    });
    return null;
  },
});

// Deletes a shift, past or future. Admin only. NOT_FOUND for another org's.
export const remove = adminMutation({
  args: { shiftId: v.id("shifts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const shift = await getOwned(ctx, "shifts", args.shiftId);
    await ctx.db.delete("shifts", shift._id);
    await writeAudit(ctx, {
      action: "shifts.remove",
      table: "shifts",
      docId: shift._id,
      before: shiftSnapshot(shift),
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
type OpenedBecause = "gap" | "inactive" | "clash";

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
// - its member already has an overlapping shift (any home, or an earlier
//   copy).
// `expectedTargetCount` is copyWeekPreview's targetCount, the number the
// admin confirmed. If the target week now holds a different number, throws
// CONFLICT and copies nothing: a double click or a stale confirm can't copy
// twice (PLAN.md §11, Dec 21: warn with the count, then copy).
// Returns counts: `copied` is every shift created; the other three are the
// disjoint subsets left open for each reason. An empty source week copies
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
    const summary = { copied: 0, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0 };
    if (source.length === 0) return summary;
    if (source.length > MAX_SHIFTS_PER_HOME_WEEK) {
      throw appError(
        "VALIDATION",
        `A week with more than ${MAX_SHIFTS_PER_HOME_WEEK} shifts can't be copied at once`,
      );
    }

    const memberIsActive = new Map<Id<"members">, boolean>();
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
        if (!active) {
          openedBecause = "inactive";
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
    }
    return summary;
  },
});
