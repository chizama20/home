import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
// internalMutation only for checkMissedClockOut, scheduled at each clock-in:
// it has no caller, so no org wrapper applies. It re-reads the punch and
// acts only on one still open and unflagged at its (current) due time.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type QueryCtx } from "./_generated/server";
import {
  adminMutation,
  adminQuery,
  getOwned,
  orgMutation,
  orgQuery,
} from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { spendMemberLimit } from "./lib/rateLimits";
import { weekBounds, weekStartDate } from "./lib/localTime";
import { createNotifications, type NewNotice } from "./lib/notifications";
import {
  flagMissedClockOut,
  memberName,
  needsReviewItemValidator,
  needsReviewList,
  openPunchOf,
  punchesOfShift,
  scheduleMissedCheck,
  shiftOf,
} from "./lib/punches";
import {
  EARLY_WINDOW_MS,
  MAX_PUNCH_EDITS,
  MAX_PUNCH_MS,
  cleanPunchNote,
  formatPunchClock,
  isPastDue,
  lateClockIn,
  missedClockOutDue,
  nonVoidEditCount,
  pickClockInShift,
  punchSnapshot,
  validatePunchTimes,
} from "./lib/punchRules";
import {
  CHANGED,
  applyPunchEdit,
  assertCanEdit,
  assertNoOverlap,
  closePendingFix,
  linkShift,
  markShiftPunched,
  noticePunchEdited,
  punchTimes,
  syncShiftPunched,
  type AdminCtx,
} from "./lib/punchEdits";
import { formatShiftRange } from "./lib/shiftFormat";
import { closeRequest, pendingRequestsOfShift } from "./lib/shiftRequests";
import { MAX_SHIFT_DAYS } from "./lib/shiftRules";
import { assertHoursUnlocked, lockedFlags, punchInterval } from "./lib/timesheetLock";
import {
  clockOutSourceValidator,
  fixTimesValidator,
  punchEditActionValidator,
  punchStatusValidator,
} from "./lib/validators";

// The time clock (Step 8a, docs/step-8-phase0-domain-model.md §5). Every
// active member clocks in and out for themselves (admins too); nobody clocks
// in or out for someone else. Clock-in and Clock out take the server's
// clock; the only instant a person supplies is "When did you leave?", which
// always waits for an admin's check (reviewNeeded). Admins review missed
// clock-outs with Set clock-out and Check, each with a note that is admins
// only: never audited, notified, emailed or returned to staff. Punches are
// never deleted. Staff asking about someone else's punch get NOT_FOUND.

const HOUR_MS = 60 * 60 * 1000;

// "Next shift" on the clock card and the "Clock-in opens at" message look
// this far ahead.
const NEXT_SHIFT_MS = 24 * HOUR_MS;

// Shifts read when looking for the next published one (drafts are skipped).
const NEXT_SCAN = 10;

// Who's on now: open punches at one home, and shifts that may be running.
const WHO_PUNCH_LIMIT = 100;
const WHO_SHIFT_LIMIT = 200;

// Punches one week list reads.
const LIST_LIMIT = 1000;
const MINE_LIMIT = 200;
// One home's punches started in the 5 days before a week, read for those
// running into it.
const CARRY_SCAN = 200;

// Admins told about a missed clock-out.
const MAX_ADMINS_NOTIFIED = 50;

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

const shiftTimesValidator = v.object({
  startsAt: v.number(),
  endsAt: v.number(),
});

function shiftTimes(shift: Doc<"shifts"> | null) {
  return shift === null
    ? null
    : { startsAt: shift.startsAt, endsAt: shift.endsAt };
}

// The org's weekStartDay (0 = Sunday), as the schedule uses.
function orgWeekStartDay(org: Doc<"orgs">): number {
  return org.weekStartDay ?? 0;
}

// Clock-in's candidate shifts for `memberId` at `now` (§5.1, S9): the shift
// running now and the first starting within the early window, published
// only. A member's shifts never overlap, so these two reads find every
// possible candidate (shifts can be shorter than the window, so the window
// read takes two).
async function candidateShifts(
  ctx: OrgCtx,
  memberId: Id<"members">,
  now: number,
): Promise<Doc<"shifts">[]> {
  const running = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q.eq("memberId", memberId).lte("startsAt", now),
    )
    .order("desc")
    .first();
  const upcoming = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q
        .eq("memberId", memberId)
        .gt("startsAt", now)
        .lte("startsAt", now + EARLY_WINDOW_MS),
    )
    .take(2);
  const usable = (s: Doc<"shifts">) =>
    s.orgId === ctx.orgId && s.status === "published";
  const candidates =
    running !== null && running.endsAt > now && usable(running)
      ? [running]
      : [];
  const next = upcoming.find(usable);
  return next === undefined ? candidates : [...candidates, next];
}

// The member's next published shift starting after `now` within 24 h, or
// null. One bounded read (drafts skipped).
async function nextShift(
  ctx: OrgCtx,
  memberId: Id<"members">,
  now: number,
): Promise<Doc<"shifts"> | null> {
  const rows = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q
        .eq("memberId", memberId)
        .gt("startsAt", now)
        .lte("startsAt", now + NEXT_SHIFT_MS),
    )
    .take(NEXT_SCAN);
  return (
    rows.find((s) => s.orgId === ctx.orgId && s.status === "published") ?? null
  );
}

// The caller's own punch: NOT_FOUND for anyone else's (as for another org's).
async function getMyPunch(
  ctx: OrgCtx & { member: Doc<"members"> },
  punchId: Id<"punches">,
): Promise<Doc<"punches">> {
  const punch = await getOwned(ctx, "punches", punchId);
  if (punch.memberId !== ctx.member._id)
    throw appError("NOT_FOUND", "Not found");
  return punch;
}

async function homeOf(ctx: OrgCtx, homeId: Id<"homes">): Promise<Doc<"homes">> {
  return await getOwned(ctx, "homes", homeId);
}

// Clocks the caller in (§5.1). Any active member, for themselves.
// - Without unscheduledHomeId: ties to the candidate shift whose start is
//   nearest to now (lib/punchRules.ts pickClockInShift): the shift running
//   now or one starting within 15 minutes, published, at any home.
// - With unscheduledHomeId ("Not on the schedule? Clock in anyway"): at
//   that home, tied to a candidate there if there is one, else Unscheduled.
// Writes: the punch (server time), the shift's hasPunches, cancels the
// caller's own pending drop on that shift (no notice), one audit row, and
// the missed clock-out check at its due time. `late`: this is the shift's
// first clock-in and it is 5+ minutes after the start.
// Errors: CONFLICT when already clocked in ("You're already clocked in at
// Maple House since 6:58 AM.") or the home is archived; VALIDATION when
// there's nothing to clock in to ("Clock-in opens at 2:45 PM, 15 minutes
// before your shift."); NOT_FOUND homeId; RATE_LIMITED past the punchClock
// limit (lib/rateLimits.ts; only successful clock-ins count).
export const clockIn = orgMutation({
  args: { unscheduledHomeId: v.optional(v.id("homes")) },
  returns: v.object({
    punchId: v.id("punches"),
    clockInAt: v.number(),
    homeName: v.string(),
    timezone: v.string(),
    shiftId: v.union(v.id("shifts"), v.null()),
    late: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await spendMemberLimit(ctx, "punchClock", ctx.member._id, "Too many clock-ins. Wait a few minutes, then try again.");
    const now = Date.now();
    const memberId = ctx.member._id;
    const open = await openPunchOf(ctx, memberId);
    if (open !== null) {
      const home = await ctx.db.get("homes", open.homeId);
      throw appError(
        "CONFLICT",
        home === null
          ? "You're already clocked in."
          : `You're already clocked in at ${home.name} since ${formatPunchClock(open.clockInAt, home.timezone)}.`,
      );
    }
    const candidates = await candidateShifts(ctx, memberId, now);

    let shift: Doc<"shifts"> | null;
    let home: Doc<"homes">;
    if (args.unscheduledHomeId === undefined) {
      shift = pickClockInShift(candidates, now);
      if (shift === null) {
        const next = await nextShift(ctx, memberId, now);
        if (next !== null) {
          const nextHome = await homeOf(ctx, next.homeId);
          throw appError(
            "VALIDATION",
            `Clock-in opens at ${formatPunchClock(next.startsAt - EARLY_WINDOW_MS, nextHome.timezone)}, 15 minutes before your shift.`,
          );
        }
        throw appError(
          "VALIDATION",
          'You\'re not on the schedule now. Use "Not on the schedule? Clock in anyway".',
        );
      }
      home = await homeOf(ctx, shift.homeId);
    } else {
      home = await getOwned(ctx, "homes", args.unscheduledHomeId, "homeId");
      if (home.archivedAt !== undefined)
        throw appError("CONFLICT", "That home is archived", "homeId");
      shift = pickClockInShift(
        candidates.filter((s) => s.homeId === home._id),
        now,
      );
    }

    const punch = {
      orgId: ctx.orgId,
      memberId,
      homeId: home._id,
      ...(shift === null ? {} : { shiftId: shift._id }),
      status: "open" as const,
      clockInAt: now,
      source: "clock" as const,
      edits: [],
    };
    const punchId = await ctx.db.insert("punches", punch);
    let late = false;
    if (shift !== null) {
      if (shift.hasPunches !== true) {
        late = lateClockIn(shift, [punch]);
        await ctx.db.patch("shifts", shift._id, { hasPunches: true });
      }
      // They're working it after all: their own pending drop is cancelled.
      for (const request of await pendingRequestsOfShift(ctx, shift._id)) {
        if (request.kind === "drop" && request.requesterId === memberId) {
          await closeRequest(ctx, request, "cancelled", {
            via: "punches.clockIn",
          });
        }
      }
    }
    await writeAudit(ctx, {
      action: "punches.clockIn",
      table: "punches",
      docId: punchId,
      after: punchSnapshot(punch),
    });
    await scheduleMissedCheck(ctx, punchId, missedClockOutDue(punch, shift));
    return {
      punchId,
      clockInAt: now,
      homeName: home.name,
      timezone: home.timezone,
      shiftId: shift?._id ?? null,
      late,
    };
  },
});

// Clocks the caller out of their own open punch at the server's time.
// Early clock-outs are fine (Step 9 shows scheduled vs actual). A flagged
// punch stays reviewNeeded. Errors: NOT_FOUND (another's); CONFLICT when
// already clocked out, or when the clock-in is over 5 days old ("Tell us
// when you left" instead: reportLeftAt).
// No Step 9 lock check: an open punch blocks approval of every period after
// its start, so no approved window can contain it (reportLeftAt likewise).
export const clockOut = orgMutation({
  args: { punchId: v.id("punches") },
  returns: v.object({ clockOutAt: v.number() }),
  handler: async (ctx, args) => {
    const punch = await getMyPunch(ctx, args.punchId);
    if (punch.status !== "open")
      throw appError("CONFLICT", "You're already clocked out.");
    const now = Date.now();
    if (now - punch.clockInAt > MAX_PUNCH_MS) {
      throw appError(
        "CONFLICT",
        "This clock-in is too old to close here. Tell us when you left.",
      );
    }
    const patch = {
      status: "closed" as const,
      clockOutAt: now,
      clockOutSource: "clock" as const,
    };
    await ctx.db.patch("punches", punch._id, patch);
    await writeAudit(ctx, {
      action: "punches.clockOut",
      table: "punches",
      docId: punch._id,
      before: punchSnapshot(punch),
      after: punchSnapshot({ ...punch, ...patch }),
    });
    return { clockOutAt: now };
  },
});

// "When did you leave?": closes the caller's own open punch at `leftAt`
// (UTC ms, picked in the punch's home zone; the form handles the fall-back
// hour's EDT/EST choice) and leaves it for an admin to check (reviewNeeded).
// No notice. Errors: NOT_FOUND (another's); CONFLICT when not open;
// VALIDATION leftAt (not after the clock-in, in the future, over 5 days).
export const reportLeftAt = orgMutation({
  args: { punchId: v.id("punches"), leftAt: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const punch = await getMyPunch(ctx, args.punchId);
    if (punch.status !== "open")
      throw appError("CONFLICT", "You're already clocked out.");
    const problem = validatePunchTimes(
      { clockInAt: punch.clockInAt, clockOutAt: args.leftAt },
      Date.now(),
      "leftAt",
    );
    if (problem !== null)
      throw appError("VALIDATION", problem.message, problem.field);
    const patch = {
      status: "closed" as const,
      clockOutAt: args.leftAt,
      clockOutSource: "reported" as const,
      reviewNeeded: true as const,
    };
    await ctx.db.patch("punches", punch._id, patch);
    await writeAudit(ctx, {
      action: "punches.reportLeftAt",
      table: "punches",
      docId: punch._id,
      before: punchSnapshot(punch),
      after: punchSnapshot({ ...punch, ...patch }),
    });
    return null;
  },
});

// The staff clock card (§5.3). Any member, their own. `now` is the client's
// clock rounded to the minute (queries can't read the clock).
// - open: their open punch, with its shift and `due` (the client shows "When
//   did you leave?" once now ≥ due);
// - candidates: up to 2 published shifts clock-in could tie to; the client
//   runs lib/punchRules.ts pickClockInShift on them, so the button says
//   exactly what clockIn will do;
// - next: their next published shift within 24 h ("Clock in opens at …").
export const myClock = orgQuery({
  args: { now: v.number() },
  returns: v.object({
    me: v.object({ name: v.union(v.string(), v.null()) }),
    open: v.union(
      v.object({
        punchId: v.id("punches"),
        homeName: v.string(),
        timezone: v.string(),
        clockInAt: v.number(),
        shift: v.union(shiftTimesValidator, v.null()),
        due: v.number(),
      }),
      v.null(),
    ),
    candidates: v.array(
      v.object({
        shiftId: v.id("shifts"),
        homeId: v.id("homes"),
        homeName: v.string(),
        timezone: v.string(),
        startsAt: v.number(),
        endsAt: v.number(),
      }),
    ),
    next: v.union(
      v.object({
        shiftId: v.id("shifts"),
        homeName: v.string(),
        timezone: v.string(),
        startsAt: v.number(),
        endsAt: v.number(),
      }),
      v.null(),
    ),
  }),
  handler: async (ctx, args) => {
    const memberId = ctx.member._id;
    const name = (await ctx.db.get("users", ctx.member.userId))?.name ?? null;
    const punch = await openPunchOf(ctx, memberId);
    let open = null;
    if (punch !== null && punch.orgId === ctx.orgId) {
      const home = await homeOf(ctx, punch.homeId);
      const shift = await shiftOf(ctx, punch);
      open = {
        punchId: punch._id,
        homeName: home.name,
        timezone: home.timezone,
        clockInAt: punch.clockInAt,
        shift: shiftTimes(shift),
        due: missedClockOutDue(punch, shift),
      };
    }
    const candidates = [];
    for (const shift of await candidateShifts(ctx, memberId, args.now)) {
      const home = await homeOf(ctx, shift.homeId);
      candidates.push({
        shiftId: shift._id,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
      });
    }
    const upcoming = await nextShift(ctx, memberId, args.now);
    let next = null;
    if (upcoming !== null) {
      const home = await homeOf(ctx, upcoming.homeId);
      next = {
        shiftId: upcoming._id,
        homeName: home.name,
        timezone: home.timezone,
        startsAt: upcoming.startsAt,
        endsAt: upcoming.endsAt,
      };
    }
    return { me: { name }, open, candidates, next };
  },
});

// Order of who's-on rows: problems first.
const WHO_STATE_ORDER = {
  missedClockOut: 0,
  notClockedIn: 1,
  clockedIn: 2,
  unscheduled: 3,
} as const;

// Who's on now at one home (§5.3, M2). Admin only. `now` as in myClock.
// Rows, in this order of precedence per person:
// - missedClockOut: an open punch here, past due (lib/punchRules.ts
//   isPastDue), with or without a shift;
// - clockedIn: an open punch here, not past due, tied to a shift;
// - unscheduled: an open punch here, not past due, with no shift;
// - notClockedIn: a published, assigned shift here running now whose
//   member has no open punch here; elsewhereHomeName names the home they're
//   clocked in at instead ("Not clocked in · clocked in at Dixie"), else
//   null (always null on the other states).
// Sorted missedClockOut, notClockedIn, clockedIn, unscheduled, then by
// time. active false: deactivated ("No access"). shiftRunningNobodyIn: a
// shift here is running and no row is clockedIn or unscheduled (a past-due
// punch isn't cover): "Maple House has a shift now but nobody is clocked
// in". truncated: a read hit its limit (100 punches, 200 shifts).
// Errors: NOT_FOUND (another org's home).
export const whoIsOn = adminQuery({
  args: { homeId: v.id("homes"), now: v.number() },
  returns: v.object({
    timezone: v.string(),
    rows: v.array(
      v.union(
        v.object({
          memberId: v.id("members"),
          name: v.union(v.string(), v.null()),
          active: v.boolean(),
          state: v.union(
            v.literal("missedClockOut"),
            v.literal("clockedIn"),
            v.literal("unscheduled"),
          ),
          clockInAt: v.number(),
          shift: v.union(shiftTimesValidator, v.null()),
          elsewhereHomeName: v.null(),
        }),
        v.object({
          memberId: v.id("members"),
          name: v.union(v.string(), v.null()),
          active: v.boolean(),
          state: v.literal("notClockedIn"),
          clockInAt: v.null(),
          shift: v.union(shiftTimesValidator, v.null()),
          elsewhereHomeName: v.union(v.string(), v.null()),
        }),
      ),
    ),
    shiftRunningNobodyIn: v.boolean(),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const home = await homeOf(ctx, args.homeId);
    const now = args.now;
    const punches = await ctx.db
      .query("punches")
      .withIndex("by_homeId_and_status", (q) =>
        q.eq("homeId", home._id).eq("status", "open"),
      )
      .take(WHO_PUNCH_LIMIT + 1);
    // Shifts that haven't ended and may already have started (none starts
    // more than MAX_SHIFT_DAYS + DST slack before its end).
    const shiftRows = await ctx.db
      .query("shifts")
      .withIndex("by_homeId_and_endsAt", (q) =>
        q
          .eq("homeId", home._id)
          .gt("endsAt", now)
          .lte("endsAt", now + MAX_SHIFT_DAYS * 24 * HOUR_MS + HOUR_MS),
      )
      .take(WHO_SHIFT_LIMIT + 1);
    const running = shiftRows
      .slice(0, WHO_SHIFT_LIMIT)
      .filter(
        (s) =>
          s.startsAt <= now &&
          s.status === "published" &&
          s.memberId !== undefined,
      );

    const members = new Map<Id<"members">, Doc<"members"> | null>();
    const memberOf = async (memberId: Id<"members">) => {
      if (!members.has(memberId)) {
        const member = await ctx.db.get("members", memberId);
        members.set(
          memberId,
          member !== null && member.orgId === ctx.orgId ? member : null,
        );
      }
      return members.get(memberId) ?? null;
    };
    const nameOf = async (memberId: Id<"members">) => {
      const member = await memberOf(memberId);
      return member === null
        ? null
        : ((await ctx.db.get("users", member.userId))?.name ?? null);
    };

    const rows = [];
    const here = new Set<Id<"members">>();
    for (const punch of punches.slice(0, WHO_PUNCH_LIMIT)) {
      const shift = await shiftOf(ctx, punch);
      here.add(punch.memberId);
      rows.push({
        memberId: punch.memberId,
        name: await nameOf(punch.memberId),
        active: (await memberOf(punch.memberId))?.status === "active",
        state: isPastDue(punch, shift, now)
          ? ("missedClockOut" as const)
          : shift === null
            ? ("unscheduled" as const)
            : ("clockedIn" as const),
        clockInAt: punch.clockInAt,
        shift: shiftTimes(shift),
        elsewhereHomeName: null,
      });
    }
    for (const shift of running) {
      const memberId = shift.memberId!;
      if (here.has(memberId)) continue;
      here.add(memberId);
      const elsewhere = await openPunchOf(ctx, memberId);
      const elsewhereHome =
        elsewhere === null ? null : await ctx.db.get("homes", elsewhere.homeId);
      rows.push({
        memberId,
        name: await nameOf(memberId),
        active: (await memberOf(memberId))?.status === "active",
        state: "notClockedIn" as const,
        clockInAt: null,
        shift: shiftTimes(shift),
        elsewhereHomeName: elsewhereHome?.name ?? null,
      });
    }
    rows.sort(
      (a, b) =>
        WHO_STATE_ORDER[a.state] - WHO_STATE_ORDER[b.state] ||
        (a.clockInAt ?? a.shift?.startsAt ?? 0) -
          (b.clockInAt ?? b.shift?.startsAt ?? 0),
    );
    return {
      timezone: home.timezone,
      rows,
      shiftRunningNobodyIn:
        running.length > 0 &&
        !rows.some((r) => r.state === "clockedIn" || r.state === "unscheduled"),
      truncated:
        punches.length > WHO_PUNCH_LIMIT || shiftRows.length > WHO_SHIFT_LIMIT,
    };
  },
});

// "Clock-outs to check" (§5.3), all homes, oldest clock-in first: punches
// waiting for an admin (flagged, reported, clocked out after the flag) and
// open punches already past due. Admin only. `now` as in myClock. The same
// data is requests.inbox's clockOutsToCheck group.
export const needsReview = adminQuery({
  args: { now: v.number() },
  returns: v.object({
    items: v.array(needsReviewItemValidator),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => await needsReviewList(ctx, args.now),
});

// The deactivate dialog's warning (S5): the member's open punch, or null.
// Admin only. Errors: NOT_FOUND (another org's member).
export const openOf = adminQuery({
  args: { memberId: v.id("members") },
  returns: v.union(
    v.object({
      punchId: v.id("punches"),
      homeName: v.string(),
      timezone: v.string(),
      clockInAt: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const member = await getOwned(ctx, "members", args.memberId);
    const punch = await openPunchOf(ctx, member._id);
    if (punch === null) return null;
    const home = await homeOf(ctx, punch.homeId);
    return {
      punchId: punch._id,
      homeName: home.name,
      timezone: home.timezone,
      clockInAt: punch.clockInAt,
    };
  },
});

// The labels every punch list shows, derived (never stored except
// `missed`): late (this is the shift's earliest non-voided punch and it
// clocked in 5+ min after the start; a later punch on it never is),
// unscheduled (no shift), missed (flagged as a missed clock-out), edited
// (an admin changed, set, added or voided it: "Edited by admin"), checked
// (an admin confirmed its times: "Checked by admin", shown when not
// edited), reviewNeeded (waiting for an admin).
// `due` is set while open, so the client can show "missed clock-out now".
// A voided punch (admin list, "Show removed") has every label false.
async function punchLabels(
  ctx: OrgCtx,
  punch: Doc<"punches">,
  shift: Doc<"shifts"> | null,
  shiftPunches: Map<Id<"shifts">, Doc<"punches">[]>,
) {
  if (punch.status === "voided") {
    return {
      late: false,
      unscheduled: false,
      missed: false,
      edited: false,
      checked: false,
      reviewNeeded: false,
      due: null,
    };
  }
  let late = false;
  if (shift !== null) {
    if (!shiftPunches.has(shift._id))
      shiftPunches.set(shift._id, await punchesOfShift(ctx, shift._id));
    const onShift = shiftPunches.get(shift._id)!;
    const earliest = onShift.reduce<Doc<"punches"> | null>(
      (first, p) =>
        first === null || p.clockInAt < first.clockInAt ? p : first,
      null,
    );
    late = earliest?._id === punch._id && lateClockIn(shift, onShift);
  }
  return {
    late,
    unscheduled: shift === null,
    missed: punch.missedClockOutAt !== undefined,
    edited: punch.edits.some((e) => e.action !== "confirm"),
    checked: punch.edits.some((e) => e.action === "confirm"),
    reviewNeeded: punch.reviewNeeded === true,
    due: punch.status === "open" ? missedClockOutDue(punch, shift) : null,
  };
}

const labelFields = {
  late: v.boolean(),
  unscheduled: v.boolean(),
  missed: v.boolean(),
  edited: v.boolean(),
  checked: v.boolean(),
  reviewNeeded: v.boolean(),
  due: v.union(v.number(), v.null()),
};

// "My hours" (§5.3): the caller's non-voided punches in the org week
// (weekStartDay) containing `date`, each placed by its clock-in's local
// date in its own home's zone, plus one that started before the week and
// runs into it (an open one however old). Any member, their own. Never edits or notes. totalMs: the
// closed punches' time inside the week (each clipped to its home's week
// bounds, so a punch across a week boundary counts once in all). truncated:
// over 200 punches read.
export const mine = orgQuery({
  args: { date: v.string() },
  returns: v.object({
    weekStartDate: v.string(),
    rows: v.array(
      v.object({
        _id: v.id("punches"),
        homeId: v.id("homes"),
        homeName: v.string(),
        timezone: v.string(),
        clockInAt: v.number(),
        clockOutAt: v.union(v.number(), v.null()),
        status: v.union(v.literal("open"), v.literal("closed")),
        shift: v.union(shiftTimesValidator, v.null()),
        // Non-void edits reached MAX_PUNCH_EDITS: a correction request
        // would be refused (punchCorrections.request), so hide "Ask for a fix".
        editCapReached: v.boolean(),
        ...labelFields,
      }),
    ),
    totalMs: v.number(),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const startDate = weekStartDate(args.date, orgWeekStartDay(ctx.org));
    // Wide enough for every zone (UTC−12 … UTC+14), plus the look-back for
    // a punch running into the week.
    const low =
      Date.parse(`${startDate}T00:00:00Z`) - 14 * HOUR_MS - MAX_PUNCH_MS;
    const high =
      Date.parse(`${startDate}T00:00:00Z`) + 7 * 24 * HOUR_MS + 12 * HOUR_MS;
    const read = await ctx.db
      .query("punches")
      .withIndex("by_memberId_and_clockInAt", (q) =>
        q
          .eq("memberId", ctx.member._id)
          .gte("clockInAt", low)
          .lt("clockInAt", high),
      )
      .take(MINE_LIMIT + 1);
    // An open punch older than the look-back still runs into the week.
    const open = await openPunchOf(ctx, ctx.member._id);
    const oldOpen = open !== null && open.clockInAt < low ? [open] : [];
    const homes = new Map<Id<"homes">, Doc<"homes">>();
    const shiftPunches = new Map<Id<"shifts">, Doc<"punches">[]>();
    const rows = [];
    let totalMs = 0;
    for (const punch of [...oldOpen, ...read.slice(0, MINE_LIMIT)]) {
      if (punch.orgId !== ctx.orgId || punch.status === "voided") continue;
      if (!homes.has(punch.homeId))
        homes.set(punch.homeId, await homeOf(ctx, punch.homeId));
      const home = homes.get(punch.homeId)!;
      const bounds = weekBounds(startDate, home.timezone);
      const inWeek =
        punch.clockInAt >= bounds[0] && punch.clockInAt < bounds[7];
      const runsIn =
        punch.clockInAt < bounds[0] &&
        (punch.clockOutAt === undefined || punch.clockOutAt > bounds[0]);
      if (!inWeek && !runsIn) continue;
      const shift = await shiftOf(ctx, punch);
      if (punch.clockOutAt !== undefined) {
        totalMs += Math.max(
          0,
          Math.min(punch.clockOutAt, bounds[7]) -
            Math.max(punch.clockInAt, bounds[0]),
        );
      }
      rows.push({
        _id: punch._id,
        homeId: home._id,
        homeName: home.name,
        timezone: home.timezone,
        clockInAt: punch.clockInAt,
        clockOutAt: punch.clockOutAt ?? null,
        status: punch.status,
        shift: shiftTimes(shift),
        editCapReached: nonVoidEditCount(punch.edits) >= MAX_PUNCH_EDITS,
        ...(await punchLabels(ctx, punch, shift, shiftPunches)),
      });
    }
    return {
      weekStartDate: startDate,
      rows,
      totalMs,
      truncated: read.length > MINE_LIMIT,
    };
  },
});

// The admin punch list (§5.3): one home's punches whose clock-in falls in
// the org week containing `date` (the home's zone), oldest first, voided
// ones included (status "voided", behind "Show removed"), preceded by any
// non-voided punch that started in the 5 days before the week and runs
// into it, and any older punch still open (mine's carried-in rule, so
// totals clipped to the week match My hours). Admin only. Never edits or
// notes. locked: inside an approved timesheet (Step 9). truncated: the
// week read hit 1,000 or a carried-in read 200.
// Errors: NOT_FOUND (another org's home).
export const list = adminQuery({
  args: { homeId: v.id("homes"), date: v.string() },
  returns: v.object({
    weekStartDate: v.string(),
    timezone: v.string(),
    rows: v.array(
      v.object({
        _id: v.id("punches"),
        memberId: v.id("members"),
        name: v.union(v.string(), v.null()),
        active: v.boolean(),
        clockInAt: v.number(),
        clockOutAt: v.union(v.number(), v.null()),
        status: punchStatusValidator,
        clockOutSource: v.union(clockOutSourceValidator, v.null()),
        shift: v.union(shiftTimesValidator, v.null()),
        ...labelFields,
        // Covered by an approved timesheet (Step 9): no edit actions.
        locked: v.boolean(),
      }),
    ),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const home = await homeOf(ctx, args.homeId);
    const startDate = weekStartDate(args.date, orgWeekStartDay(ctx.org));
    const bounds = weekBounds(startDate, home.timezone);
    const read = await ctx.db
      .query("punches")
      .withIndex("by_homeId_and_clockInAt", (q) =>
        q
          .eq("homeId", home._id)
          .gte("clockInAt", bounds[0])
          .lt("clockInAt", bounds[7]),
      )
      .take(LIST_LIMIT + 1);
    const before = await ctx.db
      .query("punches")
      .withIndex("by_homeId_and_clockInAt", (q) =>
        q
          .eq("homeId", home._id)
          .gte("clockInAt", bounds[0] - MAX_PUNCH_MS)
          .lt("clockInAt", bounds[0]),
      )
      .order("desc")
      .take(CARRY_SCAN + 1);
    // Open punches older than the look-back (forgot to clock out a week
    // ago) still run into the week: one read of the home's open punches.
    const open = await ctx.db
      .query("punches")
      .withIndex("by_homeId_and_status", (q) =>
        q.eq("homeId", home._id).eq("status", "open"),
      )
      .take(CARRY_SCAN + 1);
    const oldOpen = open
      .slice(0, CARRY_SCAN)
      .filter((p) => p.clockInAt < bounds[0] - MAX_PUNCH_MS)
      .sort((a, b) => a.clockInAt - b.clockInAt);
    const carriedIn = [
      ...oldOpen,
      ...before
        .slice(0, CARRY_SCAN)
        .filter(
          (p) =>
            p.status !== "voided" &&
            (p.clockOutAt === undefined || p.clockOutAt > bounds[0]),
        )
        .reverse(),
    ];
    const shiftPunches = new Map<Id<"shifts">, Doc<"punches">[]>();
    const people = new Map<
      Id<"members">,
      { name: string | null; active: boolean }
    >();
    const listed = [...carriedIn, ...read.slice(0, LIST_LIMIT)];
    const kept = listed.filter((p) => p.status !== "voided");
    const keptLocked = await lockedFlags(
      ctx,
      kept.map((p) => ({ memberId: p.memberId, ...punchInterval(p) })),
    );
    const locked = new Map(kept.map((p, i) => [p._id, keptLocked[i]]));
    const rows = [];
    for (const punch of listed) {
      if (!people.has(punch.memberId)) {
        const member = await ctx.db.get("members", punch.memberId);
        people.set(punch.memberId, {
          name: await memberName(ctx, punch.memberId),
          active: member?.status === "active",
        });
      }
      const person = people.get(punch.memberId)!;
      const shift = await shiftOf(ctx, punch);
      rows.push({
        _id: punch._id,
        memberId: punch.memberId,
        name: person.name,
        active: person.active,
        clockInAt: punch.clockInAt,
        clockOutAt: punch.clockOutAt ?? null,
        status: punch.status,
        clockOutSource: punch.clockOutSource ?? null,
        shift: shiftTimes(shift),
        ...(await punchLabels(ctx, punch, shift, shiftPunches)),
        locked: locked.get(punch._id) ?? false,
      });
    }
    return {
      weekStartDate: startDate,
      timezone: home.timezone,
      rows,
      truncated:
        read.length > LIST_LIMIT ||
        before.length > CARRY_SCAN ||
        open.length > CARRY_SCAN,
    };
  },
});

// S10: the member's next non-voided punch after this one must start at or
// after `clockOutAt`. One bounded read.
async function assertNoLaterOverlap(
  ctx: OrgCtx,
  punch: Doc<"punches">,
  clockOutAt: number,
): Promise<void> {
  const later = await ctx.db
    .query("punches")
    .withIndex("by_memberId_and_clockInAt", (q) =>
      q.eq("memberId", punch.memberId).gt("clockInAt", punch.clockInAt),
    )
    .take(10);
  const next = later.find((p) => p._id !== punch._id && p.status !== "voided");
  if (next === undefined || next.clockInAt >= clockOutAt) return;
  const home = await ctx.db.get("homes", next.homeId);
  const name = (await memberName(ctx, punch.memberId)) ?? "They";
  const when =
    home === null
      ? ""
      : ` at ${home.name} then (${
          next.clockOutAt === undefined
            ? `from ${formatPunchClock(next.clockInAt, home.timezone)}`
            : formatShiftRange(next.clockInAt, next.clockOutAt, home.timezone)
        })`;
  throw appError("CONFLICT", `${name} was clocked in${when}.`, "clockOutAt");
}

// Set clock-out (§5.4): closes a punch that is still open, at `clockOutAt`
// (UTC ms; the form resolves the home zone and the fall-back choice).
// Admin only, on any member's punch (their own and deactivated members'
// too), with a note (1–200; admins only, never audited). Clears
// reviewNeeded and records the change in edits (action setClockOut, with
// the times before). One audit row with hasNote. Tells the person in-app
// (punchEdited "edited", unless they're the admin; Step 8b) and closes a
// pending fix on the punch. Errors: NOT_FOUND;
// CONFLICT "This punch changed. Review it again." (clocked out meanwhile),
// the edit cap, or an overlap with their next punch (field clockOutAt);
// VALIDATION clockOutAt (not after the clock-in, future, over 5 days) or
// note.
export const setClockOut = adminMutation({
  args: { punchId: v.id("punches"), clockOutAt: v.number(), note: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const punch = await getOwned(ctx, "punches", args.punchId);
    if (punch.status !== "open") throw appError("CONFLICT", CHANGED);
    await closeByAdmin(
      ctx,
      punch,
      args.clockOutAt,
      args.note,
      now,
      "setClockOut",
    );
    return null;
  },
});

// Change clock-out (§5.4, the Check dialog's More options): a different
// clock-out for a closed punch waiting for a check. Admin only, with a
// note. `expected` must be the punch's current times (as confirm). Clears
// reviewNeeded and records edits (action edit). One punches.edit audit row
// with hasNote. Tells the person as setClockOut does. Errors: NOT_FOUND;
// CONFLICT "This punch changed. Review it again.", the edit cap, or an overlap with their next punch (field
// clockOutAt); VALIDATION clockOutAt (unchanged, not after the clock-in,
// future, over 5 days) or note.
export const changeClockOut = adminMutation({
  args: {
    punchId: v.id("punches"),
    expected: v.object({ clockInAt: v.number(), clockOutAt: v.number() }),
    clockOutAt: v.number(),
    note: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const punch = await getOwned(ctx, "punches", args.punchId);
    if (
      punch.status !== "closed" ||
      punch.reviewNeeded !== true ||
      punch.clockInAt !== args.expected.clockInAt ||
      punch.clockOutAt !== args.expected.clockOutAt
    ) {
      throw appError("CONFLICT", CHANGED);
    }
    if (args.clockOutAt === punch.clockOutAt)
      throw appError("VALIDATION", "Nothing changed.", "clockOutAt");
    await closeByAdmin(ctx, punch, args.clockOutAt, args.note, now, "edit");
    return null;
  },
});

// Sets an admin's clock-out on a punch (setClockOut on an open one,
// changeClockOut on a closed one): validates, then patches, records edits
// and audits.
async function closeByAdmin(
  ctx: AdminCtx,
  punch: Doc<"punches">,
  clockOutAt: number,
  rawNote: string,
  now: number,
  action: "setClockOut" | "edit",
): Promise<void> {
  const problem = validatePunchTimes(
    { clockInAt: punch.clockInAt, clockOutAt },
    now,
  );
  if (problem !== null)
    throw appError("VALIDATION", problem.message, problem.field);
  const note = cleanPunchNote(rawNote);
  assertCanEdit(punch);
  await assertHoursUnlocked(ctx, punch.memberId, [
    punchInterval(punch),
    { from: punch.clockInAt, to: clockOutAt },
  ]);
  await assertNoLaterOverlap(ctx, punch, clockOutAt);
  const patch = {
    status: "closed" as const,
    clockOutAt,
    clockOutSource: "admin" as const,
    reviewNeeded: undefined,
    edits: [
      ...punch.edits,
      { at: now, by: ctx.member._id, action, before: punchTimes(punch), note },
    ],
  };
  await ctx.db.patch("punches", punch._id, patch);
  await writeAudit(ctx, {
    action: action === "edit" ? "punches.edit" : "punches.setClockOut",
    table: "punches",
    docId: punch._id,
    before: punchSnapshot(punch),
    after: { ...punchSnapshot({ ...punch, ...patch }), hasNote: true },
  });
  await closePendingFix(ctx, punch._id, "punchEdited", now);
  await noticePunchEdited(ctx, { ...punch, ...patch }, "edited");
}

// Check (§5.4): "these times are right" on a closed punch waiting for an
// admin. Admin only, with a note. `expected` must be the punch's current
// times (guards against the person or another admin changing it since).
// Clears reviewNeeded and records who checked in edits (action confirm).
// One audit row with hasNote. Tells the person in-app (punchEdited
// "checked", unless they're the admin; Step 8b) and closes a pending fix.
// Errors: NOT_FOUND; CONFLICT "This punch changed. Review it again." or
// the edit cap; VALIDATION note.
export const confirm = adminMutation({
  args: {
    punchId: v.id("punches"),
    expected: v.object({ clockInAt: v.number(), clockOutAt: v.number() }),
    note: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const punch = await getOwned(ctx, "punches", args.punchId);
    if (
      punch.status !== "closed" ||
      punch.reviewNeeded !== true ||
      punch.clockInAt !== args.expected.clockInAt ||
      punch.clockOutAt !== args.expected.clockOutAt
    ) {
      throw appError("CONFLICT", CHANGED);
    }
    const note = cleanPunchNote(args.note);
    assertCanEdit(punch);
    await assertHoursUnlocked(ctx, punch.memberId, [punchInterval(punch)]);
    const now = Date.now();
    const patch = {
      reviewNeeded: undefined,
      edits: [
        ...punch.edits,
        {
          at: now,
          by: ctx.member._id,
          action: "confirm" as const,
          before: punchTimes(punch),
          note,
        },
      ],
    };
    await ctx.db.patch("punches", punch._id, patch);
    await writeAudit(ctx, {
      action: "punches.confirm",
      table: "punches",
      docId: punch._id,
      before: punchSnapshot(punch),
      after: { ...punchSnapshot({ ...punch, ...patch }), hasNote: true },
    });
    await closePendingFix(ctx, punch._id, "punchEdited", now);
    await noticePunchEdited(ctx, { ...punch, ...patch }, "checked");
    return null;
  },
});

// Shifts offered in the edit dialog's picker: the member's, starting from
// a 4-day stay before the clock-in to a day after the punch.
const SHIFT_CHOICE_LIMIT = 30;

const punchTimesView = v.object({
  homeId: v.id("homes"),
  shiftId: v.optional(v.id("shifts")),
  clockInAt: v.number(),
  clockOutAt: v.optional(v.number()),
});

// The edit dialog (§5.5). Admin only. The punch with its home, shift and
// zone; editCount (voids not counted; at MAX_PUNCH_EDITS only Void is
// left); history newest first with the editor's name and the note (admins
// only); shiftChoices: the member's published shifts near the punch, any
// home (the dialog offers those at the picked home; the server re-checks
// on save); pendingFix: a staff fix waiting on it (saving an edit closes
// it). Errors: NOT_FOUND.
export const get = adminQuery({
  args: { punchId: v.id("punches") },
  returns: v.object({
    punchId: v.id("punches"),
    memberId: v.id("members"),
    name: v.union(v.string(), v.null()),
    active: v.boolean(),
    status: punchStatusValidator,
    source: v.union(v.literal("clock"), v.literal("admin")),
    clockInAt: v.number(),
    clockOutAt: v.union(v.number(), v.null()),
    clockOutSource: v.union(clockOutSourceValidator, v.null()),
    homeId: v.id("homes"),
    homeName: v.string(),
    homeArchived: v.boolean(),
    timezone: v.string(),
    shiftId: v.union(v.id("shifts"), v.null()),
    shift: v.union(shiftTimesValidator, v.null()),
    reviewNeeded: v.boolean(),
    missed: v.boolean(),
    editCount: v.number(),
    // Every edits entry, voids included: send it back as expected.editsLength.
    editsLength: v.number(),
    voidedAt: v.union(v.number(), v.null()),
    // Covered by an approved timesheet (Step 9): "Approved · Reopen the
    // timesheet to change" instead of the edit actions.
    locked: v.boolean(),
    history: v.array(
      v.object({
        at: v.number(),
        byName: v.union(v.string(), v.null()),
        action: punchEditActionValidator,
        before: v.union(punchTimesView, v.null()),
        note: v.string(),
      }),
    ),
    shiftChoices: v.array(
      v.object({
        shiftId: v.id("shifts"),
        memberId: v.id("members"),
        homeId: v.id("homes"),
        startsAt: v.number(),
        endsAt: v.number(),
      }),
    ),
    pendingFix: v.union(
      v.object({
        correctionId: v.id("punchCorrections"),
        requested: fixTimesValidator,
      }),
      v.null(),
    ),
  }),
  handler: async (ctx, args) => {
    const punch = await getOwned(ctx, "punches", args.punchId);
    const home = await homeOf(ctx, punch.homeId);
    const member = await ctx.db.get("members", punch.memberId);
    const shift = await shiftOf(ctx, punch);
    const names = new Map<Id<"members">, string | null>();
    const history = [];
    for (const entry of [...punch.edits].reverse()) {
      if (!names.has(entry.by))
        names.set(entry.by, await memberName(ctx, entry.by));
      history.push({
        at: entry.at,
        byName: names.get(entry.by) ?? null,
        action: entry.action,
        before: entry.before,
        note: entry.note,
      });
    }
    const DAY = 24 * HOUR_MS;
    const nearby = await ctx.db
      .query("shifts")
      .withIndex("by_memberId_and_startsAt", (q) =>
        q
          .eq("memberId", punch.memberId)
          .gte("startsAt", punch.clockInAt - MAX_SHIFT_DAYS * DAY - HOUR_MS)
          .lte("startsAt", (punch.clockOutAt ?? punch.clockInAt) + DAY),
      )
      .take(SHIFT_CHOICE_LIMIT);
    const shiftChoices = nearby
      .filter(
        (s) =>
          s.orgId === ctx.orgId &&
          s.status === "published" &&
          s.endsAt > punch.clockInAt - DAY,
      )
      .map((s) => ({
        shiftId: s._id,
        memberId: punch.memberId,
        homeId: s.homeId,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
      }));
    const fix = await ctx.db
      .query("punchCorrections")
      .withIndex("by_punchId_and_status", (q) =>
        q.eq("punchId", punch._id).eq("status", "pending"),
      )
      .first();
    return {
      punchId: punch._id,
      memberId: punch.memberId,
      name: await memberName(ctx, punch.memberId),
      active: member?.status === "active",
      status: punch.status,
      source: punch.source,
      clockInAt: punch.clockInAt,
      clockOutAt: punch.clockOutAt ?? null,
      clockOutSource: punch.clockOutSource ?? null,
      homeId: home._id,
      homeName: home.name,
      homeArchived: home.archivedAt !== undefined,
      timezone: home.timezone,
      shiftId: punch.shiftId ?? null,
      shift: shiftTimes(shift),
      reviewNeeded: punch.reviewNeeded === true,
      missed: punch.missedClockOutAt !== undefined,
      editCount: nonVoidEditCount(punch.edits),
      editsLength: punch.edits.length,
      voidedAt: punch.voidedAt ?? null,
      locked:
        punch.status !== "voided" &&
        (
          await lockedFlags(ctx, [
            { memberId: punch.memberId, ...punchInterval(punch) },
          ])
        )[0],
      history,
      shiftChoices,
      pendingFix:
        fix === null
          ? null
          : { correctionId: fix._id, requested: fix.requested },
    };
  },
});

// `expected` (the punch's clock-in, clock-out (null while open) and the
// length of its edits, punches.get's editsLength) still matches, else
// CONFLICT "This punch changed. Review it again." The length catches a
// change to the home or shift only, which leaves the times as they were.
function assertExpected(
  punch: Doc<"punches">,
  expected: { clockInAt: number; clockOutAt: number | null; editsLength: number },
): void {
  if (
    punch.clockInAt !== expected.clockInAt ||
    (punch.clockOutAt ?? null) !== expected.clockOutAt ||
    punch.edits.length !== expected.editsLength
  ) {
    throw appError("CONFLICT", CHANGED);
  }
}

const expectedValidator = v.object({
  clockInAt: v.number(),
  clockOutAt: v.union(v.number(), v.null()),
  editsLength: v.number(),
});

// Edit punch (§5.5). Admin only, any member's punch (deactivated too), with
// a note. Changes the clock-in, the clock-out (an open punch may stay open
// by leaving it out; a closed one can't be reopened), the home and the
// shift (null = "Not tied to a shift": unlinking). lib/punchEdits.ts
// applyPunchEdit does the checks and writes. Also closes a pending fix on
// it (the requester is told) and tells the person (punchEdited "edited").
// Errors: NOT_FOUND (also homeId/shiftId of another org); CONFLICT "This
// punch changed. Review it again." (expected stale, or voided), the edit
// cap, an overlap ("Jane was clocked in at Dixie then (…)"), an archived
// home for an open punch (homeId); VALIDATION clockInAt / clockOutAt /
// shiftId / note, "Nothing changed.".
export const edit = adminMutation({
  args: {
    punchId: v.id("punches"),
    expected: expectedValidator,
    clockInAt: v.number(),
    clockOutAt: v.optional(v.number()),
    homeId: v.id("homes"),
    shiftId: v.union(v.id("shifts"), v.null()),
    note: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const punch = await getOwned(ctx, "punches", args.punchId);
    assertExpected(punch, args.expected);
    const note = cleanPunchNote(args.note);
    const after = await applyPunchEdit(
      ctx,
      punch,
      {
        clockInAt: args.clockInAt,
        ...(args.clockOutAt === undefined
          ? {}
          : { clockOutAt: args.clockOutAt }),
        homeId: args.homeId,
        shiftId: args.shiftId,
      },
      { action: "edit", note },
      now,
    );
    await closePendingFix(ctx, punch._id, "punchEdited", now);
    await noticePunchEdited(ctx, after, "edited");
    return null;
  },
});

// Add a punch (§5.5): a closed punch for someone who forgot to clock in at
// all ("Use scheduled times" fills the shift's start and end in the form).
// Admin only; the member may be deactivated. Same checks as edit (times,
// the home of the org, archived allowed; the shift, if any, theirs,
// published, at that home and matching; no overlap). source admin, never
// reviewNeeded, edits [{ add, before: null, note }]. Sets the shift's
// hasPunches, audits punches.add (hasNote) and tells the person
// (punchEdited "added"). Errors: NOT_FOUND memberId / homeId / shiftId;
// CONFLICT overlap; VALIDATION clockInAt / clockOutAt / shiftId / note.
export const add = adminMutation({
  args: {
    memberId: v.id("members"),
    homeId: v.id("homes"),
    shiftId: v.union(v.id("shifts"), v.null()),
    clockInAt: v.number(),
    clockOutAt: v.number(),
    note: v.string(),
  },
  returns: v.object({ punchId: v.id("punches") }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const member = await getOwned(ctx, "members", args.memberId, "memberId");
    const home = await getOwned(ctx, "homes", args.homeId, "homeId");
    const problem = validatePunchTimes(
      { clockInAt: args.clockInAt, clockOutAt: args.clockOutAt },
      now,
    );
    if (problem !== null)
      throw appError("VALIDATION", problem.message, problem.field);
    const note = cleanPunchNote(args.note);
    await assertHoursUnlocked(ctx, member._id, [
      { from: args.clockInAt, to: args.clockOutAt },
    ]);
    const shift = await linkShift(
      ctx,
      {
        memberId: member._id,
        homeId: home._id,
        shiftId: args.shiftId,
        clockInAt: args.clockInAt,
        clockOutAt: args.clockOutAt,
      },
      now,
      false,
    );
    await assertNoOverlap(
      ctx,
      member._id,
      args.clockInAt,
      args.clockOutAt,
      null,
    );
    const fields = {
      orgId: ctx.orgId,
      memberId: member._id,
      homeId: home._id,
      ...(shift === null ? {} : { shiftId: shift._id }),
      status: "closed" as const,
      clockInAt: args.clockInAt,
      clockOutAt: args.clockOutAt,
      source: "admin" as const,
      clockOutSource: "admin" as const,
      edits: [
        {
          at: now,
          by: ctx.member._id,
          action: "add" as const,
          before: null,
          note,
        },
      ],
    };
    const punchId = await ctx.db.insert("punches", fields);
    await markShiftPunched(ctx, shift);
    await writeAudit(ctx, {
      action: "punches.add",
      table: "punches",
      docId: punchId,
      after: { ...punchSnapshot(fields), hasNote: true },
    });
    const punch = await ctx.db.get("punches", punchId);
    await noticePunchEdited(ctx, punch!, "added");
    return { punchId };
  },
});

// Void this punch (§5.5): "remove" without deleting (punches are kept ≥ 3
// years). Admin only, with a note; allowed past the edit cap (one extra
// entry). An open punch may be voided ("clocked in by mistake"): it leaves
// who's on now and the member can clock in again. Sets status voided,
// voidedAt/By, clears reviewNeeded and unlinks the shift (shiftId cleared,
// so it never dangles; the edits entry's `before` keeps it), then
// recomputes that shift's hasPunches. Closes a pending fix (punchVoided),
// audits punches.void (hasNote) and tells the person (punchEdited
// "voided"). Errors: NOT_FOUND; CONFLICT "This punch changed. Review it
// again." (already voided, or expected stale); VALIDATION note.
export const voidPunch = adminMutation({
  args: {
    punchId: v.id("punches"),
    expected: expectedValidator,
    note: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const punch = await getOwned(ctx, "punches", args.punchId);
    if (punch.status === "voided") throw appError("CONFLICT", CHANGED);
    assertExpected(punch, args.expected);
    const note = cleanPunchNote(args.note);
    await assertHoursUnlocked(ctx, punch.memberId, [punchInterval(punch)]);
    const patch = {
      status: "voided" as const,
      voidedAt: now,
      voidedBy: ctx.member._id,
      reviewNeeded: undefined,
      shiftId: undefined,
      edits: [
        ...punch.edits,
        {
          at: now,
          by: ctx.member._id,
          action: "void" as const,
          before: punchTimes(punch),
          note,
        },
      ],
    };
    await ctx.db.patch("punches", punch._id, patch);
    if (punch.shiftId !== undefined) await syncShiftPunched(ctx, punch.shiftId);
    await closePendingFix(ctx, punch._id, "punchVoided", now);
    const after = { ...punch, ...patch };
    await writeAudit(ctx, {
      action: "punches.void",
      table: "punches",
      docId: punch._id,
      before: punchSnapshot(punch),
      after: { ...punchSnapshot(after), hasNote: true },
    });
    await noticePunchEdited(ctx, after, "voided");
    return null;
  },
});

// The missed clock-out check (§4.2), scheduled at each clock-in for its
// due time (and again by shift edits that move it earlier). Does nothing
// for a punch no longer open or already flagged. When the tied shift was
// extended so the due is still ahead, schedules itself again then.
// Otherwise flags the punch (missedClockOutAt, reviewNeeded; audited with
// the member as actor) and notifies (M4):
// - the person, when still an active member of the org (checked here, not
//   via isNotifiable, which would skip the actor): missedClockOut, emailed;
// - active admins other than the person (≤ 50): missedClockOutAlert,
//   in-app only.
// Never closes the punch: missed clock-outs are flagged, not ended.
export const checkMissedClockOut = internalMutation({
  args: { punchId: v.id("punches") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const punch = await ctx.db.get("punches", args.punchId);
    if (
      punch === null ||
      punch.status !== "open" ||
      punch.missedClockOutAt !== undefined
    )
      return null;
    const shift = await shiftOf(ctx, punch);
    const due = missedClockOutDue(punch, shift);
    const now = Date.now();
    if (due > now) {
      await scheduleMissedCheck(ctx, punch._id, due);
      return null;
    }
    const actorCtx = {
      ...ctx,
      orgId: punch.orgId,
      member: { _id: punch.memberId },
    };
    await flagMissedClockOut(
      actorCtx,
      punch,
      now,
      "punches.checkMissedClockOut",
    );

    const notices: NewNotice[] = [];
    const person = await ctx.db.get("members", punch.memberId);
    if (
      person !== null &&
      person.orgId === punch.orgId &&
      person.status === "active"
    ) {
      notices.push({
        kind: "missedClockOut",
        memberId: punch.memberId,
        homeId: punch.homeId,
        punchId: punch._id,
        clockInAt: punch.clockInAt,
        email: true,
      });
    }
    const admins = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_role_and_status", (q) =>
        q.eq("orgId", punch.orgId).eq("role", "admin").eq("status", "active"),
      )
      .take(MAX_ADMINS_NOTIFIED);
    for (const admin of admins) {
      if (admin._id === punch.memberId) continue;
      notices.push({
        kind: "missedClockOutAlert",
        memberId: admin._id,
        homeId: punch.homeId,
        punchId: punch._id,
        subjectId: punch.memberId,
        clockInAt: punch.clockInAt,
        ...(shift === null ? {} : { shiftEndsAt: shift.endsAt }),
        email: false,
      });
    }
    await createNotifications(actorCtx, notices);
    return null;
  },
});
