// Step 9a: payroll settings (payroll.settings / setPayPeriod,
// orgs.setWeekStartDay's workweek), timesheets.period / person / approve /
// reopen / markDidntWork / undoDidntWork / exportCsv / printSummary, the
// approved-hours lock in the Step 8 paths, retention and privacy.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { zonedWallToUtc } from "./lib/localTime";
import schema from "./schema";
import {
  addStaff,
  auditRows,
  expectCode,
  expectError,
  newTestWithComponents,
  seed,
  type SeededMember,
  type Test,
} from "./test.helpers";

const TZ = "America/Detroit";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOTE = "Resident Jane Roe was unwell";

// Sun Jan 3, 2027, noon: Dec 1–15 and Dec 16–31 have both ended.
const NOW = zonedWallToUtc("2027-01-03", "12:00", TZ);
const DEC1 = "2026-12-01";
const DEC16 = "2026-12-16";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function at(date: string, time: string): number {
  return zonedWallToUtc(date, time, TZ);
}

async function setup(t: Test = newTestWithComponents()) {
  const { orgA, orgB, staffA } = await seed(t);
  const orgId = orgA.orgId;
  const bea = await addStaff(t, orgId, "Bea");
  const admin = orgA.admin.client;
  const punch = (
    who: SeededMember,
    clockInAt: number,
    clockOutAt: number | null,
    extra: { shiftId?: Id<"shifts">; reviewNeeded?: true; homeId?: Id<"homes"> } = {},
  ) =>
    t.run(async (ctx) =>
      ctx.db.insert("punches", {
        orgId,
        memberId: who.memberId,
        homeId: extra.homeId ?? orgA.homeId,
        ...(extra.shiftId === undefined ? {} : { shiftId: extra.shiftId }),
        status: clockOutAt === null ? "open" : "closed",
        clockInAt,
        ...(clockOutAt === null ? {} : { clockOutAt, clockOutSource: "clock" as const }),
        source: "clock",
        ...(extra.reviewNeeded ? { reviewNeeded: true as const } : {}),
        edits: [],
      }),
    );
  const shift = (who: SeededMember | null, startsAt: number, endsAt: number, status: "draft" | "published" = "published") =>
    t.run(async (ctx) =>
      ctx.db.insert("shifts", {
        orgId,
        homeId: orgA.homeId,
        ...(who === null ? {} : { memberId: who.memberId }),
        startsAt,
        endsAt,
        status,
        createdBy: orgA.admin.memberId,
        updatedAt: NOW,
      }),
    );
  const period = (periodStart: string | null = DEC1) =>
    admin.query(api.timesheets.period, { orgId, periodStart, now15: NOW });
  const person = (who: SeededMember, periodStart = DEC1) =>
    admin.query(api.timesheets.person, { orgId, memberId: who.memberId, periodStart, now15: NOW });
  const approveAll = async (periodStart = DEC1) => {
    const page = await period(periodStart);
    return await admin.mutation(api.timesheets.approve, {
      orgId,
      periodStart,
      expected: page.rows
        .filter((r) => r.approval.status !== "approved")
        .map((r) => ({ memberId: r.memberId, checksum: r.checksum ?? "" })),
    });
  };
  return { t, orgA, orgB, staffA, bea, orgId, admin, punch, shift, period, person, approveAll };
}

describe("payroll settings", () => {
  test("defaults with no doc; staff FORBIDDEN; no setTimezone", async () => {
    const { orgId, admin, staffA } = await setup();
    const settings = await admin.query(api.payroll.settings, { orgId, now15: NOW });
    expect(settings).toMatchObject({
      timezone: TZ,
      today: "2027-01-03",
      periods: [{ effectiveFrom: "2000-01-01", kind: "semimonthly" }],
      workweeks: [{ effectiveFrom: "2000-01-01", startDay: 0 }],
      current: { period: { kind: "semimonthly" }, weekStartDay: 0 },
      upcoming: {},
      hasApprovals: false,
    });
    await expectCode(staffA.client.query(api.payroll.settings, { orgId, now15: NOW }), "FORBIDDEN");
    await expectCode(staffA.client.mutation(api.payroll.setPayPeriod, { orgId, kind: "monthly" }), "FORBIDDEN");
    expect(Object.keys(api.payroll)).not.toContain("setTimezone");
  });

  test("before any approval the rule replaces history; audited; unchanged is VALIDATION", async () => {
    const { t, orgId, admin } = await setup();
    expect(await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "monthly" })).toEqual({
      effectiveFrom: "2000-01-01",
      transition: null,
    });
    const settings = await admin.query(api.payroll.settings, { orgId, now15: NOW });
    expect(settings.periods).toEqual([{ effectiveFrom: "2000-01-01", kind: "monthly" }]);
    await expectError(admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "monthly" }), "VALIDATION", undefined);
    const rows = await auditRows(t, orgId, "payroll.setPayPeriod");
    expect(rows).toHaveLength(1);
    expect(rows[0].after).toMatchObject({ effectiveFrom: "2000-01-01" });
  });

  test("re-saving weekly on a weekly org changes nothing (resolveAnchor keeps the anchor)", async () => {
    const { orgId, admin } = await setup();
    await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "weekly" });
    await expectError(admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "weekly" }), "VALIDATION", undefined);
  });

  test("biweekly needs an anchor on the workweek start day (field anchorDate)", async () => {
    const { orgId, admin } = await setup();
    await expectError(admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "biweekly" }), "VALIDATION", "anchorDate");
    await expectError(
      admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "biweekly", anchorDate: "2027-01-04" }),
      "VALIDATION",
      "anchorDate",
    );
    await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "biweekly", anchorDate: "2027-01-03" });
  });

  test("after an approval: from the next period with a transition; today from the server clock; S11", async () => {
    const { t, orgId, admin, staffA, punch, approveAll } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await approveAll();
    // Today (server) is Jan 3: current period Jan 1–15, so from Jan 16.
    expect(
      await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "biweekly", anchorDate: "2027-01-17" }),
    ).toEqual({ effectiveFrom: "2027-01-16", transition: { start: "2027-01-16", end: "2027-01-16" } });
    const settings = await admin.query(api.payroll.settings, { orgId, now15: NOW });
    expect(settings.hasApprovals).toBe(true);
    expect(settings.upcoming.period).toEqual({ effectiveFrom: "2027-01-16", kind: "biweekly", anchorDate: "2027-01-17" });
    // S11: a row ending after any change could start (as a wrong client
    // clock or a race would leave it). Fabricated as a consistent
    // "reopened" Jan 16–31 row: the writers' check reads the latest row of
    // any status, so a reopened one guards too and nothing is locked by it.
    await t.run(async (ctx) => {
      await ctx.db.insert("timesheets", {
        orgId,
        memberId: staffA.memberId,
        periodStart: "2027-01-16",
        periodEnd: "2027-01-31",
        version: 1,
        status: "reopened",
        windowStartAt: at("2027-01-10", "00:00"),
        periodEndAt: at("2027-02-01", "00:00"),
        snapshot: {
          rules: "weekly40-v1",
          timezone: TZ,
          periodKind: "semimonthly",
          transition: false,
          periodStartAt: at("2027-01-16", "00:00"),
          periodEndAt: at("2027-02-01", "00:00"),
          memberName: "StaffA",
          totals: { regularMs: 0, overtimeMs: 0, totalMs: 0, scheduledMs: 0 },
          weeks: [],
          homes: [],
          days: [],
          punches: [],
          noClockIn: [],
          checksum: "0",
        },
        approvedBy: staffA.memberId,
        approvedAt: NOW,
        reopenedBy: staffA.memberId,
        reopenedAt: NOW,
        reopenNote: "fixture",
      });
    });
    await expectError(admin.mutation(api.orgs.setWeekStartDay, { orgId, weekStartDay: 3 }), "CONFLICT", undefined);
    await expectError(admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "monthly" }), "CONFLICT", undefined);
    expect(await t.run(async (ctx) => ctx.db.query("payrollSettings").take(5))).toHaveLength(1);
  });

  test("setWeekStartDay: at once before approvals; from the next workweek after", async () => {
    const { t, orgId, admin, staffA, punch, approveAll } = await setup();
    expect(await admin.mutation(api.orgs.setWeekStartDay, { orgId, weekStartDay: 1 })).toEqual({ overtimeFrom: null });
    // No settings doc yet: the default workweek follows the org.
    expect((await admin.query(api.payroll.settings, { orgId, now15: NOW })).workweeks).toEqual([
      { effectiveFrom: "2000-01-01", startDay: 1 },
    ]);
    await admin.mutation(api.orgs.setWeekStartDay, { orgId, weekStartDay: 0 });
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await approveAll();
    // Today Sun Jan 3 (a Sunday week Jan 3–9): Mondays from Mon Jan 11.
    expect(await admin.mutation(api.orgs.setWeekStartDay, { orgId, weekStartDay: 1 })).toEqual({
      overtimeFrom: "2027-01-11",
    });
    const settings = await admin.query(api.payroll.settings, { orgId, now15: NOW });
    expect(settings.current.weekStartDay).toBe(1);
    expect(settings.workweeks).toEqual([
      { effectiveFrom: "2000-01-01", startDay: 0 },
      { effectiveFrom: "2027-01-11", startDay: 1 },
    ]);
    const rows = await auditRows(t, orgId, "orgs.setWeekStartDay");
    expect(rows[rows.length - 1].after).toMatchObject({ weekStartDay: 1, overtimeFrom: "2027-01-11" });
  });
});

describe("period", () => {
  test("opens on the last ended period with live figures, labels and openSince; staff FORBIDDEN", async () => {
    const { orgId, staffA, bea, punch, period } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await punch(bea, at("2026-12-20", "07:00"), at("2026-12-20", "11:30"));
    const page = await period(null);
    expect(page.period).toMatchObject({ start: DEC16, end: "2026-12-31", ended: true, windowStart: "2026-12-13" });
    expect(page.rows.map((r) => r.name)).toEqual(["Bea"]);
    expect(page.rows[0]).toMatchObject({ totalMs: 4.5 * HOUR, regularMs: 4.5 * HOUR, openSince: null });
    expect(page.rows[0].labels.unscheduled).toBe(1);
    expect(page.status).toBe("ready");
    const dec1 = await period(DEC1);
    expect(dec1.rows.map((r) => [r.name, r.totalMs])).toEqual([["StaffA", 8 * HOUR]]);
    await expectCode(staffA.client.query(api.timesheets.period, { orgId, periodStart: DEC1, now15: NOW }), "FORBIDDEN");
    await expectCode(period("2026-12-02"), "VALIDATION");
  });

  test("blockers: an old open punch, a clock-out to check, a pending fix, a shift with no clock-in, in the earlier workweek part too", async () => {
    const { t, orgId, orgA, staffA, bea, punch, shift, period, person } = await setup();
    // Open since Nov 20: older than the look-back, still found.
    await punch(staffA, at("2026-11-20", "07:00"), null);
    // Sun Nov 29 is in Dec 1–15's first workweek (before the period).
    await punch(bea, at("2026-11-29", "07:00"), at("2026-11-29", "15:00"), { reviewNeeded: true });
    const fixed = await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    await t.run(async (ctx) =>
      ctx.db.insert("punchCorrections", {
        orgId,
        memberId: bea.memberId,
        punchId: fixed,
        homeId: orgA.homeId,
        kind: "fix",
        status: "pending",
        punchBefore: { clockInAt: at("2026-12-03", "07:00"), clockOutAt: at("2026-12-03", "15:00") },
        requested: { clockInAt: at("2026-12-03", "07:00"), clockOutAt: at("2026-12-03", "16:00") },
      }),
    );
    await shift(bea, at("2026-11-30", "07:00"), at("2026-11-30", "15:00"));
    // Excluded: a draft, an open shift, not ended (Dec 16–31 isn't this one).
    await shift(bea, at("2026-12-04", "07:00"), at("2026-12-04", "15:00"), "draft");
    await shift(null, at("2026-12-05", "07:00"), at("2026-12-05", "15:00"));
    const page = await period(DEC1);
    expect(page.blockers).toEqual({ stillClockedIn: 1, toCheck: 1, fixes: 1, noClockIn: 1, shiftRunning: 0 });
    expect(page.status).toBe("blocked");
    const staffRow = page.rows.find((r) => r.memberId === staffA.memberId)!;
    expect(staffRow.openSince).toBe(at("2026-11-20", "07:00"));
    // Unscheduled: due 12 h after the clock-in, long past by now15.
    expect(staffRow).toMatchObject({ openDue: at("2026-11-20", "19:00"), openPastDue: true });
    const staffDetail = await person(staffA);
    expect(staffDetail.openPunch).toMatchObject({
      homeId: orgA.homeId,
      timezone: TZ,
      clockInAt: at("2026-11-20", "07:00"),
      due: at("2026-11-20", "19:00"),
      pastDue: true,
    });
    expect(staffRow.blockers).toEqual(["stillClockedIn"]);
    expect(staffRow.checksum).toBeNull();
    const beaRow = page.rows.find((r) => r.memberId === bea.memberId)!;
    expect(beaRow.blockers).toEqual(["toCheck", "fixes", "noClockIn"]);
    // Only the closed Dec 3 punch counts toward Dec 1–15's hours.
    expect(beaRow.totalMs).toBe(8 * HOUR);
    expect(page.noClockIn).toMatchObject([{ memberId: bea.memberId, name: "Bea", settled: false }]);
    const detail = await person(bea);
    expect(detail.blockers).toEqual(["toCheck", "fixes", "noClockIn"]);
    expect(detail.weeks[0]).toMatchObject({ start: "2026-11-29", carriedInMs: 8 * HOUR });
  });

  test("the result doesn't depend on now15 once the period has ended", async () => {
    const { orgId, admin, staffA, punch } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const a = await admin.query(api.timesheets.period, { orgId, periodStart: DEC1, now15: NOW });
    const b = await admin.query(api.timesheets.period, { orgId, periodStart: DEC1, now15: NOW + 15 * MIN });
    expect(a).toEqual(b);
  });

  test("a shift with an unscheduled punch at the same time offers it", async () => {
    const { staffA, punch, shift, period } = await setup();
    await shift(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const loose = await punch(staffA, at("2026-12-02", "06:58"), at("2026-12-02", "15:04"));
    const page = await period(DEC1);
    expect(page.noClockIn[0].unscheduledPunch).toMatchObject({ punchId: loose });
  });

  test("another org sees none of it", async () => {
    const { orgB, staffA, punch } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const page = await orgB.admin.client.query(api.timesheets.period, {
      orgId: orgB.orgId,
      periodStart: DEC1,
      now15: NOW,
    });
    expect(page.rows).toEqual([]);
    await expectCode(
      orgB.admin.client.query(api.timesheets.person, {
        orgId: orgB.orgId,
        memberId: staffA.memberId,
        periodStart: DEC1,
        now15: NOW,
      }),
      "NOT_FOUND",
    );
  });
});

describe("approve", () => {
  test("inserts the snapshot, materialises settings, audits", async () => {
    const { t, orgId, staffA, punch, approveAll, period } = await setup();
    const p = await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    expect(await approveAll()).toEqual({ approved: 1 });
    const rows = await t.run(async (ctx) => ctx.db.query("timesheets").take(5));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      memberId: staffA.memberId,
      periodStart: DEC1,
      periodEnd: "2026-12-15",
      version: 1,
      status: "approved",
      windowStartAt: at("2026-11-29", "00:00"),
      periodEndAt: at("2026-12-16", "00:00"),
    });
    expect(rows[0].snapshot).toMatchObject({
      rules: "weekly40-v1",
      memberName: "StaffA",
      totals: { regularMs: 8 * HOUR, overtimeMs: 0, totalMs: 8 * HOUR },
      punches: [{ punchId: p }],
    });
    expect(await t.run(async (ctx) => ctx.db.query("payrollSettings").take(5))).toHaveLength(1);
    expect(await auditRows(t, orgId, "timesheets.approve")).toHaveLength(1);
    const page = await period(DEC1);
    expect(page.status).toBe("approved");
    expect(page.rows[0]).toMatchObject({ approval: { status: "approved", version: 1, byName: "AdminA" }, checksum: null });
  });

  test("refused before the period ends, per blocker, on a stale checksum (home change, same total), twice, other org", async () => {
    const { t, orgId, orgA, orgB, admin, staffA, punch, period } = await setup();
    const approve = (memberId: Id<"members">, checksum: string, periodStart = DEC1) =>
      admin.mutation(api.timesheets.approve, { orgId, periodStart, expected: [{ memberId, checksum }] });
    await expectCode(approve(staffA.memberId, "x", "2027-01-01"), "CONFLICT");
    const p = await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const { checksum } = (await period(DEC1)).rows[0];
    const oak = await t.run(async (ctx) => ctx.db.insert("homes", { orgId, name: "Oak", timezone: TZ }));
    await t.run(async (ctx) => ctx.db.patch("punches", p, { homeId: oak }));
    await expectCode(approve(staffA.memberId, checksum!), "CONFLICT");
    await t.run(async (ctx) => ctx.db.patch("punches", p, { homeId: orgA.homeId, reviewNeeded: true }));
    await expectError(approve(staffA.memberId, checksum!), "CONFLICT", undefined);
    await t.run(async (ctx) => ctx.db.patch("punches", p, { reviewNeeded: undefined }));
    await approve(staffA.memberId, checksum!);
    await expectCode(approve(staffA.memberId, checksum!), "CONFLICT");
    const outsider = await addStaff(t, orgB.orgId, "Outsider");
    await expectCode(approve(outsider.memberId, checksum!), "CONFLICT");
  });

  test("all or nothing: one blocked person in a batch of three writes nothing", async () => {
    const { t, orgId, admin, staffA, bea, punch, period } = await setup();
    const cy = await addStaff(t, orgId, "Cy");
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    const cyPunch = await punch(cy, at("2026-12-04", "07:00"), at("2026-12-04", "15:00"));
    const page = await period(DEC1);
    await t.run(async (ctx) => ctx.db.patch("punches", cyPunch, { reviewNeeded: true }));
    await expectCode(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: page.rows.map((r) => ({ memberId: r.memberId, checksum: r.checksum! })),
      }),
      "CONFLICT",
    );
    expect(await t.run(async (ctx) => ctx.db.query("timesheets").take(5))).toEqual([]);
  });

  test("Dec 16–31 before Dec 1–15 is allowed and locks Dec 13–15", async () => {
    const { orgId, admin, staffA, punch, approveAll } = await setup();
    const shared = await punch(staffA, at("2026-12-14", "07:00"), at("2026-12-14", "15:00"));
    await punch(staffA, at("2026-12-17", "07:00"), at("2026-12-17", "15:00"));
    await approveAll(DEC16);
    await expect(
      admin.mutation(api.punches.voidPunch, {
        orgId,
        punchId: shared,
        expected: { clockInAt: at("2026-12-14", "07:00"), clockOutAt: at("2026-12-14", "15:00"), editsLength: 0 },
        note: NOTE,
      }),
    ).rejects.toThrow(/count toward overtime on the approved Dec 16 – 31, 2026 timesheet/);
    expect(await approveAll(DEC1)).toEqual({ approved: 1 });
  });

  test("a deactivated member is approvable; version is max + 1 after reopen", async () => {
    const { t, orgId, admin, staffA, punch, approveAll } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await t.run(async (ctx) => ctx.db.patch("members", staffA.memberId, { status: "deactivated" }));
    await approveAll();
    await admin.mutation(api.timesheets.reopen, { orgId, memberId: staffA.memberId, periodStart: DEC1, note: NOTE });
    await approveAll();
    const rows = await t.run(async (ctx) => ctx.db.query("timesheets").take(5));
    expect(rows.map((r) => [r.version, r.status]).sort()).toEqual([
      [1, "reopened"],
      [2, "approved"],
    ]);
  });
});

describe("lock (§6)", () => {
  test("edit, add, void, setClockOut and correction approve are refused on approved hours; requests and clock-in aren't; reopen frees them", async () => {
    const { t, orgId, orgA, admin, staffA, punch, approveAll, person } = await setup();
    const inAt = at("2026-12-02", "07:00");
    const outAt = at("2026-12-02", "15:00");
    const p = await punch(staffA, inAt, outAt);
    await approveAll();
    const own = /These hours are approved \(Dec 1 – 15, 2026\)\. Reopen the timesheet first\./;
    const expected = { clockInAt: inAt, clockOutAt: outAt, editsLength: 0 };
    await expect(
      admin.mutation(api.punches.edit, {
        orgId,
        punchId: p,
        expected,
        clockInAt: inAt,
        clockOutAt: outAt - HOUR,
        homeId: orgA.homeId,
        shiftId: null,
        note: NOTE,
      }),
    ).rejects.toThrow(own);
    await expect(
      admin.mutation(api.punches.add, {
        orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
        shiftId: null,
        clockInAt: at("2026-12-05", "07:00"),
        clockOutAt: at("2026-12-05", "09:00"),
        note: NOTE,
      }),
    ).rejects.toThrow(own);
    await expect(admin.mutation(api.punches.voidPunch, { orgId, punchId: p, expected, note: NOTE })).rejects.toThrow(own);
    await t.run(async (ctx) => ctx.db.patch("punches", p, { reviewNeeded: true }));
    await expect(
      admin.mutation(api.punches.changeClockOut, {
        orgId,
        punchId: p,
        expected: { clockInAt: inAt, clockOutAt: outAt },
        clockOutAt: outAt - HOUR,
        note: NOTE,
      }),
    ).rejects.toThrow(own);
    await expect(
      admin.mutation(api.punches.confirm, {
        orgId,
        punchId: p,
        expected: { clockInAt: inAt, clockOutAt: outAt },
        note: NOTE,
      }),
    ).rejects.toThrow(own);
    await t.run(async (ctx) => ctx.db.patch("punches", p, { reviewNeeded: undefined }));
    // Staff may still ask for a fix; approving it is refused.
    const { correctionId } = await staffA.client.mutation(api.punchCorrections.request, {
      orgId,
      punchId: p,
      clockInAt: inAt,
      clockOutAt: outAt - HOUR,
    });
    const inbox = await admin.query(api.requests.inbox, { orgId, now: NOW });
    expect(inbox.hoursFixes.items[0].locked).toBe(true);
    await expect(
      admin.mutation(api.punchCorrections.approve, { orgId, correctionId, note: NOTE }),
    ).rejects.toThrow(own);
    // The person view and the punch list say so.
    expect((await person(staffA)).days[0].segments[0].locked).toBe(true);
    const list = await admin.query(api.punches.list, { orgId, homeId: orgA.homeId, date: "2026-12-02" });
    expect(list.rows.find((r) => r._id === p)?.locked).toBe(true);
    expect((await admin.query(api.punches.get, { orgId, punchId: p })).locked).toBe(true);
    // Clocking in now is unaffected.
    await staffA.client.mutation(api.punches.clockIn, { orgId, unscheduledHomeId: orgA.homeId });
    // A pay-period change after approval doesn't change what is locked.
    await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "monthly" });
    expect((await admin.query(api.punches.get, { orgId, punchId: p })).locked).toBe(true);
    await admin.mutation(api.timesheets.reopen, { orgId, memberId: staffA.memberId, periodStart: DEC1, note: NOTE });
    await admin.mutation(api.punchCorrections.approve, { orgId, correctionId, note: NOTE });
    expect((await admin.query(api.punches.get, { orgId, punchId: p })).locked).toBe(false);
  });
});

describe("didn't work", () => {
  test("settles the item; undo deletes it; both audited; refused when punched, unended or locked", async () => {
    const { t, orgId, admin, staffA, shift, punch, period, approveAll } = await setup();
    const s = await shift(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    expect((await period(DEC1)).status).toBe("blocked");
    await admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: s });
    await expectCode(admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: s }), "CONFLICT");
    let page = await period(DEC1);
    expect(page.noClockIn[0].settled).toBe(true);
    expect(page.status).toBe("ready");
    await admin.mutation(api.timesheets.undoDidntWork, { orgId, shiftId: s });
    expect((await period(DEC1)).noClockIn[0].settled).toBe(false);
    expect(await auditRows(t, orgId, "timesheets.markDidntWork")).toHaveLength(1);
    expect((await auditRows(t, orgId, "timesheets.undoDidntWork"))[0].before).toMatchObject({ shiftId: s });
    // Moving the shift un-settles it (S7).
    await admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: s });
    await t.run(async (ctx) => ctx.db.patch("shifts", s, { startsAt: at("2026-12-02", "08:00") }));
    expect((await period(DEC1)).noClockIn[0].settled).toBe(false);
    await admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: s });
    page = await period(DEC1);
    expect(page.noClockIn[0].settled).toBe(true);
    await approveAll();
    const row = (await t.run(async (ctx) => ctx.db.query("timesheets").take(1)))[0];
    expect(row.snapshot.noClockIn).toEqual([
      { shiftId: s, homeId: row.snapshot.noClockIn[0].homeId, startsAt: at("2026-12-02", "08:00"), endsAt: at("2026-12-02", "15:00") },
    ]);
    await expect(admin.mutation(api.timesheets.undoDidntWork, { orgId, shiftId: s })).rejects.toThrow(/approved/);
    const later = await shift(staffA, NOW - HOUR, NOW + HOUR);
    await expectCode(admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: later }), "CONFLICT");
    const punched = await shift(staffA, at("2026-12-20", "07:00"), at("2026-12-20", "15:00"));
    await t.run(async (ctx) => ctx.db.patch("shifts", punched, { hasPunches: true }));
    await punch(staffA, at("2026-12-20", "07:00"), at("2026-12-20", "15:00"), { shiftId: punched });
    await expectCode(admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: punched }), "CONFLICT");
  });
});

describe("reopen", () => {
  test("note required; exportedBefore only after a download; the note never in audit", async () => {
    const { t, orgId, admin, staffA, punch, approveAll } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const reopen = (note: string) =>
      admin.mutation(api.timesheets.reopen, { orgId, memberId: staffA.memberId, periodStart: DEC1, note });
    await expectCode(reopen(NOTE), "CONFLICT");
    await approveAll();
    await expectError(reopen("  "), "VALIDATION", "note");
    await expectError(reopen("x".repeat(201)), "VALIDATION", "note");
    await admin.mutation(api.timesheets.exportCsv, {
      orgId,
      periodStart: DEC1,
      format: "generic",
      layout: "period",
      draft: false,
    });
    await reopen(NOTE);
    const rows = await auditRows(t, orgId, "timesheets.reopen");
    expect(rows[0].after).toMatchObject({ hasNote: true, exportedBefore: true, version: 1 });
    expect(JSON.stringify(rows)).not.toContain("Jane Roe");
    const history = (
      await admin.query(api.timesheets.person, { orgId, memberId: staffA.memberId, periodStart: DEC1, now15: NOW })
    ).history;
    expect(history).toMatchObject([{ version: 1, status: "reopened", reopenNote: NOTE, reopenedByName: "AdminA" }]);
  });
});

describe("export and print", () => {
  test("approved snapshots only; skipped counts the rest; writes the record; 9b options refused", async () => {
    const { t, orgId, admin, staffA, bea, punch, period } = await setup();
    const p = await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:30"));
    await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    const exportCsv = () =>
      admin.mutation(api.timesheets.exportCsv, { orgId, periodStart: DEC1, format: "generic", layout: "period", draft: false });
    await expectCode(exportCsv(), "CONFLICT");
    const row = (await period(DEC1)).rows.find((r) => r.memberId === staffA.memberId)!;
    await admin.mutation(api.timesheets.approve, {
      orgId,
      periodStart: DEC1,
      expected: [{ memberId: staffA.memberId, checksum: row.checksum! }],
    });
    // A change behind the lock's back (direct write) doesn't reach the file.
    await t.run(async (ctx) => ctx.db.patch("punches", p, { clockOutAt: at("2026-12-02", "18:00") }));
    const file = await exportCsv();
    expect(file.filename).toBe("timesheets-2026-12-01-to-2026-12-15.csv");
    expect(file.memberCount).toBe(1);
    expect(file.skipped).toEqual({ reopened: 0 });
    expect(file.csv).toBe(
      "\uFEFFPayroll ID,First name,Last name,Period start,Period end,Regular hours,Overtime hours,Total hours\r\n" +
        ",StaffA,,2026-12-01,2026-12-15,8.50,0.00,8.50\r\n",
    );
    expect(await t.run(async (ctx) => ctx.db.query("timesheetExports").take(5))).toMatchObject([
      { periodStart: DEC1, format: "generic", layout: "period", draft: false, memberCount: 1 },
    ]);
    expect(await auditRows(t, orgId, "timesheets.export")).toHaveLength(1);
    expect((await period(DEC1)).lastExport).toMatchObject({ byName: "AdminA", draft: false, format: "generic" });
    for (const options of [
      { format: "adpRun" as const, layout: "period" as const, draft: false },
      { format: "generic" as const, layout: "home" as const, draft: false },
      { format: "generic" as const, layout: "period" as const, draft: true },
    ]) {
      await expectCode(admin.mutation(api.timesheets.exportCsv, { orgId, periodStart: DEC1, ...options }), "VALIDATION");
    }
    await expectCode(
      staffA.client.mutation(api.timesheets.exportCsv, { orgId, periodStart: DEC1, format: "generic", layout: "period", draft: false }),
      "FORBIDDEN",
    );
  });

  test("print: approved with who, the rest approval null; staff FORBIDDEN", async () => {
    const { orgId, admin, staffA, bea, punch, period } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    const row = (await period(DEC1)).rows.find((r) => r.memberId === staffA.memberId)!;
    await admin.mutation(api.timesheets.approve, {
      orgId,
      periodStart: DEC1,
      expected: [{ memberId: staffA.memberId, checksum: row.checksum! }],
    });
    const print = await admin.query(api.timesheets.printSummary, { orgId, periodStart: DEC1, detail: false, now15: NOW });
    expect(print).toMatchObject({ orgName: "Org A", rulesLabel: "Twice a month", workweekStartDay: 0, timezone: TZ });
    expect(print.people.map((p) => [p.name, p.approval?.byName ?? "NOT APPROVED"])).toEqual([
      ["Bea", "NOT APPROVED"],
      ["StaffA", "AdminA"],
    ]);
    expect(print.people[1].homes).toEqual([{ homeName: "Maple House", regularMs: 8 * HOUR, overtimeMs: 0 }]);
    await expectCode(
      admin.query(api.timesheets.printSummary, { orgId, periodStart: DEC1, detail: true, now15: NOW }),
      "VALIDATION",
    );
    await expectCode(
      staffA.client.query(api.timesheets.printSummary, { orgId, periodStart: DEC1, detail: false, now15: NOW }),
      "FORBIDDEN",
    );
  });
});

// Inserts `count` closed punches for a member, `lengthMs` long, one every
// `everyMs` from `from` (never overlapping while lengthMs < everyMs).
async function bulkPunches(
  t: Test,
  orgId: Id<"orgs">,
  homeId: Id<"homes">,
  memberId: Id<"members">,
  from: number,
  count: number,
  lengthMs: number,
  everyMs: number,
) {
  await t.run(async (ctx) => {
    for (let i = 0; i < count; i++) {
      const clockInAt = from + i * everyMs;
      await ctx.db.insert("punches", {
        orgId,
        memberId,
        homeId,
        status: "closed",
        clockInAt,
        clockOutAt: clockInAt + lengthMs,
        clockOutSource: "clock",
        source: "clock",
        edits: [],
      });
    }
  });
}

const modules = import.meta.glob("./**/*.ts");

describe("9a review", () => {
  test("M1: an overnight shift with no clock-in running at approval time blocks", async () => {
    // Wed Dec 16, 2:00 AM: Dec 1–15 has just ended, the shift hasn't.
    vi.setSystemTime(at("2026-12-16", "02:00"));
    const { orgId, admin, staffA, shift } = await setup();
    await shift(staffA, at("2026-12-15", "23:00"), at("2026-12-16", "07:00"));
    const now15 = at("2026-12-16", "02:00");
    const page = await admin.query(api.timesheets.period, { orgId, periodStart: DEC1, now15 });
    expect(page.blockers.shiftRunning).toBe(1);
    expect(page.rows[0]).toMatchObject({ blockers: ["shiftRunning"], checksum: null });
    expect(page.noClockIn).toEqual([]);
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: staffA.memberId, checksum: "x" }],
      }),
    ).rejects.toThrow(/StaffA has a shift still running with no clock-in\./);
  });

  test("M1: an aligned every-2-weeks period and a 48 h live-in stay across its end", async () => {
    // Sun Jan 3, 2:00 AM: Dec 20 – Jan 2 (Sunday-aligned) has just ended.
    vi.setSystemTime(at("2027-01-03", "02:00"));
    const { orgId, admin, staffA, shift } = await setup();
    await admin.mutation(api.payroll.setPayPeriod, { orgId, kind: "biweekly", anchorDate: "2026-12-06" });
    await shift(staffA, at("2027-01-01", "08:00"), at("2027-01-03", "08:00"));
    const page = await admin.query(api.timesheets.period, {
      orgId,
      periodStart: null,
      now15: at("2027-01-03", "02:00"),
    });
    expect(page.period).toMatchObject({ start: "2026-12-20", end: "2027-01-02", windowStart: "2026-12-20" });
    expect(page.rows[0].blockers).toEqual(["shiftRunning"]);
    await expectCode(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: "2026-12-20",
        expected: [{ memberId: staffA.memberId, checksum: "x" }],
      }),
      "CONFLICT",
    );
  });

  test("M2: reopen Dec 1–15 after Dec 16–31 is approved: Dec 2 is editable, Dec 14 isn't", async () => {
    const { orgId, orgA, admin, staffA, punch, approveAll } = await setup();
    const dec2 = await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    const dec14 = await punch(staffA, at("2026-12-14", "07:00"), at("2026-12-14", "15:00"));
    await punch(staffA, at("2026-12-17", "07:00"), at("2026-12-17", "15:00"));
    await approveAll(DEC16);
    await approveAll(DEC1);
    await admin.mutation(api.timesheets.reopen, { orgId, memberId: staffA.memberId, periodStart: DEC1, note: NOTE });
    const edit = (punchId: Id<"punches">, date: string) =>
      admin.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected: { clockInAt: at(date, "07:00"), clockOutAt: at(date, "15:00"), editsLength: 0 },
        clockInAt: at(date, "07:00"),
        clockOutAt: at(date, "14:00"),
        homeId: orgA.homeId,
        shiftId: null,
        note: NOTE,
      });
    await edit(dec2, "2026-12-02");
    await expect(edit(dec14, "2026-12-14")).rejects.toThrow(
      /These hours count toward overtime on the approved Dec 16 – 31, 2026 timesheet\. Reopen it first\./,
    );
    const detail = await admin.query(api.timesheets.person, {
      orgId,
      memberId: staffA.memberId,
      periodStart: DEC1,
      now15: NOW,
    });
    expect(detail.lockedByLabel).toBe("Dec 16 – 31, 2026");
  });

  test("M2: a truncated page withholds checksums; the person view's checksum approves", async () => {
    const { t, orgId, orgA, admin, staffA, punch, period } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    for (let i = 0; i < 8; i++) {
      const other = await addStaff(t, orgId, `Busy${i}`);
      await bulkPunches(t, orgId, orgA.homeId, other.memberId, at("2026-11-29", "00:00"), 376, 10 * MIN, HOUR);
    }
    const page = await period(DEC1);
    expect(page.truncated).toBe(true);
    expect(page.rows.every((r) => r.checksum === null)).toBe(true);
    const detail = await admin.query(api.timesheets.person, {
      orgId,
      memberId: staffA.memberId,
      periodStart: DEC1,
      now15: NOW,
    });
    expect(detail.blockers).toEqual([]);
    expect(
      await admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: staffA.memberId, checksum: detail.checksum! }],
      }),
    ).toEqual({ approved: 1 });
  });

  test("approve caps: 201 people and a duplicate are VALIDATION; the 21st version; over 300 punches", async () => {
    const { t, orgId, orgA, admin, staffA, bea, punch, period } = await setup();
    await expectCode(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: Array.from({ length: 201 }, () => ({ memberId: staffA.memberId, checksum: "x" })),
      }),
      "VALIDATION",
    );
    await expectCode(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [
          { memberId: staffA.memberId, checksum: "x" },
          { memberId: staffA.memberId, checksum: "x" },
        ],
      }),
      "VALIDATION",
    );
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await t.run(async (ctx) => {
      for (let version = 1; version <= 20; version++) {
        await ctx.db.insert("timesheets", {
          orgId,
          memberId: staffA.memberId,
          periodStart: DEC1,
          periodEnd: "2026-12-15",
          version,
          status: "reopened",
          windowStartAt: at("2026-11-29", "00:00"),
          periodEndAt: at("2026-12-16", "00:00"),
          snapshot: {
            rules: "weekly40-v1",
            timezone: TZ,
            periodKind: "semimonthly",
            transition: false,
            periodStartAt: at(DEC1, "00:00"),
            periodEndAt: at("2026-12-16", "00:00"),
            memberName: "StaffA",
            totals: { regularMs: 0, overtimeMs: 0, totalMs: 0, scheduledMs: 0 },
            weeks: [],
            homes: [],
            days: [],
            punches: [],
            noClockIn: [],
            checksum: "0",
          },
          approvedBy: orgA.admin.memberId,
          approvedAt: NOW,
          reopenedBy: orgA.admin.memberId,
          reopenedAt: NOW,
          reopenNote: "fixture",
        });
      }
    });
    // Bea: 301 short punches inside the period.
    await bulkPunches(t, orgId, orgA.homeId, bea.memberId, at(DEC1, "00:00"), 301, 10 * MIN, HOUR);
    const page = await period(DEC1);
    const checksumOf = (memberId: Id<"members">) => page.rows.find((r) => r.memberId === memberId)!.checksum!;
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: staffA.memberId, checksum: checksumOf(staffA.memberId) }],
      }),
    ).rejects.toThrow(/reopened too many times/);
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: bea.memberId, checksum: checksumOf(bea.memberId) }],
      }),
    ).rejects.toThrow(/Too many punches for one timesheet/);
  });

  test("over 400 punches in one person's window: truncated, approval refused", async () => {
    const { t, orgId, orgA, admin, staffA } = await setup();
    await bulkPunches(t, orgId, orgA.homeId, staffA.memberId, at("2026-11-29", "00:00"), 401, 10 * MIN, 50 * MIN);
    const detail = await admin.query(api.timesheets.person, {
      orgId,
      memberId: staffA.memberId,
      periodStart: DEC1,
      now15: NOW,
    });
    expect(detail.blockers).toEqual(["truncated"]);
    expect(detail.checksum).toBeNull();
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: staffA.memberId, checksum: "x" }],
      }),
    ).rejects.toThrow(/Too many punches to check StaffA's hours at once/);
  });

  test("Approve all stops cleanly when the transaction budget runs low", async () => {
    const t = convexTest({ schema, modules, transactionLimits: { documentsRead: 1100 } }) as unknown as Test;
    const { orgId, orgA, admin, staffA, bea, punch, period } = await setup(t);
    // StaffA's ~100 punches use up the room another person would need.
    await bulkPunches(t, orgId, orgA.homeId, staffA.memberId, at(DEC1, "00:00"), 100, 30 * MIN, 3 * HOUR);
    await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    const page = await period(DEC1);
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        // StaffA first, so Bea is the one who might not fit.
        expected: [staffA, bea].map((m) => ({
          memberId: m.memberId,
          checksum: page.rows.find((r) => r.memberId === m.memberId)!.checksum!,
        })),
      }),
    ).rejects.toThrow(/Approve fewer people at a time\./);
    expect(await t.run(async (ctx) => ctx.db.query("timesheets").take(5))).toEqual([]);
  });

  test("a person with no name, email or phone can't be approved", async () => {
    const { t, orgId, admin, staffA, punch, period } = await setup();
    await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await t.run(async (ctx) => ctx.db.replace("users", staffA.userId, {}));
    const { checksum } = (await period(DEC1)).rows[0];
    await expect(
      admin.mutation(api.timesheets.approve, {
        orgId,
        periodStart: DEC1,
        expected: [{ memberId: staffA.memberId, checksum: checksum! }],
      }),
    ).rejects.toThrow(/Add their name on the Team page first/);
    await t.run(async (ctx) => ctx.db.patch("users", staffA.userId, { firstName: "Sam", lastName: "Lee" }));
    await admin.mutation(api.timesheets.approve, {
      orgId,
      periodStart: DEC1,
      expected: [{ memberId: staffA.memberId, checksum: checksum! }],
    });
    const row = (await t.run(async (ctx) => ctx.db.query("timesheets").take(1)))[0];
    expect(row.snapshot.memberName).toBe("Sam Lee");
  });

  test("export after reopen → edit → re-approve has version 2's figures; skipped counts reopened people", async () => {
    const { orgId, orgA, admin, staffA, bea, punch, approveAll } = await setup();
    const p = await punch(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"));
    await punch(bea, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    await approveAll();
    const exportCsv = () =>
      admin.mutation(api.timesheets.exportCsv, { orgId, periodStart: DEC1, format: "generic", layout: "period", draft: false });
    expect((await exportCsv()).csv).toContain(",StaffA,,2026-12-01,2026-12-15,8.00,0.00,8.00");
    await admin.mutation(api.timesheets.reopen, { orgId, memberId: staffA.memberId, periodStart: DEC1, note: NOTE });
    const between = await exportCsv();
    expect(between.skipped).toEqual({ reopened: 1 });
    expect(between.csv).not.toContain("StaffA");
    await admin.mutation(api.punches.edit, {
      orgId,
      punchId: p,
      expected: { clockInAt: at("2026-12-02", "07:00"), clockOutAt: at("2026-12-02", "15:00"), editsLength: 0 },
      clockInAt: at("2026-12-02", "07:00"),
      clockOutAt: at("2026-12-02", "16:00"),
      homeId: orgA.homeId,
      shiftId: null,
      note: NOTE,
    });
    await approveAll();
    const after = await exportCsv();
    expect(after.csv).toContain(",StaffA,,2026-12-01,2026-12-15,9.00,0.00,9.00");
    expect(after.skipped).toEqual({ reopened: 0 });
    expect(after.csv).not.toContain("Jane Roe");
  });

  test("markDidntWork is refused on a draft or an open shift; noClockIn items carry the lock", async () => {
    const { orgId, admin, staffA, shift, punch, period, approveAll } = await setup();
    const draft = await shift(staffA, at("2026-12-02", "07:00"), at("2026-12-02", "15:00"), "draft");
    const open = await shift(null, at("2026-12-03", "07:00"), at("2026-12-03", "15:00"));
    await expectCode(admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: draft }), "CONFLICT");
    await expectCode(admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: open }), "CONFLICT");
    // A Dec 14 shift nobody worked, after Dec 16–31 was approved over it.
    const dec14 = await shift(staffA, at("2026-12-14", "07:00"), at("2026-12-14", "15:00"));
    await punch(staffA, at("2026-12-17", "07:00"), at("2026-12-17", "15:00"));
    await admin.mutation(api.timesheets.markDidntWork, { orgId, shiftId: dec14 });
    await approveAll(DEC16);
    const item = (await period(DEC1)).noClockIn.find((i) => i.shiftId === dec14)!;
    expect(item).toMatchObject({ settled: true, locked: true, lockedByLabel: "Dec 16 – 31, 2026" });
  });

  test("person: earlier-in-the-workweek punches are listed with their lock", async () => {
    const { staffA, punch, person } = await setup();
    const sun = await punch(staffA, at("2026-11-29", "07:00"), at("2026-11-29", "15:00"));
    const detail = await person(staffA);
    expect(detail.earlierInWorkweek).toMatchObject([
      { punchId: sun, date: "2026-11-29", countedFrom: at("2026-11-29", "07:00"), countedTo: at("2026-11-29", "15:00"), locked: false },
    ]);
    expect(detail.totalMs).toBe(0);
  });

  test("punches.list and mine carry in an open punch older than the 5-day look-back", async () => {
    const { orgId, orgA, admin, staffA, punch } = await setup();
    const old = await punch(staffA, at("2026-12-20", "07:00"), null);
    const list = await admin.query(api.punches.list, { orgId, homeId: orgA.homeId, date: "2027-01-03" });
    expect(list.rows.map((r) => r._id)).toContain(old);
    const mine = await staffA.client.query(api.punches.mine, { orgId, date: "2027-01-03" });
    expect(mine.rows.map((r) => r._id)).toContain(old);
    // Not in a week before it started.
    const before = await admin.query(api.punches.list, { orgId, homeId: orgA.homeId, date: "2026-12-13" });
    expect(before.rows.map((r) => r._id)).not.toContain(old);
  });

  test("48 h across Dec 13–17 gives the same snapshots in either approval order", async () => {
    const snapshotsIn = async (order: string[]) => {
      const { t, staffA, punch, approveAll } = await setup();
      for (const [date, end] of [
        ["2026-12-13", "17:00"],
        ["2026-12-14", "17:00"],
        ["2026-12-15", "17:00"],
        ["2026-12-16", "17:00"],
        ["2026-12-17", "15:00"],
      ]) {
        await punch(staffA, at(date, "07:00"), at(date, end));
      }
      for (const periodStart of order) await approveAll(periodStart);
      const rows = await t.run(async (ctx) => ctx.db.query("timesheets").take(5));
      return Object.fromEntries(
        rows.map((r) => [
          r.periodStart,
          {
            totals: r.snapshot.totals,
            weeks: r.snapshot.weeks,
            days: r.snapshot.days.map(({ date, regularMs, overtimeMs }) => ({ date, regularMs, overtimeMs })),
          },
        ]),
      );
    };
    const forward = await snapshotsIn([DEC1, DEC16]);
    const backward = await snapshotsIn([DEC16, DEC1]);
    expect(forward).toEqual(backward);
    expect(forward[DEC1].totals).toMatchObject({ regularMs: 30 * HOUR, overtimeMs: 0 });
    expect(forward[DEC16].totals).toMatchObject({ regularMs: 10 * HOUR, overtimeMs: 8 * HOUR });
  });
});

describe("retention (§9)", () => {
  test("no code deletes timesheets, exports or payroll settings", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (name === "_generated" || name === "node_modules") continue;
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts") && !path.endsWith(".test.ts")) files.push(path);
      }
    };
    walk(__dirname);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/db\.delete\(\s*"(timesheets|timesheetExports|payrollSettings)"/);
    }
    const timesheetSources = files.filter((f) => /timesheet|payroll/i.test(f));
    for (const file of timesheetSources) {
      const source = readFileSync(file, "utf8");
      // The only delete: undoDidntWork's review row.
      const deletes = source.match(/db\.delete\(/g) ?? [];
      expect(deletes.length, file).toBeLessThanOrEqual(file.endsWith("timesheets.ts") ? 1 : 0);
    }
  });
});
