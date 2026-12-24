// Shapes of the Step 9a timesheets API (docs/step-9-phase0-domain-model.md
// §5.1–5.8) as the screens read them. Ids are plain strings, so the pure
// view code and its tests don't need generated ids; the api/ hooks cast
// them back at the boundary. The checks at the bottom fail the build when
// a server shape stops fitting these. Every *Ms figure is exact
// milliseconds; rounding happens only when shown (lib/timesheet-view.ts).

import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../convex/_generated/api";
import type { Period, PeriodKind, PeriodRule, WorkweekRule } from "../../../convex/lib/payPeriods";
import type { BlockerCode } from "../../../convex/lib/timesheets";
import type { PunchFlags, ShiftTimes } from "../time-clock/types";

export type { Period, PeriodKind, PeriodRule, WorkweekRule };

export type ExportFormat = "generic" | "adpRun" | "paychex";

// timesheetExports, the latest for a period ("Downloaded Jan 2 by Ann K.").
export type LastExport = { at: number; byName: string; draft: boolean; format: ExportFormat };

// What stands between a person (or the period) and approval (§4.2): the
// server's own list, so a new blocker can't be missed here.
export type { BlockerCode };

export type PeriodStatus = "inProgress" | "blocked" | "ready" | "partlyApproved" | "approved";

export type ApprovalState = {
  status: "none" | "approved" | "reopened";
  version: number;
  at: number | null;
  byName: string | null;
};

// Counts of Step 8 labels on a person's punches in the period.
export type RowLabels = { late: number; unscheduled: number; edited: number; missed: number };

// The payroll-zone period the page shows (timesheets.period → period).
export type PeriodInfo = Period & {
  startAt: number;
  endAt: number;
  // The computation window's first instant and date (the start of the
  // period's first workweek), for the go-live note (§10.17).
  windowStart: string;
  windowStartAt: number;
  ended: boolean;
  // "Jan 1 – 15, 2027"
  label: string;
};

// One published, assigned, ended shift nobody clocked in to (§4.3).
export type NoClockInItem = {
  shiftId: string;
  memberId: string;
  name: string;
  // Where "Add clock-in" starts.
  homeId: string;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
  // They clocked in without linking this shift ("Link it").
  unscheduledPunch: { punchId: string; clockInAt: number; clockOutAt: number | null } | null;
  // Marked "Didn't work" (can be undone until approval).
  settled: boolean;
  // Covered by an approved timesheet: settle it by reopening that one
  // ("Jan 16 – 31, 2027"; null: this period's own).
  locked: boolean;
  lockedByLabel: string | null;
};

// timesheets.period → rows[]: one person's period.
export type TimesheetRow = {
  memberId: string;
  name: string;
  active: boolean;
  regularMs: number;
  overtimeMs: number;
  totalMs: number;
  scheduledMs: number;
  // An open punch's clockInAt: the client adds the running time.
  openSince: number | null;
  // When that punch is past due, and whether it is (by now15): before
  // then they're still on shift and there's nothing to set.
  openDue: number | null;
  openPastDue: boolean;
  labels: RowLabels;
  approval: ApprovalState;
  blockers: BlockerCode[];
  // null while blocked; the approve call's stale guard.
  checksum: string | null;
};

// timesheets.period
export type TimesheetPeriod = {
  period: PeriodInfo;
  timezone: string;
  // "Twice a month".
  rulesLabel: string;
  status: PeriodStatus;
  lastExport: LastExport | null;
  blockers: { stillClockedIn: number; toCheck: number; fixes: number; noClockIn: number; shiftRunning: number };
  noClockIn: NoClockInItem[];
  rows: TimesheetRow[];
  shortWeeks: { start: string; endExclusive: string }[];
  firstPunchAt: number | null;
  truncated: boolean;
};

// One day-segment of a punch (timesheets.person → days[].segments[]).
export type PersonSegment = {
  punchId: string;
  homeId: string;
  homeName: string;
  // The home's zone: punch times read in it.
  timezone: string;
  clockInAt: number;
  clockOutAt: number | null;
  // The part of the punch counted on this day.
  countedFrom: number;
  countedTo: number;
  regularMs: number;
  overtimeMs: number;
  flags: PunchFlags;
  shift?: ShiftTimes;
  // Covered by an approval (this period's or a neighbour's window).
  locked: boolean;
};

export type PersonDay = { date: string; segments: PersonSegment[] };

// A punch from before the period, in its first workweek: it counts toward
// that week's 40 hours but isn't paid in this period. Edit while unlocked.
export type EarlierPunch = {
  punchId: string;
  // Its payroll-zone day.
  date: string;
  homeId: string;
  homeName: string;
  timezone: string;
  clockInAt: number;
  clockOutAt: number;
  countedFrom: number;
  countedTo: number;
  flags: PunchFlags;
  shift?: ShiftTimes;
  locked: boolean;
};

export type PersonWeek = {
  start: string;
  endExclusive: string;
  short: boolean;
  // Hours from before the period that count toward this week's 40.
  carriedInMs: number;
  regularMs: number;
  overtimeMs: number;
};

// One approval version, newest last in the data (sorted by version).
export type ApprovalVersion = {
  version: number;
  status: "approved" | "reopened";
  regularMs: number;
  overtimeMs: number;
  totalMs: number;
  approvedAt: number;
  approvedByName: string;
  reopenedAt?: number;
  reopenedByName?: string;
  // Admins only.
  reopenNote?: string;
};

// timesheets.person
export type PersonPeriod = {
  memberId: string;
  name: string;
  active: boolean;
  period: PeriodInfo;
  // The payroll zone: days follow it.
  timezone: string;
  regularMs: number;
  overtimeMs: number;
  totalMs: number;
  scheduledMs: number;
  openSince: number | null;
  // Their open punch, if any, and when it's due (Set clock-out once past).
  openPunch: {
    punchId: string;
    homeId: string;
    timezone: string;
    clockInAt: number;
    due: number | null;
    pastDue: boolean;
  } | null;
  days: PersonDay[];
  earlierInWorkweek: EarlierPunch[];
  weeks: PersonWeek[];
  blockers: BlockerCode[];
  noClockIn: NoClockInItem[];
  approval: ApprovalState;
  history: ApprovalVersion[];
  checksum: string | null;
  lastExport: LastExport | null;
  // A neighbouring approved period whose window covers some of these
  // hours ("Jan 16 – 31, 2027"), or null.
  lockedByLabel: string | null;
};

// payroll.settings
export type PayrollSettings = {
  timezone: string;
  today: string;
  periods: PeriodRule[];
  workweeks: WorkweekRule[];
  current: { period: PeriodRule; weekStartDay: number };
  upcoming: { period?: PeriodRule; workweek?: WorkweekRule };
  hasApprovals: boolean;
};

// timesheets.printSummary, one person.
export type PrintPerson = {
  memberId: string;
  name: string;
  regularMs: number;
  overtimeMs: number;
  totalMs: number;
  scheduledMs: number;
  homes: { homeName: string; regularMs: number; overtimeMs: number }[];
  approval: { byName: string; at: number } | null;
};

// timesheets.printSummary
export type PrintSummaryData = {
  orgName: string;
  period: PeriodInfo;
  timezone: string;
  // "Twice a month"; the page adds the workweek and zone (printRulesLine).
  rulesLabel: string;
  workweekStartDay: number;
  people: PrintPerson[];
  shortWeeks: { start: string; endExclusive: string }[];
  firstPunchAt: number | null;
  truncated: boolean;
};

// Each server shape must fit the type the screens use.
type Fits<Server extends Ui, Ui> = Server;
export type ServerShapesFit = [
  Fits<FunctionReturnType<typeof api.payroll.settings>, PayrollSettings>,
  Fits<FunctionReturnType<typeof api.timesheets.period>, TimesheetPeriod>,
  Fits<FunctionReturnType<typeof api.timesheets.person>, PersonPeriod>,
  Fits<FunctionReturnType<typeof api.timesheets.printSummary>, PrintSummaryData>,
];
