/// <reference types="vite/client" />
// Step 10c rate limits on org functions (lib/rateLimits.ts): residentOpen on
// residents.openProfile / openList, staffRequest across the four staff
// request mutations, punchClock on punches.clockIn. The file route's limits
// are in residentDocuments.test.ts; the auth limits in auth.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { rateLimiter } from "./lib/rateLimits";
import { expectCode, newTestWithComponents, seed, type Test } from "./test.helpers";

// Frozen so token buckets never refill mid-test: every count is exact.
// Monday June 15, 2026, noon in Detroit.
const NOW = Date.UTC(2026, 5, 15, 16, 0, 0);
const MIN = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

async function expectRateLimited(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: { code?: unknown; retryAfter?: unknown } }).data;
    return data?.code === "RATE_LIMITED" && typeof data.retryAfter === "number" && data.retryAfter > 0;
  }, "expected ConvexError RATE_LIMITED with a positive retryAfter");
}

async function spend(t: Test, name: "residentOpen" | "staffRequest" | "punchClock", key: string, count: number) {
  await t.run(async (ctx) => {
    expect((await rateLimiter.limit(ctx, name, { key, count })).ok).toBe(true);
  });
}

async function accessRows(t: Test) {
  return await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(200));
}

async function setupResidents() {
  const t = newTestWithComponents();
  const seeded = await seed(t);
  const { orgA } = seeded;
  const { residentId } = await orgA.admin.client.mutation(api.residents.create, {
    orgId: orgA.orgId,
    homeId: orgA.homeId,
    firstName: "Mary",
    lastName: "Jones",
    dob: "1944-05-01",
    admittedOn: "2025-01-05",
  });
  return { t, ...seeded, residentId };
}

describe("residentOpen (capacity 60, 240/h per member)", () => {
  test("60 profile opens pass; the 61st is RATE_LIMITED before its access row", async () => {
    const { t, orgA, staffA, residentId } = await setupResidents();
    const open = () => staffA.client.mutation(api.residents.openProfile, { orgId: orgA.orgId, residentId });
    for (let i = 0; i < 60; i++) await open();
    expect(await accessRows(t)).toHaveLength(60);
    await expectRateLimited(open());
    // The refused open wrote nothing.
    expect(await accessRows(t)).toHaveLength(60);
    // Per member: the admin's bucket is untouched.
    await orgA.admin.client.mutation(api.residents.openProfile, { orgId: orgA.orgId, residentId });
    expect(await accessRows(t)).toHaveLength(61);
  });

  test("a NOT_FOUND open spends no token", async () => {
    const { t, orgA, orgB, staffA } = await setupResidents();
    const { residentId: otherOrgs } = await orgB.admin.client.mutation(api.residents.create, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
      firstName: "Ann",
      lastName: "Lee",
      dob: "1950-02-02",
      admittedOn: "2025-01-05",
    });
    await spend(t, "residentOpen", staffA.memberId, 59);
    await expectCode(
      staffA.client.mutation(api.residents.openProfile, { orgId: orgA.orgId, residentId: otherOrgs }),
      "NOT_FOUND",
    );
    await t.run(async (ctx) => {
      expect((await rateLimiter.check(ctx, "residentOpen", { key: staffA.memberId })).ok).toBe(true);
    });
  });

  test("openList spends a token only when it writes the list row", async () => {
    const { t, orgA, staffA } = await setupResidents();
    const oakId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Detroit",
    });
    const openList = (homeId: Id<"homes">) =>
      staffA.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId });
    await openList(orgA.homeId); // writes the row, spends 1
    await spend(t, "residentOpen", staffA.memberId, 59);
    // The row exists: no token needed, so these still pass.
    await openList(orgA.homeId);
    await openList(orgA.homeId);
    expect(await accessRows(t)).toHaveLength(1);
    // A new home needs a row and a token: refused, nothing written.
    await expectRateLimited(openList(oakId));
    expect(await accessRows(t)).toHaveLength(1);
  });
});

describe("staffRequest (capacity 10, 30/h per member, shared)", () => {
  test("time off, claim, drop and a punch fix share one bucket; the 11th is RATE_LIMITED", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const orgId = orgA.orgId;
    const client = staffA.client;
    const publishedShift = async (date: string, memberId?: Id<"members">) => {
      const shiftId = await orgA.admin.client.mutation(api.shifts.create, {
        orgId,
        homeId: orgA.homeId,
        date,
        startTime: "09:00",
        endTime: "17:00",
        ...(memberId === undefined ? {} : { memberId }),
      });
      await t.run(async (ctx) => ctx.db.patch("shifts", shiftId, { status: "published", publishedAt: Date.now() }));
      return shiftId;
    };
    const openShift = await publishedShift("2026-06-17");
    const myShift = await publishedShift("2026-06-18", staffA.memberId);
    // A closed punch to ask about (clock-ins spend punchClock, not this).
    const { punchId, clockInAt } = await client.mutation(api.punches.clockIn, {
      orgId,
      unscheduledHomeId: orgA.homeId,
    });
    vi.setSystemTime(NOW + 60 * MIN);
    const { clockOutAt } = await client.mutation(api.punches.clockOut, { orgId, punchId });

    await spend(t, "staffRequest", staffA.memberId, 6);
    const timeOff = (date: string) =>
      client.mutation(api.timeOff.request, { orgId, allDay: true, startDate: date, endDate: date });
    await timeOff("2026-06-25"); // 7
    await client.mutation(api.shiftRequests.claim, { orgId, shiftId: openShift }); // 8
    await client.mutation(api.shiftRequests.drop, { orgId, shiftId: myShift }); // 9
    await client.mutation(api.punchCorrections.request, {
      orgId,
      punchId,
      clockInAt: clockInAt - 10 * MIN,
      clockOutAt,
    }); // 10

    const before = await t.run(async (ctx) => ctx.db.query("timeOff").take(10));
    await expectRateLimited(timeOff("2026-06-26"));
    await expectRateLimited(client.mutation(api.shiftRequests.claim, { orgId, shiftId: openShift }));
    await expectRateLimited(client.mutation(api.shiftRequests.drop, { orgId, shiftId: myShift }));
    await expectRateLimited(
      client.mutation(api.punchCorrections.request, { orgId, punchId, clockInAt: clockInAt - 5 * MIN, clockOutAt }),
    );
    expect(await t.run(async (ctx) => ctx.db.query("timeOff").take(10))).toEqual(before);
    // Per member: the admin can still ask for time off.
    await orgA.admin.client.mutation(api.timeOff.request, {
      orgId,
      allDay: true,
      startDate: "2026-06-26",
      endDate: "2026-06-26",
    });
  });

  test("a refused request (CONFLICT) gets its token back", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const orgId = orgA.orgId;
    const timeOff = () =>
      staffA.client.mutation(api.timeOff.request, {
        orgId,
        allDay: true,
        startDate: "2026-06-25",
        endDate: "2026-06-25",
      });
    await spend(t, "staffRequest", staffA.memberId, 8);
    await timeOff(); // 9
    await expectCode(timeOff(), "CONFLICT"); // overlaps: rolled back
    await t.run(async (ctx) => {
      expect((await rateLimiter.check(ctx, "staffRequest", { key: staffA.memberId })).ok).toBe(true);
    });
  });
});

describe("punchClock (capacity 6, 20/h per member)", () => {
  test("6 clock-ins pass; the 7th is RATE_LIMITED and writes no punch", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const orgId = orgA.orgId;
    let now = NOW;
    for (let i = 0; i < 6; i++) {
      const { punchId } = await staffA.client.mutation(api.punches.clockIn, { orgId, unscheduledHomeId: orgA.homeId });
      // Seconds apart: at 20/h a bucket refills one token per 3 minutes.
      now += 1000;
      vi.setSystemTime(now);
      await staffA.client.mutation(api.punches.clockOut, { orgId, punchId });
      now += 1000;
      vi.setSystemTime(now);
    }
    const punches = () => t.run(async (ctx) => ctx.db.query("punches").take(20));
    expect(await punches()).toHaveLength(6);
    await expectRateLimited(staffA.client.mutation(api.punches.clockIn, { orgId, unscheduledHomeId: orgA.homeId }));
    expect(await punches()).toHaveLength(6);
  });
});
