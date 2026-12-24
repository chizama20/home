import { v } from "convex/values";
import { adminQuery, getOwned } from "./lib/access";
import {
  freeIntervals,
  outsideHours,
  outsideHoursText,
  type ResolveCache,
} from "./lib/availabilityRules";
import { appError } from "./lib/errors";
import { isLocalDate, weekBounds, weekStartDate } from "./lib/localTime";
import {
  activeAvailability,
  checkMember,
  shiftsDuringApprovedTimeOff,
  shiftsOutsideHours,
  timeOffByMember,
} from "./lib/scheduleWarnings";
import { orgTimeOff } from "./lib/timeOff";
import { formatTimeOff } from "./lib/timeOffRules";
import { MAX_SHIFTS_PER_HOME_WEEK, SHIFT_LOOKBACK_MS } from "./lib/shiftRules";

// Scheduling warnings for admins (Step 7a, docs/step-7-phase0-domain-
// model.md §5.1): the shift dialog's note, the person picker's tags and the
// week grid's markers. Admin only: a coworker's hours and time off stay
// private (R5).
// Warn, never block: shifts.create / update don't call these and never
// throw for unavailability; the dialog's Save reads "Assign anyway" when
// assignmentCheck warns of approved time off or outside hours. All
// reactive.

const intervalValidator = v.object({ startsAt: v.number(), endsAt: v.number() });

// A shift-sized window: finite, start before end, at most SHIFT_LOOKBACK_MS
// long (any valid shift fits). VALIDATION otherwise.
function requireWindow(startsAt: number, endsAt: number): void {
  if (
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    endsAt <= startsAt ||
    endsAt - startsAt > SHIFT_LOOKBACK_MS
  ) {
    throw appError("VALIDATION", "Enter a valid shift time");
  }
}

// The kinds of assignmentCheck warnings. approvedTimeOff and outsideHours
// turn Save into "Assign anyway"; pendingTimeOff is a grey info line.
const warningKindValidator = v.union(
  v.literal("approvedTimeOff"),
  v.literal("outsideHours"),
  v.literal("pendingTimeOff"),
);

// The shift dialog's warnings for assigning `memberId` to [startsAt,
// endsAt) (the times the form resolves to, lib/shiftRules.ts
// resolveShiftTimes). Admin only. Empty when they are free throughout with
// no time off, or are deactivated. Otherwise, in this order:
// - approvedTimeOff, one per overlapping approved request: "Jane Doe is off
//   Dec 24–26 (approved time off)"; also "Couldn't check all of Jane Doe's
//   time off" when a read was full (fails safe);
// - outsideHours, one per weekday the outside time falls on (in the
//   member's zone): "Outside Jane Doe's free hours. Fridays: 9:00 AM – 5:00
//   PM" or "Jane Doe isn't free on Tuesdays";
// - pendingTimeOff (information only), one per overlapping pending
//   request: "Jane Doe asked for time off Dec 24–26 (pending)".
// Errors: NOT_FOUND (another org's member); VALIDATION (bad window).
export const assignmentCheck = adminQuery({
  args: { memberId: v.id("members"), startsAt: v.number(), endsAt: v.number() },
  returns: v.object({
    warnings: v.array(v.object({ kind: warningKindValidator, text: v.string() })),
  }),
  handler: async (ctx, args) => {
    requireWindow(args.startsAt, args.endsAt);
    const member = await getOwned(ctx, "members", args.memberId);
    const check = await checkMember(ctx, member, args.startsAt, args.endsAt);
    // Time-off words show the year when it isn't the shift's (queries have
    // no clock).
    const hasOutside = check.availability !== null && check.outsideHours.length > 0;
    if (
      !hasOutside &&
      check.approvedTimeOff.length === 0 &&
      check.pendingTimeOff.length === 0 &&
      !check.timeOffIncomplete
    ) {
      return { warnings: [] };
    }
    const name = (await ctx.db.get("users", member.userId))?.name ?? null;
    const who = name ?? "This person";
    const warnings: { kind: "approvedTimeOff" | "outsideHours" | "pendingTimeOff"; text: string }[] = [];
    for (const row of check.approvedTimeOff) {
      warnings.push({ kind: "approvedTimeOff", text: `${who} is off ${formatTimeOff(row, args.startsAt)} (approved time off)` });
    }
    if (check.timeOffIncomplete) {
      warnings.push({
        kind: "approvedTimeOff",
        text: `Couldn't check all of ${name === null ? "this person's" : `${name}'s`} time off`,
      });
    }
    if (check.availability !== null && hasOutside) {
      for (const text of outsideHoursText(check.availability, check.outsideHours, name)) {
        warnings.push({ kind: "outsideHours", text });
      }
    }
    for (const row of check.pendingTimeOff) {
      warnings.push({ kind: "pendingTimeOff", text: `${who} asked for time off ${formatTimeOff(row, args.startsAt)} (pending)` });
    }
    return { warnings };
  },
});

// The person picker's tags for a shift at [startsAt, endsAt). Admin only.
// Lists only the active members with a tag (absent = free, no time off):
// - outsideHours true: "Not free then";
// - timeOff "approved": "Off (approved)"; "pending": "Asked for time off".
// Within 6a's groups: free first, then "Not free then", then "Off
// (approved)". Four index ranges whatever the roster size; truncated: a
// roster, availability or time-off read hit its 500 cap, so some tags may
// be missing.
// Errors: VALIDATION (bad window).
export const pickerTags = adminQuery({
  args: { startsAt: v.number(), endsAt: v.number() },
  returns: v.object({
    members: v.array(
      v.object({
        memberId: v.id("members"),
        outsideHours: v.boolean(),
        timeOff: v.union(v.literal("approved"), v.literal("pending"), v.null()),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    requireWindow(args.startsAt, args.endsAt);
    const { activeIds, byMember, truncated } = await activeAvailability(ctx);
    const timeOff = await orgTimeOff(ctx, args.startsAt, args.endsAt);
    const timeOffOf = timeOffByMember(timeOff.rows, activeIds);
    const cache: ResolveCache = new Map();
    const members = [];
    for (const memberId of activeIds) {
      const availability = byMember.get(memberId);
      const outside =
        availability !== undefined &&
        outsideHours(availability, args.startsAt, args.endsAt, cache).length > 0;
      const rows = timeOffOf.get(memberId) ?? [];
      const status = rows.some((r) => r.status === "approved")
        ? ("approved" as const)
        : rows.length > 0
          ? ("pending" as const)
          : null;
      if (outside || status !== null) members.push({ memberId, outsideHours: outside, timeOff: status });
    }
    return { members, truncated: truncated || timeOff.truncated };
  },
});

// A time-off request as the week grid's badges read it ("Off", "Off until
// 2p", "Off from 6p", dashed "Off? (asked)"): clip [startsAt, endsAt) to a
// day's bounds in the home's zone.
const markerTimeOffValidator = v.object({
  _id: v.id("timeOff"),
  status: v.union(v.literal("approved"), v.literal("pending")),
  allDay: v.boolean(),
  startsAt: v.number(),
  endsAt: v.number(),
});

// The week grid's availability markers for one home-week (the same
// homeId/date as shifts.listWeek; kept separate so staff grids never load
// it). Admin only.
// - members: one entry per active member of the org (up to 500), whatever
//   home they belong to; match them to grid rows by memberId. A row with no
//   entry (a deactivated member on a past shift) gets no markers. `free` is
//   null when they never saved availability (free at all times: no
//   markers); otherwise their free time during the week as instants
//   (merged, sorted, clipped to the week). For a day cell, clip `free` to
//   the day's bounds (lib/localTime.ts weekBounds with `timezone`): nothing
//   left → "Not free"; the whole day → no marker; otherwise "Free 7a–3p" in
//   the home's zone. `timeOff`: their approved and pending requests
//   overlapping the week, soonest first (Step 7b).
// - outsideHoursShiftIds: assigned shifts drawn on this week's grid (those
//   starting this week and those continuing into it) whose member is
//   outside their free hours for part of the shift: the chip's warning icon.
// - approvedTimeOffShiftIds: the same, for shifts overlapping their
//   member's approved time off (Step 7b).
// truncated: a roster, time-off (500) or shift read (500) hit its cap.
// Errors: NOT_FOUND (another org's or an archived home), VALIDATION date.
export const weekMarkers = adminQuery({
  args: { homeId: v.id("homes"), date: v.string() },
  returns: v.object({
    weekStartDate: v.string(),
    timezone: v.string(),
    members: v.array(
      v.object({
        memberId: v.id("members"),
        free: v.union(v.array(intervalValidator), v.null()),
        timeOff: v.array(markerTimeOffValidator),
      }),
    ),
    outsideHoursShiftIds: v.array(v.id("shifts")),
    approvedTimeOffShiftIds: v.array(v.id("shifts")),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    if (!isLocalDate(args.date)) throw appError("VALIDATION", "Enter a valid date", "date");
    const home = await getOwned(ctx, "homes", args.homeId);
    if (home.archivedAt !== undefined) throw appError("NOT_FOUND", "Not found");
    // Missing weekStartDay means Sunday (schema.ts, orgs).
    const startDate = weekStartDate(args.date, ctx.org.weekStartDay ?? 0);
    const bounds = weekBounds(startDate, home.timezone);

    const { activeIds, byMember, truncated: rosterTruncated } = await activeAvailability(ctx);
    // Wide enough for every shift drawn: continuing ones start up to
    // SHIFT_LOOKBACK_MS before the week, and this week's may end that far
    // after it.
    const timeOff = await orgTimeOff(ctx, bounds[0] - SHIFT_LOOKBACK_MS, bounds[7] + SHIFT_LOOKBACK_MS);
    const timeOffOf = timeOffByMember(timeOff.rows, activeIds);
    const cache: ResolveCache = new Map();
    const members = activeIds.map((memberId) => {
      const availability = byMember.get(memberId);
      return {
        memberId,
        free: availability === undefined ? null : freeIntervals(availability, bounds[0], bounds[7], cache),
        timeOff: (timeOffOf.get(memberId) ?? [])
          .filter((t) => t.startsAt < bounds[7] && t.endsAt > bounds[0])
          .map((t) => ({
            _id: t._id,
            status: t.status === "approved" ? ("approved" as const) : ("pending" as const),
            allDay: t.allDay,
            startsAt: t.startsAt,
            endsAt: t.endsAt,
          })),
      };
    });

    // The same two ranges listWeek draws: shifts starting this week, and
    // those started up to SHIFT_LOOKBACK_MS before it still running.
    const weekRows = await ctx.db
      .query("shifts")
      .withIndex("by_homeId_and_startsAt", (q) =>
        q.eq("homeId", home._id).gte("startsAt", bounds[0]).lt("startsAt", bounds[7]),
      )
      .take(MAX_SHIFTS_PER_HOME_WEEK + 1);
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
    // The home belongs to ctx.orgId (getOwned), and so do its shifts.
    const drawn = [
      ...earlierRows.slice(0, MAX_SHIFTS_PER_HOME_WEEK).filter((s) => s.endsAt > bounds[0]),
      ...weekRows.slice(0, MAX_SHIFTS_PER_HOME_WEEK),
    ];

    return {
      weekStartDate: startDate,
      timezone: home.timezone,
      members,
      outsideHoursShiftIds: shiftsOutsideHours(drawn, byMember, cache).map((s) => s._id),
      approvedTimeOffShiftIds: shiftsDuringApprovedTimeOff(drawn, timeOffOf).map((s) => s._id),
      truncated:
        rosterTruncated ||
        timeOff.truncated ||
        weekRows.length > MAX_SHIFTS_PER_HOME_WEEK ||
        earlierRows.length > MAX_SHIFTS_PER_HOME_WEEK,
    };
  },
});
