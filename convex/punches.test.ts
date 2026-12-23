// Step 8a: the time clock. punches.clockIn / clockOut / reportLeftAt /
// myClock / whoIsOn / needsReview / openOf / mine / list / setClockOut /
// confirm, internal.punches.checkMissedClockOut, the §6 guards on shifts,
// drops, time off, deactivation and home archive, the "Clock-outs to check"
// inbox group, the missed clock-out notices, retention and privacy.
import { Resend } from "@convex-dev/resend";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { zonedWallToUtc } from "./lib/localTime";
import { unassignShift } from "./lib/shifts";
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
const ENV_KEYS = [
  "SITE_URL",
  "RESEND_API_KEY",
  "RESEND_TEST_MODE",
  "DEV_LOG_AUTH_LINKS",
  "CONVEX_CLOUD_URL",
] as const;
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOTE = "Resident Jane Roe was unwell";

// Mon 2026-12-14, 6:50 AM in Detroit.
const MON = "2026-12-14";
const TUE = "2026-12-15";
const NOW = zonedWallToUtc(MON, "06:50", TZ);

type SentEmail = { to: string; subject: string; text: string };
let sent: SentEmail[] = [];

beforeAll(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(() => {
  process.env.SITE_URL = "http://localhost:3000";
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_TEST_MODE = "false";
  delete process.env.DEV_LOG_AUTH_LINKS;
  delete process.env.CONVEX_CLOUD_URL;
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
    ],
  });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", () =>
    Promise.reject(new Error("network disabled in tests")),
  );
  sent = [];
  const original = Resend.prototype.sendEmail;
  vi.spyOn(Resend.prototype, "sendEmail").mockImplementation(function (
    this: Resend,
    ...args: Parameters<Resend["sendEmail"]>
  ) {
    sent.push(args[1] as unknown as SentEmail);
    return original.apply(this, args);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function at(date: string, time: string): number {
  return zonedWallToUtc(date, time, TZ);
}

// Runs the scheduled email run (not the far-later missed clock-out checks).
async function runEmails(t: Test) {
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
}

async function setup() {
  const t = newTestWithComponents();
  const seeded = await seed(t);
  const { orgA, staffA } = seeded;
  const orgId = orgA.orgId;
  const bea = await addStaff(t, orgId, "Bea");
  for (const m of [orgA.admin, staffA, bea]) {
    await t.run(async (ctx) =>
      ctx.db.patch("users", m.userId, { emailVerificationTime: Date.now() }),
    );
  }
  const oakId = await orgA.admin.client.mutation(api.homes.create, {
    orgId,
    name: "Oak House",
    timezone: TZ,
  });
  // A published shift (published directly: publishing isn't under test).
  const shift = async (
    member: SeededMember | null,
    date: string,
    startTime: string,
    endTime: string,
    homeId: Id<"homes"> = orgA.homeId,
    status: "draft" | "published" = "published",
  ) => {
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId,
      homeId,
      date,
      startTime,
      endTime,
      ...(member === null ? {} : { memberId: member.memberId }),
    });
    if (status === "published") {
      await t.run(async (ctx) =>
        ctx.db.patch("shifts", shiftId, {
          status: "published",
          publishedAt: Date.now(),
        }),
      );
    }
    return shiftId;
  };
  const clockIn = (who: SeededMember, unscheduledHomeId?: Id<"homes">) =>
    who.client.mutation(api.punches.clockIn, {
      orgId,
      ...(unscheduledHomeId === undefined ? {} : { unscheduledHomeId }),
    });
  const clockOut = (who: SeededMember, punchId: Id<"punches">) =>
    who.client.mutation(api.punches.clockOut, { orgId, punchId });
  const punch = (id: Id<"punches">) =>
    t.run(async (ctx) => ctx.db.get("punches", id));
  const getShift = (id: Id<"shifts">) =>
    t.run(async (ctx) => ctx.db.get("shifts", id));
  const check = (punchId: Id<"punches">) =>
    t.mutation(internal.punches.checkMissedClockOut, { punchId });
  const noticesOf = (memberId: Id<"members">) =>
    t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
        .take(50),
    );
  const checks = () =>
    t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").take(100)).filter(
        (f) =>
          f.name.includes("checkMissedClockOut") && f.state.kind === "pending",
      ),
    );
  return {
    t,
    ...seeded,
    orgId,
    bea,
    oakId,
    shift,
    clockIn,
    clockOut,
    punch,
    getShift,
    check,
    noticesOf,
    checks,
  };
}

describe("clockIn", () => {
  test("ties to the shift, sets hasPunches, audits and schedules the check at end + 30 min", async () => {
    const { t, staffA, orgId, shift, clockIn, punch, getShift, checks } =
      await setup();
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const result = await clockIn(staffA);
    // convex-test's clock only moves forward, a millisecond at a time.
    expect(result.clockInAt - NOW).toBeLessThan(1000);
    expect(result).toMatchObject({
      homeName: "Maple House",
      timezone: TZ,
      shiftId,
      late: false,
    });
    expect(await punch(result.punchId)).toMatchObject({
      status: "open",
      shiftId,
      source: "clock",
      edits: [],
    });
    expect((await getShift(shiftId))?.hasPunches).toBe(true);
    expect(await auditRows(t, orgId, "punches.clockIn")).toHaveLength(1);
    expect((await checks()).map((c) => [c.scheduledTime, c.args[0]])).toEqual([
      [at(MON, "15:30"), { punchId: result.punchId }],
    ]);
  });

  test("before the window names when it opens; drafts, open shifts and others' shifts don't count", async () => {
    const { staffA, bea, shift, clockIn } = await setup();
    await shift(staffA, MON, "08:00", "16:00");
    await expect(clockIn(staffA)).rejects.toThrow(
      "Clock-in opens at 7:45 AM, 15 minutes before your shift.",
    );
    await shift(bea, MON, "06:00", "14:00", undefined, "draft");
    await shift(null, MON, "06:00", "07:30");
    await expect(clockIn(bea)).rejects.toThrow(/not on the schedule/);
  });

  test("not Late at 7:04", async () => {
    const { staffA, shift, clockIn } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    vi.setSystemTime(at(MON, "07:04"));
    expect((await clockIn(staffA)).late).toBe(false);
  });

  test("Late at 7:05; back after a mistaken clock-out isn't Late again", async () => {
    const { staffA, shift, clockIn, clockOut } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    vi.setSystemTime(at(MON, "07:05"));
    const first = await clockIn(staffA);
    expect(first.late).toBe(true);
    await clockOut(staffA, first.punchId);
    vi.setSystemTime(at(MON, "09:00"));
    expect((await clockIn(staffA)).late).toBe(false);
  });

  test("back-to-back: at 2:50 PM the 3 PM shift wins", async () => {
    const { staffA, shift, clockIn } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    const second = await shift(staffA, MON, "15:00", "23:00");
    vi.setSystemTime(at(MON, "14:50"));
    expect((await clockIn(staffA)).shiftId).toBe(second);
  });

  test("cancels the caller's own pending drop on the shift, with no notice", async () => {
    const { t, staffA, orgId, shift, clockIn, noticesOf } = await setup();
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const dropId = await staffA.client.mutation(api.shiftRequests.drop, {
      orgId,
      shiftId,
    });
    const before = (await noticesOf(staffA.memberId)).length;
    await clockIn(staffA);
    expect(
      await t.run(async (ctx) => ctx.db.get("shiftRequests", dropId)),
    ).toMatchObject({ status: "cancelled" });
    const [audit] = await auditRows(t, orgId, "shiftRequests.cancel");
    expect(audit.after).toMatchObject({ via: "punches.clockIn" });
    expect((await noticesOf(staffA.memberId)).length).toBe(before);
  });

  test("a second clock-in is refused, naming the home", async () => {
    const { staffA, shift, clockIn } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    await clockIn(staffA);
    await expect(clockIn(staffA)).rejects.toThrow(
      "You're already clocked in at Maple House since 6:50 AM.",
    );
  });

  test("unscheduled: at the picked home, checked at +12 h; a candidate there ties", async () => {
    const { staffA, bea, oakId, shift, clockIn, checks } = await setup();
    const result = await clockIn(staffA, oakId);
    expect(result).toMatchObject({
      shiftId: null,
      homeName: "Oak House",
      late: false,
    });
    expect((await checks()).map((c) => c.scheduledTime)).toEqual([
      result.clockInAt + 12 * HOUR,
    ]);
    const oakShift = await shift(bea, MON, "07:00", "15:00", oakId);
    expect((await clockIn(bea, oakId)).shiftId).toBe(oakShift);
  });

  test("a shift elsewhere doesn't tie an unscheduled clock-in; archived and other-org homes refused", async () => {
    const { t, staffA, bea, orgB, oakId, shift, clockIn } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    expect((await clockIn(staffA, oakId)).shiftId).toBeNull();
    await t.run(async (ctx) =>
      ctx.db.patch("homes", oakId, { archivedAt: Date.now() }),
    );
    await expectError(clockIn(bea, oakId), "CONFLICT", "homeId");
    await expectError(clockIn(bea, orgB.homeId), "NOT_FOUND", "homeId");
  });

  test("deactivated → FORBIDDEN; a suspended org → ORG_INACTIVE", async () => {
    const { t, staffA, bea, orgId, oakId, clockIn } = await setup();
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    await expectCode(clockIn(staffA, oakId), "FORBIDDEN");
    await t.run(async (ctx) =>
      ctx.db.patch("orgs", orgId, { status: "suspended" }),
    );
    await expectCode(clockIn(bea, oakId), "ORG_INACTIVE");
  });
});

describe("clockOut and reportLeftAt", () => {
  test("own punch only; double clock-out and a 5-day-old clock-in refused", async () => {
    const { staffA, bea, oakId, clockIn, clockOut, punch } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    await expectCode(clockOut(bea, punchId), "NOT_FOUND");
    vi.setSystemTime(NOW + 2 * HOUR);
    expect(await clockOut(staffA, punchId)).toEqual({
      clockOutAt: NOW + 2 * HOUR,
    });
    expect(await punch(punchId)).toMatchObject({
      status: "closed",
      clockOutSource: "clock",
    });
    await expectCode(clockOut(staffA, punchId), "CONFLICT");

    const old = await clockIn(bea, oakId);
    vi.setSystemTime(NOW + 6 * 24 * HOUR);
    await expectCode(clockOut(bea, old.punchId), "CONFLICT");
  });

  test("clocking out a flagged punch keeps reviewNeeded", async () => {
    const { staffA, oakId, clockIn, clockOut, check, punch } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(punchId);
    await clockOut(staffA, punchId);
    expect(await punch(punchId)).toMatchObject({
      status: "closed",
      reviewNeeded: true,
      clockOutSource: "clock",
    });
  });

  test("reportLeftAt closes at the reported time for review; bad times and others' punches refused", async () => {
    const { t, staffA, bea, orgId, oakId, clockIn, punch } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 10 * HOUR);
    const report = (who: SeededMember, leftAt: number) =>
      who.client.mutation(api.punches.reportLeftAt, { orgId, punchId, leftAt });
    await expectError(report(staffA, NOW - MIN), "VALIDATION", "leftAt");
    await expectError(report(staffA, NOW + 11 * HOUR), "VALIDATION", "leftAt");
    await expectCode(report(bea, NOW + HOUR), "NOT_FOUND");
    await report(staffA, NOW + 8 * HOUR);
    expect(await punch(punchId)).toMatchObject({
      status: "closed",
      clockOutAt: NOW + 8 * HOUR,
      clockOutSource: "reported",
      reviewNeeded: true,
    });
    await expectCode(report(staffA, NOW + 9 * HOUR), "CONFLICT");
    expect(await auditRows(t, orgId, "punches.reportLeftAt")).toHaveLength(1);
  });
});

describe("checkMissedClockOut", () => {
  test("flags at due, audits as the member, tells the person (emailed) and other admins (in-app)", async () => {
    const {
      t,
      orgA,
      staffA,
      bea,
      orgId,
      shift,
      clockIn,
      check,
      punch,
      noticesOf,
    } = await setup();
    await addStaff(t, orgId, "Cy");
    await shift(staffA, MON, "07:00", "15:00");
    const { punchId } = await clockIn(staffA);
    // Too early: nothing.
    await check(punchId);
    expect((await punch(punchId))?.missedClockOutAt).toBeUndefined();

    vi.setSystemTime(at(MON, "15:30"));
    await check(punchId);
    expect(await punch(punchId)).toMatchObject({
      status: "open",
      missedClockOutAt: at(MON, "15:30"),
      reviewNeeded: true,
    });
    const [audit] = await auditRows(t, orgId, "punches.flagMissedClockOut");
    expect(audit.actorId).toBe(staffA.memberId);
    expect(audit.after).toMatchObject({ via: "punches.checkMissedClockOut" });

    expect(await noticesOf(staffA.memberId)).toMatchObject([
      { kind: "missedClockOut", punchId },
    ]);
    expect(await noticesOf(orgA.admin.memberId)).toMatchObject([
      {
        kind: "missedClockOutAlert",
        subjectId: staffA.memberId,
        shiftEndsAt: at(MON, "15:00"),
      },
    ]);
    expect(await noticesOf(bea.memberId)).toEqual([]);

    const list = await staffA.client.query(api.notifications.list, { orgId });
    expect(list[0]).toMatchObject({
      kind: "missedClockOut",
      body: "You're still clocked in at Maple House since Mon 6:50 AM. Clock out, or tell us when you left.",
      href: "/org-a/dash",
      weekDate: MON,
    });
    expect(list[0]).not.toHaveProperty("opens");
    const adminList = await orgA.admin.client.query(api.notifications.list, {
      orgId,
    });
    expect(adminList[0]).toMatchObject({
      body: "StaffA is still clocked in at Maple House since Mon 6:50 AM (shift ended 3:00 PM).",
      href: "/org-a/dash/requests",
    });

    await runEmails(t);
    expect(sent.map((e) => e.subject)).toEqual([
      "You're still clocked in at Maple House",
    ]);
    expect(sent[0].text).toContain("http://localhost:3000/org-a/dash");

    // Already flagged: no second flag or notice.
    await check(punchId);
    expect(
      await auditRows(t, orgId, "punches.flagMissedClockOut"),
    ).toHaveLength(1);
  });

  test("an admin who forgot gets exactly one notice; a deactivated person, none", async () => {
    const { t, orgA, staffA, oakId, clockIn, check, noticesOf } = await setup();
    const adminPunch = await clockIn(orgA.admin, oakId);
    const staffPunch = await clockIn(staffA, oakId);
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(adminPunch.punchId);
    await check(staffPunch.punchId);
    expect(
      (await noticesOf(orgA.admin.memberId)).map((n) => n.kind).sort(),
    ).toEqual(["missedClockOut", "missedClockOutAlert"]);
    expect(
      (await noticesOf(orgA.admin.memberId)).filter(
        (n) => n.kind === "missedClockOutAlert",
      ),
    ).toMatchObject([{ subjectId: staffA.memberId }]);
    expect(await noticesOf(staffA.memberId)).toEqual([]);
  });

  test("a closed punch is left alone; the email is skipped when the punch closed before sending", async () => {
    const { t, staffA, oakId, clockIn, clockOut, check, punch } = await setup();
    const closed = await clockIn(staffA, oakId);
    await clockOut(staffA, closed.punchId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(closed.punchId);
    expect((await punch(closed.punchId))?.missedClockOutAt).toBeUndefined();

    const open = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 26 * HOUR);
    await check(open.punchId);
    await clockOut(staffA, open.punchId);
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("a suspended org: the check still flags, its email is skipped; a deactivated person can't report a time", async () => {
    const { t, staffA, orgId, oakId, clockIn, check, punch } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    await t.run(async (ctx) =>
      ctx.db.patch("orgs", orgId, { status: "suspended" }),
    );
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(punchId);
    expect((await punch(punchId))?.reviewNeeded).toBe(true);
    await runEmails(t);
    expect(sent).toEqual([]);
    await t.run(async (ctx) =>
      ctx.db.patch("orgs", orgId, { status: "approved" }),
    );
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    await expectCode(
      staffA.client.mutation(api.punches.reportLeftAt, {
        orgId,
        punchId,
        leftAt: NOW + HOUR,
      }),
      "FORBIDDEN",
    );
  });

  test("a shift extended after clock-in re-schedules the check; shortened schedules an earlier one", async () => {
    const { orgA, staffA, orgId, shift, clockIn, check, punch, checks } =
      await setup();
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const { punchId } = await clockIn(staffA);
    const edit = (endTime: string) =>
      orgA.admin.client.mutation(api.shifts.update, {
        orgId,
        shiftId,
        homeId: orgA.homeId,
        date: MON,
        startTime: "07:00",
        endTime,
        memberId: staffA.memberId,
      });
    await edit("19:00");
    vi.setSystemTime(at(MON, "15:30"));
    await check(punchId);
    expect((await punch(punchId))?.missedClockOutAt).toBeUndefined();
    expect((await checks()).map((c) => c.scheduledTime)).toContain(
      at(MON, "19:30"),
    );

    await edit("13:00");
    expect((await checks()).map((c) => c.scheduledTime)).toContain(
      at(MON, "13:30"),
    );
  });
});

describe("derived past due (no job yet)", () => {
  test("whoIsOn, myClock and needsReview show a past-due punch before any check runs", async () => {
    const { orgA, staffA, orgId, shift, clockIn } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    const { punchId } = await clockIn(staffA);
    const later = at(MON, "16:00");
    const who = await orgA.admin.client.query(api.punches.whoIsOn, {
      orgId,
      homeId: orgA.homeId,
      now: later,
    });
    expect(who.rows).toMatchObject([
      { memberId: staffA.memberId, state: "missedClockOut" },
    ]);
    expect(who.shiftRunningNobodyIn).toBe(false);
    const mine = await staffA.client.query(api.punches.myClock, {
      orgId,
      now: later,
    });
    expect(mine.open).toMatchObject({ punchId, due: at(MON, "15:30") });
    const review = await orgA.admin.client.query(api.punches.needsReview, {
      orgId,
      now: later,
    });
    expect(review.items).toMatchObject([
      { punchId, state: "open", missed: true, pastDue: true },
    ]);
  });
});

describe("guards (§6)", () => {
  test("a punched shift can't be deleted, reassigned or moved home; time edits must keep overlapping", async () => {
    const { t, orgA, staffA, bea, orgId, oakId, shift, clockIn } =
      await setup();
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    await clockIn(staffA);
    await expectCode(
      orgA.admin.client.mutation(api.shifts.remove, { orgId, shiftId }),
      "CONFLICT",
    );
    const update = (change: {
      memberId?: Id<"members">;
      homeId?: Id<"homes">;
      date?: string;
      startTime?: string;
    }) =>
      orgA.admin.client.mutation(api.shifts.update, {
        orgId,
        shiftId,
        homeId: change.homeId ?? orgA.homeId,
        date: change.date ?? MON,
        startTime: change.startTime ?? "07:00",
        endTime: "15:00",
        memberId: change.memberId ?? staffA.memberId,
      });
    await expectError(
      update({ memberId: bea.memberId }),
      "CONFLICT",
      "memberId",
    );
    await expectError(update({ homeId: oakId }), "CONFLICT", "homeId");
    await update({ startTime: "06:00" });
    await expectError(update({ date: TUE }), "CONFLICT", "startTime");
    // Last line of defence.
    const doc = (await t.run(async (ctx) => ctx.db.get("shifts", shiftId)))!;
    await expect(
      t.run(async (ctx) =>
        unassignShift(
          { ...ctx, orgId, member: { _id: orgA.admin.memberId } },
          doc,
          {},
          false,
        ),
      ),
    ).rejects.toThrow();
  });

  test("drop request and drop approval refuse a punched shift", async () => {
    const { t, orgA, staffA, orgId, shift } = await setup();
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const dropId = await staffA.client.mutation(api.shiftRequests.drop, {
      orgId,
      shiftId,
    });
    // The race backstop: punched while the drop is still pending.
    await t.run(async (ctx) =>
      ctx.db.patch("shifts", shiftId, { hasPunches: true }),
    );
    await expectCode(
      orgA.admin.client.mutation(api.shiftRequests.approve, {
        orgId,
        requestId: dropId,
      }),
      "CONFLICT",
    );
    await t.run(async (ctx) =>
      ctx.db.patch("shiftRequests", dropId, { status: "cancelled" }),
    );
    await expectCode(
      staffA.client.mutation(api.shiftRequests.drop, { orgId, shiftId }),
      "CONFLICT",
    );
  });

  test("deactivation skips the early-clocked-in shift, pages past it, and flags the open punch silently", async () => {
    const {
      t,
      orgA,
      staffA,
      orgId,
      shift,
      clockIn,
      getShift,
      punch,
      noticesOf,
    } = await setup();
    const punched = await shift(staffA, MON, "07:00", "15:00");
    const later = await shift(staffA, TUE, "07:00", "15:00");
    const { punchId } = await clockIn(staffA);
    const result = await orgA.admin.client.mutation(api.members.deactivate, {
      orgId,
      memberId: staffA.memberId,
    });
    expect(result).toEqual({ openedShifts: 1, more: false });
    expect((await getShift(punched))?.memberId).toBe(staffA.memberId);
    expect((await getShift(later))?.memberId).toBeUndefined();
    const flagged = await punch(punchId);
    expect(flagged).toMatchObject({ status: "open", reviewNeeded: true });
    expect(flagged!.missedClockOutAt! - NOW).toBeLessThan(1000);
    const [flag] = await auditRows(t, orgId, "punches.flagMissedClockOut");
    expect(flag).toMatchObject({
      actorId: staffA.memberId,
      after: { via: "members.deactivate" },
    });
    expect(
      (await noticesOf(orgA.admin.memberId)).filter((n) =>
        n.kind.startsWith("missed"),
      ),
    ).toEqual([]);
    const open = await orgA.admin.client.query(api.punches.openOf, {
      orgId,
      memberId: staffA.memberId,
    });
    expect(open).toMatchObject({ punchId, homeName: "Maple House" });
  });

  test("the deactivation cursor pages past a punched shift; a job queued without `after` still finishes", async () => {
    const { t, orgA, staffA, bea, orgId } = await setup();
    const insertShifts = (
      memberId: Id<"members">,
      count: number,
      punchedFirst: boolean,
    ) =>
      t.run(async (ctx) => {
        for (let i = 0; i < count; i++) {
          await ctx.db.insert("shifts", {
            orgId,
            homeId: orgA.homeId,
            memberId,
            startsAt: NOW + (i + 1) * HOUR,
            endsAt: NOW + (i + 1) * HOUR + 30 * MIN,
            status: "draft",
            createdBy: orgA.admin.memberId,
            updatedAt: NOW,
            ...(punchedFirst && i === 0 ? { hasPunches: true as const } : {}),
          });
        }
      });
    const remaining = (memberId: Id<"members">) =>
      t.run(async (ctx) =>
        ctx.db
          .query("shifts")
          .withIndex("by_memberId_and_startsAt", (q) =>
            q.eq("memberId", memberId),
          )
          .take(300),
      );
    await insertShifts(staffA.memberId, 205, true);
    const result = await orgA.admin.client.mutation(api.members.deactivate, {
      orgId,
      memberId: staffA.memberId,
    });
    expect(result).toEqual({ openedShifts: 199, more: true });
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect((await remaining(staffA.memberId)).map((s) => s.hasPunches)).toEqual(
      [true],
    );

    // A job queued by the pre-8a code (no `after`).
    await insertShifts(bea.memberId, 3, false);
    await t.run(async (ctx) =>
      ctx.db.patch("members", bea.memberId, { status: "deactivated" }),
    );
    await t.mutation(internal.members.openShiftsOfDeactivated, {
      orgId,
      memberId: bea.memberId,
      actorId: orgA.admin.memberId,
      since: NOW,
    });
    expect(await remaining(bea.memberId)).toEqual([]);
  });

  test("time-off approval keeps a punched shift (kept count); a clock-in since the preview is CONFLICT", async () => {
    const { orgA, staffA, bea, orgId, shift, clockIn } = await setup();
    const punched = await shift(staffA, MON, "07:00", "15:00");
    await clockIn(staffA);
    const ask = (who: SeededMember) =>
      who.client.mutation(api.timeOff.request, {
        orgId,
        allDay: true,
        startDate: MON,
        endDate: MON,
      });
    const mineId = await ask(staffA);
    const preview = await orgA.admin.client.query(api.timeOff.approvePreview, {
      orgId,
      timeOffId: mineId,
      now: Date.now(),
    });
    expect(preview.shifts).toEqual([]);
    expect(preview.clockedInShifts.map((s) => s._id)).toEqual([punched]);
    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    expect(inbox.items.find((i) => i.type === "timeOff")).toMatchObject({
      affectedShiftCount: 0,
    });
    expect(
      await orgA.admin.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: mineId,
        expectedShiftIds: [],
      }),
    ).toEqual({ openedShifts: 0, keptShifts: 1, cancelledClaims: 0 });

    // Bea's shift starts at 7:00; she asks, the admin previews, she clocks in early.
    const beaShift = await shift(bea, MON, "07:00", "15:00", orgA.homeId);
    const beaReq = await ask(bea);
    const beaPreview = await orgA.admin.client.query(
      api.timeOff.approvePreview,
      {
        orgId,
        timeOffId: beaReq,
        now: Date.now(),
      },
    );
    expect(beaPreview.shifts.map((s) => s._id)).toEqual([beaShift]);
    await clockIn(bea);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: beaReq,
        expectedShiftIds: [beaShift],
      }),
      "CONFLICT",
    );
  });

  test("archive is refused while someone is clocked in there, unscheduled included", async () => {
    const { staffA, orgA, orgId, oakId, clockIn, clockOut } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    await expectCode(
      orgA.admin.client.mutation(api.homes.archive, { orgId, homeId: oakId }),
      "CONFLICT",
    );
    await clockOut(staffA, punchId);
    await orgA.admin.client.mutation(api.homes.archive, {
      orgId,
      homeId: oakId,
    });
  });
});

describe("whoIsOn", () => {
  test("each state, clocked in elsewhere, nobody-in red, a 4-day shift; staff FORBIDDEN", async () => {
    const { t, orgA, staffA, bea, orgId, oakId, shift, clockIn } =
      await setup();
    const cy = await addStaff(t, orgId, "Cy");
    const dee = await addStaff(t, orgId, "Dee");
    await shift(staffA, MON, "07:00", "15:00");
    await clockIn(staffA);
    await clockIn(bea, orgA.homeId);
    // Cy's 4-day stay started yesterday; Cy isn't clocked in.
    await t.run(async (ctx) =>
      ctx.db.insert("shifts", {
        orgId,
        homeId: orgA.homeId,
        memberId: cy.memberId,
        startsAt: NOW - 20 * HOUR,
        endsAt: NOW + 3 * 24 * HOUR,
        status: "published",
        createdBy: orgA.admin.memberId,
        updatedAt: NOW,
      }),
    );
    // Dee is scheduled here but clocked in (unscheduled) at Oak.
    await shift(dee, MON, "06:00", "14:00", orgA.homeId);
    await clockIn(dee, oakId);
    // Eve's shift here started at 5:50 and she isn't clocked in anywhere.
    const eve = await addStaff(t, orgId, "Eve");
    await t.run(async (ctx) =>
      ctx.db.insert("shifts", {
        orgId,
        homeId: orgA.homeId,
        memberId: eve.memberId,
        startsAt: NOW - HOUR,
        endsAt: NOW + 7 * HOUR,
        status: "published",
        createdBy: orgA.admin.memberId,
        updatedAt: NOW,
      }),
    );

    const who = await orgA.admin.client.query(api.punches.whoIsOn, {
      orgId,
      homeId: orgA.homeId,
      now: Date.now(),
    });
    expect(who.rows.map((r) => [r.name, r.state, r.elsewhereHomeName])).toEqual(
      [
        ["Cy", "notClockedIn", null],
        ["Eve", "notClockedIn", null],
        ["Dee", "notClockedIn", "Oak House"],
        ["StaffA", "clockedIn", null],
        ["Bea", "unscheduled", null],
      ],
    );
    expect(who.shiftRunningNobodyIn).toBe(false);

    // Later the only open punches are past due: nobody counts as in.
    const late = await orgA.admin.client.query(api.punches.whoIsOn, {
      orgId,
      homeId: orgA.homeId,
      now: Date.now() + 13 * HOUR,
    });
    expect(late.shiftRunningNobodyIn).toBe(true);
    await expectCode(
      staffA.client.query(api.punches.whoIsOn, {
        orgId,
        homeId: orgA.homeId,
        now: NOW,
      }),
      "FORBIDDEN",
    );
  });
});

describe("Clock-outs to check, setClockOut and confirm", () => {
  test("the group lists flagged, reported and clocked-out-late punches oldest first; pendingCount counts them", async () => {
    const { orgA, staffA, bea, orgId, oakId, clockIn, clockOut, check } =
      await setup();
    const a = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + MIN);
    const b = await clockIn(bea, oakId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(a.punchId);
    await check(b.punchId);
    await clockOut(bea, b.punchId);
    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    expect(
      inbox.clockOutsToCheck.items.map((i) => [i.punchId, i.state]),
    ).toEqual([
      [a.punchId, "open"],
      [b.punchId, "clockedOutLate"],
    ]);
    expect(inbox.clockOutsToCheck.truncated).toBe(false);
    expect(
      await orgA.admin.client.query(api.requests.pendingCount, { orgId }),
    ).toEqual({ count: 2, more: false });
    await expectCode(
      staffA.client.query(api.punches.needsReview, { orgId, now: NOW }),
      "FORBIDDEN",
    );
  });

  test("setClockOut: note required, edits entry, reviewNeeded cleared, audit without the note", async () => {
    const { t, orgA, staffA, orgId, oakId, clockIn, check, punch } =
      await setup();
    const { punchId, clockInAt } = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(punchId);
    const set = (
      note: string,
      clockOutAt = NOW + 8 * HOUR,
      expectedClockOutAt?: number,
    ) =>
      orgA.admin.client.mutation(api.punches.setClockOut, {
        orgId,
        punchId,
        clockOutAt,
        note,
        ...(expectedClockOutAt === undefined ? {} : { expectedClockOutAt }),
      });
    await expectError(set("   "), "VALIDATION", "note");
    await expectError(set("x".repeat(201)), "VALIDATION", "note");
    await expectError(set(NOTE, NOW - MIN), "VALIDATION", "clockOutAt");
    await expectCode(
      staffA.client.mutation(api.punches.setClockOut, {
        orgId,
        punchId,
        clockOutAt: NOW + HOUR,
        note: "x",
      }),
      "FORBIDDEN",
    );
    await set(NOTE);
    const row = await punch(punchId);
    expect(row).toMatchObject({
      status: "closed",
      clockOutAt: NOW + 8 * HOUR,
      clockOutSource: "admin",
    });
    expect(row?.reviewNeeded).toBeUndefined();
    expect(row!.missedClockOutAt! - (NOW + 13 * HOUR)).toBeLessThan(1000);
    expect(row?.edits).toMatchObject([
      {
        action: "setClockOut",
        by: orgA.admin.memberId,
        note: NOTE,
        before: { clockInAt },
      },
    ]);
    expect(row?.edits[0].before?.clockOutAt).toBeUndefined();
    const [audit] = await auditRows(t, orgId, "punches.setClockOut");
    expect(audit.after).toMatchObject({ hasNote: true, reviewNeeded: false });
    expect(JSON.stringify(audit)).not.toContain("Jane");
    // Closed now: Set clock-out again is a stale screen.
    await expectCode(set(NOTE), "CONFLICT");
  });

  test("setClockOut refuses an overlap with a later punch, ignoring voided ones", async () => {
    const { t, orgA, staffA, orgId, oakId, clockIn, punch } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    // A later punch (inserted directly: the open punch would block clock-in).
    const laterId = await t.run(async (ctx) =>
      ctx.db.insert("punches", {
        orgId,
        memberId: staffA.memberId,
        homeId: oakId,
        status: "closed",
        clockInAt: NOW + 4 * HOUR,
        clockOutAt: NOW + 5 * HOUR,
        source: "clock",
        edits: [],
      }),
    );
    vi.setSystemTime(NOW + 6 * HOUR);
    const set = (clockOutAt: number) =>
      orgA.admin.client.mutation(api.punches.setClockOut, {
        orgId,
        punchId,
        clockOutAt,
        note: "Left at shift end",
      });
    await expectError(set(NOW + 4 * HOUR + MIN), "CONFLICT", "clockOutAt");
    await t.run(async (ctx) =>
      ctx.db.patch("punches", laterId, { status: "voided" }),
    );
    await set(NOW + 4 * HOUR + MIN);
    expect((await punch(punchId))?.status).toBe("closed");
  });

  test("confirm and Change clock-out: stale expected → CONFLICT; works for a deactivated member", async () => {
    const { t, orgA, staffA, orgId, oakId, clockIn, punch } = await setup();
    const { punchId, clockInAt } = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 9 * HOUR);
    await staffA.client.mutation(api.punches.reportLeftAt, {
      orgId,
      punchId,
      leftAt: NOW + 8 * HOUR,
    });
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    const confirm = (clockOutAt: number) =>
      orgA.admin.client.mutation(api.punches.confirm, {
        orgId,
        punchId,
        expected: { clockInAt, clockOutAt },
        note: "Confirmed with staff",
      });
    await expectCode(confirm(NOW + 7 * HOUR), "CONFLICT");
    // Change clock-out from the Check dialog.
    const change = (clockOutAt: number, expectedOut: number) =>
      orgA.admin.client.mutation(api.punches.changeClockOut, {
        orgId,
        punchId,
        expected: { clockInAt, clockOutAt: expectedOut },
        clockOutAt,
        note: "Relief arrived late",
      });
    await expectError(
      change(NOW + 8 * HOUR, NOW + 8 * HOUR),
      "VALIDATION",
      "clockOutAt",
    );
    await expectCode(
      change(NOW + 8 * HOUR + 30 * MIN, NOW + 7 * HOUR),
      "CONFLICT",
    );
    await change(NOW + 8 * HOUR + 30 * MIN, NOW + 8 * HOUR);
    const row = await punch(punchId);
    expect(row?.edits.map((e) => e.action)).toEqual(["edit"]);
    expect(row?.clockOutSource).toBe("admin");
    expect(await auditRows(t, orgId, "punches.edit")).toHaveLength(1);
    expect(await auditRows(t, orgId, "punches.setClockOut")).toHaveLength(0);
    expect(row?.reviewNeeded).toBeUndefined();
    // Checked already: confirm has nothing to do.
    await expectCode(confirm(NOW + 8 * HOUR + 30 * MIN), "CONFLICT");

    // A fresh reported punch confirmed as is.
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "active" }),
    );
    const second = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 11 * HOUR);
    await staffA.client.mutation(api.punches.reportLeftAt, {
      orgId,
      punchId: second.punchId,
      leftAt: NOW + 10 * HOUR,
    });
    await orgA.admin.client.mutation(api.punches.confirm, {
      orgId,
      punchId: second.punchId,
      expected: { clockInAt: second.clockInAt, clockOutAt: NOW + 10 * HOUR },
      note: "Confirmed with staff",
    });
    expect(await punch(second.punchId)).toMatchObject({
      clockOutAt: NOW + 10 * HOUR,
      clockOutSource: "reported",
    });
    expect((await punch(second.punchId))?.edits.map((e) => e.action)).toEqual([
      "confirm",
    ]);
  });
});

describe("mine, list, openOf", () => {
  test("Late marks only the shift's earliest punch, not the one after a break", async () => {
    const { orgA, staffA, orgId, shift, clockIn, clockOut } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    vi.setSystemTime(at(MON, "07:10"));
    const first = await clockIn(staffA);
    vi.setSystemTime(at(MON, "09:00"));
    await clockOut(staffA, first.punchId);
    vi.setSystemTime(at(MON, "09:30"));
    const second = await clockIn(staffA);
    const mine = await staffA.client.query(api.punches.mine, {
      orgId,
      date: MON,
    });
    expect(mine.rows.map((r) => [r._id, r.late])).toEqual([
      [first.punchId, true],
      [second.punchId, false],
    ]);
    const list = await orgA.admin.client.query(api.punches.list, {
      orgId,
      homeId: orgA.homeId,
      date: MON,
    });
    expect(list.rows.map((r) => r.late)).toEqual([true, false]);
  });

  test("editCapReached: true once non-void edits reach MAX_PUNCH_EDITS (voids don't count)", async () => {
    const { t, staffA, orgA, orgId, shift, clockIn, clockOut } = await setup();
    await shift(staffA, MON, "07:00", "15:00");
    vi.setSystemTime(at(MON, "07:00"));
    const { punchId } = await clockIn(staffA);
    vi.setSystemTime(at(MON, "15:00"));
    await clockOut(staffA, punchId);
    const capOf = async () =>
      (await staffA.client.query(api.punches.mine, { orgId, date: MON })).rows.find((r) => r._id === punchId)
        ?.editCapReached;
    const entry = (action: "edit" | "void") => ({
      at: Date.now(),
      by: orgA.admin.memberId,
      action,
      before: null,
      note: "x",
    });
    const setEdits = (edits: ReturnType<typeof entry>[]) =>
      t.run(async (ctx) => ctx.db.patch("punches", punchId, { edits }));
    expect(await capOf()).toBe(false);
    await setEdits([...Array(19).fill(entry("edit")), entry("void")]);
    expect(await capOf()).toBe(false);
    await setEdits(Array(20).fill(entry("edit")));
    expect(await capOf()).toBe(true);
  });

  test("a punch across the week boundary counts once: each week gets its own part", async () => {
    const { t, staffA, orgId, orgA } = await setup();
    const sat = at("2026-12-19", "22:00");
    const sun = at("2026-12-20", "06:00");
    vi.setSystemTime(at("2026-12-20", "08:00"));
    await t.run(async (ctx) =>
      ctx.db.insert("punches", {
        orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
        status: "closed",
        clockInAt: sat,
        clockOutAt: sun,
        source: "clock",
        clockOutSource: "clock",
        edits: [],
      }),
    );
    const before = await staffA.client.query(api.punches.mine, {
      orgId,
      date: "2026-12-19",
    });
    const after = await staffA.client.query(api.punches.mine, {
      orgId,
      date: "2026-12-20",
    });
    expect(before.totalMs).toBe(at("2026-12-20", "00:00") - sat);
    expect(after.totalMs).toBe(sun - at("2026-12-20", "00:00"));
    expect(after.rows).toHaveLength(1);
    // The admin list of the later week carries it in too.
    const list = await orgA.admin.client.query(api.punches.list, {
      orgId,
      homeId: orgA.homeId,
      date: "2026-12-20",
    });
    expect(list.rows.map((r) => r.clockInAt)).toEqual([sat]);
  });

  test("My hours: the week's punches with labels and a total, never edits or notes", async () => {
    const { orgA, staffA, orgId, shift, clockIn, clockOut } = await setup();
    await shift(staffA, MON, "06:30", "15:00");
    const { punchId, clockInAt } = await clockIn(staffA);
    vi.setSystemTime(at(MON, "15:00"));
    await clockOut(staffA, punchId);
    const mine = await staffA.client.query(api.punches.mine, {
      orgId,
      date: TUE,
    });
    expect(mine.weekStartDate).toBe("2026-12-13");
    expect(mine.rows).toMatchObject([
      {
        _id: punchId,
        homeName: "Maple House",
        late: true,
        unscheduled: false,
        status: "closed",
        due: null,
      },
    ]);
    expect(mine.totalMs).toBe(at(MON, "15:00") - clockInAt);
    expect(JSON.stringify(mine)).not.toContain("edits");
    const list = await orgA.admin.client.query(api.punches.list, {
      orgId,
      homeId: orgA.homeId,
      date: MON,
    });
    expect(list.rows).toMatchObject([
      { _id: punchId, name: "StaffA", late: true },
    ]);
    await expectCode(
      staffA.client.query(api.punches.list, {
        orgId,
        homeId: orgA.homeId,
        date: MON,
      }),
      "FORBIDDEN",
    );
  });

  test("openOf: admin only; null when not clocked in", async () => {
    const { orgA, staffA, orgId } = await setup();
    expect(
      await orgA.admin.client.query(api.punches.openOf, {
        orgId,
        memberId: staffA.memberId,
      }),
    ).toBeNull();
    await expectCode(
      staffA.client.query(api.punches.openOf, {
        orgId,
        memberId: staffA.memberId,
      }),
      "FORBIDDEN",
    );
  });
});

describe("privacy and retention", () => {
  test("after a full flow no audit or notification row holds the note", async () => {
    const { t, orgA, staffA, orgId, oakId, clockIn, check } = await setup();
    const { punchId } = await clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(punchId);
    await orgA.admin.client.mutation(api.punches.setClockOut, {
      orgId,
      punchId,
      clockOutAt: NOW + 8 * HOUR,
      note: NOTE,
    });
    const everything = await t.run(async (ctx) => ({
      audit: await ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(200),
      notices: await ctx.db
        .query("notifications")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(200),
    }));
    expect(JSON.stringify(everything)).not.toContain("Jane");
    const staffViews = JSON.stringify([
      await staffA.client.query(api.punches.mine, { orgId, date: MON }),
      await staffA.client.query(api.punches.myClock, {
        orgId,
        now: Date.now(),
      }),
      await staffA.client.query(api.notifications.list, { orgId }),
    ]);
    expect(staffViews).not.toContain("Jane");
    expect(staffViews).not.toContain("edits");
  });

  test("no code under convex/ deletes a punch (either delete form)", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (name === "_generated" || name === "node_modules") continue;
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts") && !path.endsWith(".test.ts"))
          files.push(path);
      }
    };
    walk(__dirname);
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (/ctx\.db\.delete\(\s*["']punch(es|Corrections)["']/.test(source))
        offenders.push(file);
      const punchFile =
        /[\\/](punches|punchCorrections)\.ts$|[\\/]lib[\\/]punch[^\\/]*\.ts$/.test(
          file,
        );
      for (const match of source.matchAll(/ctx\.db\.delete\(([^,)]*)\)/g)) {
        if (punchFile || /punch|correction/i.test(match[1]))
          offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(files.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });
});

// --- Step 8b: edit, add, void, get, fix requests ---

// A closed punch for `who` at Oak (unscheduled): in now, out `hours` later,
// leaving the clock there.
async function closedPunch(
  s: Awaited<ReturnType<typeof setup>>,
  who: SeededMember,
  hours: number,
) {
  const { punchId, clockInAt } = await s.clockIn(who, s.oakId);
  vi.setSystemTime(Date.now() + hours * HOUR);
  const { clockOutAt } = await s.clockOut(who, punchId);
  return { punchId, clockInAt, clockOutAt };
}

describe("punches.edit", () => {
  test("changes times with a note: edits entry, audit without the note, the person told in-app only", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, oakId, punch, noticesOf } = s;
    const p = await closedPunch(s, staffA, 8);
    const edit = (over: {
      clockOutAt?: number;
      expectedOut?: number;
      note?: string;
    }) =>
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId: p.punchId,
        expected: {
          editsLength: 0,
          clockInAt: p.clockInAt,
          clockOutAt: over.expectedOut ?? p.clockOutAt,
        },
        clockInAt: p.clockInAt,
        clockOutAt: over.clockOutAt ?? p.clockOutAt,
        homeId: oakId,
        shiftId: null,
        note: over.note ?? NOTE,
      });
    await expectCode(
      edit({ clockOutAt: p.clockOutAt - HOUR, expectedOut: p.clockOutAt - 1 }),
      "CONFLICT",
    );
    await expectError(edit({}), "VALIDATION", undefined);
    await expectError(
      edit({ clockOutAt: p.clockOutAt - HOUR, note: " " }),
      "VALIDATION",
      "note",
    );
    await expectCode(
      staffA.client.mutation(api.punches.edit, {
        orgId,
        punchId: p.punchId,
        expected: {
          clockInAt: p.clockInAt,
          clockOutAt: p.clockOutAt,
          editsLength: 0,
        },
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt - HOUR,
        homeId: oakId,
        shiftId: null,
        note: "x",
      }),
      "FORBIDDEN",
    );
    await edit({ clockOutAt: p.clockOutAt - HOUR });
    const row = await punch(p.punchId);
    expect(row).toMatchObject({
      clockOutAt: p.clockOutAt - HOUR,
      clockOutSource: "admin",
    });
    expect(row?.edits).toMatchObject([
      {
        action: "edit",
        note: NOTE,
        before: { clockInAt: p.clockInAt, clockOutAt: p.clockOutAt },
      },
    ]);
    const [audit] = await auditRows(t, orgId, "punches.edit");
    expect(audit.after).toMatchObject({ hasNote: true });
    expect(JSON.stringify(audit)).not.toContain("Jane");
    expect(
      (await noticesOf(staffA.memberId)).filter(
        (n) => n.kind === "punchEdited",
      ),
    ).toMatchObject([
      {
        action: "edited",
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt - HOUR,
      },
    ]);
    const list = await staffA.client.query(api.notifications.list, { orgId });
    expect(list[0]).toMatchObject({
      kind: "punchEdited",
      title: "Hours changed",
      href: `/org-a/time?week=${MON}`,
    });
    expect(list[0]).not.toHaveProperty("opens");
    expect(JSON.stringify(list)).not.toContain("Jane");
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("overlap refused (an open punch reaches to infinity); a voided punch doesn't count", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, oakId } = s;
    const first = await closedPunch(s, staffA, 2);
    vi.setSystemTime(Date.now() + HOUR);
    const second = await closedPunch(s, staffA, 2);
    const stretch = (clockOutAt: number) =>
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId: first.punchId,
        expected: {
          clockInAt: first.clockInAt,
          clockOutAt: first.clockOutAt,
          editsLength: 0,
        },
        clockInAt: first.clockInAt,
        clockOutAt,
        homeId: oakId,
        shiftId: null,
        note: "Left at shift end",
      });
    await expect(stretch(second.clockInAt + MIN)).rejects.toThrow(
      /StaffA was clocked in at Oak House then/,
    );
    await orgA.admin.client.mutation(api.punches.voidPunch, {
      orgId,
      punchId: second.punchId,
      expected: {
        clockInAt: second.clockInAt,
        clockOutAt: second.clockOutAt,
        editsLength: 0,
      },
      note: "Clocked in by mistake",
    });
    vi.setSystemTime(Date.now() + HOUR);
    const open = await s.clockIn(staffA, oakId);
    vi.setSystemTime(Date.now() + HOUR);
    await expectCode(stretch(open.clockInAt + MIN), "CONFLICT");
    await stretch(second.clockInAt + MIN);
  });

  test("unlink clears hasPunches (the shift can then be deleted); relink sets it; bad links refused", async () => {
    const s = await setup();
    const { orgA, staffA, bea, orgId, shift, clockIn, clockOut, getShift } = s;
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const beaShift = await shift(bea, MON, "07:00", "15:00");
    const { punchId, clockInAt } = await clockIn(staffA);
    vi.setSystemTime(at(MON, "15:00"));
    const { clockOutAt } = await clockOut(staffA, punchId);
    let current = { clockInAt, clockOutAt, editsLength: 0 };
    const edit = async (change: {
      shiftId: Id<"shifts"> | null;
      clockInAt?: number;
      clockOutAt?: number;
    }) => {
      const next = {
        clockInAt: change.clockInAt ?? clockInAt,
        clockOutAt: change.clockOutAt ?? clockOutAt,
      };
      await orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected: current,
        ...next,
        homeId: orgA.homeId,
        shiftId: change.shiftId,
        note: "Relinked",
      });
      current = { ...next, editsLength: current.editsLength + 1 };
    };
    await expectError(edit({ shiftId: beaShift }), "VALIDATION", "shiftId");
    await expectError(
      edit({
        shiftId,
        clockInAt: at(MON, "01:00"),
        clockOutAt: at(MON, "02:00"),
      }),
      "VALIDATION",
      "clockInAt",
    );
    await edit({ shiftId: null });
    expect((await getShift(shiftId))?.hasPunches).toBeUndefined();
    await edit({ shiftId });
    expect((await getShift(shiftId))?.hasPunches).toBe(true);
    await edit({ shiftId: null });
    await orgA.admin.client.mutation(api.shifts.remove, { orgId, shiftId });
  });

  test("a closed punch can't be reopened; the 21st edit is refused but void still works; reviewNeeded cleared", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, oakId, punch, check } = s;
    const { punchId, clockInAt } = await s.clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(punchId);
    const clockOutAt = NOW + 8 * HOUR;
    await orgA.admin.client.mutation(api.punches.edit, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt: null, editsLength: 0 },
      clockInAt,
      clockOutAt,
      homeId: oakId,
      shiftId: null,
      note: "Forgot to clock out",
    });
    expect((await punch(punchId))?.reviewNeeded).toBeUndefined();
    await expectError(
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected: { clockInAt, clockOutAt, editsLength: 1 },
        clockInAt,
        homeId: oakId,
        shiftId: null,
        note: "Reopen",
      }),
      "VALIDATION",
      "clockOutAt",
    );
    await t.run(async (ctx) => {
      const row = (await ctx.db.get("punches", punchId))!;
      const filler = {
        at: NOW,
        by: orgA.admin.memberId,
        action: "edit" as const,
        before: null,
        note: "x",
      };
      await ctx.db.patch("punches", punchId, {
        edits: [...row.edits, ...Array(19).fill(filler)],
      });
    });
    await expect(
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected: { clockInAt, clockOutAt, editsLength: 20 },
        clockInAt,
        clockOutAt: clockOutAt - HOUR,
        homeId: oakId,
        shiftId: null,
        note: "One more",
      }),
    ).rejects.toThrow(/changed too many times/);
    await orgA.admin.client.mutation(api.punches.voidPunch, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt, editsLength: 20 },
      note: "Start over",
    });
    const voided = await orgA.admin.client.query(api.punches.get, {
      orgId,
      punchId,
    });
    expect(voided).toMatchObject({ status: "voided", editCount: 20 });
    expect(voided.history).toHaveLength(21);
  });
});

describe("punches.add", () => {
  test("a closed punch with Use scheduled times: linked, never reviewNeeded, told 'added'; deactivated allowed; overlap refused", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, shift, punch, getShift, noticesOf } = s;
    const shiftId = await shift(staffA, "2026-12-11", "07:00", "15:00");
    const add = () =>
      orgA.admin.client.mutation(api.punches.add, {
        orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
        shiftId,
        clockInAt: at("2026-12-11", "07:00"),
        clockOutAt: at("2026-12-11", "15:00"),
        note: "Forgot to clock in",
      });
    const { punchId } = await add();
    expect(await punch(punchId)).toMatchObject({
      status: "closed",
      source: "admin",
      clockOutSource: "admin",
      shiftId,
      edits: [{ action: "add", before: null, note: "Forgot to clock in" }],
    });
    expect((await punch(punchId))?.reviewNeeded).toBeUndefined();
    expect((await getShift(shiftId))?.hasPunches).toBe(true);
    expect(await noticesOf(staffA.memberId)).toMatchObject([
      { kind: "punchEdited", action: "added" },
    ]);
    expect(await auditRows(t, orgId, "punches.add")).toHaveLength(1);
    await expect(add()).rejects.toThrow(/was clocked in at Maple House then/);

    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    await orgA.admin.client.mutation(api.punches.add, {
      orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
      shiftId: null,
      clockInAt: at("2026-12-12", "07:00"),
      clockOutAt: at("2026-12-12", "09:00"),
      note: "Forgot to clock in",
    });
  });

  test("another org's member or home → NOT_FOUND; staff → FORBIDDEN", async () => {
    const { orgA, orgB, staffA, orgId } = await setup();
    const base = {
      orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
      shiftId: null,
      clockInAt: NOW - 3 * HOUR,
      clockOutAt: NOW - HOUR,
      note: "x",
    };
    await expectError(
      orgA.admin.client.mutation(api.punches.add, {
        ...base,
        memberId: orgB.admin.memberId,
      }),
      "NOT_FOUND",
      "memberId",
    );
    await expectError(
      orgA.admin.client.mutation(api.punches.add, {
        ...base,
        homeId: orgB.homeId,
      }),
      "NOT_FOUND",
      "homeId",
    );
    await expectCode(
      staffA.client.mutation(api.punches.add, base),
      "FORBIDDEN",
    );
  });
});

describe("punches.voidPunch", () => {
  test("an open punch voided: out of who's on, clock-in free again, shift unlinked (history keeps it), hasPunches cleared", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, shift, clockIn, punch, getShift, noticesOf } =
      s;
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const { punchId, clockInAt } = await clockIn(staffA);
    const voidIt = () =>
      orgA.admin.client.mutation(api.punches.voidPunch, {
        orgId,
        punchId,
        expected: { clockInAt, clockOutAt: null, editsLength: 0 },
        note: "Clocked in by mistake",
      });
    await voidIt();
    const row = await punch(punchId);
    expect(row).toMatchObject({
      status: "voided",
      voidedBy: orgA.admin.memberId,
    });
    expect(row?.shiftId).toBeUndefined();
    expect(row?.edits).toMatchObject([{ action: "void", before: { shiftId } }]);
    expect((await getShift(shiftId))?.hasPunches).toBeUndefined();
    vi.setSystemTime(at(MON, "07:30"));
    const who = await orgA.admin.client.query(api.punches.whoIsOn, {
      orgId,
      homeId: orgA.homeId,
      now: Date.now(),
    });
    expect(who.rows.map((r) => r.state)).toEqual(["notClockedIn"]);
    await expectCode(voidIt(), "CONFLICT");
    expect((await noticesOf(staffA.memberId)).map((n) => n.kind)).toEqual([
      "punchEdited",
    ]);
    expect((await clockIn(staffA)).shiftId).toBe(shiftId);
  });
});

describe("punches.get", () => {
  test("admin only: history newest first with names and notes, shift choices, the pending fix", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, shift } = s;
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const { punchId, clockInAt } = await s.clockIn(staffA);
    vi.setSystemTime(at(MON, "15:00"));
    const { clockOutAt } = await s.clockOut(staffA, punchId);
    await staffA.client.mutation(api.punchCorrections.request, {
      orgId,
      punchId,
      clockInAt: clockInAt - 10 * MIN,
      clockOutAt,
    });
    const got = await orgA.admin.client.query(api.punches.get, {
      orgId,
      punchId,
    });
    expect(got).toMatchObject({
      status: "closed",
      name: "StaffA",
      homeName: "Maple House",
      timezone: TZ,
      shiftId,
      editCount: 0,
      history: [],
      shiftChoices: [
        { shiftId, memberId: staffA.memberId, homeId: orgA.homeId },
      ],
      pendingFix: {
        requested: { clockInAt: clockInAt - 10 * MIN, clockOutAt },
      },
    });
    await orgA.admin.client.mutation(api.punches.edit, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt, editsLength: 0 },
      clockInAt,
      clockOutAt: clockOutAt - MIN,
      homeId: orgA.homeId,
      shiftId,
      note: "Relief arrived late",
    });
    const after = await orgA.admin.client.query(api.punches.get, {
      orgId,
      punchId,
    });
    expect(after.history).toMatchObject([
      { action: "edit", byName: "AdminA", note: "Relief arrived late" },
    ]);
    expect(after.pendingFix).toBeNull();
    await expectCode(
      staffA.client.query(api.punches.get, { orgId, punchId }),
      "FORBIDDEN",
    );
  });
});

describe("punchCorrections", () => {
  test("request: closed own punch only, not under review, one pending per punch, changed times; admins told without the reason", async () => {
    const s = await setup();
    const { t, orgA, staffA, bea, orgId, oakId, check, noticesOf } = s;
    const open = await s.clockIn(staffA, oakId);
    const ask = (
      who: SeededMember,
      punchId: Id<"punches">,
      clockInAt: number,
      clockOutAt: number,
      reason?: string,
    ) =>
      who.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId,
        clockInAt,
        clockOutAt,
        ...(reason === undefined ? {} : { reason }),
      });
    await expectCode(
      ask(staffA, open.punchId, open.clockInAt, open.clockInAt + HOUR),
      "CONFLICT",
    );
    vi.setSystemTime(NOW + 13 * HOUR);
    await check(open.punchId);
    await s.clockOut(staffA, open.punchId);
    const flagged = (await s.punch(open.punchId))!;
    await expect(
      ask(staffA, open.punchId, flagged.clockInAt, NOW + 8 * HOUR),
    ).rejects.toThrow("Your admin is already checking this one.");

    const p = await closedPunch(s, staffA, 4);
    await expectCode(
      ask(bea, p.punchId, p.clockInAt, p.clockOutAt - MIN),
      "NOT_FOUND",
    );
    await expectError(
      ask(staffA, p.punchId, p.clockInAt, p.clockOutAt),
      "VALIDATION",
      undefined,
    );
    await expectError(
      ask(staffA, p.punchId, p.clockInAt, p.clockOutAt - MIN, "x".repeat(201)),
      "VALIDATION",
      "reason",
    );
    const { correctionId } = await ask(
      staffA,
      p.punchId,
      p.clockInAt + 10 * MIN,
      p.clockOutAt,
      NOTE,
    );
    await expectCode(
      ask(staffA, p.punchId, p.clockInAt - 5 * MIN, p.clockOutAt),
      "CONFLICT",
    );
    expect(await noticesOf(orgA.admin.memberId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "correctionRequested", correctionId }),
      ]),
    );
    const adminList = await orgA.admin.client.query(api.notifications.list, {
      orgId,
    });
    expect(adminList[0]).toMatchObject({
      kind: "correctionRequested",
      body: "StaffA asked to fix their hours for Mon, Dec 14 at Oak House.",
      href: "/org-a/dash/requests",
    });
    const rows = await t.run(async (ctx) => ({
      audit: await ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(200),
      notices: await ctx.db
        .query("notifications")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(200),
    }));
    expect(JSON.stringify(rows)).not.toContain("Jane");
    const mine = await staffA.client.query(api.punchCorrections.mine, {
      orgId,
    });
    expect(mine.pending).toMatchObject([
      { _id: correctionId, status: "pending" },
    ]);
    expect(JSON.stringify(mine)).not.toContain("Jane");

    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    expect(inbox.hoursFixes).toMatchObject({
      items: [
        {
          _id: correctionId,
          requesterName: "StaffA",
          homeName: "Oak House",
          reason: NOTE,
          scheduled: null,
        },
      ],
      truncated: false,
    });
    // The flagged punch still waits in Clock-outs to check: 1 + 1.
    expect(
      await orgA.admin.client.query(api.requests.pendingCount, { orgId }),
    ).toEqual({ count: 2, more: false });
    await expectCode(
      staffA.client.query(api.requests.inbox, { orgId, now: Date.now() }),
      "FORBIDDEN",
    );
  });

  test("the 21st pending fix is refused", async () => {
    const s = await setup();
    const { t, staffA, orgId } = s;
    const p = await closedPunch(s, staffA, 4);
    // 20 pending fixes on 20 other (older) punches of theirs.
    await t.run(async (ctx) => {
      for (let i = 0; i < 20; i++) {
        const clockInAt = NOW - (i + 2) * 24 * HOUR;
        const times = { clockInAt, clockOutAt: clockInAt + HOUR };
        const punchId = await ctx.db.insert("punches", {
          orgId,
          memberId: staffA.memberId,
          homeId: s.oakId,
          status: "closed",
          ...times,
          source: "clock",
          clockOutSource: "clock",
          edits: [],
        });
        await ctx.db.insert("punchCorrections", {
          orgId,
          memberId: staffA.memberId,
          punchId,
          homeId: s.oakId,
          kind: "fix",
          status: "pending",
          punchBefore: times,
          requested: { ...times, clockInAt: clockInAt - MIN },
        });
      }
    });
    await expect(
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: p.punchId,
        clockInAt: p.clockInAt - MIN,
        clockOutAt: p.clockOutAt,
      }),
    ).rejects.toThrow(/20 fixes waiting/);
  });

  test("approve applies the requested times (approveFix entry), 'changed' with the admin's times; stale and double approve refused; deactivated requester OK", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, punch, noticesOf } = s;
    const p = await closedPunch(s, staffA, 4);
    const ask = (clockInAt: number) =>
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: p.punchId,
        clockInAt,
        clockOutAt: p.clockOutAt,
      });
    const first = await ask(p.clockInAt - 10 * MIN);
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    await orgA.admin.client.mutation(api.punchCorrections.approve, {
      orgId,
      correctionId: first.correctionId,
      note: "Approved staff request",
    });
    const row = await punch(p.punchId);
    expect(row?.clockInAt).toBe(p.clockInAt - 10 * MIN);
    expect(row?.edits).toMatchObject([
      { action: "approveFix", correctionId: first.correctionId },
    ]);
    expect(await auditRows(t, orgId, "punchCorrections.approve")).toHaveLength(
      1,
    );
    expect(await auditRows(t, orgId, "punches.edit")).toHaveLength(1);
    await expectCode(
      orgA.admin.client.mutation(api.punchCorrections.approve, {
        orgId,
        correctionId: first.correctionId,
        note: "Again",
      }),
      "CONFLICT",
    );
    // Deactivated: not told.
    expect(
      (await noticesOf(staffA.memberId)).filter(
        (n) => n.kind === "correctionDecided",
      ),
    ).toEqual([]);

    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "active" }),
    );
    const second = await ask(p.clockInAt - 20 * MIN);
    await orgA.admin.client.mutation(api.punchCorrections.approve, {
      orgId,
      correctionId: second.correctionId,
      clockInAt: p.clockInAt - 15 * MIN,
      note: "Approved staff request",
    });
    expect(
      await t.run(async (ctx) =>
        ctx.db.get("punchCorrections", second.correctionId),
      ),
    ).toMatchObject({
      status: "approved",
      applied: { clockInAt: p.clockInAt - 15 * MIN, clockOutAt: p.clockOutAt },
    });
    const list = await staffA.client.query(api.notifications.list, { orgId });
    expect(list[0]).toMatchObject({
      kind: "correctionDecided",
      title: "Fix approved",
      href: `/org-a/time?week=${MON}`,
    });
    expect(list[0].body).toMatch(/were set to .* by an admin\.$/);

    const third = await ask(p.clockInAt - 30 * MIN);
    await t.run(async (ctx) =>
      ctx.db.patch("punches", p.punchId, { clockOutAt: p.clockOutAt - MIN }),
    );
    await expect(
      orgA.admin.client.mutation(api.punchCorrections.approve, {
        orgId,
        correctionId: third.correctionId,
        note: "x",
      }),
    ).rejects.toThrow("This punch changed since. Review it again.");
  });

  test("deny and cancel; an admin's direct edit closes a pending fix and tells the requester", async () => {
    const s = await setup();
    const { t, orgA, staffA, bea, orgId, oakId, noticesOf } = s;
    const p = await closedPunch(s, staffA, 4);
    const ask = () =>
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: p.punchId,
        clockInAt: p.clockInAt - MIN,
        clockOutAt: p.clockOutAt,
      });
    const denied = await ask();
    await orgA.admin.client.mutation(api.punchCorrections.deny, {
      orgId,
      correctionId: denied.correctionId,
    });
    await expectCode(
      orgA.admin.client.mutation(api.punchCorrections.deny, {
        orgId,
        correctionId: denied.correctionId,
      }),
      "CONFLICT",
    );
    const cancelled = await ask();
    await expectCode(
      bea.client.mutation(api.punchCorrections.cancel, {
        orgId,
        correctionId: cancelled.correctionId,
      }),
      "NOT_FOUND",
    );
    await staffA.client.mutation(api.punchCorrections.cancel, {
      orgId,
      correctionId: cancelled.correctionId,
    });
    const closed = await ask();
    await orgA.admin.client.mutation(api.punches.edit, {
      orgId,
      punchId: p.punchId,
      expected: {
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt,
        editsLength: 0,
      },
      clockInAt: p.clockInAt,
      clockOutAt: p.clockOutAt - HOUR,
      homeId: oakId,
      shiftId: null,
      note: "Left at shift end",
    });
    expect(
      await t.run(async (ctx) =>
        ctx.db.get("punchCorrections", closed.correctionId),
      ),
    ).toMatchObject({
      status: "closed",
      closedBecause: "punchEdited",
    });
    expect(
      (await noticesOf(staffA.memberId))
        .filter((n) => n.kind === "correctionDecided")
        .map((n) => (n.kind === "correctionDecided" ? n.outcome : null))
        .sort(),
    ).toEqual(["closed", "denied"]);
    const mine = await staffA.client.query(api.punchCorrections.mine, {
      orgId,
    });
    expect(mine.pending).toEqual([]);
    expect(mine.recent.map((f) => f.status)).toEqual([
      "closed",
      "cancelled",
      "denied",
    ]);
    expect(await auditRows(t, orgId, "punchCorrections.close")).toHaveLength(1);
  });
});

describe("labels", () => {
  test("a confirm-only review reads checked, not edited; an edit reads edited", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, oakId } = s;
    const { punchId, clockInAt } = await s.clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 9 * HOUR);
    await staffA.client.mutation(api.punches.reportLeftAt, {
      orgId,
      punchId,
      leftAt: NOW + 8 * HOUR,
    });
    await orgA.admin.client.mutation(api.punches.confirm, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt: NOW + 8 * HOUR },
      note: "Confirmed with staff",
    });
    const labels = async () =>
      (await staffA.client.query(api.punches.mine, { orgId, date: MON }))
        .rows[0];
    expect(await labels()).toMatchObject({ edited: false, checked: true });
    await orgA.admin.client.mutation(api.punches.edit, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt: NOW + 8 * HOUR, editsLength: 1 },
      clockInAt,
      clockOutAt: NOW + 7 * HOUR,
      homeId: oakId,
      shiftId: null,
      note: "Left at shift end",
    });
    expect(await labels()).toMatchObject({ edited: true, checked: true });
  });
});

describe("8b review fixes", () => {
  test("expected.editsLength: a home-only change makes an old times-only edit stale", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, oakId } = s;
    const p = await closedPunch(s, staffA, 4);
    const edit = (change: { homeId: Id<"homes">; clockOutAt: number }) =>
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId: p.punchId,
        expected: {
          clockInAt: p.clockInAt,
          clockOutAt: p.clockOutAt,
          editsLength: 0,
        },
        clockInAt: p.clockInAt,
        shiftId: null,
        note: "Wrong home",
        ...change,
      });
    await edit({ homeId: orgA.homeId, clockOutAt: p.clockOutAt });
    await expect(
      edit({ homeId: oakId, clockOutAt: p.clockOutAt - HOUR }),
    ).rejects.toThrow("This punch changed. Review it again.");
    const got = await orgA.admin.client.query(api.punches.get, {
      orgId,
      punchId: p.punchId,
    });
    expect(got).toMatchObject({
      editsLength: 1,
      editCount: 1,
      homeId: orgA.homeId,
    });
  });

  test("fixes on a scheduled punch: outside the shift refused in staff words; approve with times off the shift → CONFLICT", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, shift } = s;
    await shift(staffA, MON, "07:00", "15:00");
    const { punchId, clockInAt } = await s.clockIn(staffA);
    vi.setSystemTime(at(MON, "15:00"));
    const { clockOutAt } = await s.clockOut(staffA, punchId);
    const ask = (from: number, to: number) =>
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId,
        clockInAt: from,
        clockOutAt: to,
      });
    await expect(ask(at(MON, "01:00"), at(MON, "02:00"))).rejects.toThrow(
      "Those times are outside your shift. Tell your admin instead.",
    );
    const { correctionId } = await ask(clockInAt - 5 * MIN, clockOutAt);
    await expect(
      orgA.admin.client.mutation(api.punchCorrections.approve, {
        orgId,
        correctionId,
        clockInAt: at(MON, "01:00"),
        clockOutAt: at(MON, "02:00"),
        note: "x",
      }),
    ).rejects.toThrow(
      "These times don't match the shift. Use Edit punch to unlink it.",
    );
  });

  test("request refuses a punch at the edit cap and an overlap, in staff words", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId } = s;
    const first = await closedPunch(s, staffA, 2);
    vi.setSystemTime(Date.now() + HOUR);
    const second = await closedPunch(s, staffA, 2);
    await expect(
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: first.punchId,
        clockInAt: first.clockInAt,
        clockOutAt: second.clockInAt + MIN,
      }),
    ).rejects.toThrow(
      /^.*Those times overlap your clock-in at Oak House \(.*\)\. Tell your admin instead\./,
    );
    await t.run(async (ctx) => {
      const filler = {
        at: NOW,
        by: orgA.admin.memberId,
        action: "edit" as const,
        before: null,
        note: "x",
      };
      await ctx.db.patch("punches", second.punchId, {
        edits: Array(20).fill(filler),
      });
    });
    await expect(
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: second.punchId,
        clockInAt: second.clockInAt - MIN,
        clockOutAt: second.clockOutAt,
      }),
    ).rejects.toThrow(
      "This one can't be changed here any more. Talk to your admin.",
    );
  });

  test("a punch can't leave a shift whose other punch no longer matches it; void is exempt", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, shift, getShift } = s;
    const shiftId = await shift(staffA, MON, "07:00", "15:00");
    const { punchId, clockInAt } = await s.clockIn(staffA);
    vi.setSystemTime(at(MON, "09:00"));
    const { clockOutAt } = await s.clockOut(staffA, punchId);
    // A second punch tied to the shift whose times don't match it (only
    // possible through history; inserted directly).
    await t.run(async (ctx) =>
      ctx.db.insert("punches", {
        orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
        shiftId,
        status: "closed",
        clockInAt: at("2026-12-13", "01:00"),
        clockOutAt: at("2026-12-13", "02:00"),
        source: "clock",
        clockOutSource: "clock",
        edits: [],
      }),
    );
    const expected = { clockInAt, clockOutAt, editsLength: 0 };
    await expectError(
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected,
        clockInAt,
        clockOutAt,
        homeId: orgA.homeId,
        shiftId: null,
        note: "Unlink",
      }),
      "VALIDATION",
      "shiftId",
    );
    await orgA.admin.client.mutation(api.punches.voidPunch, {
      orgId,
      punchId,
      expected,
      note: "Mistake",
    });
    // The other punch keeps the shift marked.
    expect((await getShift(shiftId))?.hasPunches).toBe(true);
  });

  test("void closes a pending fix (punchVoided) and tells the requester", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, noticesOf } = s;
    const p = await closedPunch(s, staffA, 4);
    const { correctionId } = await staffA.client.mutation(
      api.punchCorrections.request,
      {
        orgId,
        punchId: p.punchId,
        clockInAt: p.clockInAt - MIN,
        clockOutAt: p.clockOutAt,
      },
    );
    await orgA.admin.client.mutation(api.punches.voidPunch, {
      orgId,
      punchId: p.punchId,
      expected: {
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt,
        editsLength: 0,
      },
      note: "Clocked in by mistake",
    });
    expect(
      await t.run(async (ctx) => ctx.db.get("punchCorrections", correctionId)),
    ).toMatchObject({
      status: "closed",
      closedBecause: "punchVoided",
    });
    expect(
      (await noticesOf(staffA.memberId)).map((n) => n.kind).sort(),
    ).toEqual(["correctionDecided", "punchEdited"]);
    await expectCode(
      orgA.admin.client.mutation(api.punchCorrections.approve, {
        orgId,
        correctionId,
        note: "x",
      }),
      "CONFLICT",
    );
  });

  test("approve after cancel, at the cap, or with an overlap → CONFLICT", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, oakId } = s;
    const p = await closedPunch(s, staffA, 4);
    const ask = () =>
      staffA.client.mutation(api.punchCorrections.request, {
        orgId,
        punchId: p.punchId,
        clockInAt: p.clockInAt - HOUR,
        clockOutAt: p.clockOutAt,
      });
    const approve = (correctionId: Id<"punchCorrections">) =>
      orgA.admin.client.mutation(api.punchCorrections.approve, {
        orgId,
        correctionId,
        note: "Approved staff request",
      });

    const cancelled = await ask();
    await staffA.client.mutation(api.punchCorrections.cancel, {
      orgId,
      correctionId: cancelled.correctionId,
    });
    await expectCode(approve(cancelled.correctionId), "CONFLICT");

    const overlapped = await ask();
    const otherId = await t.run(async (ctx) =>
      ctx.db.insert("punches", {
        orgId,
        memberId: staffA.memberId,
        homeId: oakId,
        status: "closed",
        clockInAt: p.clockInAt - 50 * MIN,
        clockOutAt: p.clockInAt - 40 * MIN,
        source: "admin",
        clockOutSource: "admin",
        edits: [],
      }),
    );
    await expect(approve(overlapped.correctionId)).rejects.toThrow(
      /was clocked in at Oak House then/,
    );
    await t.run(async (ctx) =>
      ctx.db.patch("punches", otherId, { status: "voided" }),
    );

    await t.run(async (ctx) => {
      const filler = {
        at: NOW,
        by: orgA.admin.memberId,
        action: "edit" as const,
        before: null,
        note: "x",
      };
      await ctx.db.patch("punches", p.punchId, {
        edits: Array(20).fill(filler),
      });
    });
    await expect(approve(overlapped.correctionId)).rejects.toThrow(
      /changed too many times/,
    );
  });

  test("an edit moving an open punch's due earlier schedules a check; archived homes only for closed punches", async () => {
    const s = await setup();
    const { t, orgA, staffA, orgId, oakId, checks } = s;
    const { punchId, clockInAt } = await s.clockIn(staffA, oakId);
    vi.setSystemTime(NOW + HOUR);
    const earlier = clockInAt - 2 * HOUR;
    await orgA.admin.client.mutation(api.punches.edit, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt: null, editsLength: 0 },
      clockInAt: earlier,
      homeId: oakId,
      shiftId: null,
      note: "Clocked in late on the tablet",
    });
    expect((await checks()).map((c) => c.scheduledTime)).toContain(
      earlier + 12 * HOUR,
    );

    await t.run(async (ctx) =>
      ctx.db.patch("homes", orgA.homeId, { archivedAt: Date.now() }),
    );
    const move = (clockOutAt: number | undefined, editsLength: number) =>
      orgA.admin.client.mutation(api.punches.edit, {
        orgId,
        punchId,
        expected: {
          clockInAt: earlier,
          clockOutAt: editsLength === 1 ? null : NOW + HOUR,
          editsLength,
        },
        clockInAt: earlier,
        ...(clockOutAt === undefined ? {} : { clockOutAt }),
        homeId: orgA.homeId,
        shiftId: null,
        note: "Wrong home",
      });
    await expectError(move(undefined, 1), "CONFLICT", "homeId");
    await move(NOW + HOUR, 1);
  });

  test("confirm tells the person 'checked'", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, oakId, noticesOf } = s;
    const { punchId, clockInAt } = await s.clockIn(staffA, oakId);
    vi.setSystemTime(NOW + 9 * HOUR);
    await staffA.client.mutation(api.punches.reportLeftAt, {
      orgId,
      punchId,
      leftAt: NOW + 8 * HOUR,
    });
    await orgA.admin.client.mutation(api.punches.confirm, {
      orgId,
      punchId,
      expected: { clockInAt, clockOutAt: NOW + 8 * HOUR },
      note: "Confirmed with staff",
    });
    expect(await noticesOf(staffA.memberId)).toMatchObject([
      { kind: "punchEdited", action: "checked" },
    ]);
    expect(
      (await staffA.client.query(api.notifications.list, { orgId }))[0].title,
    ).toBe("Hours checked");
  });

  test("voided rows in the admin list carry no labels", async () => {
    const s = await setup();
    const { orgA, staffA, orgId, oakId } = s;
    const p = await closedPunch(s, staffA, 2);
    await orgA.admin.client.mutation(api.punches.voidPunch, {
      orgId,
      punchId: p.punchId,
      expected: {
        clockInAt: p.clockInAt,
        clockOutAt: p.clockOutAt,
        editsLength: 0,
      },
      note: "Mistake",
    });
    const list = await orgA.admin.client.query(api.punches.list, {
      orgId,
      homeId: oakId,
      date: MON,
    });
    expect(list.rows).toMatchObject([
      {
        status: "voided",
        late: false,
        unscheduled: false,
        missed: false,
        edited: false,
        checked: false,
        reviewNeeded: false,
        due: null,
      },
    ]);
  });
});
