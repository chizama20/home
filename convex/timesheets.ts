import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { localDateString } from "./lib/localTime";
import { periodContaining, previousPeriod } from "./lib/payPeriods";
import { exportFilename, exportName, genericRows, toCsv } from "./lib/payrollExport";
import { cleanPunchNote, isPastDue, missedClockOutDue } from "./lib/punchRules";
import {
  approvalLabel,
  approvedRangesOf,
  assertHoursUnlocked,
  lockedBy,
  lockedFlags,
  punchInterval,
} from "./lib/timesheetLock";
import { RULES_TAG } from "./lib/timesheetMath";
import {
  approvalState,
  type BlockerCode,
  evaluateMember,
  homeCache,
  lastExportOf,
  loadMemberInput,
  loadOrgInputs,
  loadPayrollRules,
  MAX_TIMESHEET_VERSIONS,
  type MemberInput,
  type MemberPeriod,
  nameCache,
  ORG_APPROVAL_TAKE,
  PERIOD_KIND_LABELS,
  type PeriodContext,
  periodContext,
  periodInfo,
  periodStarting,
  saveRules,
  shortWeeks,
} from "./lib/timesheets";
import {
  approvalStateValidator,
  blockerCodeValidator,
  exportFormatValidator,
  exportLayoutValidator,
  lastExportValidator,
  noClockInItemValidator,
  periodInfoValidator,
  rowLabelsValidator,
  shortWeekValidator,
  timesheetStatusValidator,
  weekFiguresValidator,
} from "./lib/timesheetValidators";

// Timesheets (Step 9a, docs/step-9-phase0-domain-model.md §5.2–§5.8): a
// pay period's hours per person, its blockers, approval (a frozen snapshot
// that locks the hours, lib/timesheetLock.ts), reopen, "Didn't work" on a
// shift nobody clocked in to, the payroll CSV and the print summary. Admin
// only. Queries take `now15` (the client clock rounded down to 15 minutes,
// S3); figures never depend on it. Reopen notes are admins only: never
// audited, notified, exported or shown to staff. Nothing here deletes a
// timesheet or an export record (§9).

const QUARTER_HOUR_MS = 15 * 60 * 1000;

// Approve and Approve all (§5.4), matching the page's 200-row cap.
const MAX_APPROVE_BATCH = 200;

// Punches one snapshot holds (§3.2).
const MAX_SNAPSHOT_PUNCHES = 300;

// What approving one more person can cost at most (§7.4): 400 punches at
// the Step 8 edit cap (~6 KB each) + 200 shifts ≈ 2.6 MB; ≤ 850 documents;
// ≤ 210 queries (one review read per unpunched shift); one ~70 KB snapshot
// plus its audit row. Approve stops before a person who might not fit, so a
// large Approve all fails cleanly ("Approve fewer people at a time.")
// instead of hitting a transaction limit.
const PER_PERSON_BUDGET = {
  bytesRead: 3 * 1024 * 1024,
  documentsRead: 1000,
  databaseQueries: 250,
  bytesWritten: 256 * 1024,
  documentsWritten: 4,
};

async function assertRoomForOneMore(ctx: MutationCtx): Promise<void> {
  const metrics = await ctx.meta.getTransactionMetrics();
  const low = (Object.keys(PER_PERSON_BUDGET) as (keyof typeof PER_PERSON_BUDGET)[]).some(
    (key) => metrics[key].remaining < PER_PERSON_BUDGET[key],
  );
  if (low) throw appError("CONFLICT", "Approve fewer people at a time.");
}

// The name a snapshot records (the payroll record must name the person):
// the display name, else first + last, else email, else phone.
function recordName(user: Doc<"users"> | null): string | null {
  if (user === null) return null;
  const full = [user.firstName?.trim(), user.lastName?.trim()].filter((part) => part).join(" ");
  return user.name?.trim() || full || user.email?.trim() || user.phone?.trim() || null;
}

const BLOCKER_MESSAGES: Record<BlockerCode, (name: string) => string> = {
  inProgress: () => "This period hasn't ended yet.",
  stillClockedIn: (name) => `${name} is still clocked in.`,
  toCheck: (name) => `${name} has a clock-out to check.`,
  fixes: (name) => `${name} has an hours fix waiting.`,
  noClockIn: (name) => `${name} has a shift with no clock-in.`,
  shiftRunning: (name) => `${name} has a shift still running with no clock-in.`,
  truncated: (name) => `Too many punches to check ${name}'s hours at once. Contact support.`,
};

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; org: Doc<"orgs"> };

function floorQuarter(ms: number): number {
  return Math.floor(ms / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
}

// The member's open punch touching the window, with its missed clock-out
// due (Step 8 rule: shift end + 30 min, or 12 h unscheduled) and whether
// it's past due at `now` (now15 in queries): before then the UI says "still
// on shift", after it "missed clock-out". One shift read.
async function openPunchView(ctx: QueryCtx, evaluation: MemberPeriod, now: number) {
  const punch = evaluation.windowPunches.find((p) => p.status === "open");
  if (punch === undefined) return null;
  const shift = punch.shiftId === undefined ? null : await ctx.db.get("shifts", punch.shiftId);
  const home = await ctx.db.get("homes", punch.homeId);
  return {
    punchId: punch._id,
    homeId: punch.homeId,
    timezone: home?.timezone ?? "",
    clockInAt: punch.clockInAt,
    due: missedClockOutDue(punch, shift),
    pastDue: isPastDue(punch, shift, now),
  };
}

const openPunchValidator = v.union(
  v.object({
    punchId: v.id("punches"),
    homeId: v.id("homes"),
    timezone: v.string(),
    clockInAt: v.number(),
    due: v.union(v.number(), v.null()),
    pastDue: v.boolean(),
  }),
  v.null(),
);

function emptyInput(truncated: boolean): MemberInput {
  return { punches: [], shifts: [], reviews: new Map(), fixPunchIds: new Set(), truncated };
}

// Voided punches skipped looking for the first real one.
const FIRST_PUNCH_SCAN = 50;

// The org's first non-voided punch, for the go-live note (§10.17). null
// when there is none in the first 50.
async function firstPunchAt(ctx: OrgCtx): Promise<number | null> {
  const first = await ctx.db
    .query("punches")
    .withIndex("by_orgId_and_clockInAt", (q) => q.eq("orgId", ctx.orgId))
    .take(FIRST_PUNCH_SCAN);
  return first.find((p) => p.status !== "voided")?.clockInAt ?? null;
}

// A member's rows for one period, sorted by version (S8).
async function versionsOf(ctx: QueryCtx, memberId: Id<"members">, periodStart: string) {
  const rows = await ctx.db
    .query("timesheets")
    .withIndex("by_memberId_and_periodStart_and_status", (q) =>
      q.eq("memberId", memberId).eq("periodStart", periodStart),
    )
    .take(MAX_TIMESHEET_VERSIONS + 1);
  return rows.sort((a, b) => a.version - b.version);
}

// Everyone on the period page (§5.2 Rows): a non-voided punch touching the
// window, a published assigned shift starting in it, or an approval row
// for it; each evaluated live, with their rows.
async function orgPeriod(ctx: OrgCtx, pc: PeriodContext, now: number) {
  const { inputs, truncated } = await loadOrgInputs(ctx, pc);
  const approvalRows = async (status: "approved" | "reopened") =>
    await ctx.db
      .query("timesheets")
      .withIndex("by_orgId_and_periodStart_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("periodStart", pc.period.start).eq("status", status),
      )
      .take(ORG_APPROVAL_TAKE + 1);
  const approved = await approvalRows("approved");
  const reopened = await approvalRows("reopened");
  const rowsOf = new Map<Id<"members">, Doc<"timesheets">[]>();
  for (const row of [...approved.slice(0, ORG_APPROVAL_TAKE), ...reopened.slice(0, ORG_APPROVAL_TAKE)]) {
    rowsOf.set(row.memberId, [...(rowsOf.get(row.memberId) ?? []), row]);
  }
  const allTruncated = truncated || approved.length > ORG_APPROVAL_TAKE || reopened.length > ORG_APPROVAL_TAKE;
  const names = nameCache(ctx);
  const people = [];
  for (const memberId of new Set([...inputs.keys(), ...rowsOf.keys()])) {
    const member = await names.load(memberId);
    if (member === null || member.orgId !== ctx.orgId) continue;
    const rows = rowsOf.get(memberId) ?? [];
    for (const row of rows) {
      await names.load(row.approvedBy);
      if (row.reopenedBy !== undefined) await names.load(row.reopenedBy);
    }
    people.push({
      member,
      name: names.name(memberId),
      evaluation: evaluateMember(pc, inputs.get(memberId) ?? emptyInput(allTruncated), now),
      rows,
      approvedRow: rows.find((r) => r.status === "approved") ?? null,
    });
  }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return { people, truncated: allTruncated, names };
}

// The no-clock-in items of one person, with names, homes and the lock: an
// approval covering the shift's time ("Reopen Dec 16 – 31, 2026 to settle
// this"). One lock read for the person.
async function noClockInItems(
  ctx: QueryCtx,
  evaluation: MemberPeriod,
  memberId: Id<"members">,
  name: string,
  homeOf: ReturnType<typeof homeCache>,
) {
  const locks = await lockedBy(
    ctx,
    evaluation.noClockIn.map(({ shift }) => ({ memberId, from: shift.startsAt, to: shift.endsAt })),
  );
  const items = [];
  for (const [i, { shift, settled, unscheduledPunch }] of evaluation.noClockIn.entries()) {
    const home = await homeOf(shift.homeId);
    if (home === null) continue;
    items.push({
      shiftId: shift._id,
      memberId,
      name,
      homeId: home._id,
      homeName: home.name,
      timezone: home.timezone,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      unscheduledPunch:
        unscheduledPunch === null
          ? null
          : {
              punchId: unscheduledPunch._id,
              clockInAt: unscheduledPunch.clockInAt,
              clockOutAt: unscheduledPunch.clockOutAt ?? null,
            },
      settled,
      locked: locks[i].locked,
      lockedByLabel: locks[i].row === null ? null : approvalLabel(locks[i].row!),
    });
  }
  return items;
}

// The period to show: `periodStart`, or (null) the most recent one that
// has ended by now15.
function choosePeriod(rules: Awaited<ReturnType<typeof loadPayrollRules>>, periodStart: string | null, now: number) {
  if (periodStart !== null) return periodStarting(rules, periodStart);
  return previousPeriod(rules.periods, periodContaining(rules.periods, localDateString(now, rules.timezone)));
}

const figureFields = {
  regularMs: v.number(),
  overtimeMs: v.number(),
  totalMs: v.number(),
  scheduledMs: v.number(),
};

// The Timesheets page (§5.2). `periodStart` null opens the most recent
// period that has ended. rows: by name; approved ones show their snapshot
// (no blockers, checksum null), the rest live figures over closed punches,
// with openSince (an open punch's clock-in: the client adds the running
// time), label counts, blockers over the whole computation window and the
// checksum to send back to approve (null while blocked). blockers: counts
// over people not yet approved (stillClockedIn: people). noClockIn: their
// published, assigned, ended, unpunched shifts in the window (settled =
// marked "Didn't work"). truncated: a bounded read came back full; figures
// are incomplete, so the page sends admins to each person (approve reads
// per person). Errors: VALIDATION (not a period start); CONFLICT "Add a
// home first".
export const period = adminQuery({
  args: { periodStart: v.union(v.string(), v.null()), now15: v.number() },
  returns: v.object({
    period: periodInfoValidator,
    timezone: v.string(),
    rulesLabel: v.string(),
    status: v.union(
      v.literal("inProgress"),
      v.literal("blocked"),
      v.literal("ready"),
      v.literal("partlyApproved"),
      v.literal("approved"),
    ),
    lastExport: lastExportValidator,
    blockers: v.object({
      stillClockedIn: v.number(),
      toCheck: v.number(),
      fixes: v.number(),
      noClockIn: v.number(),
      shiftRunning: v.number(),
    }),
    noClockIn: v.array(noClockInItemValidator),
    rows: v.array(
      v.object({
        memberId: v.id("members"),
        name: v.string(),
        active: v.boolean(),
        ...figureFields,
        openSince: v.union(v.number(), v.null()),
        // The open punch's missed clock-out due and whether now15 is past
        // it ("still on shift" before, "missed clock-out" after).
        openDue: v.union(v.number(), v.null()),
        openPastDue: v.boolean(),
        labels: rowLabelsValidator,
        approval: approvalStateValidator,
        blockers: v.array(blockerCodeValidator),
        checksum: v.union(v.string(), v.null()),
      }),
    ),
    shortWeeks: v.array(shortWeekValidator),
    firstPunchAt: v.union(v.number(), v.null()),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const now = floorQuarter(args.now15);
    const rules = await loadPayrollRules(ctx);
    const pc = periodContext(rules, choosePeriod(rules, args.periodStart, now));
    const { people, truncated, names } = await orgPeriod(ctx, pc, now);
    const homeOf = homeCache(ctx);
    const blockers = { stillClockedIn: 0, toCheck: 0, fixes: 0, noClockIn: 0, shiftRunning: 0 };
    const noClockIn = [];
    const rows = [];
    for (const person of people) {
      const { evaluation, approvedRow, member } = person;
      const open = await openPunchView(ctx, evaluation, now);
      if (approvedRow === null) {
        if (evaluation.openSince !== null) blockers.stillClockedIn++;
        blockers.toCheck += evaluation.counts.toCheck;
        blockers.fixes += evaluation.counts.fixes;
        blockers.noClockIn += evaluation.counts.noClockIn;
        blockers.shiftRunning += evaluation.counts.shiftRunning;
        noClockIn.push(...(await noClockInItems(ctx, evaluation, member._id, person.name, homeOf)));
      }
      const figures =
        approvedRow === null
          ? { ...evaluation.hours.totals, scheduledMs: evaluation.scheduledMs }
          : approvedRow.snapshot.totals;
      rows.push({
        memberId: member._id,
        name: person.name,
        active: member.status === "active",
        regularMs: figures.regularMs,
        overtimeMs: figures.overtimeMs,
        totalMs: figures.totalMs,
        scheduledMs: figures.scheduledMs,
        openSince: evaluation.openSince,
        openDue: open?.due ?? null,
        openPastDue: open?.pastDue ?? false,
        labels: evaluation.labels,
        approval: approvalState(person.rows, names.name),
        blockers: approvedRow === null ? evaluation.blockers : [],
        checksum: approvedRow === null ? evaluation.checksum : null,
      });
    }
    noClockIn.sort((a, b) => a.startsAt - b.startsAt);
    const approvedCount = rows.filter((r) => r.approval.status === "approved").length;
    const status =
      now < pc.endAt
        ? ("inProgress" as const)
        : rows.length > 0 && approvedCount === rows.length
          ? ("approved" as const)
          : approvedCount > 0
            ? ("partlyApproved" as const)
            : truncated || rows.some((r) => r.blockers.length > 0)
              ? ("blocked" as const)
              : ("ready" as const);
    return {
      period: periodInfo(pc, now),
      timezone: pc.timezone,
      rulesLabel: PERIOD_KIND_LABELS[pc.period.kind],
      status,
      lastExport: await lastExportOf(ctx, pc.period.start, names),
      blockers,
      noClockIn,
      rows,
      shortWeeks: shortWeeks(pc),
      firstPunchAt: await firstPunchAt(ctx),
      truncated,
    };
  },
});

const punchFlagsValidator = v.object({
  late: v.boolean(),
  unscheduled: v.boolean(),
  missed: v.boolean(),
  edited: v.boolean(),
  checked: v.boolean(),
  reviewNeeded: v.boolean(),
});

// One person's period (§5.3), read per member (so it works when the page
// is truncated). days: payroll-zone dates, each punch's segment that day
// with its regular/overtime split, Step 8 flags, the shift's times, the
// home's zone and `locked` (inside any approval's window); an open punch
// shows on its first day with countedTo = countedFrom (the client adds
// the running time). weeks: carried-in, regular, overtime, short. history:
// every version by version number, with the reopen note (admins only).
// lockedByLabel: another approved period whose window covers some of these
// dates ("Jan 16 – 31, 2027"). Errors: NOT_FOUND memberId; VALIDATION (not
// a period start).
export const person = adminQuery({
  args: { memberId: v.id("members"), periodStart: v.string(), now15: v.number() },
  returns: v.object({
    memberId: v.id("members"),
    name: v.string(),
    active: v.boolean(),
    period: periodInfoValidator,
    timezone: v.string(),
    ...figureFields,
    openSince: v.union(v.number(), v.null()),
    openPunch: openPunchValidator,
    days: v.array(
      v.object({
        date: v.string(),
        segments: v.array(
          v.object({
            punchId: v.id("punches"),
            homeId: v.id("homes"),
            homeName: v.string(),
            timezone: v.string(),
            clockInAt: v.number(),
            clockOutAt: v.union(v.number(), v.null()),
            countedFrom: v.number(),
            countedTo: v.number(),
            regularMs: v.number(),
            overtimeMs: v.number(),
            flags: punchFlagsValidator,
            shift: v.optional(v.object({ startsAt: v.number(), endsAt: v.number() })),
            locked: v.boolean(),
          }),
        ),
      }),
    ),
    // "Earlier in the workweek (counts toward overtime)": closed punches
    // before the period inside its first workweek, the part in the window.
    earlierInWorkweek: v.array(
      v.object({
        punchId: v.id("punches"),
        date: v.string(),
        homeId: v.id("homes"),
        homeName: v.string(),
        timezone: v.string(),
        clockInAt: v.number(),
        clockOutAt: v.number(),
        countedFrom: v.number(),
        countedTo: v.number(),
        flags: punchFlagsValidator,
        shift: v.optional(v.object({ startsAt: v.number(), endsAt: v.number() })),
        locked: v.boolean(),
      }),
    ),
    weeks: v.array(weekFiguresValidator),
    blockers: v.array(blockerCodeValidator),
    noClockIn: v.array(noClockInItemValidator),
    approval: approvalStateValidator,
    history: v.array(
      v.object({
        version: v.number(),
        status: timesheetStatusValidator,
        regularMs: v.number(),
        overtimeMs: v.number(),
        totalMs: v.number(),
        approvedAt: v.number(),
        approvedByName: v.string(),
        reopenedAt: v.optional(v.number()),
        reopenedByName: v.optional(v.string()),
        reopenNote: v.optional(v.string()),
      }),
    ),
    checksum: v.union(v.string(), v.null()),
    lastExport: lastExportValidator,
    lockedByLabel: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const now = floorQuarter(args.now15);
    const member = await getOwned(ctx, "members", args.memberId, "memberId");
    const rules = await loadPayrollRules(ctx);
    const pc = periodContext(rules, periodStarting(rules, args.periodStart));
    const input = await loadMemberInput(ctx, pc, member._id);
    const evaluation = evaluateMember(pc, input, now);
    const versions = await versionsOf(ctx, member._id, pc.period.start);
    const names = nameCache(ctx);
    await names.load(member._id);
    for (const row of versions) {
      await names.load(row.approvedBy);
      if (row.reopenedBy !== undefined) await names.load(row.reopenedBy);
    }
    const approvedRow = versions.find((r) => r.status === "approved") ?? null;
    const homeOf = homeCache(ctx);
    const shiftById = new Map(input.shifts.map((s) => [s._id, s]));
    const punches = new Map(evaluation.windowPunches.map((p) => [p._id, p]));
    const locked = await lockedFlags(
      ctx,
      evaluation.windowPunches.map((p) => ({ memberId: member._id, ...punchInterval(p) })),
    );
    const lockedOf = new Map(evaluation.windowPunches.map((p, i) => [p._id, locked[i]]));

    const segments = evaluation.hours.segments.map((s) => ({
      punch: punches.get(s.punchId)!,
      date: s.date,
      countedFrom: s.startAt,
      countedTo: s.endAt,
      regularMs: s.regularMs,
      overtimeMs: s.overtimeMs,
    }));
    const open = evaluation.windowPunches.find((p) => p.status === "open");
    if (open !== undefined) {
      const from = Math.max(open.clockInAt, pc.startAt);
      segments.push({
        punch: open,
        date: localDateString(from, pc.timezone),
        countedFrom: from,
        countedTo: from,
        regularMs: 0,
        overtimeMs: 0,
      });
    }
    const days = new Map<string, Awaited<ReturnType<typeof segmentView>>[]>();
    async function segmentView(segment: (typeof segments)[number]) {
      const { punch } = segment;
      const home = await homeOf(punch.homeId);
      const shift = punch.shiftId === undefined ? undefined : shiftById.get(punch.shiftId);
      return {
        punchId: punch._id,
        homeId: punch.homeId,
        homeName: home?.name ?? "",
        timezone: home?.timezone ?? pc.timezone,
        clockInAt: punch.clockInAt,
        clockOutAt: punch.clockOutAt ?? null,
        countedFrom: segment.countedFrom,
        countedTo: segment.countedTo,
        regularMs: segment.regularMs,
        overtimeMs: segment.overtimeMs,
        flags: evaluation.flags.get(punch._id)!,
        ...(shift === undefined ? {} : { shift: { startsAt: shift.startsAt, endsAt: shift.endsAt } }),
        locked: lockedOf.get(punch._id) ?? false,
      };
    }
    for (const segment of segments.sort((a, b) => a.countedFrom - b.countedFrom)) {
      days.set(segment.date, [...(days.get(segment.date) ?? []), await segmentView(segment)]);
    }

    const earlierInWorkweek = [];
    for (const punch of evaluation.windowPunches) {
      if (punch.clockOutAt === undefined || punch.clockInAt >= pc.startAt) continue;
      const countedFrom = Math.max(punch.clockInAt, pc.windowStartAt);
      const countedTo = Math.min(punch.clockOutAt, pc.startAt);
      if (countedFrom >= countedTo) continue;
      const home = await homeOf(punch.homeId);
      const shift = punch.shiftId === undefined ? undefined : shiftById.get(punch.shiftId);
      earlierInWorkweek.push({
        punchId: punch._id,
        date: localDateString(countedFrom, pc.timezone),
        homeId: punch.homeId,
        homeName: home?.name ?? "",
        timezone: home?.timezone ?? pc.timezone,
        clockInAt: punch.clockInAt,
        clockOutAt: punch.clockOutAt,
        countedFrom,
        countedTo,
        flags: evaluation.flags.get(punch._id)!,
        ...(shift === undefined ? {} : { shift: { startsAt: shift.startsAt, endsAt: shift.endsAt } }),
        locked: lockedOf.get(punch._id) ?? false,
      });
    }

    const neighbours = await approvedRangesOf(ctx, member._id, { from: pc.startAt, to: pc.endAt });
    const neighbour = neighbours.rows.find((r) => r.periodStart !== pc.period.start);
    const figures =
      approvedRow === null
        ? { ...evaluation.hours.totals, scheduledMs: evaluation.scheduledMs }
        : approvedRow.snapshot.totals;
    return {
      memberId: member._id,
      name: names.name(member._id),
      active: member.status === "active",
      period: periodInfo(pc, now),
      timezone: pc.timezone,
      regularMs: figures.regularMs,
      overtimeMs: figures.overtimeMs,
      totalMs: figures.totalMs,
      scheduledMs: figures.scheduledMs,
      openSince: evaluation.openSince,
      openPunch: await openPunchView(ctx, evaluation, now),
      days: [...days].map(([date, daySegments]) => ({ date, segments: daySegments })),
      earlierInWorkweek,
      weeks: approvedRow === null ? evaluation.hours.weeks : approvedRow.snapshot.weeks,
      blockers: approvedRow === null ? evaluation.blockers : [],
      noClockIn: await noClockInItems(ctx, evaluation, member._id, names.name(member._id), homeOf),
      approval: approvalState(versions, names.name),
      history: versions.map((row) => ({
        version: row.version,
        status: row.status,
        regularMs: row.snapshot.totals.regularMs,
        overtimeMs: row.snapshot.totals.overtimeMs,
        totalMs: row.snapshot.totals.totalMs,
        approvedAt: row.approvedAt,
        approvedByName: names.name(row.approvedBy),
        ...(row.reopenedAt === undefined ? {} : { reopenedAt: row.reopenedAt }),
        ...(row.reopenedBy === undefined ? {} : { reopenedByName: names.name(row.reopenedBy) }),
        ...(row.reopenNote === undefined ? {} : { reopenNote: row.reopenNote }),
      })),
      checksum: approvedRow === null ? evaluation.checksum : null,
      lastExport: await lastExportOf(ctx, pc.period.start, names),
      lockedByLabel:
        neighbour === undefined ? null : approvalLabel(neighbour),
    };
  },
});

// Approve (§5.4): one person's Approve and Approve all are this call.
// `expected`: 1–200 people with the checksum the page showed. All or
// nothing: any refusal writes nothing. Per person (read per member, S1):
// in the org, not already approved, nothing blocking, the recomputed
// checksum equal, ≤ 20 versions, ≤ 300 punches. Materialises the payroll
// settings the first time (the zone and rules behind every snapshot are
// stored). Inserts one approved row per person (version = highest + 1,
// the window's instants, the frozen snapshot with settled "Didn't work"
// shifts; never a note) and one audit row each. Admins may approve their
// own. Errors: VALIDATION (batch size, a person twice, not a period
// start); CONFLICT "This period hasn't ended yet.", "Someone in this list
// isn't on your team.", "Jane Doe's hours are already approved.", the
// first blocker ("Jane Doe is still clocked in."), "Hours changed since you
// looked. Review them again.", the version and punch caps.
export const approve = adminMutation({
  args: {
    periodStart: v.string(),
    expected: v.array(v.object({ memberId: v.id("members"), checksum: v.string() })),
  },
  returns: v.object({ approved: v.number() }),
  handler: async (ctx, args) => {
    const now = Date.now();
    if (args.expected.length === 0 || args.expected.length > MAX_APPROVE_BATCH) {
      throw appError("VALIDATION", `Approve between 1 and ${MAX_APPROVE_BATCH} people at a time.`);
    }
    if (new Set(args.expected.map((e) => e.memberId)).size !== args.expected.length) {
      throw appError("VALIDATION", "Someone is in this list twice.");
    }
    const rules = await loadPayrollRules(ctx);
    const pc = periodContext(rules, periodStarting(rules, args.periodStart));
    if (now < pc.endAt) throw appError("CONFLICT", "This period hasn't ended yet.");
    if (rules.doc === null) await saveRules(ctx, rules, {}, now);
    const names = nameCache(ctx);
    const homeOf = homeCache(ctx);
    for (const expected of args.expected) {
      await assertRoomForOneMore(ctx);
      const member = await names.load(expected.memberId);
      if (member === null || member.orgId !== ctx.orgId) {
        throw appError("CONFLICT", "Someone in this list isn't on your team.");
      }
      const name = recordName(await ctx.db.get("users", member.userId));
      if (name === null) {
        throw appError("CONFLICT", "Someone in this list has no name or email. Add their name on the Team page first.");
      }
      const versions = await versionsOf(ctx, member._id, pc.period.start);
      if (versions.some((r) => r.status === "approved")) {
        throw appError("CONFLICT", `${name}'s hours are already approved.`);
      }
      const evaluation = evaluateMember(pc, await loadMemberInput(ctx, pc, member._id), now);
      if (evaluation.blockers.length > 0) {
        throw appError("CONFLICT", BLOCKER_MESSAGES[evaluation.blockers[0]](name));
      }
      if (evaluation.checksum !== expected.checksum) {
        throw appError("CONFLICT", "Hours changed since you looked. Review them again.");
      }
      const version = versions.reduce((max, r) => Math.max(max, r.version), 0) + 1;
      if (version > MAX_TIMESHEET_VERSIONS) {
        throw appError("CONFLICT", "This timesheet has been reopened too many times. Contact support.");
      }
      const { hours } = evaluation;
      if (hours.punches.length > MAX_SNAPSHOT_PUNCHES) {
        throw appError("CONFLICT", "Too many punches for one timesheet. Contact support.");
      }
      const homes = [];
      for (const row of hours.homes) {
        homes.push({ ...row, homeName: (await homeOf(row.homeId))?.name ?? "" });
      }
      const totals = { ...hours.totals, scheduledMs: evaluation.scheduledMs };
      const timesheetId = await ctx.db.insert("timesheets", {
        orgId: ctx.orgId,
        memberId: member._id,
        periodStart: pc.period.start,
        periodEnd: pc.period.end,
        version,
        status: "approved",
        windowStartAt: pc.windowStartAt,
        periodEndAt: pc.endAt,
        snapshot: {
          rules: RULES_TAG,
          timezone: pc.timezone,
          periodKind: pc.period.kind,
          transition: pc.period.transition,
          periodStartAt: pc.startAt,
          periodEndAt: pc.endAt,
          memberName: name,
          totals,
          weeks: hours.weeks,
          homes,
          days: hours.days,
          punches: hours.punches,
          noClockIn: evaluation.noClockIn
            .filter((item) => item.settled)
            .map(({ shift }) => ({
              shiftId: shift._id,
              homeId: shift.homeId,
              startsAt: shift.startsAt,
              endsAt: shift.endsAt,
            })),
          checksum: evaluation.checksum!,
        },
        approvedBy: ctx.member._id,
        approvedAt: now,
      });
      await writeAudit(ctx, {
        action: "timesheets.approve",
        table: "timesheets",
        docId: timesheetId,
        after: { memberId: member._id, periodStart: pc.period.start, version, totals, rules: RULES_TAG },
      });
    }
    return { approved: args.expected.length };
  },
});

// Reopen (§5.5): the person's approved timesheet for the period becomes
// "reopened" (its punches unlock unless another approval's window covers
// them), with a note (1–200, admins only). Any order: a later approved
// period stays approved. Audited with hasNote and exportedBefore (a
// non-draft download after the approval), never the note. No notice to
// the person. Errors: NOT_FOUND memberId; VALIDATION note; CONFLICT "This
// timesheet isn't approved.".
export const reopen = adminMutation({
  args: { memberId: v.id("members"), periodStart: v.string(), note: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const member = await getOwned(ctx, "members", args.memberId, "memberId");
    const note = cleanPunchNote(args.note);
    const row = await ctx.db
      .query("timesheets")
      .withIndex("by_memberId_and_periodStart_and_status", (q) =>
        q.eq("memberId", member._id).eq("periodStart", args.periodStart).eq("status", "approved"),
      )
      .first();
    if (row === null) throw appError("CONFLICT", "This timesheet isn't approved.");
    const exports = await ctx.db
      .query("timesheetExports")
      .withIndex("by_orgId_and_periodStart", (q) => q.eq("orgId", ctx.orgId).eq("periodStart", args.periodStart))
      .order("desc")
      .take(20);
    const exportedBefore = exports.some((e) => !e.draft && e._creationTime > row.approvedAt);
    await ctx.db.patch("timesheets", row._id, {
      status: "reopened",
      reopenedBy: ctx.member._id,
      reopenedAt: Date.now(),
      reopenNote: note,
    });
    await writeAudit(ctx, {
      action: "timesheets.reopen",
      table: "timesheets",
      docId: row._id,
      before: { status: "approved" },
      after: {
        memberId: member._id,
        periodStart: args.periodStart,
        version: row.version,
        hasNote: true,
        exportedBefore,
      },
    });
    return null;
  },
});

// "Didn't work" (§5.6) on a published, assigned shift that has ended with
// nobody clocked in. Settles it for approval; changes nothing on the shift.
// A review left from before the shift moved or was reassigned is brought
// up to date. Refused while an approved timesheet covers the shift's time.
// Audited (never the shift note). Errors: NOT_FOUND shiftId; CONFLICT
// "This shift isn't published and assigned.", "This shift hasn't ended
// yet.", "Someone clocked in to this shift.", "This shift is already
// marked "Didn't work".", the lock.
export const markDidntWork = adminMutation({
  args: { shiftId: v.id("shifts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const shift = await getOwned(ctx, "shifts", args.shiftId, "shiftId");
    if (shift.status !== "published" || shift.memberId === undefined) {
      throw appError("CONFLICT", "This shift isn't published and assigned.");
    }
    if (shift.endsAt > Date.now()) throw appError("CONFLICT", "This shift hasn't ended yet.");
    if (shift.hasPunches === true) throw appError("CONFLICT", "Someone clocked in to this shift.");
    const existing = await ctx.db
      .query("noClockInReviews")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id))
      .first();
    if (existing !== null && existing.shiftStartsAt === shift.startsAt && existing.memberId === shift.memberId) {
      throw appError("CONFLICT", 'This shift is already marked "Didn\'t work".');
    }
    await assertHoursUnlocked(ctx, shift.memberId, [{ from: shift.startsAt, to: shift.endsAt }]);
    const fields = { memberId: shift.memberId, shiftStartsAt: shift.startsAt, decidedBy: ctx.member._id };
    let reviewId: Id<"noClockInReviews">;
    if (existing === null) {
      reviewId = await ctx.db.insert("noClockInReviews", { orgId: ctx.orgId, shiftId: shift._id, ...fields });
    } else {
      reviewId = existing._id;
      await ctx.db.patch("noClockInReviews", existing._id, fields);
    }
    await writeAudit(ctx, {
      action: "timesheets.markDidntWork",
      table: "noClockInReviews",
      docId: reviewId,
      ...(existing === null
        ? {}
        : {
            before: {
              memberId: existing.memberId,
              shiftStartsAt: existing.shiftStartsAt,
              decidedBy: existing.decidedBy,
            },
          }),
      after: { shiftId: shift._id, ...fields },
    });
    return null;
  },
});

// Undo "Didn't work" (§5.6): deletes the review (working state until
// approval), refused while an approved timesheet covers the shift's time.
// Audited with the row in `before`. Errors: NOT_FOUND shiftId; CONFLICT
// "This shift isn't marked "Didn't work".", the lock.
export const undoDidntWork = adminMutation({
  args: { shiftId: v.id("shifts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const shift = await getOwned(ctx, "shifts", args.shiftId, "shiftId");
    const review = await ctx.db
      .query("noClockInReviews")
      .withIndex("by_shiftId", (q) => q.eq("shiftId", shift._id))
      .first();
    if (review === null || review.orgId !== ctx.orgId) {
      throw appError("CONFLICT", 'This shift isn\'t marked "Didn\'t work".');
    }
    await assertHoursUnlocked(ctx, review.memberId, [{ from: shift.startsAt, to: shift.endsAt }]);
    await ctx.db.delete("noClockInReviews", review._id);
    await writeAudit(ctx, {
      action: "timesheets.undoDidntWork",
      table: "noClockInReviews",
      docId: review._id,
      before: {
        shiftId: review.shiftId,
        memberId: review.memberId,
        shiftStartsAt: review.shiftStartsAt,
        decidedBy: review.decidedBy,
      },
    });
    return null;
  },
});

// Download for payroll (§5.7): the generic CSV of the period's approved
// timesheets, built from their snapshots only (a re-download always
// matches what was approved); only names are read fresh. Rows sorted by
// last name, then first name. People not approved are left out; the page
// (timesheets.period) already says how many before the download, so the
// only count here is skipped.reopened: people whose approval was reopened
// and not yet re-approved (their earlier figures are not in the file). Writes a
// timesheetExports row and an audit row; never stores the file. 9a: the
// generic format, one row per person, not a draft. Errors: VALIDATION
// "That download option isn't available yet." (other formats, layouts,
// drafts), not a period start; CONFLICT "Nothing is approved for this
// period yet.", over 200 people.
export const exportCsv = adminMutation({
  args: {
    periodStart: v.string(),
    format: exportFormatValidator,
    layout: exportLayoutValidator,
    draft: v.boolean(),
  },
  returns: v.object({
    filename: v.string(),
    csv: v.string(),
    memberCount: v.number(),
    skipped: v.object({ reopened: v.number() }),
  }),
  handler: async (ctx, args) => {
    if (args.format !== "generic" || args.layout !== "period" || args.draft) {
      throw appError("VALIDATION", "That download option isn't available yet.");
    }
    const rules = await loadPayrollRules(ctx);
    const pc = periodContext(rules, periodStarting(rules, args.periodStart));
    const approved = await ctx.db
      .query("timesheets")
      .withIndex("by_orgId_and_periodStart_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("periodStart", pc.period.start).eq("status", "approved"),
      )
      .take(ORG_APPROVAL_TAKE + 1);
    if (approved.length > ORG_APPROVAL_TAKE) {
      throw appError("CONFLICT", "Too many people for one file. Contact support.");
    }
    if (approved.length === 0) throw appError("CONFLICT", "Nothing is approved for this period yet.");
    const people = [];
    for (const row of approved) {
      const member = await ctx.db.get("members", row.memberId);
      const user = member === null ? null : await ctx.db.get("users", member.userId);
      people.push({
        payrollId: null,
        ...exportName(user ?? { name: row.snapshot.memberName }),
        regularMs: row.snapshot.totals.regularMs,
        overtimeMs: row.snapshot.totals.overtimeMs,
      });
    }
    people.sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    const approvedIds = new Set(approved.map((r) => r.memberId));
    const reopenedRows = await ctx.db
      .query("timesheets")
      .withIndex("by_orgId_and_periodStart_and_status", (q) =>
        q.eq("orgId", ctx.orgId).eq("periodStart", pc.period.start).eq("status", "reopened"),
      )
      .take(ORG_APPROVAL_TAKE);
    const reopened = new Set(reopenedRows.map((r) => r.memberId).filter((id) => !approvedIds.has(id))).size;
    const csv = toCsv(genericRows({ periodStart: pc.period.start, periodEnd: pc.period.end, people }), {
      bom: true,
    });
    const exportId = await ctx.db.insert("timesheetExports", {
      orgId: ctx.orgId,
      periodStart: pc.period.start,
      periodEnd: pc.period.end,
      format: args.format,
      layout: args.layout,
      draft: args.draft,
      memberCount: people.length,
      exportedBy: ctx.member._id,
    });
    await writeAudit(ctx, {
      action: "timesheets.export",
      table: "timesheetExports",
      docId: exportId,
      after: {
        periodStart: pc.period.start,
        format: args.format,
        layout: args.layout,
        draft: args.draft,
        memberCount: people.length,
      },
    });
    return {
      filename: exportFilename(pc.period),
      csv,
      memberCount: people.length,
      skipped: { reopened },
    };
  },
});

// The print summary (§5.8): everyone on the period page with regular,
// overtime, total, scheduled and the per-home split; approved people from
// their snapshot with who approved, the rest live with approval null
// (printed "NOT APPROVED"). rulesLabel and workweekStartDay (in force at
// the period start) build "Twice a month · Workweek starts Sunday · Eastern
// time" with the client's zone label. No write. 9a: no daily detail.
// Errors: VALIDATION "Daily detail isn't available yet.", not a period
// start.
export const printSummary = adminQuery({
  args: { periodStart: v.string(), detail: v.boolean(), now15: v.number() },
  returns: v.object({
    orgName: v.string(),
    period: periodInfoValidator,
    timezone: v.string(),
    rulesLabel: v.string(),
    workweekStartDay: v.number(),
    people: v.array(
      v.object({
        memberId: v.id("members"),
        name: v.string(),
        ...figureFields,
        homes: v.array(v.object({ homeName: v.string(), regularMs: v.number(), overtimeMs: v.number() })),
        approval: v.union(v.object({ byName: v.string(), at: v.number() }), v.null()),
      }),
    ),
    shortWeeks: v.array(shortWeekValidator),
    firstPunchAt: v.union(v.number(), v.null()),
    truncated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    if (args.detail) throw appError("VALIDATION", "Daily detail isn't available yet.");
    const now = floorQuarter(args.now15);
    const rules = await loadPayrollRules(ctx);
    const pc = periodContext(rules, periodStarting(rules, args.periodStart));
    const { people, truncated, names } = await orgPeriod(ctx, pc, now);
    const homeOf = homeCache(ctx);
    const printed = [];
    for (const person of people) {
      const { approvedRow, evaluation } = person;
      if (approvedRow !== null) {
        const { totals, homes } = approvedRow.snapshot;
        printed.push({
          memberId: person.member._id,
          name: person.name,
          ...totals,
          homes: homes.map(({ homeName, regularMs, overtimeMs }) => ({ homeName, regularMs, overtimeMs })),
          approval: { byName: names.name(approvedRow.approvedBy), at: approvedRow.approvedAt },
        });
        continue;
      }
      const homes = [];
      for (const row of evaluation.hours.homes) {
        homes.push({
          homeName: (await homeOf(row.homeId))?.name ?? "",
          regularMs: row.regularMs,
          overtimeMs: row.overtimeMs,
        });
      }
      printed.push({
        memberId: person.member._id,
        name: person.name,
        ...evaluation.hours.totals,
        scheduledMs: evaluation.scheduledMs,
        homes,
        approval: null,
      });
    }
    return {
      orgName: ctx.org.name,
      period: periodInfo(pc, now),
      timezone: pc.timezone,
      rulesLabel: PERIOD_KIND_LABELS[pc.period.kind],
      workweekStartDay: workweekRuleAt(pc),
      people: printed,
      shortWeeks: shortWeeks(pc),
      firstPunchAt: await firstPunchAt(ctx),
      truncated,
    };
  },
});

// The workweek start day in force on the period's first day.
function workweekRuleAt(pc: PeriodContext): number {
  return pc.workweeks.filter((w) => w.effectiveFrom <= pc.period.start).pop()!.startDay;
}
