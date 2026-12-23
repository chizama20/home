// Validators for Step 9 timesheets (docs/step-9-phase0-domain-model.md §3,
// §5): the payroll settings versions, the approved snapshot, and the shapes
// the Timesheets page reads. Shared by schema.ts, convex/payroll.ts and
// convex/timesheets.ts.
import { v } from "convex/values";

export const periodKindValidator = v.union(
  v.literal("weekly"),
  v.literal("biweekly"),
  v.literal("semimonthly"),
  v.literal("monthly"),
);

// lib/payPeriods.ts PeriodRule / WorkweekRule.
export const periodRuleValidator = v.object({
  effectiveFrom: v.string(),
  kind: periodKindValidator,
  anchorDate: v.optional(v.string()),
});

export const workweekRuleValidator = v.object({
  effectiveFrom: v.string(),
  startDay: v.number(),
});

export const timesheetStatusValidator = v.union(v.literal("approved"), v.literal("reopened"));

export const exportFormatValidator = v.union(
  v.literal("generic"),
  v.literal("adpRun"),
  v.literal("paychex"),
);

export const exportLayoutValidator = v.union(v.literal("period"), v.literal("home"), v.literal("day"));

export const weekFiguresValidator = v.object({
  start: v.string(),
  endExclusive: v.string(),
  short: v.boolean(),
  carriedInMs: v.number(),
  regularMs: v.number(),
  overtimeMs: v.number(),
});

// The frozen payroll record of one approval (§3.2). Written once at insert,
// never patched. Never a shift note or a punch note.
export const snapshotValidator = v.object({
  rules: v.string(),
  timezone: v.string(),
  periodKind: periodKindValidator,
  transition: v.boolean(),
  periodStartAt: v.number(),
  periodEndAt: v.number(),
  memberName: v.string(),
  totals: v.object({
    regularMs: v.number(),
    overtimeMs: v.number(),
    totalMs: v.number(),
    scheduledMs: v.number(),
  }),
  weeks: v.array(weekFiguresValidator),
  homes: v.array(
    v.object({
      homeId: v.id("homes"),
      homeName: v.string(),
      regularMs: v.number(),
      overtimeMs: v.number(),
    }),
  ),
  days: v.array(
    v.object({
      date: v.string(),
      homeId: v.id("homes"),
      regularMs: v.number(),
      overtimeMs: v.number(),
    }),
  ),
  punches: v.array(
    v.object({
      punchId: v.id("punches"),
      homeId: v.id("homes"),
      clockInAt: v.number(),
      clockOutAt: v.number(),
      countedFrom: v.number(),
      countedTo: v.number(),
      editCount: v.number(),
    }),
  ),
  noClockIn: v.array(
    v.object({
      shiftId: v.id("shifts"),
      homeId: v.id("homes"),
      startsAt: v.number(),
      endsAt: v.number(),
    }),
  ),
  checksum: v.string(),
});

// The period a page shows: lib/payPeriods.ts Period plus its instants, the
// computation window's first date and instant (§2.1), whether it has ended
// (by now15) and "Jan 1 – 15, 2027".
export const periodInfoValidator = v.object({
  start: v.string(),
  end: v.string(),
  kind: periodKindValidator,
  transition: v.boolean(),
  startAt: v.number(),
  endAt: v.number(),
  windowStart: v.string(),
  windowStartAt: v.number(),
  ended: v.boolean(),
  label: v.string(),
});

// What stands between a person and approval (§4.2), in the order approve
// names them.
export const blockerCodeValidator = v.union(
  v.literal("inProgress"),
  v.literal("stillClockedIn"),
  v.literal("toCheck"),
  v.literal("fixes"),
  v.literal("noClockIn"),
  // A shift with no clock-in still running across the period end (M1).
  v.literal("shiftRunning"),
  v.literal("truncated"),
);

export const approvalStateValidator = v.object({
  status: v.union(v.literal("none"), v.literal("approved"), v.literal("reopened")),
  version: v.number(),
  at: v.union(v.number(), v.null()),
  byName: v.union(v.string(), v.null()),
});

export const lastExportValidator = v.union(
  v.object({
    at: v.number(),
    byName: v.string(),
    draft: v.boolean(),
    format: exportFormatValidator,
  }),
  v.null(),
);

export const rowLabelsValidator = v.object({
  late: v.number(),
  unscheduled: v.number(),
  edited: v.number(),
  missed: v.number(),
});

export const noClockInItemValidator = v.object({
  shiftId: v.id("shifts"),
  memberId: v.id("members"),
  name: v.string(),
  homeId: v.id("homes"),
  homeName: v.string(),
  timezone: v.string(),
  startsAt: v.number(),
  endsAt: v.number(),
  unscheduledPunch: v.union(
    v.object({
      punchId: v.id("punches"),
      clockInAt: v.number(),
      clockOutAt: v.union(v.number(), v.null()),
    }),
    v.null(),
  ),
  settled: v.boolean(),
  // An approval covers the shift's time: settling it needs that reopened.
  locked: v.boolean(),
  lockedByLabel: v.union(v.string(), v.null()),
});

export const shortWeekValidator = v.object({ start: v.string(), endExclusive: v.string() });
