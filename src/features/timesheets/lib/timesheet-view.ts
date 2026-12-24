// Words and figures for the Timesheets page and the person view (Step 9a,
// docs/step-9-phase0-domain-model.md §4, §11a). Pure, so every string is
// tested once. Hours read as payroll uses them: 2 decimals ("38.25"), built
// from integer hundredths, total = regular + overtime.

import { addLocalDays, formatMonthDay, formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import { formatPeriod } from "../../../../convex/lib/payPeriods";
import { formatShiftRange, formatShiftWhen } from "../../../../convex/lib/shiftFormat";
import { formatHundredths, roundedFigures, toHundredths } from "../../../../convex/lib/timesheetMath";
import { timezoneLabel } from "../../homes/timezones";
import { WEEK_START_DAYS } from "../../shifts/lib/shift-format";
import { formatPunchClock, shortName } from "../../time-clock/lib/clock-copy";
import { noteProblem } from "../../time-clock/lib/punch-edit";
import type {
  ApprovalState,
  ApprovalVersion,
  BlockerCode,
  EarlierPunch,
  LastExport,
  NoClockInItem,
  PeriodInfo,
  PersonSegment,
  RowLabels,
  TimesheetPeriod,
  TimesheetRow,
} from "../types";

export type Tone = "success" | "warning" | "neutral" | "muted";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// --- Figures ---

// 137_700_000 ms -> "38.25". Never negative.
export const hoursText = (ms: number) => formatHundredths(toHundredths(Math.max(0, ms)));

// A person's figures, rounded once so total is exactly regular + overtime.
export function figuresText(hours: { regularMs: number; overtimeMs: number }): {
  regular: string;
  overtime: string;
  total: string;
} {
  const f = roundedFigures(Math.max(0, hours.regularMs), Math.max(0, hours.overtimeMs));
  return {
    regular: formatHundredths(f.regular),
    overtime: formatHundredths(f.overtime),
    total: formatHundredths(f.total),
  };
}

// Actual against scheduled, from the rounded figures: "+6.50", "−2.00",
// "On schedule", or null with nothing scheduled.
export function scheduleDiffText(hours: { regularMs: number; overtimeMs: number; scheduledMs: number }): string | null {
  if (hours.scheduledMs <= 0) return null;
  const f = roundedFigures(Math.max(0, hours.regularMs), Math.max(0, hours.overtimeMs));
  const diff = f.total - toHundredths(hours.scheduledMs);
  if (diff === 0) return "On schedule";
  return `${diff > 0 ? "+" : "−"}${formatHundredths(Math.abs(diff))}`;
}

// "Clocked in since Tue, Jan 5, 6:58 AM": an open punch isn't counted in
// the figures until it's closed.
export const openSinceText = (openSince: number, timeZone: string) =>
  `Clocked in since ${formatShortDate(localDateString(openSince, timeZone))}, ${formatPunchClock(openSince, timeZone)}`;

// A row's Step 8 labels in words: "Late ×2". Amber for what needed action.
export function labelList(labels: RowLabels): { label: string; tone: "warning" | "neutral" }[] {
  const all: { label: string; count: number; tone: "warning" | "neutral" }[] = [
    { label: "Late", count: labels.late, tone: "warning" },
    { label: "Missed clock-out", count: labels.missed, tone: "warning" },
    { label: "Unscheduled", count: labels.unscheduled, tone: "neutral" },
    { label: "Edited", count: labels.edited, tone: "neutral" },
  ];
  return all.filter((l) => l.count > 0).map((l) => ({ label: `${l.label} ×${l.count}`, tone: l.tone }));
}

// --- Period header ---

// "Jan 1 – 15, 2027"
export const periodTitle = (period: Pick<PeriodInfo, "start" | "end">) => formatPeriod(period);

// Shown under the title for the first, shorter period of a new pattern.
export const TRANSITION_TEXT = "Transition period: shorter than usual while the pay period changes.";

// The status line in words (§4.1).
export function statusLine(view: Pick<TimesheetPeriod, "status" | "period" | "blockers" | "rows" | "truncated">): {
  text: string;
  tone: Tone;
} {
  switch (view.status) {
    case "inProgress":
      return { text: `In progress · ends ${formatShortDate(view.period.end)}`, tone: "muted" };
    case "blocked": {
      const b = view.blockers;
      const n = b.stillClockedIn + b.toCheck + b.fixes + b.noClockIn + b.shiftRunning;
      if (n > 0) return { text: `${plural(n, "thing", "things")} to fix first`, tone: "warning" };
      return { text: view.truncated ? "Too many punches to check at once" : "Something to fix first", tone: "warning" };
    }
    case "ready":
      return { text: "Ready to approve", tone: "neutral" };
    case "partlyApproved": {
      const approved = view.rows.filter((r) => r.approval.status === "approved").length;
      return { text: `${approved} of ${view.rows.length} approved`, tone: "neutral" };
    }
    case "approved":
      return { text: "Approved", tone: "success" };
  }
}

// The print summary's rules: "Twice a month · Workweek starts Sunday ·
// Times in Eastern (Detroit)".
export const printRulesLine = (rulesLabel: string, workweekStartDay: number, timeZone: string) =>
  `${rulesLabel} · Workweek starts ${WEEK_START_DAYS[workweekStartDay]} · Times in ${timezoneLabel(timeZone)}`;

// "Downloaded Jan 2 by Ann K." / "Draft downloaded Jan 2 by Ann K.".
export function downloadedText(lastExport: LastExport, timeZone: string): string {
  const when = formatMonthDay(localDateString(lastExport.at, timeZone));
  return `${lastExport.draft ? "Draft downloaded" : "Downloaded"} ${when} by ${shortName(lastExport.byName)}`;
}

export type BlockerLine = {
  code: Exclude<BlockerCode, "inProgress" | "truncated">;
  text: string;
  // null: nothing to do yet (a shift still going on).
  action: string | null;
};

// The amber blockers card, one line per kind with its action (§11a).
export function blockerLines(blockers: TimesheetPeriod["blockers"]): BlockerLine[] {
  const lines: BlockerLine[] = [];
  if (blockers.stillClockedIn > 0) {
    lines.push({
      code: "stillClockedIn",
      text: `${plural(blockers.stillClockedIn, "person is", "people are")} still clocked in`,
      // Some may still be on shift: the people view says who can be set.
      action: "See who",
    });
  }
  if (blockers.toCheck > 0) {
    lines.push({ code: "toCheck", text: plural(blockers.toCheck, "clock-out to check", "clock-outs to check"), action: "Check" });
  }
  if (blockers.fixes > 0) {
    lines.push({ code: "fixes", text: plural(blockers.fixes, "hours fix waiting", "hours fixes waiting"), action: "Review" });
  }
  if (blockers.noClockIn > 0) {
    lines.push({
      code: "noClockIn",
      text: plural(blockers.noClockIn, "shift with no clock-in", "shifts with no clock-in"),
      action: "Review",
    });
  }
  if (blockers.shiftRunning > 0) {
    lines.push({
      code: "shiftRunning",
      text: `${plural(blockers.shiftRunning, "shift is", "shifts are")} still going on with no clock-in`,
      action: null,
    });
  }
  return lines;
}

export const TRUNCATED_TEXT =
  "Too many punches to show everyone at once. Open each person to review and approve.";

// The same limit on paper, where nobody can open a person.
export const PRINT_TRUNCATED_TEXT =
  "Too many punches to include everyone. Some people may be missing from this summary.";

// Hours before the org's first punch aren't in the app, so the first
// workweek's overtime can be short (§10.17). null when it doesn't apply.
export function goLiveNote(
  view: { period: Pick<PeriodInfo, "windowStartAt" | "endAt">; firstPunchAt: number | null },
  timeZone: string,
): string | null {
  const first = view.firstPunchAt;
  if (first === null || first <= view.period.windowStartAt || first >= view.period.endAt) return null;
  return `Hours before ${formatMonthDay(localDateString(first, timeZone))} aren't in the app, so overtime for that week may be short. Check it with your payroll provider.`;
}

// A workweek change inside the window (§2.1.2).
export const shortWeekNote = (week: { start: string; endExclusive: string }) =>
  `Workweek changed: check overtime for ${formatPeriod({ start: week.start, end: addLocalDays(week.endExclusive, -1) })} with your payroll provider.`;

// --- Rows ---

// A person can be approved: not yet approved, nothing blocking, figures
// fingerprinted.
export const canApprove = (row: Pick<TimesheetRow, "approval" | "blockers" | "checksum">) =>
  row.approval.status !== "approved" && row.blockers.length === 0 && row.checksum !== null;

// What blocks one person, in words.
export const BLOCKER_TEXT: Record<BlockerCode, string> = {
  inProgress: "Period not over",
  stillClockedIn: "Still clocked in",
  toCheck: "Clock-out to check",
  fixes: "Hours fix waiting",
  noClockIn: "Shift with no clock-in",
  shiftRunning: "Shift still going on with no clock-in",
  truncated: "Too many punches in this period to check here. Contact support.",
};

// A row's state in words, never color alone.
export function rowState(row: Pick<TimesheetRow, "approval" | "blockers">): { label: string; tone: Tone } {
  if (row.approval.status === "approved") return { label: "Approved", tone: "success" };
  if (row.blockers.length > 0) {
    return row.blockers.every((b) => b === "inProgress")
      ? { label: "In progress", tone: "muted" }
      : { label: "Needs attention", tone: "warning" };
  }
  if (row.approval.status === "reopened") return { label: "Reopened", tone: "warning" };
  return { label: "Ready", tone: "neutral" };
}

// "Approved by Ann K. on Jan 2" / "Reopened by Ann K. on Jan 3".
export function approvalText(approval: ApprovalState, timeZone: string): string | null {
  if (approval.status === "none" || approval.at === null) return null;
  const verb = approval.status === "approved" ? "Approved" : "Reopened";
  const by = approval.byName === null ? "" : ` by ${shortName(approval.byName)}`;
  return `${verb}${by} on ${formatMonthDay(localDateString(approval.at, timeZone))}`;
}

// --- Approve all ---

export type ApproveAllState = {
  kind: "inProgress" | "empty" | "blocked" | "ready" | "done";
  // Why it's disabled, plain and short. Empty when it can be pressed.
  reasons: string[];
  // What the approve call sends.
  expected: { memberId: string; checksum: string }[];
};

// Whether "Approve all" can run and, if not, why: "2 people still clocked
// in", "1 shift with no clock-in" (§11a). Every blocker anywhere disables
// it; one person's Approve stays on their clean row.
export function approveAllState(
  view: Pick<TimesheetPeriod, "period" | "rows" | "blockers" | "truncated">,
): ApproveAllState {
  const expected = view.rows.flatMap((r) =>
    canApprove(r) && r.checksum !== null ? [{ memberId: r.memberId, checksum: r.checksum }] : [],
  );
  if (!view.period.ended) {
    return {
      kind: "inProgress",
      reasons: [`This period ends ${formatShortDate(view.period.end)}. Approve once it's over.`],
      expected: [],
    };
  }
  if (view.rows.length === 0) return { kind: "empty", reasons: ["No hours in this period"], expected: [] };
  if (view.rows.every((r) => r.approval.status === "approved")) {
    return { kind: "done", reasons: ["Everyone is approved"], expected: [] };
  }
  const b = view.blockers;
  const reasons: string[] = [];
  if (b.stillClockedIn > 0) reasons.push(`${plural(b.stillClockedIn, "person", "people")} still clocked in`);
  if (b.toCheck > 0) reasons.push(plural(b.toCheck, "clock-out to check", "clock-outs to check"));
  if (b.fixes > 0) reasons.push(plural(b.fixes, "hours fix waiting", "hours fixes waiting"));
  if (b.noClockIn > 0) reasons.push(plural(b.noClockIn, "shift with no clock-in", "shifts with no clock-in"));
  if (b.shiftRunning > 0) reasons.push(plural(b.shiftRunning, "shift still going on", "shifts still going on"));
  if (view.truncated) reasons.push("Too many punches to check at once");
  if (reasons.length === 0 && expected.length === 0) reasons.push("Nobody is ready to approve");
  return reasons.length > 0 ? { kind: "blocked", reasons, expected: [] } : { kind: "ready", reasons: [], expected };
}

// Approve all sends at most this many people per call (the server's cap).
export const APPROVE_BATCH = 200;

export type FrozenApproval = {
  // Who the confirm names and approves: copied when Approve all is
  // pressed, so a live update can't change what's sent behind the dialog.
  expected: { memberId: string; checksum: string }[];
  batches: { memberId: string; checksum: string }[][];
};

export function freezeApproval(state: Pick<ApproveAllState, "kind" | "expected">): FrozenApproval | null {
  if (state.kind !== "ready" || state.expected.length === 0) return null;
  const expected = state.expected.map((e) => ({ memberId: e.memberId, checksum: e.checksum }));
  const batches: FrozenApproval["batches"] = [];
  for (let i = 0; i < expected.length; i += APPROVE_BATCH) batches.push(expected.slice(i, i + APPROVE_BATCH));
  return { expected, batches };
}

// The approve-all confirm.
export function approveConfirmText(count: number, period: Pick<PeriodInfo, "start" | "end">) {
  return {
    title: `Approve ${plural(count, "person", "people")}?`,
    description: `This locks their hours for ${formatPeriod(period)}. To change them later, reopen a person's timesheet with a note.`,
    action: count === 1 ? "Approve 1 person" : `Approve ${count} people`,
  };
}

// --- Person view ---

// The counted part of a punch on its day, in the home's zone, and whether
// it runs over midnight or the period edge.
export function segmentText(seg: PersonSegment): { range: string; continued: boolean; continues: boolean } {
  return {
    range: `${formatPunchClock(seg.countedFrom, seg.timezone)} – ${formatPunchClock(seg.countedTo, seg.timezone)}`,
    continued: seg.countedFrom > seg.clockInAt,
    continues: seg.clockOutAt !== null && seg.countedTo < seg.clockOutAt,
  };
}

// "Sched 7:00 AM – 3:00 PM", or "Not scheduled".
export const segmentScheduleText = (seg: PersonSegment) =>
  seg.shift === undefined ? "Not scheduled" : `Sched ${formatShiftRange(seg.shift.startsAt, seg.shift.endsAt, seg.timezone)}`;

// "Tue, Dec 29 · Maple House · 7:00 AM – 3:00 PM · 8.00 h": a punch from
// before the period that counts toward its first workweek's overtime.
export const earlierPunchText = (p: EarlierPunch) =>
  `${formatShortDate(p.date)} · ${p.homeName} · ${formatPunchClock(p.countedFrom, p.timezone)} – ${formatPunchClock(p.countedTo, p.timezone)} · ${hoursText(p.countedTo - p.countedFrom)} h`;

export const dayTotalMs = (segments: readonly PersonSegment[]) =>
  segments.reduce((sum, s) => sum + s.regularMs + s.overtimeMs, 0);

// "Sun, Jan 10 – Sat, Jan 16".
export const weekLabel = (week: { start: string; endExclusive: string }) =>
  `${formatShortDate(week.start)} – ${formatShortDate(addLocalDays(week.endExclusive, -1))}`;

// One approval version for the history list.
export function historyLine(v: ApprovalVersion, timeZone: string): {
  title: string;
  detail: string;
  reopened: string | null;
} {
  const day = (ms: number) => formatMonthDay(localDateString(ms, timeZone));
  const f = figuresText(v);
  return {
    title: `Version ${v.version}`,
    detail: `${f.total} h · ${f.overtime} OT · Approved by ${shortName(v.approvedByName)} on ${day(v.approvedAt)}`,
    reopened:
      v.reopenedAt === undefined
        ? null
        : `Reopened${v.reopenedByName === undefined ? "" : ` by ${shortName(v.reopenedByName)}`} on ${day(v.reopenedAt)}`,
  };
}

// No-clock-in item: "Jane Doe · Maple House · Tue, Jan 5, 7:00 AM – 3:00 PM".
export const noClockInText = (item: NoClockInItem) =>
  `${item.homeName} · ${formatShiftWhen(item.startsAt, item.endsAt, item.timezone)}`;

// "Jane clocked in at Maple House without this shift: 6:58 AM – 3:04 PM".
export function unscheduledPunchText(item: NoClockInItem): string | null {
  const p = item.unscheduledPunch;
  if (p === null) return null;
  const first = item.name.trim().split(/\s+/)[0] || "They";
  const end = p.clockOutAt === null ? "now" : formatPunchClock(p.clockOutAt, item.timezone);
  return `${first} clocked in at ${item.homeName} without this shift: ${formatPunchClock(p.clockInAt, item.timezone)} – ${end}`;
}

// A no-clock-in shift an approved timesheet covers: no buttons, just how
// to settle it.
export const lockedShiftText = (label: string | null | undefined) =>
  label ? `Reopen ${label} to settle this.` : "Reopen the approved timesheet to settle this.";

// --- Reopen ---

export const REOPEN_CHIPS = ["Missed punch", "Wrong times", "Wrong home"] as const;

export function buildReopenNote(note: string): { ok: true; note: string } | { ok: false; error: string } {
  const problem = noteProblem(note);
  return problem === null ? { ok: true, note: note.trim() } : { ok: false, error: problem };
}

// Warns when the period already went to payroll (the latest non-draft
// download).
export function reopenWarning(lastExport: LastExport | null, timeZone: string): string | null {
  if (lastExport === null || lastExport.draft) return null;
  return `You downloaded this period for payroll on ${formatMonthDay(localDateString(lastExport.at, timeZone))}. Tell your payroll provider about any change.`;
}

// Some of these hours also count toward a neighbouring approved period.
export const lockedByText = (label: string) =>
  `Some hours here also count toward overtime on the approved ${label} timesheet. Reopen it first to change them.`;
