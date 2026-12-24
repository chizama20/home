// Timesheet reads shared by convex/payroll.ts, convex/timesheets.ts and
// orgs.setWeekStartDay (Step 9a, docs/step-9-phase0-domain-model.md §5,
// §7.4): the payroll rules (stored or the defaults), a period's instants,
// the bounded reads (org-wide for the page, per member for the person view
// and approve), and one evaluation per member that both share so the page's
// checksum equals the one approve recomputes.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { startOfLocalDay } from "./localTime";
import { nameOfMember } from "./members";
import {
  computationWindow,
  EPOCH_DATE,
  formatPeriod,
  type Period,
  type PeriodKind,
  periodBounds,
  periodContaining,
  type PeriodRule,
  workweekContaining,
  type WorkweekRule,
} from "./payPeriods";
import { punchMatches } from "./punches";
import { lateClockIn, MAX_PENDING_FIXES_PER_MEMBER, PUNCH_LOOKBACK_MS } from "./punchRules";
import { SHIFT_LOOKBACK_MS } from "./shiftRules";
import { checksum, computeHours, type HoursResult, scheduledMs } from "./timesheetMath";

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; org: Doc<"orgs"> };
type AdminWriteCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

// Bounds (§7.4). The org-wide reads serve the page; a full one sets
// `truncated` and the page points to the per-member view.
const ORG_PUNCH_TAKE = 3000;
const ORG_OPEN_TAKE = 200;
const ORG_FIX_TAKE = 100;
const ORG_SHIFT_TAKE = 2000;
const ORG_REVIEW_TAKE = 500;
export const ORG_APPROVAL_TAKE = 200;
const MEMBER_PUNCH_TAKE = 400;
const MEMBER_SHIFT_TAKE = 200;
export const MAX_TIMESHEET_VERSIONS = 20;

// "Twice a month" (the page header; describePeriodRule has the long form).
export const PERIOD_KIND_LABELS: Record<PeriodKind, string> = {
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  semimonthly: "Twice a month",
  monthly: "Monthly",
};

export type PayrollRules = {
  doc: Doc<"payrollSettings"> | null;
  timezone: string;
  periods: PeriodRule[];
  workweeks: WorkweekRule[];
};

// The org's pay rules: the stored doc, or the defaults (twice a month from
// EPOCH_DATE, the org's weekStartDay, the oldest active home's zone, else
// the oldest home's). CONFLICT "Add a home first" when the org has none.
export async function loadPayrollRules(ctx: OrgCtx): Promise<PayrollRules> {
  const doc = await ctx.db
    .query("payrollSettings")
    .withIndex("by_orgId", (q) => q.eq("orgId", ctx.orgId))
    .unique();
  if (doc !== null) {
    return { doc, timezone: doc.timezone, periods: doc.periods, workweeks: doc.workweeks };
  }
  // Equal index keys sort by _creationTime, so first() is the oldest.
  const home =
    (await ctx.db
      .query("homes")
      .withIndex("by_orgId_and_archivedAt", (q) => q.eq("orgId", ctx.orgId).eq("archivedAt", undefined))
      .first()) ??
    (await ctx.db
      .query("homes")
      .withIndex("by_orgId", (q) => q.eq("orgId", ctx.orgId))
      .first());
  if (home === null) throw appError("CONFLICT", "Add a home first");
  return {
    doc: null,
    timezone: home.timezone,
    periods: [{ effectiveFrom: EPOCH_DATE, kind: "semimonthly" }],
    workweeks: [{ effectiveFrom: EPOCH_DATE, startDay: ctx.org.weekStartDay ?? 0 }],
  };
}

// Inserts or patches the one settings doc with these rules.
export async function saveRules(
  ctx: AdminWriteCtx,
  rules: PayrollRules,
  change: { periods?: PeriodRule[]; workweeks?: WorkweekRule[] },
  now: number,
): Promise<Id<"payrollSettings">> {
  const fields = {
    periods: change.periods ?? rules.periods,
    workweeks: change.workweeks ?? rules.workweeks,
    updatedBy: ctx.member._id,
    updatedAt: now,
  };
  if (rules.doc !== null) {
    await ctx.db.patch("payrollSettings", rules.doc._id, fields);
    return rules.doc._id;
  }
  return await ctx.db.insert("payrollSettings", { orgId: ctx.orgId, timezone: rules.timezone, ...fields });
}

// "Has this org approved anything?" (any status, which is conservative).
export async function hasApprovals(ctx: OrgCtx): Promise<boolean> {
  const row = await ctx.db
    .query("timesheets")
    .withIndex("by_orgId_and_periodStart_and_status", (q) => q.eq("orgId", ctx.orgId))
    .first();
  return row !== null;
}

// S11: a rules change must start at or after the latest approval's end, so a
// wrong clock or a race can never move approved hours. One read: the row
// with the latest periodStart, any status.
export async function assertAfterApprovals(ctx: OrgCtx, effectiveFrom: string, timeZone: string): Promise<void> {
  const latest = await ctx.db
    .query("timesheets")
    .withIndex("by_orgId_and_periodStart_and_status", (q) => q.eq("orgId", ctx.orgId))
    .order("desc")
    .first();
  if (latest !== null && startOfLocalDay(effectiveFrom, timeZone) < latest.periodEndAt) {
    throw appError("CONFLICT", "That would change approved hours.");
  }
}

export type PeriodContext = {
  period: Period;
  timezone: string;
  workweeks: WorkweekRule[];
  startAt: number;
  endAt: number;
  // The computation window's first date and instant (§2.1).
  windowStart: string;
  windowStartAt: number;
};

export function periodContext(rules: PayrollRules, period: Period): PeriodContext {
  const { startAt, endAt } = periodBounds(period, rules.timezone);
  const { from } = computationWindow(rules.workweeks, period);
  return {
    period,
    timezone: rules.timezone,
    workweeks: rules.workweeks,
    startAt,
    endAt,
    windowStart: from,
    windowStartAt: startOfLocalDay(from, rules.timezone),
  };
}

// The period starting on `periodStart` under the rules, else VALIDATION.
export function periodStarting(rules: PayrollRules, periodStart: string): Period {
  const period = periodContaining(rules.periods, periodStart);
  if (period.start !== periodStart) throw appError("VALIDATION", "That isn't the start of a pay period");
  return period;
}

export function periodInfo(pc: PeriodContext, now: number) {
  return {
    start: pc.period.start,
    end: pc.period.end,
    kind: pc.period.kind,
    transition: pc.period.transition,
    startAt: pc.startAt,
    endAt: pc.endAt,
    windowStart: pc.windowStart,
    windowStartAt: pc.windowStartAt,
    ended: now >= pc.endAt,
    label: formatPeriod(pc.period),
  };
}

// Short workweeks (a workweek change) inside the window.
export function shortWeeks(pc: PeriodContext): { start: string; endExclusive: string }[] {
  const weeks = [];
  for (
    let week = workweekContaining(pc.workweeks, pc.windowStart);
    week.start <= pc.period.end;
    week = workweekContaining(pc.workweeks, week.endExclusive)
  ) {
    if (week.short) weeks.push({ start: week.start, endExclusive: week.endExclusive });
  }
  return weeks;
}

// What evaluateMember reads for one member.
export type MemberInput = {
  // Their non-voided punches near the window (closed and open).
  punches: Doc<"punches">[];
  // Their published shifts near the window.
  shifts: Doc<"shifts">[];
  // "Didn't work" reviews by shift (only consulted for unpunched shifts).
  reviews: Map<Id<"shifts">, Doc<"noClockInReviews">>;
  // Punches with a pending fix.
  fixPunchIds: Set<Id<"punches">>;
  truncated: boolean;
};

export type BlockerCode =
  | "inProgress"
  | "stillClockedIn"
  | "toCheck"
  | "fixes"
  | "noClockIn"
  | "shiftRunning"
  | "truncated";

export type PunchFlags = {
  late: boolean;
  unscheduled: boolean;
  missed: boolean;
  edited: boolean;
  checked: boolean;
  reviewNeeded: boolean;
};

export type MemberPeriod = {
  hours: HoursResult;
  scheduledMs: number;
  openSince: number | null;
  // Non-voided punches touching the window, by clockInAt.
  windowPunches: Doc<"punches">[];
  flags: Map<Id<"punches">, PunchFlags>;
  // Label counts over the punches inside the period.
  labels: { late: number; unscheduled: number; edited: number; missed: number };
  blockers: BlockerCode[];
  counts: { toCheck: number; fixes: number; noClockIn: number; shiftRunning: number };
  noClockIn: { shift: Doc<"shifts">; settled: boolean; unscheduledPunch: Doc<"punches"> | null }[];
  // null while anything blocks.
  checksum: string | null;
};

function touchesWindow(pc: PeriodContext, punch: Doc<"punches">): boolean {
  if (punch.status === "voided" || punch.clockInAt >= pc.endAt) return false;
  return punch.clockOutAt === undefined || punch.clockOutAt > pc.windowStartAt;
}

// A review counts only while it still matches its shift (S7).
function settles(review: Doc<"noClockInReviews"> | undefined, shift: Doc<"shifts">): boolean {
  return review !== undefined && review.shiftStartsAt === shift.startsAt && review.memberId === shift.memberId;
}

// One member's period (§2.3, §4.2): hours from the closed punches, the
// open punch's start, Step 8 labels, blockers over the whole window, the
// no-clock-in shifts and the checksum. Pure over `input`; `now` decides
// only "has the period / this shift ended".
export function evaluateMember(pc: PeriodContext, input: MemberInput, now: number): MemberPeriod {
  const windowPunches = input.punches
    .filter((p) => touchesWindow(pc, p))
    .sort((a, b) => a.clockInAt - b.clockInAt);
  const hours = computeHours({
    punches: windowPunches.map((p) => ({
      _id: p._id,
      homeId: p.homeId,
      clockInAt: p.clockInAt,
      clockOutAt: p.clockOutAt ?? null,
      status: p.status,
      editCount: p.edits.length,
    })),
    period: pc.period,
    weeks: pc.workweeks,
    timeZone: pc.timezone,
  });
  const published = input.shifts.filter((s) => s.status === "published" && s.memberId !== undefined);
  const shiftById = new Map(published.map((s) => [s._id, s]));
  const open = windowPunches.find((p) => p.status === "open") ?? null;

  const flags = new Map<Id<"punches">, PunchFlags>();
  const labels = { late: 0, unscheduled: 0, edited: 0, missed: 0 };
  for (const punch of windowPunches) {
    const shift = punch.shiftId === undefined ? undefined : shiftById.get(punch.shiftId);
    let late = false;
    if (shift !== undefined) {
      const onShift = windowPunches.filter((p) => p.shiftId === shift._id);
      late = onShift[0]._id === punch._id && lateClockIn(shift, onShift);
    }
    const punchFlags = {
      late,
      unscheduled: punch.shiftId === undefined,
      missed: punch.missedClockOutAt !== undefined,
      edited: punch.edits.some((e) => e.action !== "confirm"),
      checked: punch.edits.some((e) => e.action === "confirm"),
      reviewNeeded: punch.reviewNeeded === true,
    };
    flags.set(punch._id, punchFlags);
    if ((punch.clockOutAt ?? Number.POSITIVE_INFINITY) <= pc.startAt) continue;
    if (punchFlags.late) labels.late++;
    if (punchFlags.unscheduled) labels.unscheduled++;
    if (punchFlags.edited) labels.edited++;
    if (punchFlags.missed) labels.missed++;
  }

  const noClockIn = published
    .filter(
      (s) =>
        s.startsAt >= pc.windowStartAt && s.startsAt < pc.endAt && s.endsAt <= now && s.hasPunches !== true,
    )
    .sort((a, b) => a.startsAt - b.startsAt)
    .map((shift) => ({
      shift,
      settled: settles(input.reviews.get(shift._id), shift),
      unscheduledPunch:
        windowPunches.find(
          (p) => p.shiftId === undefined && punchMatches(p, shift.startsAt, shift.endsAt, now),
        ) ?? null,
    }));

  // M1: an unpunched shift in the window that has started and not ended
  // (an overnight or live-in stay across the period end). It can't be
  // settled yet ("Didn't work" needs it ended), so it blocks until it ends;
  // otherwise it could be approved past and never asked about again.
  const running = published.filter(
    (s) =>
      s.startsAt >= pc.windowStartAt &&
      s.startsAt < pc.endAt &&
      s.startsAt <= now &&
      s.endsAt > now &&
      s.hasPunches !== true,
  ).length;
  const counts = {
    toCheck: windowPunches.filter((p) => p.status === "closed" && p.reviewNeeded === true).length,
    fixes: windowPunches.filter((p) => input.fixPunchIds.has(p._id)).length,
    noClockIn: noClockIn.filter((item) => !item.settled).length,
    shiftRunning: running,
  };
  const blockers: BlockerCode[] = [];
  if (now < pc.endAt) blockers.push("inProgress");
  if (open !== null) blockers.push("stillClockedIn");
  if (counts.toCheck > 0) blockers.push("toCheck");
  if (counts.fixes > 0) blockers.push("fixes");
  if (counts.noClockIn > 0) blockers.push("noClockIn");
  if (counts.shiftRunning > 0) blockers.push("shiftRunning");
  if (input.truncated) blockers.push("truncated");

  return {
    hours,
    // Display only: outside the checksum (the schedule stays editable after
    // approval; the snapshot freezes the figure).
    scheduledMs: scheduledMs(published, { startAt: pc.startAt, endAt: pc.endAt }),
    openSince: open?.clockInAt ?? null,
    windowPunches,
    flags,
    labels,
    blockers,
    counts,
    noClockIn,
    checksum:
      blockers.length === 0
        ? checksum({
            hours,
            settledShiftIds: noClockIn.filter((i) => i.settled).map((i) => i.shift._id),
            timeZone: pc.timezone,
          })
        : null,
  };
}

// True when a member belongs on the period page: a non-voided punch
// touching the window, or a published shift assigned to them starting in it.
export function hasActivity(pc: PeriodContext, input: MemberInput): boolean {
  return (
    input.punches.some((p) => touchesWindow(pc, p)) ||
    input.shifts.some((s) => s.status === "published" && s.startsAt >= pc.windowStartAt && s.startsAt < pc.endAt)
  );
}

// The page's reads (§7.4), grouped by member. `truncated` when any read
// came back full; figures are then incomplete and the page sends admins to
// the per-member view.
export async function loadOrgInputs(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  pc: PeriodContext,
): Promise<{ inputs: Map<Id<"members">, MemberInput>; truncated: boolean }> {
  const closed = await ctx.db
    .query("punches")
    .withIndex("by_orgId_and_status_and_clockInAt", (q) =>
      q
        .eq("orgId", ctx.orgId)
        .eq("status", "closed")
        .gte("clockInAt", pc.windowStartAt - PUNCH_LOOKBACK_MS)
        .lt("clockInAt", pc.endAt),
    )
    .take(ORG_PUNCH_TAKE + 1);
  const open = await ctx.db
    .query("punches")
    .withIndex("by_orgId_and_status_and_clockInAt", (q) =>
      q.eq("orgId", ctx.orgId).eq("status", "open").lt("clockInAt", pc.endAt),
    )
    .take(ORG_OPEN_TAKE + 1);
  const fixes = await ctx.db
    .query("punchCorrections")
    .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId).eq("status", "pending"))
    .take(ORG_FIX_TAKE + 1);
  const shifts = await ctx.db
    .query("shifts")
    .withIndex("by_orgId_and_startsAt", (q) =>
      q
        .eq("orgId", ctx.orgId)
        .gte("startsAt", pc.windowStartAt - SHIFT_LOOKBACK_MS)
        .lt("startsAt", pc.endAt),
    )
    .take(ORG_SHIFT_TAKE + 1);
  const reviews = await ctx.db
    .query("noClockInReviews")
    .withIndex("by_orgId_and_shiftStartsAt", (q) =>
      q.eq("orgId", ctx.orgId).gte("shiftStartsAt", pc.windowStartAt).lt("shiftStartsAt", pc.endAt),
    )
    .take(ORG_REVIEW_TAKE + 1);
  const truncated =
    closed.length > ORG_PUNCH_TAKE ||
    open.length > ORG_OPEN_TAKE ||
    fixes.length > ORG_FIX_TAKE ||
    shifts.length > ORG_SHIFT_TAKE ||
    reviews.length > ORG_REVIEW_TAKE;

  const reviewByShift = new Map(reviews.slice(0, ORG_REVIEW_TAKE).map((r) => [r.shiftId, r]));
  const fixPunchIds = new Set(fixes.slice(0, ORG_FIX_TAKE).map((f) => f.punchId));
  const inputs = new Map<Id<"members">, MemberInput>();
  const inputOf = (memberId: Id<"members">) => {
    let input = inputs.get(memberId);
    if (input === undefined) {
      input = { punches: [], shifts: [], reviews: reviewByShift, fixPunchIds, truncated };
      inputs.set(memberId, input);
    }
    return input;
  };
  for (const punch of [...closed.slice(0, ORG_PUNCH_TAKE), ...open.slice(0, ORG_OPEN_TAKE)]) {
    if (touchesWindow(pc, punch)) inputOf(punch.memberId).punches.push(punch);
  }
  for (const shift of shifts.slice(0, ORG_SHIFT_TAKE)) {
    if (shift.status === "published" && shift.memberId !== undefined) inputOf(shift.memberId).shifts.push(shift);
  }
  for (const [memberId, input] of inputs) {
    if (!hasActivity(pc, input)) inputs.delete(memberId);
  }
  return { inputs, truncated };
}

// One member's reads (§5.3), shared by timesheets.person and approve:
// their punches over the window with the look-back (400), their open punch,
// their shifts (200), pending fixes (≤ 20) and the reviews of their
// unpunched shifts in the window.
export async function loadMemberInput(
  ctx: QueryCtx,
  pc: PeriodContext,
  memberId: Id<"members">,
): Promise<MemberInput> {
  const read = await ctx.db
    .query("punches")
    .withIndex("by_memberId_and_clockInAt", (q) =>
      q
        .eq("memberId", memberId)
        .gte("clockInAt", pc.windowStartAt - PUNCH_LOOKBACK_MS)
        .lt("clockInAt", pc.endAt),
    )
    .take(MEMBER_PUNCH_TAKE + 1);
  const punches = read.slice(0, MEMBER_PUNCH_TAKE).filter((p) => p.status !== "voided");
  const open = await ctx.db
    .query("punches")
    .withIndex("by_memberId_and_status", (q) => q.eq("memberId", memberId).eq("status", "open"))
    .first();
  if (open !== null && !punches.some((p) => p._id === open._id)) punches.push(open);
  const shiftRead = await ctx.db
    .query("shifts")
    .withIndex("by_memberId_and_startsAt", (q) =>
      q
        .eq("memberId", memberId)
        .gte("startsAt", pc.windowStartAt - SHIFT_LOOKBACK_MS)
        .lt("startsAt", pc.endAt),
    )
    .take(MEMBER_SHIFT_TAKE + 1);
  const shifts = shiftRead.slice(0, MEMBER_SHIFT_TAKE).filter((s) => s.status === "published");
  const fixes = await ctx.db
    .query("punchCorrections")
    .withIndex("by_memberId_and_status", (q) => q.eq("memberId", memberId).eq("status", "pending"))
    .take(MAX_PENDING_FIXES_PER_MEMBER);
  const reviews = new Map<Id<"shifts">, Doc<"noClockInReviews">>();
  for (const shift of shifts) {
    // Every unpunched shift starting in the window, ended or not, so the
    // reviews read never depends on `now` (page now15 vs approve Date.now).
    if (shift.startsAt < pc.windowStartAt || shift.hasPunches === true) continue;
    const review = await ctx.db
      .query("noClockInReviews")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id))
      .first();
    if (review !== null) reviews.set(shift._id, review);
  }
  return {
    punches,
    shifts,
    reviews,
    fixPunchIds: new Set(fixes.map((f) => f.punchId)),
    truncated: read.length > MEMBER_PUNCH_TAKE || shiftRead.length > MEMBER_SHIFT_TAKE,
  };
}

// The approval state of a member's rows for one period: the approved row,
// else the latest reopened one, else none.
export function approvalState(
  rows: readonly Doc<"timesheets">[],
  nameOf: (memberId: Id<"members">) => string,
) {
  const approved = rows.find((r) => r.status === "approved");
  if (approved !== undefined) {
    return {
      status: "approved" as const,
      version: approved.version,
      at: approved.approvedAt,
      byName: nameOf(approved.approvedBy),
    };
  }
  const reopened = [...rows].sort((a, b) => b.version - a.version)[0];
  if (reopened === undefined) return { status: "none" as const, version: 0, at: null, byName: null };
  return {
    status: "reopened" as const,
    version: reopened.version,
    at: reopened.reopenedAt ?? null,
    byName: reopened.reopenedBy === undefined ? null : nameOf(reopened.reopenedBy),
  };
}

// Display names, cached per call. Members are never deleted; a missing
// name reads "No name".
export function nameCache(ctx: QueryCtx) {
  const names = new Map<Id<"members">, string>();
  const docs = new Map<Id<"members">, Doc<"members"> | null>();
  return {
    async load(memberId: Id<"members">): Promise<Doc<"members"> | null> {
      if (!docs.has(memberId)) {
        const member = await ctx.db.get("members", memberId);
        docs.set(memberId, member);
        names.set(memberId, (member === null ? null : await nameOfMember(ctx, member)) ?? "No name");
      }
      return docs.get(memberId)!;
    },
    // After load().
    name(memberId: Id<"members">): string {
      return names.get(memberId) ?? "No name";
    },
  };
}

// Homes, cached per call.
export function homeCache(ctx: QueryCtx) {
  const homes = new Map<Id<"homes">, Doc<"homes"> | null>();
  return async (homeId: Id<"homes">): Promise<Doc<"homes"> | null> => {
    if (!homes.has(homeId)) homes.set(homeId, await ctx.db.get("homes", homeId));
    return homes.get(homeId)!;
  };
}

// The latest non-draft download of a period, from its 5 newest.
export async function lastExportOf(
  ctx: QueryCtx & { orgId: Id<"orgs"> },
  periodStart: string,
  names: ReturnType<typeof nameCache>,
) {
  const rows = await ctx.db
    .query("timesheetExports")
    .withIndex("by_orgId_and_periodStart", (q) => q.eq("orgId", ctx.orgId).eq("periodStart", periodStart))
    .order("desc")
    .take(5);
  const row = rows.find((r) => !r.draft);
  if (row === undefined) return null;
  await names.load(row.exportedBy);
  return { at: row._creationTime, byName: names.name(row.exportedBy), draft: row.draft, format: row.format };
}
