import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { localTimeString, zonedWallToUtc } from "./lib/localTime";
import { OPEN_SHIFTS_BATCH } from "./lib/shifts";
import {
  addStaff,
  auditRows,
  createPendingOrg,
  expectCode,
  expectError,
  newTest,
  seed,
  type Test,
} from "./test.helpers";

const TZ = "America/Detroit";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// A plain week (no DST): Sunday 2026-03-15 .. Saturday 2026-03-21.
const MON = "2026-03-16";
const TUE = "2026-03-17";

async function shiftRow(t: Test, shiftId: Id<"shifts">) {
  return await t.run(async (ctx) => ctx.db.get("shifts", shiftId));
}

async function allShifts(t: Test, orgId: Id<"orgs">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("shifts")
      .withIndex("by_orgId_and_startsAt", (q) => q.eq("orgId", orgId))
      .take(1000),
  );
}

async function setStatus(t: Test, shiftId: Id<"shifts">, status: "draft" | "published") {
  await t.run(async (ctx) => ctx.db.patch("shifts", shiftId, { status }));
}

// Inserts a shift directly at instants relative to now (for "upcoming" vs
// "running" vs "past" cases the form's wall times can't pin down).
async function insertShift(
  t: Test,
  orgId: Id<"orgs">,
  homeId: Id<"homes">,
  createdBy: Id<"members">,
  startsAt: number,
  endsAt: number,
  memberId?: Id<"members">,
) {
  return await t.run(async (ctx) =>
    ctx.db.insert("shifts", {
      orgId,
      homeId,
      ...(memberId === undefined ? {} : { memberId }),
      startsAt,
      endsAt,
      status: "draft",
      createdBy,
      updatedAt: Date.now(),
    }),
  );
}

async function errorData(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (err) {
    return (err as { data: Record<string, unknown> }).data;
  }
  throw new Error("expected the call to fail");
}

// seed() plus a second active home in org A.
async function seedTwoHomes(t: Test) {
  const seeded = await seed(t);
  const secondHomeId = await seeded.orgA.admin.client.mutation(api.homes.create, {
    orgId: seeded.orgA.orgId,
    name: "Oak House",
    timezone: TZ,
  });
  return { ...seeded, secondHomeId };
}

describe("shifts.create", () => {
  test("simple path: home, member, day, start, end -> a draft with true instants", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
    });
    const row = await shiftRow(t, shiftId);
    expect(row).toMatchObject({
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      startsAt: zonedWallToUtc(MON, "07:00", TZ),
      endsAt: zonedWallToUtc(MON, "15:00", TZ),
      status: "draft",
      createdBy: orgA.admin.memberId,
    });
    expect(row).not.toHaveProperty("note");
    expect(row).not.toHaveProperty("needsNewTime");
  });

  test("no member makes an open shift; a blank note is no note", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
      note: "   ",
    });
    const row = await shiftRow(t, shiftId);
    expect(row).not.toHaveProperty("memberId");
    expect(row).not.toHaveProperty("note");
  });

  test("overnight DST shifts store the real span: 7 h in March, 9 h in November", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, startTime: "23:00", endTime: "07:00" };
    const march = await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-07" });
    const nov = await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-10-31" });
    expect(await shiftRow(t, march)).toMatchObject({
      startsAt: 1772942400000,
      endsAt: 1772967600000,
    });
    expect(await shiftRow(t, nov)).toMatchObject({
      startsAt: 1793502000000,
      endsAt: 1793534400000,
    });
  });

  test("a fall-back repeated start time is its first occurrence", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-11-01",
      startTime: "01:30",
      endTime: "09:30",
    });
    expect((await shiftRow(t, shiftId))?.startsAt).toBe(1793511000000);
  });

  test("a spring-forward gap start is VALIDATION on startTime", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        date: "2026-03-08",
        startTime: "02:30",
        endTime: "10:00",
      }),
      "VALIDATION",
      "startTime",
    );
  });

  test("4 local days is the maximum length, measured in wall time", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, startTime: "09:00" };
    // A 4-day stay across fall-back is 97 h of real time: still accepted.
    const ok = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-10-30",
      endTime: "09:00",
      endDate: "2026-11-03",
    });
    const row = await shiftRow(t, ok);
    expect(row!.endsAt - row!.startsAt).toBe(97 * HOUR);
    const tooLong = (extra: { date: string; endTime: string; endDate: string }) =>
      orgA.admin.client.mutation(api.shifts.create, { ...base, ...extra });
    // One minute past 4 local days, in a plain week and across spring-forward.
    await expectError(
      tooLong({ date: "2026-03-16", endTime: "09:01", endDate: "2026-03-20" }),
      "VALIDATION",
      "endDate",
    );
    await expectError(
      tooLong({ date: "2026-03-06", endTime: "09:01", endDate: "2026-03-10" }),
      "VALIDATION",
      "endDate",
    );
    const data = await errorData(
      tooLong({ date: "2026-03-16", endTime: "09:00", endDate: "2026-03-21" }),
    );
    expect(data).toMatchObject({
      code: "VALIDATION",
      field: "endDate",
      message: "A shift can be at most 4 days long",
    });
  });

  test("malformed input points at its field", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
    };
    const create = (extra: Record<string, string>) =>
      orgA.admin.client.mutation(api.shifts.create, { ...base, ...extra });
    await expectError(create({ date: "03/16/2026" }), "VALIDATION", "date");
    await expectError(create({ startTime: "7:00" }), "VALIDATION", "startTime");
    await expectError(create({ endTime: "3pm" }), "VALIDATION", "endTime");
    await expectError(create({ note: "x".repeat(501) }), "VALIDATION", "note");
    await orgA.admin.client.mutation(api.shifts.create, { ...base, note: "x".repeat(500) });
  });

  test("an archived home is VALIDATION on homeId; a deactivated member on memberId", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: secondHomeId });
    const base = { orgId: orgA.orgId, date: MON, startTime: "07:00", endTime: "15:00" };
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, { ...base, homeId: secondHomeId }),
      "VALIDATION",
      "homeId",
    );
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, {
        ...base,
        homeId: orgA.homeId,
        memberId: staffA.memberId,
      }),
      "VALIDATION",
      "memberId",
    );
  });

  test("audits the create without the note text", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
      note: "Bring the van keys",
    });
    const rows = await auditRows(t, orgA.orgId, "shifts.create");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "shifts",
      docId: shiftId,
      after: { homeId: orgA.homeId, status: "draft", hasNote: true },
    });
    expect(JSON.stringify(rows[0])).not.toContain("van keys");
  });
});

describe("shifts overlap", () => {
  test("the same member overlapping at another home is CONFLICT on memberId", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const base = { orgId: orgA.orgId, memberId: staffA.memberId, date: MON };
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      homeId: orgA.homeId,
      startTime: "07:00",
      endTime: "15:00",
    });
    const data = await errorData(
      orgA.admin.client.mutation(api.shifts.create, {
        ...base,
        homeId: secondHomeId,
        startTime: "14:00",
        endTime: "22:00",
      }),
    );
    expect(data).toEqual({
      code: "CONFLICT",
      field: "memberId",
      message: "Already working 7:00 AM – 3:00 PM at Maple House",
    });
    expect(await auditRows(t, orgA.orgId, "shifts.create")).toHaveLength(1);
  });

  test("the CONFLICT reads in the clashing shift's home zone, with both days for an overnight", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const chicagoHomeId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Pine House",
      timezone: "America/Chicago",
    });
    // Mon 23:00 -> Tue 07:00 Chicago is Tue 00:00 -> 08:00 Detroit.
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: chicagoHomeId,
      memberId: staffA.memberId,
      date: MON,
      startTime: "23:00",
      endTime: "07:00",
    });
    const data = await errorData(
      orgA.admin.client.mutation(api.shifts.create, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        memberId: staffA.memberId,
        date: TUE,
        startTime: "06:00",
        endTime: "10:00",
      }),
    );
    expect(data).toEqual({
      code: "CONFLICT",
      field: "memberId",
      message: "Already working Mon 11:00 PM – Tue 7:00 AM at Pine House",
    });
  });

  test("touching shifts don't overlap; open shifts never clash", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, date: MON };
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      startTime: "07:00",
      endTime: "15:00",
    });
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      startTime: "15:00",
      endTime: "23:00",
    });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "07:00", endTime: "15:00" });
    expect(await allShifts(t, orgA.orgId)).toHaveLength(4);
  });

  test("a multi-day shift that started days earlier is found (look-back)", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, memberId: staffA.memberId };
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: MON,
      startTime: "09:00",
      endTime: "09:00",
      endDate: "2026-03-20",
    });
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, {
        ...base,
        date: "2026-03-20",
        startTime: "08:00",
        endTime: "10:00",
      }),
      "CONFLICT",
      "memberId",
    );
    // After it ends, fine.
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-03-20",
      startTime: "09:00",
      endTime: "17:00",
    });
  });

  test("touching shifts created in reverse order don't overlap", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, memberId: staffA.memberId, date: MON };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "15:00", endTime: "23:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "07:00", endTime: "15:00" });
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "14:59", endTime: "15:01" }),
      "CONFLICT",
      "memberId",
    );
    expect(await allShifts(t, orgA.orgId)).toHaveLength(2);
  });

  test("a new shift that swallows an existing one is CONFLICT", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, memberId: staffA.memberId, date: MON };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "10:00", endTime: "11:00" });
    await expectError(
      orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "08:00", endTime: "18:00" }),
      "CONFLICT",
      "memberId",
    );
  });

  test("the same person in two orgs can be double-booked (ignored in v1)", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    const inB = await t.run(async (ctx) =>
      ctx.db.insert("members", {
        orgId: orgB.orgId,
        userId: staffA.userId,
        role: "staff",
        status: "active",
      }),
    );
    const times = { date: MON, startTime: "07:00", endTime: "15:00" };
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      ...times,
    });
    await orgB.admin.client.mutation(api.shifts.create, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
      memberId: inB,
      ...times,
    });
  });
});

describe("shifts permissions and isolation", () => {
  test("staff can't create, update, remove or copy (FORBIDDEN)", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const form = { orgId: orgA.orgId, homeId: orgA.homeId, date: MON, startTime: "07:00", endTime: "15:00" };
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, form);
    await expectCode(staffA.client.mutation(api.shifts.create, form), "FORBIDDEN");
    await expectCode(staffA.client.mutation(api.shifts.update, { ...form, shiftId }), "FORBIDDEN");
    await expectCode(
      staffA.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId }),
      "FORBIDDEN",
    );
    await expectCode(
      staffA.client.mutation(api.shifts.copyWeek, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        fromDate: MON,
        expectedTargetCount: 0,
      }),
      "FORBIDDEN",
    );
  });

  test("another org's home, member or shift is NOT_FOUND; another orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    const times = { date: MON, startTime: "07:00", endTime: "15:00" };
    const bShift = await orgB.admin.client.mutation(api.shifts.create, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
      ...times,
    });
    const client = orgA.admin.client;
    await expectError(
      client.mutation(api.shifts.create, { orgId: orgA.orgId, homeId: orgB.homeId, ...times }),
      "NOT_FOUND",
      "homeId",
    );
    await expectError(
      client.mutation(api.shifts.create, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        memberId: orgB.admin.memberId,
        ...times,
      }),
      "NOT_FOUND",
      "memberId",
    );
    await expectCode(
      client.mutation(api.shifts.update, {
        orgId: orgA.orgId,
        shiftId: bShift,
        homeId: orgA.homeId,
        ...times,
      }),
      "NOT_FOUND",
    );
    await expectCode(client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId: bShift }), "NOT_FOUND");
    await expectCode(
      client.query(api.shifts.listWeek, { orgId: orgA.orgId, homeId: orgB.homeId, date: MON }),
      "NOT_FOUND",
    );
    await expectCode(
      client.mutation(api.shifts.copyWeek, {
        orgId: orgA.orgId,
        homeId: orgB.homeId,
        fromDate: MON,
        expectedTargetCount: 0,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      client.query(api.shifts.listWeek, { orgId: orgB.orgId, homeId: orgB.homeId, date: MON }),
      "FORBIDDEN",
    );
    await expectCode(
      client.mutation(api.shifts.remove, { orgId: orgB.orgId, shiftId: bShift }),
      "FORBIDDEN",
    );
    expect(await shiftRow(t, bShift)).not.toBeNull();
  });

  test("signed out is UNAUTHENTICATED; a pending org is ORG_INACTIVE; a deactivated member is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const args = { orgId: orgA.orgId, homeId: orgA.homeId, date: MON };
    await expectCode(t.query(api.shifts.listWeek, args), "UNAUTHENTICATED");

    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    await expectCode(staffA.client.query(api.shifts.listWeek, args), "FORBIDDEN");

    const pending = await createPendingOrg(t, "P");
    await expectCode(
      pending.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: pending.orgId, weekStartDay: 1 }),
      "ORG_INACTIVE",
    );
  });
});

describe("shifts.listWeek", () => {
  test("admin: any day in the week returns it, with drafts, rows and day placement", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const other = await addStaff(t, orgA.orgId, "Zed");
    const third = await addStaff(t, orgA.orgId, "Amy");
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    // Third's primary home is elsewhere: no row unless on a shift here.
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: third.memberId,
      homeId: secondHomeId,
    });
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    const overnight = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: other.memberId,
      date: TUE,
      startTime: "23:00",
      endTime: "07:00",
      note: "Night",
    });
    const open = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-03-15",
      startTime: "00:00",
      endTime: "08:00",
    });
    // Next week and another home: not included.
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-22", startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: secondHomeId,
      date: TUE,
      startTime: "07:00",
      endTime: "15:00",
    });

    const week = await orgA.admin.client.query(api.shifts.listWeek, { ...base, date: "2026-03-19" });
    expect(week.weekStartDate).toBe("2026-03-15");
    expect(week.days).toEqual([
      "2026-03-15",
      "2026-03-16",
      "2026-03-17",
      "2026-03-18",
      "2026-03-19",
      "2026-03-20",
      "2026-03-21",
    ]);
    expect(week.timezone).toBe(TZ);
    expect(week.truncated).toBe(false);
    // Primary home first, then no primary home (AdminA, Zed) by name; Amy's
    // primary home is elsewhere and she has no shift here.
    expect(week.members).toEqual([
      { _id: staffA.memberId, name: "StaffA", primaryHere: true, active: true },
      { _id: orgA.admin.memberId, name: "AdminA", primaryHere: false, active: true },
      { _id: other.memberId, name: "Zed", primaryHere: false, active: true },
    ]);
    expect(week.continuing).toEqual([]);
    expect(week.shifts).toEqual([
      {
        _id: open,
        memberId: null,
        startsAt: zonedWallToUtc("2026-03-15", "00:00", TZ),
        endsAt: zonedWallToUtc("2026-03-15", "08:00", TZ),
        dayIndex: 0,
        status: "draft",
        needsNewTime: false,
        hasPunches: false,
      },
      {
        _id: overnight,
        memberId: other.memberId,
        startsAt: zonedWallToUtc(TUE, "23:00", TZ),
        endsAt: zonedWallToUtc("2026-03-18", "07:00", TZ),
        dayIndex: 2,
        status: "draft",
        note: "Night",
        needsNewTime: false,
        hasPunches: false,
      },
    ]);
  });

  test("staff: published shifts at the viewed home only, rows only for people on them", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const coworker = await addStaff(t, orgA.orgId, "Coworker");
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, date: MON, endTime: "15:00" };
    const published = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: coworker.memberId,
      startTime: "07:00",
    });
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      startTime: "08:00",
    });
    const elsewhere = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      homeId: secondHomeId,
      startTime: "07:00",
    });
    await setStatus(t, published, "published");
    await setStatus(t, elsewhere, "published");

    const week = await staffA.client.query(api.shifts.listWeek, { orgId: orgA.orgId, homeId: orgA.homeId, date: MON });
    expect(week.shifts.map((s) => s._id)).toEqual([published]);
    // Staff rows carry only _id and name.
    expect(week.members).toEqual([{ _id: coworker.memberId, name: "Coworker" }]);
  });

  test("weeks follow the org's week start day", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay: 1 });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-15",
    });
    expect(week.weekStartDate).toBe("2026-03-09");
  });

  test("a spring-forward week places shifts by home-local day", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    // Saturday night before the change belongs to the previous week.
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-07", startTime: "23:00", endTime: "07:00" });
    const sunday = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-03-08",
      startTime: "23:00",
      endTime: "07:00",
    });
    const sat = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-03-14",
      startTime: "23:30",
      endTime: "23:59",
    });
    const week = await orgA.admin.client.query(api.shifts.listWeek, { ...base, date: "2026-03-08" });
    expect(week.shifts.map((s) => [s._id, s.dayIndex])).toEqual([
      [sunday, 0],
      [sat, 6],
    ]);
  });

  test("shifts that started before the week and run into it come back in continuing", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const night = await addStaff(t, orgA.orgId, "Nia");
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    // Saturday night into Sunday 03-15, published.
    const overnight = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: night.memberId,
      date: "2026-03-14",
      startTime: "23:00",
      endTime: "07:00",
    });
    await setStatus(t, overnight, "published");
    // A 4-day open draft from Thursday into Monday.
    const stay = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      date: "2026-03-12",
      startTime: "09:00",
      endTime: "09:00",
      endDate: "2026-03-16",
    });
    // Ended before the week: not continuing.
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-14", startTime: "08:00", endTime: "16:00" });

    const admin = await orgA.admin.client.query(api.shifts.listWeek, { ...base, date: MON });
    expect(admin.shifts).toEqual([]);
    expect(admin.continuing).toEqual([
      {
        _id: stay,
        memberId: null,
        startsAt: zonedWallToUtc("2026-03-12", "09:00", TZ),
        endsAt: zonedWallToUtc("2026-03-16", "09:00", TZ),
        status: "draft",
        needsNewTime: false,
        hasPunches: false,
      },
      {
        _id: overnight,
        memberId: night.memberId,
        startsAt: zonedWallToUtc("2026-03-14", "23:00", TZ),
        endsAt: zonedWallToUtc("2026-03-15", "07:00", TZ),
        status: "published",
        needsNewTime: false,
        hasPunches: false,
      },
    ]);

    // Staff: published only; the person on a continuing shift gets a row.
    const staff = await staffA.client.query(api.shifts.listWeek, { ...base, date: MON });
    expect(staff.continuing.map((s) => s._id)).toEqual([overnight]);
    expect(staff.members).toEqual([{ _id: night.memberId, name: "Nia" }]);
  });

  test("more than 500 shifts in the week: the first 500, truncated", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const start = zonedWallToUtc(MON, "00:00", TZ);
    await t.run(async (ctx) => {
      for (let i = 0; i < 501; i++) {
        await ctx.db.insert("shifts", {
          orgId: orgA.orgId,
          homeId: orgA.homeId,
          startsAt: start + i * 60_000,
          endsAt: start + i * 60_000 + HOUR,
          status: "draft",
          createdBy: orgA.admin.memberId,
          updatedAt: start,
        });
      }
    });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
    });
    expect(week.truncated).toBe(true);
    expect(week.shifts).toHaveLength(500);
    const small = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-08",
    });
    expect(small.truncated).toBe(false);
  });

  test("an archived home is NOT_FOUND; a bad date is VALIDATION on date", async () => {
    const t = newTest();
    const { orgA, secondHomeId } = await seedTwoHomes(t);
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: secondHomeId });
    await expectCode(
      orgA.admin.client.query(api.shifts.listWeek, { orgId: orgA.orgId, homeId: secondHomeId, date: MON }),
      "NOT_FOUND",
    );
    await expectError(
      orgA.admin.client.query(api.shifts.listWeek, { orgId: orgA.orgId, homeId: orgA.homeId, date: "next week" }),
      "VALIDATION",
      "date",
    );
  });
});

describe("shifts.update and remove", () => {
  test("update replaces the form fields; omitted member opens it, omitted note clears it", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
      note: "Secret-ish text",
    });
    await setStatus(t, shiftId, "published");
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId,
      homeId: secondHomeId,
      date: TUE,
      startTime: "15:00",
      endTime: "23:00",
    });
    const row = await shiftRow(t, shiftId);
    expect(row).toMatchObject({
      homeId: secondHomeId,
      startsAt: zonedWallToUtc(TUE, "15:00", TZ),
      endsAt: zonedWallToUtc(TUE, "23:00", TZ),
      status: "published",
    });
    expect(row).not.toHaveProperty("memberId");
    expect(row).not.toHaveProperty("note");

    const rows = await auditRows(t, orgA.orgId, "shifts.update");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      before: { homeId: orgA.homeId, memberId: staffA.memberId, hasNote: true },
      after: { homeId: secondHomeId, hasNote: false, noteChanged: true, status: "published" },
    });
    expect(JSON.stringify(rows)).not.toContain("Secret-ish");
  });

  test("an unchanged update writes nothing", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const form = { orgId: orgA.orgId, homeId: orgA.homeId, date: MON, startTime: "07:00", endTime: "15:00", note: "a" };
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, form);
    await orgA.admin.client.mutation(api.shifts.update, { ...form, shiftId, note: " a " });
    expect(await auditRows(t, orgA.orgId, "shifts.update")).toHaveLength(0);
  });

  test("moving a shift onto the member's other shift is CONFLICT; moving within itself is fine", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, memberId: staffA.memberId, date: MON };
    const morning = await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "16:00", endTime: "20:00" });
    await orgA.admin.client.mutation(api.shifts.update, { ...base, shiftId: morning, startTime: "08:00", endTime: "16:00" });
    await expectError(
      orgA.admin.client.mutation(api.shifts.update, { ...base, shiftId: morning, startTime: "08:00", endTime: "17:00" }),
      "CONFLICT",
      "memberId",
    );
  });

  test("admins can edit and remove past shifts", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const form = { orgId: orgA.orgId, homeId: orgA.homeId, date: "2025-01-06", startTime: "07:00", endTime: "15:00" };
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, form);
    await orgA.admin.client.mutation(api.shifts.update, { ...form, shiftId, endTime: "16:00" });
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId });
    expect(await shiftRow(t, shiftId)).toBeNull();
    const rows = await auditRows(t, orgA.orgId, "shifts.remove");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ docId: shiftId, before: { homeId: orgA.homeId } });
  });
});

describe("editing a deactivated member's shifts", () => {
  test("their past shift can be corrected but not moved into the future or reassigned to them", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, startTime: "07:00", endTime: "15:00" };
    const past = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      date: "2025-01-06",
    });
    await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      date: "2025-01-07",
    });
    const openPast = await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2025-01-08" });
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: staffA.memberId });

    const edit = { ...base, memberId: staffA.memberId, date: "2025-01-06" };
    await orgA.admin.client.mutation(api.shifts.update, { ...edit, shiftId: past, endTime: "16:00" });
    expect((await shiftRow(t, past))?.endsAt).toBe(zonedWallToUtc("2025-01-06", "16:00", TZ));

    // Still overlap-checked.
    await expectError(
      orgA.admin.client.mutation(api.shifts.update, { ...edit, shiftId: past, date: "2025-01-07" }),
      "CONFLICT",
      "memberId",
    );
    // Not into the future.
    await expectError(
      orgA.admin.client.mutation(api.shifts.update, { ...edit, shiftId: past, date: "2027-01-04" }),
      "VALIDATION",
      "memberId",
    );
    // Not onto another shift.
    await expectError(
      orgA.admin.client.mutation(api.shifts.update, { ...edit, shiftId: openPast, date: "2025-01-08" }),
      "VALIDATION",
      "memberId",
    );
    // Opening it is fine.
    await orgA.admin.client.mutation(api.shifts.update, { ...base, shiftId: past, date: "2025-01-06" });
    expect(await shiftRow(t, past)).not.toHaveProperty("memberId");
  });
});

describe("changing a home's time zone", () => {
  test("existing shifts keep their instants; the grid reads them in the new zone", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
      startTime: "07:00",
      endTime: "15:00",
    });
    const before = await shiftRow(t, shiftId);
    await orgA.admin.client.mutation(api.homes.update, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      name: "Maple House",
      timezone: "America/Los_Angeles",
    });
    const after = await shiftRow(t, shiftId);
    expect(after).toMatchObject({ startsAt: before!.startsAt, endsAt: before!.endsAt });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: MON,
    });
    expect(week.timezone).toBe("America/Los_Angeles");
    expect(localTimeString(week.shifts[0].startsAt, week.timezone)).toBe("04:00");
  });
});

describe("shifts.copyWeek", () => {
  // Source week Sun 2026-03-01; target Sun 2026-03-08 (spring forward).
  const FROM = "2026-03-01";

  test("copies wall times +7 local days as drafts, across spring-forward", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    const night = await orgA.admin.client.mutation(api.shifts.create, {
      ...base,
      memberId: staffA.memberId,
      date: FROM,
      startTime: "23:00",
      endTime: "07:00",
      note: "Meds at 6",
    });
    await setStatus(t, night, "published");

    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      ...base,
      fromDate: "2026-03-04",
      expectedTargetCount: 0, // any day of the source week
    });
    expect(summary).toEqual({ copied: 1, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0, openedDueToTimeOff: 0 });

    const week = await orgA.admin.client.query(api.shifts.listWeek, { ...base, date: "2026-03-08" });
    expect(week.shifts).toHaveLength(1);
    const copy = week.shifts[0];
    expect(copy).toMatchObject({
      memberId: staffA.memberId,
      status: "draft",
      dayIndex: 0,
      note: "Meds at 6",
      needsNewTime: false,
    });
    expect(copy.startsAt).toBe(1773025200000); // 03-08 23:00, 167 h later
    expect(localTimeString(copy.endsAt, TZ)).toBe("07:00");
    expect(copy.endsAt - copy.startsAt).toBe(8 * HOUR);

    const rows = await auditRows(t, orgA.orgId, "shifts.copyWeek");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ after: { sourceShiftId: night, hasNote: true } });
    expect(JSON.stringify(rows)).not.toContain("Meds");
  });

  test("preview counts both weeks; a matching expectedTargetCount copies into a non-empty week", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: FROM, startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-09", startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-10", startTime: "07:00", endTime: "15:00" });

    const preview = await orgA.admin.client.query(api.shifts.copyWeekPreview, {
      ...base,
      fromDate: "2026-03-05",
    });
    expect(preview).toEqual({
      fromWeekStartDate: FROM,
      toWeekStartDate: "2026-03-08",
      sourceCount: 1,
      targetCount: 2,
    });
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      ...base,
      fromDate: FROM,
      expectedTargetCount: preview.targetCount,
    });
    expect(summary.copied).toBe(1);
    expect(await allShifts(t, orgA.orgId)).toHaveLength(4);
  });

  test("a stale count is CONFLICT and writes nothing", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: FROM, startTime: "07:00", endTime: "15:00" });
    const preview = await orgA.admin.client.query(api.shifts.copyWeekPreview, { ...base, fromDate: FROM });
    expect(preview.targetCount).toBe(0);
    // Someone adds a shift to the target week after the dialog opened.
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-09", startTime: "07:00", endTime: "15:00" });

    const data = await errorData(
      orgA.admin.client.mutation(api.shifts.copyWeek, {
        ...base,
        fromDate: FROM,
        expectedTargetCount: preview.targetCount,
      }),
    );
    expect(data).toEqual({
      code: "CONFLICT",
      message: "The week of Mar 8, 2026 has changed since you checked: it now has 1 shift. Review it and copy again.",
    });
    expect(await allShifts(t, orgA.orgId)).toHaveLength(2);
    expect(await auditRows(t, orgA.orgId, "shifts.copyWeek")).toHaveLength(0);
  });

  test("a double copy (same confirmed count twice) is refused", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: FROM, startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-02", startTime: "07:00", endTime: "15:00" });
    const args = { ...base, fromDate: FROM, expectedTargetCount: 0 };
    expect((await orgA.admin.client.mutation(api.shifts.copyWeek, args)).copied).toBe(2);
    await expectError(orgA.admin.client.mutation(api.shifts.copyWeek, args), "CONFLICT", undefined);
    expect(await allShifts(t, orgA.orgId)).toHaveLength(4);
  });

  test("preview: staff is FORBIDDEN, another org's home NOT_FOUND, a bad date VALIDATION", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      staffA.client.query(api.shifts.copyWeekPreview, { orgId: orgA.orgId, homeId: orgA.homeId, fromDate: FROM }),
      "FORBIDDEN",
    );
    await expectError(
      orgA.admin.client.query(api.shifts.copyWeekPreview, { orgId: orgA.orgId, homeId: orgB.homeId, fromDate: FROM }),
      "NOT_FOUND",
      "homeId",
    );
    await expectError(
      orgA.admin.client.query(api.shifts.copyWeekPreview, { orgId: orgA.orgId, homeId: orgA.homeId, fromDate: "soon" }),
      "VALIDATION",
      "date",
    );
  });

  test("copies follow a non-Sunday week start", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay: 1 });
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, startTime: "09:00", endTime: "17:00" };
    // Monday weeks: Sun 03-01 is in the week before; Sun 03-08 ends the
    // source week Mon 03-02 .. Sun 03-08.
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-01" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-02" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, date: "2026-03-08" });
    const preview = await orgA.admin.client.query(api.shifts.copyWeekPreview, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: "2026-03-04",
    });
    expect(preview).toMatchObject({ fromWeekStartDate: "2026-03-02", toWeekStartDate: "2026-03-09", sourceCount: 2 });
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: "2026-03-04",
      expectedTargetCount: 0,
    });
    expect(summary.copied).toBe(2);
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-09",
    });
    expect(week.weekStartDate).toBe("2026-03-09");
    expect(week.shifts.map((s) => [s.dayIndex, localTimeString(s.startsAt, TZ)])).toEqual([
      [0, "09:00"],
      [6, "09:00"],
    ]);
  });

  test("a source that still needs a new time copies as an open needsNewTime draft", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const source = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: "2026-03-02",
      startTime: "07:00",
      endTime: "15:00",
    });
    await t.run(async (ctx) =>
      ctx.db.patch("shifts", source, { memberId: undefined, needsNewTime: true }),
    );
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: FROM,
      expectedTargetCount: 0,
    });
    expect(summary).toEqual({ copied: 1, openedDueToClash: 0, needsNewTime: 1, openedInactive: 0, openedDueToTimeOff: 0 });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-08",
    });
    expect(week.shifts[0]).toMatchObject({ memberId: null, needsNewTime: true, status: "draft" });
    expect(week.shifts[0].endsAt - week.shifts[0].startsAt).toBe(8 * HOUR);
  });

  test("a clash with the member's shift at another home leaves the copy open", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const shift = { orgId: orgA.orgId, memberId: staffA.memberId, startTime: "07:00", endTime: "15:00" };
    await orgA.admin.client.mutation(api.shifts.create, { ...shift, homeId: orgA.homeId, date: "2026-03-02" });
    await orgA.admin.client.mutation(api.shifts.create, { ...shift, homeId: orgA.homeId, date: "2026-03-03" });
    // Already booked elsewhere on the target Monday.
    await orgA.admin.client.mutation(api.shifts.create, { ...shift, homeId: secondHomeId, date: "2026-03-09", startTime: "12:00", endTime: "20:00" });

    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: FROM,
      expectedTargetCount: 0,
    });
    expect(summary).toEqual({ copied: 2, openedDueToClash: 1, needsNewTime: 0, openedInactive: 0, openedDueToTimeOff: 0 });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-08",
    });
    expect(week.shifts.map((s) => [s.dayIndex, s.memberId])).toEqual([
      [1, null],
      [2, staffA.memberId],
    ]);
    const rows = await auditRows(t, orgA.orgId, "shifts.copyWeek");
    expect(rows.map((r) => (r.after as { openedBecause?: string }).openedBecause)).toEqual([
      "clash",
      undefined,
    ]);
  });

  test("a deactivated member's copies are open", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: "2026-03-02",
      startTime: "07:00",
      endTime: "15:00",
    });
    await t.run(async (ctx) => ctx.db.patch("members", staffA.memberId, { status: "deactivated" }));
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: FROM,
      expectedTargetCount: 0,
    });
    expect(summary).toEqual({ copied: 1, openedDueToClash: 0, needsNewTime: 0, openedInactive: 1, openedDueToTimeOff: 0 });
    const copies = (await allShifts(t, orgA.orgId)).filter((s) => s.startsAt > zonedWallToUtc("2026-03-08", "00:00", TZ));
    expect(copies).toHaveLength(1);
    expect(copies[0]).not.toHaveProperty("memberId");
  });

  test("a copy landing on a gap time is an open draft flagged needsNewTime with the source's duration", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const source = await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: FROM,
      startTime: "02:30",
      endTime: "10:30",
    });
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: FROM,
      expectedTargetCount: 0,
    });
    expect(summary).toEqual({ copied: 1, openedDueToClash: 0, needsNewTime: 1, openedInactive: 0, openedDueToTimeOff: 0 });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-03-08",
    });
    const copy = week.shifts[0];
    expect(copy).toMatchObject({ memberId: null, needsNewTime: true, dayIndex: 0, status: "draft" });
    // Placeholder: 02:30 moved past the gap to 03:30 EDT; 8 h kept.
    expect(copy.startsAt).toBe(1772955000000);
    expect(copy.endsAt - copy.startsAt).toBe(8 * HOUR);
    const rows = await auditRows(t, orgA.orgId, "shifts.copyWeek");
    expect(rows[0]).toMatchObject({
      after: { sourceShiftId: source, openedBecause: "gap", needsNewTime: true },
    });

    // Editing it to a real time clears the flag.
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId: copy._id,
      homeId: orgA.homeId,
      date: "2026-03-08",
      startTime: "03:00",
      endTime: "11:00",
    });
    expect(await shiftRow(t, copy._id)).not.toHaveProperty("needsNewTime");
  });

  test("copies of one member don't clash with each other; an empty week copies nothing", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const base = { orgId: orgA.orgId, homeId: orgA.homeId, memberId: staffA.memberId, date: "2026-03-02" };
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "07:00", endTime: "15:00" });
    await orgA.admin.client.mutation(api.shifts.create, { ...base, startTime: "15:00", endTime: "23:00" });
    expect(
      await orgA.admin.client.mutation(api.shifts.copyWeek, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        fromDate: FROM,
        expectedTargetCount: 0,
      }),
    ).toEqual({ copied: 2, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0, openedDueToTimeOff: 0 });

    expect(
      await orgA.admin.client.mutation(api.shifts.copyWeek, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        fromDate: "2026-01-04",
        expectedTargetCount: 0,
      }),
    ).toEqual({ copied: 0, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0, openedDueToTimeOff: 0 });
  });

  test("copying the week after reuses the same wall times across fall-back", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-10-25",
      startTime: "09:00",
      endTime: "17:00",
    });
    await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      fromDate: "2026-10-25",
      expectedTargetCount: 0,
    });
    const week = await orgA.admin.client.query(api.shifts.listWeek, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-11-01",
    });
    expect(week.shifts[0].startsAt).toBe(1793541600000); // 169 h after the source
  });
});

describe("deactivation opens upcoming shifts", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("upcoming shifts become open and are audited; running and past ones stay", async () => {
    const t = newTest();
    const { orgA, staffA, secondHomeId } = await seedTwoHomes(t);
    const now = Date.now();
    const ins = (start: number, end: number, homeId = orgA.homeId) =>
      insertShift(t, orgA.orgId, homeId, orgA.admin.memberId, start, end, staffA.memberId);
    const past = await ins(now - 3 * DAY, now - 3 * DAY + 8 * HOUR);
    const running = await ins(now - HOUR, now + 3 * HOUR);
    const soon = await ins(now + DAY, now + DAY + 8 * HOUR);
    const later = await ins(now + 3 * DAY, now + 3 * DAY + 8 * HOUR, secondHomeId);

    const result = await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    expect(result).toEqual({ openedShifts: 2, more: false });
    expect((await shiftRow(t, past))?.memberId).toBe(staffA.memberId);
    expect((await shiftRow(t, running))?.memberId).toBe(staffA.memberId);
    expect(await shiftRow(t, soon)).not.toHaveProperty("memberId");
    expect(await shiftRow(t, later)).not.toHaveProperty("memberId");

    const rows = await auditRows(t, orgA.orgId, "shifts.update");
    expect(rows.map((r) => r.docId).sort()).toEqual([soon, later].sort());
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      before: { memberId: staffA.memberId },
      after: { deactivatedMemberId: staffA.memberId },
    });
  });

  test("a big schedule: the first batch now, the rest in scheduled batches", async () => {
    vi.useFakeTimers();
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const now = Date.now();
    const total = OPEN_SHIFTS_BATCH * 2 + 5;
    await t.run(async (ctx) => {
      for (let i = 1; i <= total; i++) {
        await ctx.db.insert("shifts", {
          orgId: orgA.orgId,
          homeId: orgA.homeId,
          memberId: staffA.memberId,
          startsAt: now + i * DAY,
          endsAt: now + i * DAY + HOUR,
          status: "draft",
          createdBy: orgA.admin.memberId,
          updatedAt: now,
        });
      }
    });
    const result = await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    expect(result).toEqual({ openedShifts: OPEN_SHIFTS_BATCH, more: true });
    const assigned = async () =>
      (await allShifts(t, orgA.orgId)).filter((s) => s.memberId !== undefined).length;
    expect(await assigned()).toBe(total - OPEN_SHIFTS_BATCH);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await assigned()).toBe(0);
    const audited = await t.run(async (ctx) =>
      ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgA.orgId))
        .take(1000),
    );
    const opened = audited.filter((r) => r.action === "shifts.update");
    expect(opened).toHaveLength(total);
    expect(opened.every((r) => r.actorId === orgA.admin.memberId)).toBe(true);
  });

  test("reactivating before the batches run keeps the remaining shifts theirs", async () => {
    vi.useFakeTimers();
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const now = Date.now();
    await t.run(async (ctx) => {
      for (let i = 1; i <= OPEN_SHIFTS_BATCH + 3; i++) {
        await ctx.db.insert("shifts", {
          orgId: orgA.orgId,
          homeId: orgA.homeId,
          memberId: staffA.memberId,
          startsAt: now + i * DAY,
          endsAt: now + i * DAY + HOUR,
          status: "draft",
          createdBy: orgA.admin.memberId,
          updatedAt: now,
        });
      }
    });
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: staffA.memberId });
    await orgA.admin.client.mutation(api.members.reactivate, { orgId: orgA.orgId, memberId: staffA.memberId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const stillTheirs = (await allShifts(t, orgA.orgId)).filter((s) => s.memberId === staffA.memberId);
    expect(stillTheirs).toHaveLength(3);
  });

  test("a member with no shifts reports zero", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    expect(
      await orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
    ).toEqual({ openedShifts: 0, more: false });
  });
});

describe("archiving a home with shifts", () => {
  test("blocked by an upcoming shift, allowed once it's removed", async () => {
    const t = newTest();
    const { orgA, secondHomeId } = await seedTwoHomes(t);
    const now = Date.now();
    const soon = await insertShift(t, orgA.orgId, secondHomeId, orgA.admin.memberId, now + DAY, now + DAY + HOUR);
    const archive = () =>
      orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: secondHomeId });
    await expectError(archive(), "CONFLICT", undefined);
    expect(await auditRows(t, orgA.orgId, "homes.archive")).toHaveLength(0);
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId: soon });
    await archive();
  });

  test("blocked by a running shift; past shifts don't block", async () => {
    const t = newTest();
    const { orgA, secondHomeId } = await seedTwoHomes(t);
    const now = Date.now();
    await insertShift(t, orgA.orgId, secondHomeId, orgA.admin.memberId, now - 2 * DAY, now - DAY);
    const running = await insertShift(t, orgA.orgId, secondHomeId, orgA.admin.memberId, now - 2 * HOUR, now + HOUR);
    const archive = () =>
      orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: secondHomeId });
    await expectCode(archive(), "CONFLICT");
    await t.run(async (ctx) => ctx.db.patch("shifts", running, { endsAt: now - HOUR }));
    await archive();
  });
});

describe("orgs.setWeekStartDay", () => {
  test("admin sets it; resolveSlug shows it; audited; unchanged writes nothing", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const slugResult = () => orgA.admin.client.query(api.orgs.resolveSlug, { slug: "org-a" });
    expect(await slugResult()).toMatchObject({ kind: "active", weekStartDay: 0 });
    await orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay: 1 });
    expect(await slugResult()).toMatchObject({ kind: "active", weekStartDay: 1 });
    await orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay: 1 });
    const rows = await auditRows(t, orgA.orgId, "orgs.setWeekStartDay");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      table: "orgs",
      docId: orgA.orgId,
      before: { weekStartDay: 0 },
      after: { weekStartDay: 1 },
    });
  });

  test("out of range is VALIDATION on weekStartDay; staff is FORBIDDEN; other org FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    for (const weekStartDay of [-1, 7, 2.5]) {
      await expectError(
        orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay }),
        "VALIDATION",
        "weekStartDay",
      );
    }
    await expectCode(
      staffA.client.mutation(api.orgs.setWeekStartDay, { orgId: orgA.orgId, weekStartDay: 1 }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.mutation(api.orgs.setWeekStartDay, { orgId: orgB.orgId, weekStartDay: 1 }),
      "FORBIDDEN",
    );
  });
});
