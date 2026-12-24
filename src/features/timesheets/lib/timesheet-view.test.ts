import { describe, expect, it } from "vitest";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import type { LastExport, PeriodInfo, PersonSegment, TimesheetPeriod, TimesheetRow } from "../types";
import {
  approvalText,
  approveAllState,
  approveConfirmText,
  blockerLines,
  buildReopenNote,
  canApprove,
  downloadedText,
  earlierPunchText,
  figuresText,
  freezeApproval,
  goLiveNote,
  historyLine,
  hoursText,
  lockedShiftText,
  labelList,
  openSinceText,
  printRulesLine,
  reopenWarning,
  rowState,
  scheduleDiffText,
  segmentText,
  shortWeekNote,
  statusLine,
  unscheduledPunchText,
} from "./timesheet-view";

const TZ = "America/Detroit";
const H = 3_600_000;
const at = (date: string, time: string) => zonedWallToUtc(date, time, TZ);

const period: PeriodInfo = {
  start: "2027-01-01",
  end: "2027-01-15",
  kind: "semimonthly",
  transition: false,
  startAt: at("2027-01-01", "00:00"),
  endAt: at("2027-01-16", "00:00"),
  windowStart: "2026-12-27",
  windowStartAt: at("2026-12-27", "00:00"),
  ended: true,
  label: "Jan 1 – 15, 2027",
};

const row = (over: Partial<TimesheetRow> = {}): TimesheetRow => ({
  memberId: "m1",
  name: "Jo Park",
  active: true,
  regularMs: 80 * H,
  overtimeMs: 6.5 * H,
  totalMs: 86.5 * H,
  scheduledMs: 80 * H,
  openSince: null,
  openDue: null,
  openPastDue: false,
  labels: { late: 0, unscheduled: 0, edited: 0, missed: 0 },
  approval: { status: "none", version: 0, at: null, byName: null },
  blockers: [],
  checksum: "abc",
  ...over,
});

const noBlockers = { stillClockedIn: 0, toCheck: 0, fixes: 0, noClockIn: 0, shiftRunning: 0 };

const view = (over: Partial<TimesheetPeriod> = {}): TimesheetPeriod => ({
  period,
  timezone: TZ,
  rulesLabel: "Twice a month",
  status: "ready",
  lastExport: null,
  blockers: noBlockers,
  noClockIn: [],
  rows: [row()],
  shortWeeks: [],
  firstPunchAt: null,
  truncated: false,
  ...over,
});

describe("figures", () => {
  it("reads hours as payroll does, 2 decimals", () => {
    expect(hoursText(38.25 * H)).toBe("38.25");
    expect(hoursText(0)).toBe("0.00");
    expect(hoursText(-5)).toBe("0.00");
  });

  it("totals the rounded parts so a row always adds up", () => {
    // 39 h 59 m 57 s regular + 0.004 h overtime: each rounds on its own.
    const f = figuresText({ regularMs: 40 * H - 3_000, overtimeMs: 0.004 * H + 18_000 });
    expect(f).toEqual({ regular: "40.00", overtime: "0.01", total: "40.01" });
  });

  it("compares actual with scheduled", () => {
    expect(scheduleDiffText({ regularMs: 80 * H, overtimeMs: 6.5 * H, scheduledMs: 80 * H })).toBe("+6.50");
    expect(scheduleDiffText({ regularMs: 78 * H, overtimeMs: 0, scheduledMs: 80 * H })).toBe("−2.00");
    expect(scheduleDiffText({ regularMs: 80 * H, overtimeMs: 0, scheduledMs: 80 * H })).toBe("On schedule");
    expect(scheduleDiffText({ regularMs: 8 * H, overtimeMs: 0, scheduledMs: 0 })).toBeNull();
  });

  it("says since when someone is clocked in", () => {
    expect(openSinceText(at("2027-01-05", "06:58"), TZ)).toBe("Clocked in since Tue, Jan 5, 6:58 AM");
  });

  it("lists labels with counts, warnings first", () => {
    expect(labelList({ late: 2, unscheduled: 1, edited: 0, missed: 1 })).toEqual([
      { label: "Late ×2", tone: "warning" },
      { label: "Missed clock-out ×1", tone: "warning" },
      { label: "Unscheduled ×1", tone: "neutral" },
    ]);
  });
});

describe("status line", () => {
  it("covers every period state in words", () => {
    expect(statusLine(view({ status: "inProgress" })).text).toBe("In progress · ends Fri, Jan 15");
    expect(statusLine(view({ status: "ready" })).text).toBe("Ready to approve");
    expect(statusLine(view({ status: "approved" }))).toEqual({ text: "Approved", tone: "success" });
    expect(
      statusLine(
        view({
          status: "partlyApproved",
          rows: [row(), row({ memberId: "m2", approval: { status: "approved", version: 1, at: 1, byName: "Ann Kim" } })],
        }),
      ).text,
    ).toBe("1 of 2 approved");
  });

  it("counts things to fix", () => {
    const blocked = view({ status: "blocked", blockers: { stillClockedIn: 2, toCheck: 0, fixes: 0, noClockIn: 1, shiftRunning: 0 } });
    expect(statusLine(blocked)).toEqual({ text: "3 things to fix first", tone: "warning" });
    expect(statusLine(view({ status: "blocked", blockers: { ...noBlockers, fixes: 1 } })).text).toBe(
      "1 thing to fix first",
    );
  });

  it("says when and by whom it was downloaded", () => {
    const exp: LastExport = { at: at("2027-01-02", "10:00"), byName: "Ann Kim", draft: false, format: "generic" };
    expect(downloadedText(exp, TZ)).toBe("Downloaded Jan 2 by Ann K.");
    expect(downloadedText({ ...exp, draft: true }, TZ)).toBe("Draft downloaded Jan 2 by Ann K.");
  });
});

describe("blockers", () => {
  it("lists each kind with its action, in plain counts", () => {
    expect(blockerLines({ stillClockedIn: 2, toCheck: 1, fixes: 1, noClockIn: 4, shiftRunning: 0 })).toEqual([
      { code: "stillClockedIn", text: "2 people are still clocked in", action: "See who" },
      { code: "toCheck", text: "1 clock-out to check", action: "Check" },
      { code: "fixes", text: "1 hours fix waiting", action: "Review" },
      { code: "noClockIn", text: "4 shifts with no clock-in", action: "Review" },
    ]);
    expect(blockerLines({ ...noBlockers, stillClockedIn: 1 })[0].text).toBe("1 person is still clocked in");
    expect(blockerLines(noBlockers)).toEqual([]);
  });
});

describe("approve all", () => {
  it("is ready with every clean person's checksum", () => {
    const state = approveAllState(view({ rows: [row(), row({ memberId: "m2", checksum: "def" })] }));
    expect(state).toEqual({
      kind: "ready",
      reasons: [],
      expected: [
        { memberId: "m1", checksum: "abc" },
        { memberId: "m2", checksum: "def" },
      ],
    });
  });

  it("is off with plain reasons while anything blocks", () => {
    const state = approveAllState(view({ blockers: { stillClockedIn: 2, toCheck: 0, fixes: 0, noClockIn: 1, shiftRunning: 0 } }));
    expect(state.kind).toBe("blocked");
    expect(state.reasons).toEqual(["2 people still clocked in", "1 shift with no clock-in"]);
    expect(state.expected).toEqual([]);
  });

  it("waits for the period to end", () => {
    const state = approveAllState(view({ period: { ...period, ended: false } }));
    expect(state.kind).toBe("inProgress");
    expect(state.reasons).toEqual(["This period ends Fri, Jan 15. Approve once it's over."]);
  });

  it("knows an empty or finished period", () => {
    expect(approveAllState(view({ rows: [] })).kind).toBe("empty");
    const approved = row({ approval: { status: "approved", version: 1, at: 1, byName: "Ann Kim" } });
    expect(approveAllState(view({ rows: [approved] })).kind).toBe("done");
  });

  it("skips people already approved but counts a reopened one", () => {
    const approved = row({ memberId: "m2", approval: { status: "approved", version: 1, at: 1, byName: "A" } });
    const reopened = row({ memberId: "m3", approval: { status: "reopened", version: 1, at: 1, byName: "A" } });
    expect(approveAllState(view({ rows: [approved, reopened] })).expected).toEqual([
      { memberId: "m3", checksum: "abc" },
    ]);
  });

  it("asks before approving, with the count", () => {
    expect(approveConfirmText(12, period)).toEqual({
      title: "Approve 12 people?",
      description:
        "This locks their hours for Jan 1 – 15, 2027. To change them later, reopen a person's timesheet with a note.",
      action: "Approve 12 people",
    });
    expect(approveConfirmText(1, period).title).toBe("Approve 1 person?");
  });
});

describe("rows", () => {
  it("can approve only a clean, unapproved, fingerprinted row", () => {
    expect(canApprove(row())).toBe(true);
    expect(canApprove(row({ blockers: ["toCheck"], checksum: null }))).toBe(false);
    expect(canApprove(row({ approval: { status: "approved", version: 1, at: 1, byName: "A" } }))).toBe(false);
  });

  it("states each row in words", () => {
    expect(rowState(row())).toEqual({ label: "Ready", tone: "neutral" });
    expect(rowState(row({ blockers: ["inProgress"] })).label).toBe("In progress");
    expect(rowState(row({ blockers: ["inProgress", "stillClockedIn"] })).label).toBe("Needs attention");
    expect(rowState(row({ approval: { status: "reopened", version: 1, at: 1, byName: "A" } })).label).toBe("Reopened");
    expect(rowState(row({ approval: { status: "approved", version: 1, at: 1, byName: "A" } })).label).toBe("Approved");
  });

  it("says who approved or reopened and when", () => {
    const when = at("2027-01-17", "09:00");
    expect(approvalText({ status: "approved", version: 1, at: when, byName: "Ann Kim" }, TZ)).toBe(
      "Approved by Ann K. on Jan 17",
    );
    expect(approvalText({ status: "reopened", version: 1, at: when, byName: "Ann Kim" }, TZ)).toBe(
      "Reopened by Ann K. on Jan 17",
    );
    expect(approvalText({ status: "none", version: 0, at: null, byName: null }, TZ)).toBeNull();
  });
});

describe("notes", () => {
  it("flags hours from before the first punch", () => {
    expect(goLiveNote({ period, firstPunchAt: at("2026-12-28", "07:00") }, TZ)).toBe(
      "Hours before Dec 28 aren't in the app, so overtime for that week may be short. Check it with your payroll provider.",
    );
    expect(goLiveNote({ period, firstPunchAt: at("2026-12-01", "07:00") }, TZ)).toBeNull();
    expect(goLiveNote({ period, firstPunchAt: null }, TZ)).toBeNull();
  });

  it("names a short workweek", () => {
    expect(shortWeekNote({ start: "2027-01-10", endExclusive: "2027-01-12" })).toBe(
      "Workweek changed: check overtime for Jan 10 – 11, 2027 with your payroll provider.",
    );
  });
});

describe("person view", () => {
  const seg = (over: Partial<PersonSegment> = {}): PersonSegment => ({
    punchId: "p1",
    homeId: "h1",
    homeName: "Maple House",
    timezone: TZ,
    clockInAt: at("2027-01-15", "23:00"),
    clockOutAt: at("2027-01-16", "07:00"),
    countedFrom: at("2027-01-15", "23:00"),
    countedTo: at("2027-01-16", "00:00"),
    regularMs: H,
    overtimeMs: 0,
    flags: { late: false, unscheduled: false, missed: false, edited: false, checked: false, reviewNeeded: false },
    locked: false,
    ...over,
  });

  it("marks a punch that runs past midnight", () => {
    expect(segmentText(seg())).toEqual({ range: "11:00 PM – 12:00 AM", continued: false, continues: true });
    expect(
      segmentText(seg({ countedFrom: at("2027-01-16", "00:00"), countedTo: at("2027-01-16", "07:00") })),
    ).toEqual({ range: "12:00 AM – 7:00 AM", continued: true, continues: false });
  });

  it("writes one history line per version", () => {
    expect(
      historyLine(
        {
          version: 1,
          status: "reopened",
          regularMs: 80 * H,
          overtimeMs: 6.5 * H,
          totalMs: 86.5 * H,
          approvedAt: at("2027-01-17", "09:00"),
          approvedByName: "Ann Kim",
          reopenedAt: at("2027-01-18", "09:00"),
          reopenedByName: "Ann Kim",
          reopenNote: "Missed punch",
        },
        TZ,
      ),
    ).toEqual({
      title: "Version 1",
      detail: "86.50 h · 6.50 OT · Approved by Ann K. on Jan 17",
      reopened: "Reopened by Ann K. on Jan 18",
    });
  });

  it("names an unlinked punch at the time of a shift", () => {
    const item = {
      shiftId: "s1",
      memberId: "m1",
      name: "Jo Park",
      homeId: "h1",
      homeName: "Maple House",
      timezone: TZ,
      startsAt: at("2027-01-05", "07:00"),
      endsAt: at("2027-01-05", "15:00"),
      unscheduledPunch: { punchId: "p1", clockInAt: at("2027-01-05", "06:58"), clockOutAt: at("2027-01-05", "15:04") },
      settled: false,
      locked: false,
      lockedByLabel: null,
    };
    expect(unscheduledPunchText(item)).toBe("Jo clocked in at Maple House without this shift: 6:58 AM – 3:04 PM");
    expect(unscheduledPunchText({ ...item, unscheduledPunch: null })).toBeNull();
  });
});

describe("reopen", () => {
  it("needs a note", () => {
    expect(buildReopenNote("  ")).toEqual({ ok: false, error: "Add a note saying why" });
    expect(buildReopenNote(" Missed punch ")).toEqual({ ok: true, note: "Missed punch" });
  });

  it("warns only after a payroll download", () => {
    const exp: LastExport = { at: at("2027-01-02", "10:00"), byName: "Ann Kim", draft: false, format: "generic" };
    expect(reopenWarning(exp, TZ)).toBe(
      "You downloaded this period for payroll on Jan 2. Tell your payroll provider about any change.",
    );
    expect(reopenWarning({ ...exp, draft: true }, TZ)).toBeNull();
    expect(reopenWarning(null, TZ)).toBeNull();
  });
});

describe("printRulesLine", () => {
  it("adds the workweek start and the payroll zone to the rules", () => {
    expect(printRulesLine("Twice a month", 0, TZ)).toBe(
      "Twice a month · Workweek starts Sunday · Times in Eastern (Detroit)",
    );
  });

  it("shows a zone outside the picker by its name", () => {
    expect(printRulesLine("Weekly", 1, "Europe/London")).toBe("Weekly · Workweek starts Monday · Times in Europe/London");
  });
});

describe("lockedShiftText", () => {
  it("names the approved timesheet to reopen", () => {
    expect(lockedShiftText("Jan 16 – 31, 2027")).toBe("Reopen Jan 16 – 31, 2027 to settle this.");
    expect(lockedShiftText(null)).toBe("Reopen the approved timesheet to settle this.");
  });
});

describe("a shift still going on", () => {
  it("blocks approval with no action to take yet", () => {
    const blockers = { stillClockedIn: 0, toCheck: 0, fixes: 0, noClockIn: 0, shiftRunning: 1 };
    expect(blockerLines(blockers)).toEqual([
      { code: "shiftRunning", text: "1 shift is still going on with no clock-in", action: null },
    ]);
    expect(approveAllState(view({ blockers })).reasons).toEqual(["1 shift still going on"]);
  });
});

describe("earlierPunchText", () => {
  it("reads an earlier punch in its home's time with its counted hours", () => {
    const punch = {
      punchId: "p0",
      date: "2026-12-29",
      homeId: "h1",
      homeName: "Maple House",
      timezone: TZ,
      clockInAt: at("2026-12-29", "07:00"),
      clockOutAt: at("2026-12-29", "15:00"),
      countedFrom: at("2026-12-29", "07:00"),
      countedTo: at("2026-12-29", "15:00"),
      flags: { late: false, unscheduled: false, missed: false, edited: false, checked: false, reviewNeeded: false },
      locked: true,
    };
    expect(earlierPunchText(punch)).toBe("Tue, Dec 29 · Maple House · 7:00 AM – 3:00 PM · 8.00 h");
  });
});

describe("freezeApproval (review M1, S9)", () => {
  const ready = (n: number) => ({
    kind: "ready" as const,
    expected: Array.from({ length: n }, (_, i) => ({ memberId: `m${i}`, checksum: `c${i}` })),
  });

  it("copies the list, so a live update can't change what the confirm sends", () => {
    const state = ready(2);
    const frozen = freezeApproval(state);
    state.expected[0].checksum = "changed";
    state.expected.push({ memberId: "m9", checksum: "c9" });
    expect(frozen?.expected).toEqual([
      { memberId: "m0", checksum: "c0" },
      { memberId: "m1", checksum: "c1" },
    ]);
  });

  it("sends 200 people per call", () => {
    const frozen = freezeApproval(ready(450));
    expect(frozen?.batches.map((b) => b.length)).toEqual([200, 200, 50]);
    expect(frozen?.batches[2][0].memberId).toBe("m400");
  });

  it("freezes nothing unless Approve all can run", () => {
    expect(freezeApproval({ kind: "blocked", expected: [] })).toBeNull();
  });
});

describe("status line edge cases (review N7, N9)", () => {
  it("says what's wrong when only the punch limit blocks", () => {
    expect(statusLine(view({ status: "blocked", truncated: true }))).toEqual({
      text: "Too many punches to check at once",
      tone: "warning",
    });
  });

  it("counts real blockers only, with no extra for the limit", () => {
    const b = { ...noBlockers, toCheck: 2 };
    expect(statusLine(view({ status: "blocked", truncated: true, blockers: b })).text).toBe("2 things to fix first");
  });
});

describe("goLiveNote at the window's edges (review N9)", () => {
  it("says nothing when the first punch is exactly at the window start", () => {
    expect(goLiveNote({ period, firstPunchAt: period.windowStartAt }, TZ)).toBeNull();
  });

  it("says nothing when the first punch is at or after the period end", () => {
    expect(goLiveNote({ period, firstPunchAt: period.endAt }, TZ)).toBeNull();
  });

  it("notes a first punch one minute into the window", () => {
    expect(goLiveNote({ period, firstPunchAt: period.windowStartAt + 60_000 }, TZ)).not.toBeNull();
  });
});
