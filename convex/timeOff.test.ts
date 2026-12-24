// Step 7b: timeOff.request / cancel / mine / approvePreview / approve /
// deny / expire, requests.inbox / pendingCount, the time-off notices and
// emails, and time off in claims, copyWeek, schedule warnings and
// deactivation.
import { Resend } from "@convex-dev/resend";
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
import { rateLimiter } from "./lib/rateLimits";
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

// "Now" is Mon 2026-12-14 7:00 AM in Detroit. The schedule week is
// Sun 12-20 .. Sat 12-26.
const NOW = Date.UTC(2026, 11, 14, 12, 0);
const WEEK = "2026-12-20";
const SUN = "2026-12-20";
const MON = "2026-12-21";
const TUE = "2026-12-22";
const WED = "2026-12-23";
const NOTE = "Resident Jane Doe surgery";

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

// Runs the scheduled notifications.sendEmails (not the expiry jobs, which
// are due far later).
async function runEmails(t: Test) {
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
}

async function setup() {
  const t = newTestWithComponents();
  const seeded = await seed(t);
  const { orgA, orgB, staffA } = seeded;
  const bea = await addStaff(t, orgA.orgId, "Bea");
  for (const m of [orgA.admin, staffA, bea, orgB.admin]) {
    await t.run(async (ctx) =>
      ctx.db.patch("users", m.userId, { emailVerificationTime: Date.now() }),
    );
  }
  const orgId = orgA.orgId;
  const ask = (
    who: SeededMember,
    startDate: string,
    endDate: string,
    extra: { startTime?: string; endTime?: string; note?: string } = {},
  ) =>
    who.client.mutation(api.timeOff.request, {
      orgId,
      allDay: extra.startTime === undefined,
      startDate,
      endDate,
      ...extra,
    });
  const add = (
    date: string,
    startTime: string,
    endTime: string,
    memberId?: Id<"members">,
  ) =>
    orgA.admin.client.mutation(api.shifts.create, {
      orgId,
      homeId: orgA.homeId,
      date,
      startTime,
      endTime,
      ...(memberId === undefined ? {} : { memberId }),
    });
  const publish = async () => {
    const { draftCount } = await orgA.admin.client.query(
      api.shifts.publishWeekPreview,
      {
        orgId,
        homeId: orgA.homeId,
        date: WEEK,
        now: Date.now(),
      },
    );
    await orgA.admin.client.mutation(api.shifts.publishWeek, {
      orgId,
      homeId: orgA.homeId,
      date: WEEK,
      expectedDraftCount: draftCount,
    });
    await runEmails(t);
    sent = [];
  };
  const preview = (timeOffId: Id<"timeOff">) =>
    orgA.admin.client.query(api.timeOff.approvePreview, {
      orgId,
      timeOffId,
      now: Date.now(),
    });
  const approve = async (timeOffId: Id<"timeOff">, keepShifts?: boolean) => {
    const { shifts } = await preview(timeOffId);
    return await orgA.admin.client.mutation(api.timeOff.approve, {
      orgId,
      timeOffId,
      expectedShiftIds: shifts.map((s) => s._id),
      ...(keepShifts === undefined ? {} : { keepShifts }),
    });
  };
  const notices = (who: SeededMember) =>
    who.client.query(api.notifications.list, { orgId });
  const row = (id: Id<"timeOff">) =>
    t.run(async (ctx) => ctx.db.get("timeOff", id));
  return {
    t,
    ...seeded,
    bea,
    orgId,
    ask,
    add,
    publish,
    preview,
    approve,
    notices,
    row,
  };
}

describe("timeOff.request", () => {
  test("stores the request in the member's zone, audits without the note, tells admins", async () => {
    const { t, orgA, staffA, orgId, ask, notices, row } = await setup();
    const id = await ask(staffA, "2026-12-24", "2026-12-26", {
      note: `  ${NOTE}  `,
    });
    expect(await row(id)).toMatchObject({
      orgId,
      memberId: staffA.memberId,
      status: "pending",
      allDay: true,
      startDate: "2026-12-24",
      endDate: "2026-12-26",
      timezone: TZ,
      startsAt: at("2026-12-24", "00:00"),
      endsAt: at("2026-12-27", "00:00"),
      note: NOTE,
    });
    const [audit] = await auditRows(t, orgId, "timeOff.request");
    expect(audit.after).toMatchObject({ hasNote: true });
    expect(JSON.stringify(audit)).not.toContain("Jane");

    expect(await notices(orgA.admin)).toEqual([
      expect.objectContaining({
        kind: "timeOffRequested",
        title: "Time-off request",
        body: "StaffA asked for Dec 24–26 off.",
        opens: "requests",
        weekDate: "2026-12-24",
        href: "/org-a/dash/requests",
      }),
    ]);
    expect(await notices(staffA)).toEqual([]);

    await runEmails(t);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("Time-off request");
    expect(sent[0].text).toContain("StaffA asked for Dec 24–26 off.");
    expect(sent[0].text).toContain("http://localhost:3000/org-a/dash/requests");
    expect(sent[0].text).not.toContain("Jane");
  });

  test("an admin's own request isn't sent to themselves", async () => {
    const { orgA, ask, notices } = await setup();
    await ask(orgA.admin, "2026-12-24", "2026-12-24");
    expect(await notices(orgA.admin)).toEqual([]);
  });

  test("validates dates, times and the note by field", async () => {
    const { staffA, ask } = await setup();
    await expectError(
      ask(staffA, "2026-12-13", "2026-12-14"),
      "VALIDATION",
      "startDate",
    );
    await expectError(
      ask(staffA, "2027-12-20", "2027-12-20"),
      "VALIDATION",
      "startDate",
    );
    await expectError(
      ask(staffA, "2026-12-24", "2027-03-01"),
      "VALIDATION",
      "endDate",
    );
    await expectError(
      ask(staffA, "2027-03-14", "2027-03-14", {
        startTime: "02:30",
        endTime: "09:00",
      }),
      "VALIDATION",
      "startTime",
    );
    // Earlier today: already over.
    await expectError(
      ask(staffA, "2026-12-14", "2026-12-14", {
        startTime: "05:00",
        endTime: "06:00",
      }),
      "VALIDATION",
      "endTime",
    );
    await expectError(
      ask(staffA, "2026-12-24", "2026-12-24", { note: "x".repeat(201) }),
      "VALIDATION",
      "note",
    );
    // Today is fine.
    await ask(staffA, "2026-12-14", "2026-12-14");
  });

  test("refuses overlapping its own pending or approved time off, not someone else's", async () => {
    const { staffA, bea, ask, approve } = await setup();
    const first = await ask(staffA, "2026-12-24", "2026-12-26");
    await expectCode(ask(staffA, "2026-12-26", "2026-12-28"), "CONFLICT");
    await ask(bea, "2026-12-24", "2026-12-26");
    await approve(first);
    await expectCode(
      ask(staffA, "2026-12-25", "2026-12-25", {
        startTime: "09:00",
        endTime: "10:00",
      }),
      "CONFLICT",
    );
    // Touching is not overlapping.
    await ask(staffA, "2026-12-27", "2026-12-27");
  });

  test("at most 20 waiting or upcoming requests", async () => {
    const { t, staffA, ask } = await setup();
    for (let i = 0; i < 20; i++) {
      const day = `2027-01-${String(i + 1).padStart(2, "0")}`;
      // A fresh staffRequest bucket each time: this tests the cap, not the
      // rate limit (rateLimits.test.ts).
      await t.run(async (ctx) => rateLimiter.reset(ctx, "staffRequest", { key: staffA.memberId }));
      await ask(staffA, day, day);
    }
    await expectCode(ask(staffA, "2027-02-01", "2027-02-01"), "CONFLICT");
  });

  test("another org's members can't see or touch it", async () => {
    const { orgB, staffA, orgId, ask } = await setup();
    const id = await ask(staffA, "2026-12-24", "2026-12-24");
    // orgB's admin isn't a member of org A.
    await expectCode(
      orgB.admin.client.mutation(api.timeOff.cancel, { orgId, timeOffId: id }),
      "FORBIDDEN",
    );
    // In their own org, the id is someone else's: NOT_FOUND.
    await expectCode(
      orgB.admin.client.mutation(api.timeOff.deny, {
        orgId: orgB.orgId,
        timeOffId: id,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.query(api.timeOff.approvePreview, {
        orgId: orgB.orgId,
        timeOffId: id,
        now: Date.now(),
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.timeOff.approve, {
        orgId: orgB.orgId,
        timeOffId: id,
        expectedShiftIds: [],
      }),
      "NOT_FOUND",
    );
  });
});

describe("approve, deny, cancel, expire", () => {
  test("staff can't decide or preview; staff can't cancel someone else's (NOT_FOUND)", async () => {
    const { staffA, bea, orgId, ask } = await setup();
    const id = await ask(staffA, "2026-12-24", "2026-12-24");
    await expectCode(
      bea.client.mutation(api.timeOff.deny, { orgId, timeOffId: id }),
      "FORBIDDEN",
    );
    await expectCode(
      bea.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: id,
        expectedShiftIds: [],
      }),
      "FORBIDDEN",
    );
    await expectCode(
      bea.client.query(api.timeOff.approvePreview, {
        orgId,
        timeOffId: id,
        now: Date.now(),
      }),
      "FORBIDDEN",
    );
    await expectCode(
      bea.client.mutation(api.timeOff.cancel, { orgId, timeOffId: id }),
      "NOT_FOUND",
    );
  });

  test("preview lists the shifts approval opens and the coverage gaps; approve opens them", async () => {
    const {
      t,
      staffA,
      bea,
      orgId,
      ask,
      add,
      publish,
      preview,
      approve,
      notices,
      row,
    } = await setup();
    const tue = await add(TUE, "07:00", "15:00", staffA.memberId);
    const wed = await add(WED, "07:00", "15:00", staffA.memberId);
    // Bea covers Wednesday until 11.
    await add(WED, "07:00", "11:00", bea.memberId);
    // Outside the request: kept.
    const sun = await add(SUN, "07:00", "15:00", staffA.memberId);
    await publish();
    const id = await ask(staffA, TUE, WED);
    // An open shift StaffA asked for, overlapping the time off.
    const open = await add(TUE, "16:00", "20:00");
    await publish();
    const claimId = await staffA.client.mutation(api.shiftRequests.claim, {
      orgId,
      shiftId: open,
    });

    const p = await preview(id);
    expect(p.decidable).toBe(true);
    expect(p.request).toMatchObject({
      _id: id,
      requesterName: "StaffA",
      when: "Dec 22–23",
    });
    expect(p.shifts.map((s) => s._id)).toEqual([tue, wed]);
    expect(p.shifts[0]).toMatchObject({
      homeName: "Maple House",
      timezone: TZ,
      status: "published",
    });
    expect(p.coverageGaps).toEqual([
      expect.objectContaining({
        startsAt: at(TUE, "07:00"),
        endsAt: at(TUE, "15:00"),
      }),
      expect.objectContaining({
        startsAt: at(WED, "11:00"),
        endsAt: at(WED, "15:00"),
      }),
    ]);
    expect(p.truncated).toBe(false);

    sent = [];
    expect(await approve(id)).toEqual({
      openedShifts: 2,
      keptShifts: 0,
      cancelledClaims: 1,
    });
    const shifts = await t.run(async (ctx) =>
      Promise.all([tue, wed, sun].map((s) => ctx.db.get("shifts", s))),
    );
    expect(shifts.map((s) => s?.memberId)).toEqual([
      undefined,
      undefined,
      staffA.memberId,
    ]);
    expect(await row(id)).toMatchObject({
      status: "approved",
      decidedAt: expect.any(Number),
    });
    const claim = await t.run(async (ctx) =>
      ctx.db.get("shiftRequests", claimId),
    );
    expect(claim).toMatchObject({
      status: "cancelled",
      closedBecause: "timeOffApproved",
    });
    const opened = (await auditRows(t, orgId, "shifts.update")).filter(
      (r) => (r.after as { timeOffId?: string } | undefined)?.timeOffId === id,
    );
    expect(opened).toHaveLength(2);
    expect(
      (await auditRows(t, orgId, "timeOff.approve"))[0].after,
    ).toMatchObject({
      openedShiftCount: 2,
      keptShiftCount: 0,
      cancelledClaimCount: 1,
    });

    // One notice: the decision. No shiftRemoved, no requestDecided (the
    // other row is the earlier publish).
    expect(
      (await notices(staffA)).filter((n) => n.kind !== "shiftsPublished"),
    ).toEqual([
      expect.objectContaining({
        kind: "timeOffDecided",
        title: "Time off approved",
        body:
          "Your time off Dec 22–23 is approved. 2 shifts were taken off your schedule. " +
          "Your request for 1 open shift then was withdrawn.",
        href: "/org-a/my-shifts/time-off",
        opens: "myShifts",
        weekDate: TUE,
      }),
    ]);
    await runEmails(t);
    expect(sent.map((e) => e.subject)).toEqual(["Time off approved"]);
    expect(sent[0].text).toContain(
      "http://localhost:3000/org-a/my-shifts/time-off",
    );

    // Decided: no second answer.
    await expectCode(approve(id), "CONFLICT");
  });

  test("Keep assigned leaves the shifts; a schedule change since the preview is CONFLICT", async () => {
    const { staffA, orgA, orgId, ask, add, preview, approve } = await setup();
    await add(TUE, "07:00", "15:00", staffA.memberId);
    const id = await ask(staffA, TUE, TUE);
    const { shifts } = await preview(id);
    await add(TUE, "16:00", "20:00", staffA.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: id,
        expectedShiftIds: shifts.map((s) => s._id),
      }),
      "CONFLICT",
    );
    expect(await approve(id, true)).toEqual({
      openedShifts: 0,
      keptShifts: 2,
      cancelledClaims: 0,
    });
  });

  test("a deactivated requester's request can't be approved", async () => {
    const { t, staffA, ask, approve } = await setup();
    const id = await ask(staffA, TUE, TUE);
    await t.run(async (ctx) =>
      ctx.db.patch("members", staffA.memberId, { status: "deactivated" }),
    );
    await expectCode(approve(id), "CONFLICT");
  });

  test("deny tells the requester", async () => {
    const { t, orgA, staffA, orgId, ask, notices, row } = await setup();
    const id = await ask(staffA, TUE, TUE);
    await orgA.admin.client.mutation(api.timeOff.deny, {
      orgId,
      timeOffId: id,
    });
    expect(await row(id)).toMatchObject({
      status: "denied",
      decidedBy: orgA.admin.memberId,
    });
    expect((await notices(staffA))[0]).toMatchObject({
      kind: "timeOffDecided",
      body: "Your time off request for Tue, Dec 22 wasn't approved.",
    });
    expect(await auditRows(t, orgId, "timeOff.deny")).toHaveLength(1);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.deny, { orgId, timeOffId: id }),
      "CONFLICT",
    );
  });

  test("the requester cancels pending silently, approved before it starts telling admins", async () => {
    const { t, orgA, staffA, orgId, ask, approve, notices, row } =
      await setup();
    const pending = await ask(staffA, TUE, TUE);
    await staffA.client.mutation(api.timeOff.cancel, {
      orgId,
      timeOffId: pending,
    });
    expect(await row(pending)).toMatchObject({ status: "cancelled" });

    // Wed 12-16 starts within 7 days.
    const approved = await ask(staffA, "2026-12-16", "2026-12-16");
    await approve(approved);
    await runEmails(t);
    sent = [];
    await staffA.client.mutation(api.timeOff.cancel, {
      orgId,
      timeOffId: approved,
    });
    expect(await row(approved)).toMatchObject({ status: "cancelled" });
    expect((await notices(orgA.admin))[0]).toMatchObject({
      kind: "timeOffCancelled",
      body: "StaffA cancelled their time off for Wed, Dec 16.",
      href: "/org-a/dash/requests",
    });
    // Starts within 7 days: emailed.
    await runEmails(t);
    expect(sent.map((e) => e.subject)).toEqual(["Time off cancelled"]);
    await expectCode(
      staffA.client.mutation(api.timeOff.cancel, {
        orgId,
        timeOffId: approved,
      }),
      "CONFLICT",
    );
  });

  test("the requester can't cancel approved time off once it started; an admin can", async () => {
    const { orgA, staffA, orgId, ask, approve, notices, row } = await setup();
    const id = await ask(staffA, "2026-12-14", "2026-12-15");
    await approve(id);
    await expectCode(
      staffA.client.mutation(api.timeOff.cancel, { orgId, timeOffId: id }),
      "CONFLICT",
    );
    await orgA.admin.client.mutation(api.timeOff.cancel, {
      orgId,
      timeOffId: id,
    });
    expect(await row(id)).toMatchObject({
      status: "cancelled",
      decidedBy: orgA.admin.memberId,
    });
    expect((await notices(staffA))[0]).toMatchObject({
      body: "An admin cancelled your time off for Dec 14–15.",
    });
  });

  test("an admin answers someone's pending request with deny, not cancel", async () => {
    const { orgA, staffA, orgId, ask } = await setup();
    const id = await ask(staffA, TUE, TUE);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.cancel, { orgId, timeOffId: id }),
      "CONFLICT",
    );
  });

  test("expire closes a request still pending at its end, in-app only", async () => {
    const { t, staffA, orgId, ask, notices, row } = await setup();
    const id = await ask(staffA, "2026-12-14", "2026-12-14");
    // Too early: left alone.
    await t.mutation(internal.timeOff.expire, { timeOffId: id });
    expect(await row(id)).toMatchObject({ status: "pending" });

    vi.setSystemTime(at("2026-12-15", "00:00"));
    await t.mutation(internal.timeOff.expire, { timeOffId: id });
    const expired = await row(id);
    expect(expired).toMatchObject({ status: "expired" });
    expect(expired?.decidedBy).toBeUndefined();
    const [audit] = await auditRows(t, orgId, "timeOff.expire");
    expect(audit.actorId).toBe(staffA.memberId);
    expect((await notices(staffA))[0]).toMatchObject({
      body: "Your time off request for Mon, Dec 14 expired without an answer.",
    });
    sent = [];
    await runEmails(t);
    expect(sent.filter((e) => e.subject.startsWith("No answer"))).toEqual([]);
  });

  test("deactivating a member cancels their pending time off; approved stays", async () => {
    const { orgA, staffA, orgId, ask, approve, row } = await setup();
    const pending = await ask(staffA, TUE, TUE);
    const approved = await ask(staffA, WED, WED);
    await approve(approved);
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId,
      memberId: staffA.memberId,
    });
    expect(await row(pending)).toMatchObject({
      status: "cancelled",
      closedBecause: "memberDeactivated",
    });
    expect(await row(approved)).toMatchObject({ status: "approved" });
  });
});

describe("timeOff.mine", () => {
  test("upcoming soonest first, closed under recent; only the caller's", async () => {
    const { orgA, staffA, bea, orgId, ask, approve } = await setup();
    const later = await ask(staffA, WED, WED, { note: "dentist" });
    const sooner = await ask(staffA, TUE, TUE);
    await approve(sooner);
    const cancelled = await ask(staffA, "2026-12-30", "2026-12-30");
    await staffA.client.mutation(api.timeOff.cancel, {
      orgId,
      timeOffId: cancelled,
    });
    await ask(bea, TUE, TUE);
    const mine = await staffA.client.query(api.timeOff.mine, { orgId });
    expect(mine.upcoming.map((r) => [r._id, r.status])).toEqual([
      [sooner, "approved"],
      [later, "pending"],
    ]);
    expect(mine.upcoming[1]).toMatchObject({
      note: "dentist",
      when: "Wed, Dec 23",
      decidedAt: null,
    });
    expect(mine.recent.map((r) => r._id)).toEqual([cancelled]);
    expect(
      (await orgA.admin.client.query(api.timeOff.mine, { orgId })).upcoming,
    ).toEqual([]);
  });
});

describe("requests.inbox and pendingCount", () => {
  test("shift and time-off requests in one list, soonest first; admins only; own org only", async () => {
    const { orgA, orgB, staffA, bea, orgId, ask, add, publish } = await setup();
    await add(TUE, "07:00", "15:00", staffA.memberId);
    await add(WED, "07:00", "15:00", bea.memberId);
    const open = await add(MON, "07:00", "15:00");
    await publish();
    await staffA.client.mutation(api.availability.set, {
      orgId,
      ranges: [{ weekday: 2, startMin: 0, endMin: 1440, kind: "free" }],
    });
    const claimId = await staffA.client.mutation(api.shiftRequests.claim, {
      orgId,
      shiftId: open,
    });
    const timeOffId = await ask(staffA, TUE, TUE, { note: "dentist" });
    // Org B's own request stays in org B.
    await orgB.admin.client.mutation(api.timeOff.request, {
      orgId: orgB.orgId,
      allDay: true,
      startDate: TUE,
      endDate: TUE,
    });

    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    expect(inbox.truncated).toBe(false);
    expect(inbox.items).toEqual([
      expect.objectContaining({
        type: "shift",
        _id: claimId,
        kind: "claim",
        requesterName: "StaffA",
        homeName: "Maple House",
        outsideHours: true,
      }),
      expect.objectContaining({
        type: "timeOff",
        _id: timeOffId,
        requesterName: "StaffA",
        note: "dentist",
        when: "Tue, Dec 22",
        affectedShiftCount: 1,
      }),
    ]);
    expect(
      await orgA.admin.client.query(api.requests.pendingCount, { orgId }),
    ).toEqual({
      count: 2,
      more: false,
    });
    expect(
      await orgB.admin.client.query(api.requests.pendingCount, {
        orgId: orgB.orgId,
      }),
    ).toEqual({ count: 1, more: false });
    await expectCode(
      staffA.client.query(api.requests.inbox, { orgId, now: Date.now() }),
      "FORBIDDEN",
    );
    await expectCode(
      staffA.client.query(api.requests.pendingCount, { orgId }),
      "FORBIDDEN",
    );
    await expectCode(
      orgB.admin.client.query(api.requests.inbox, { orgId, now: Date.now() }),
      "FORBIDDEN",
    );
  });
});

describe("time off in claims, copyWeek and schedule warnings", () => {
  test("a claim during your approved time off is refused; pending time off doesn't refuse", async () => {
    const { staffA, bea, orgId, ask, add, publish, approve } = await setup();
    const open = await add(TUE, "07:00", "15:00");
    await publish();
    await approve(await ask(staffA, TUE, TUE));
    await expectError(
      staffA.client.mutation(api.shiftRequests.claim, { orgId, shiftId: open }),
      "CONFLICT",
      undefined,
    );
    await ask(bea, TUE, TUE);
    await bea.client.mutation(api.shiftRequests.claim, {
      orgId,
      shiftId: open,
    });
  });

  // Inserted directly: approving through timeOff.approve would cancel the
  // claim first.
  test("approving a claim refuses when the claimer has approved time off then", async () => {
    const { t, staffA, orgA, orgId, add, publish } = await setup();
    const open = await add(TUE, "07:00", "15:00");
    await publish();
    const claimId = await staffA.client.mutation(api.shiftRequests.claim, {
      orgId,
      shiftId: open,
    });
    await t.run(async (ctx) =>
      ctx.db.insert("timeOff", {
        orgId,
        memberId: staffA.memberId,
        status: "approved",
        allDay: true,
        startDate: TUE,
        endDate: TUE,
        timezone: TZ,
        startsAt: at(TUE, "00:00"),
        endsAt: at(WED, "00:00"),
      }),
    );
    await expectCode(
      orgA.admin.client.mutation(api.shiftRequests.approve, {
        orgId,
        requestId: claimId,
      }),
      "CONFLICT",
    );
  });

  test("copyWeek leaves a copy open when its member has approved time off then", async () => {
    const { t, staffA, bea, orgA, orgId, ask, add, approve } = await setup();
    await add(MON, "07:00", "15:00", staffA.memberId);
    await add(TUE, "07:00", "15:00", staffA.memberId);
    await add(MON, "07:00", "15:00", bea.memberId);
    // Next Monday off (pending for Bea: doesn't open).
    await approve(await ask(staffA, "2026-12-28", "2026-12-28"));
    await ask(bea, "2026-12-28", "2026-12-28");
    const { targetCount } = await orgA.admin.client.query(
      api.shifts.copyWeekPreview,
      {
        orgId,
        homeId: orgA.homeId,
        fromDate: WEEK,
      },
    );
    const summary = await orgA.admin.client.mutation(api.shifts.copyWeek, {
      orgId,
      homeId: orgA.homeId,
      fromDate: WEEK,
      expectedTargetCount: targetCount,
    });
    expect(summary).toEqual({
      copied: 3,
      openedDueToClash: 0,
      needsNewTime: 0,
      openedInactive: 0,
      openedDueToTimeOff: 1,
    });
    const copies = await t.run(async (ctx) =>
      ctx.db
        .query("shifts")
        .withIndex("by_homeId_and_startsAt", (q) =>
          q
            .eq("homeId", orgA.homeId)
            .gte("startsAt", at("2026-12-27", "00:00")),
        )
        .take(10),
    );
    expect(copies.map((s) => s.memberId ?? null).sort()).toEqual(
      [null, staffA.memberId, bea.memberId].sort(),
    );
    const open = copies.find((s) => s.memberId === undefined)!;
    expect(open.startsAt).toBe(at("2026-12-28", "07:00"));
  });

  test("assignmentCheck, pickerTags, weekMarkers and the publish warning count", async () => {
    const { staffA, bea, orgA, orgId, ask, add, approve } = await setup();
    const offId = await ask(staffA, TUE, TUE);
    await approve(offId);
    await ask(bea, TUE, TUE, { startTime: "12:00", endTime: "13:00" });
    const check = (memberId: Id<"members">) =>
      orgA.admin.client.query(api.scheduleWarnings.assignmentCheck, {
        orgId,
        memberId,
        startsAt: at(TUE, "07:00"),
        endsAt: at(TUE, "15:00"),
      });
    expect(await check(staffA.memberId)).toEqual({
      warnings: [
        {
          kind: "approvedTimeOff",
          text: "StaffA is off Tue, Dec 22 (approved time off)",
        },
      ],
    });
    expect(await check(bea.memberId)).toEqual({
      warnings: [
        {
          kind: "pendingTimeOff",
          text: "Bea asked for time off Tue, Dec 22, 12:00 PM – 1:00 PM (pending)",
        },
      ],
    });
    expect(await check(orgA.admin.memberId)).toEqual({ warnings: [] });

    const tags = await orgA.admin.client.query(
      api.scheduleWarnings.pickerTags,
      {
        orgId,
        startsAt: at(TUE, "07:00"),
        endsAt: at(TUE, "15:00"),
      },
    );
    expect(tags.members).toEqual(
      expect.arrayContaining([
        { memberId: staffA.memberId, outsideHours: false, timeOff: "approved" },
        { memberId: bea.memberId, outsideHours: false, timeOff: "pending" },
      ]),
    );
    expect(tags.members).toHaveLength(2);

    // Shifts on the time off (a draft, assigned anyway) warn.
    const during = await add(TUE, "07:00", "15:00", staffA.memberId);
    await add(WED, "07:00", "15:00", staffA.memberId);
    const markers = await orgA.admin.client.query(
      api.scheduleWarnings.weekMarkers,
      {
        orgId,
        homeId: orgA.homeId,
        date: WEEK,
      },
    );
    expect(markers.approvedTimeOffShiftIds).toEqual([during]);
    const staffMarkers = markers.members.find(
      (m) => m.memberId === staffA.memberId,
    );
    expect(staffMarkers?.timeOff).toEqual([
      expect.objectContaining({ _id: offId, status: "approved", allDay: true }),
    ]);
    const preview = await orgA.admin.client.query(
      api.shifts.publishWeekPreview,
      {
        orgId,
        homeId: orgA.homeId,
        date: WEEK,
        now: Date.now(),
      },
    );
    expect(preview.warningCount).toBe(1);
  });
});

describe("review follow-ups", () => {
  // A draft shift inserted directly (fast; no overlap check needed here).
  async function insertShift(
    t: Test,
    orgId: Id<"orgs">,
    homeId: Id<"homes">,
    createdBy: Id<"members">,
    memberId: Id<"members">,
    startsAt: number,
    endsAt: number,
  ) {
    return await t.run(async (ctx) =>
      ctx.db.insert("shifts", {
        orgId,
        homeId,
        memberId,
        startsAt,
        endsAt,
        status: "draft",
        createdBy,
        updatedAt: Date.now(),
      }),
    );
  }

  test("a swap since the preview (same count, other shift) is CONFLICT", async () => {
    const { t, orgA, staffA, bea, orgId, ask, add, preview } = await setup();
    const first = await add(TUE, "07:00", "15:00", staffA.memberId);
    const id = await ask(staffA, TUE, TUE);
    const { shifts } = await preview(id);
    expect(shifts.map((s) => s._id)).toEqual([first]);
    await t.run(async (ctx) =>
      ctx.db.patch("shifts", first, { memberId: bea.memberId }),
    );
    await add(TUE, "16:00", "20:00", staffA.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: id,
        expectedShiftIds: shifts.map((s) => s._id),
      }),
      "CONFLICT",
    );
  });

  test("expire after cancel, deny, approve or deactivation changes nothing and notifies nobody", async () => {
    const { t, orgA, staffA, bea, orgId, ask, approve, row } = await setup();
    const cy = await addStaff(t, orgId, "Cy");
    const hours = (startTime: string, endTime: string) => ({
      startTime,
      endTime,
    });
    const cancelled = await ask(
      staffA,
      "2026-12-14",
      "2026-12-14",
      hours("07:30", "08:00"),
    );
    const approved = await ask(
      staffA,
      "2026-12-14",
      "2026-12-14",
      hours("08:00", "08:30"),
    );
    const denied = await ask(
      bea,
      "2026-12-14",
      "2026-12-14",
      hours("07:30", "08:00"),
    );
    const deactivated = await ask(
      cy,
      "2026-12-14",
      "2026-12-14",
      hours("07:30", "08:00"),
    );
    await staffA.client.mutation(api.timeOff.cancel, {
      orgId,
      timeOffId: cancelled,
    });
    await approve(approved);
    await orgA.admin.client.mutation(api.timeOff.deny, {
      orgId,
      timeOffId: denied,
    });
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId,
      memberId: cy.memberId,
    });

    vi.setSystemTime(at("2026-12-14", "09:00"));
    for (const id of [cancelled, approved, denied, deactivated]) {
      await t.mutation(internal.timeOff.expire, { timeOffId: id });
    }
    expect(
      (
        await Promise.all([cancelled, approved, denied, deactivated].map(row))
      ).map((r) => r?.status),
    ).toEqual(["cancelled", "approved", "denied", "cancelled"]);
    const expiredNotices = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_memberId", (q) => q.eq("memberId", staffA.memberId))
        .take(50),
    );
    expect(
      expiredNotices.filter(
        (n) => n.kind === "timeOffDecided" && n.outcome === "expired",
      ),
    ).toEqual([]);
    expect(await auditRows(t, orgId, "timeOff.expire")).toEqual([]);
  });

  test("a pending drop on an opened shift is approved, with no requestDecided or shiftRemoved", async () => {
    const { t, staffA, orgId, ask, add, publish, approve, notices } =
      await setup();
    const shiftId = await add(TUE, "07:00", "15:00", staffA.memberId);
    await publish();
    const dropId = await staffA.client.mutation(api.shiftRequests.drop, {
      orgId,
      shiftId,
    });
    await approve(await ask(staffA, TUE, TUE));
    expect(
      await t.run(async (ctx) => ctx.db.get("shiftRequests", dropId)),
    ).toMatchObject({
      status: "approved",
    });
    expect((await notices(staffA)).map((n) => n.kind).sort()).toEqual([
      "shiftsPublished",
      "timeOffDecided",
    ]);
  });

  test("approve leaves a shift that already started", async () => {
    const { t, orgA, staffA, ask, preview, approve } = await setup();
    const started = await insertShift(
      t,
      orgA.orgId,
      orgA.homeId,
      orgA.admin.memberId,
      staffA.memberId,
      at("2026-12-14", "06:00"),
      at("2026-12-14", "10:00"),
    );
    const later = await insertShift(
      t,
      orgA.orgId,
      orgA.homeId,
      orgA.admin.memberId,
      staffA.memberId,
      at("2026-12-14", "12:00"),
      at("2026-12-14", "14:00"),
    );
    const id = await ask(staffA, "2026-12-14", "2026-12-14");
    expect((await preview(id)).shifts.map((s) => s._id)).toEqual([later]);
    expect(await approve(id)).toMatchObject({ openedShifts: 1 });
    const shifts = await t.run(async (ctx) =>
      Promise.all([started, later].map((s) => ctx.db.get("shifts", s))),
    );
    expect(shifts.map((s) => s?.memberId)).toEqual([
      staffA.memberId,
      undefined,
    ]);
  });

  test("Fri 11 PM shift vs all-day Saturday: claim refused if approved, not if pending; approve opens it", async () => {
    const { t, staffA, bea, orgId, ask, add, publish, preview, approve } =
      await setup();
    const cy = await addStaff(t, orgId, "Cy");
    const open = await add("2026-12-25", "23:00", "07:00");
    const cyShift = await add("2026-12-18", "23:00", "07:00", cy.memberId);
    await publish();
    await approve(await ask(staffA, "2026-12-26", "2026-12-26"));
    await expectCode(
      staffA.client.mutation(api.shiftRequests.claim, { orgId, shiftId: open }),
      "CONFLICT",
    );
    await ask(bea, "2026-12-26", "2026-12-26");
    await bea.client.mutation(api.shiftRequests.claim, {
      orgId,
      shiftId: open,
    });

    // Cy works Fri 12-18 11 PM – Sat 7 AM and asks for Saturday 12-19.
    const id = await ask(cy, "2026-12-19", "2026-12-19");
    expect((await preview(id)).shifts.map((s) => s._id)).toEqual([cyShift]);
    expect(await approve(id)).toMatchObject({ openedShifts: 1 });
    expect(
      (await t.run(async (ctx) => ctx.db.get("shifts", cyShift)))?.memberId,
    ).toBeUndefined();
  });

  test("the expiry is scheduled at the end; an early run schedules it again; after it a new request is allowed", async () => {
    const { t, staffA, orgId, ask, row } = await setup();
    const id = await ask(staffA, "2026-12-14", "2026-12-14", {
      startTime: "08:00",
      endTime: "09:00",
    });
    const expiries = () =>
      t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").take(50)).filter(
          (f) => f.name.includes("expire"),
        ),
      );
    expect((await expiries()).map((f) => [f.scheduledTime, f.args[0]])).toEqual(
      [[at("2026-12-14", "09:00"), { timeOffId: id }]],
    );
    await t.mutation(internal.timeOff.expire, { timeOffId: id });
    expect(await expiries()).toHaveLength(2);
    expect((await row(id))?.status).toBe("pending");

    vi.setSystemTime(at("2026-12-14", "09:30"));
    await t.mutation(internal.timeOff.expire, { timeOffId: id });
    expect((await row(id))?.status).toBe("expired");
    await staffA.client.mutation(api.timeOff.request, {
      orgId,
      allDay: true,
      startDate: "2026-12-14",
      endDate: "2026-12-14",
    });
  });

  test("whole days refuse times", async () => {
    const { staffA, orgId } = await setup();
    await expectError(
      staffA.client.mutation(api.timeOff.request, {
        orgId,
        allDay: true,
        startDate: TUE,
        endDate: TUE,
        startTime: "08:00",
      }),
      "VALIDATION",
      "startTime",
    );
  });

  test("an admin can cancel started approved time off, not ended", async () => {
    const { orgA, staffA, orgId, ask, approve } = await setup();
    const id = await ask(staffA, "2026-12-14", "2026-12-14", {
      startTime: "07:30",
      endTime: "08:00",
    });
    await approve(id);
    vi.setSystemTime(at("2026-12-14", "09:00"));
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.cancel, { orgId, timeOffId: id }),
      "CONFLICT",
    );
  });

  test("mine: ended approved time off stays in upcoming (the client splits it); the zone comes back", async () => {
    const { staffA, orgId, ask, approve } = await setup();
    const past = await ask(staffA, "2026-12-14", "2026-12-14", {
      startTime: "07:30",
      endTime: "08:00",
    });
    await approve(past);
    const next = await ask(staffA, TUE, TUE);
    vi.setSystemTime(at("2026-12-14", "09:00"));
    const mine = await staffA.client.query(api.timeOff.mine, { orgId });
    expect(mine.upcoming.map((r) => r._id)).toEqual([past, next]);
    expect(mine.upcoming[0].endsAt).toBeLessThan(Date.now());
    expect(mine.recent).toEqual([]);
    expect(mine.timezone).toBe(TZ);
  });

  test("approve refuses over 200 shifts; the inbox counts to 21 (20+)", async () => {
    const { t, orgA, staffA, bea, orgId, ask, preview } = await setup();
    const hour = 60 * 60 * 1000;
    const from = at("2026-12-20", "00:00");
    for (let i = 0; i < 201; i++) {
      await insertShift(
        t,
        orgId,
        orgA.homeId,
        orgA.admin.memberId,
        staffA.memberId,
        from + i * hour,
        from + (i + 1) * hour,
      );
    }
    for (let i = 0; i < 22; i++) {
      await insertShift(
        t,
        orgId,
        orgA.homeId,
        orgA.admin.memberId,
        bea.memberId,
        from + i * hour,
        from + (i + 1) * hour,
      );
    }
    const big = await ask(staffA, "2026-12-20", "2026-12-29");
    const p = await preview(big);
    expect(p.tooManyShifts).toBe(true);
    expect(p.shifts).toHaveLength(200);
    await expectCode(
      orgA.admin.client.mutation(api.timeOff.approve, {
        orgId,
        timeOffId: big,
        expectedShiftIds: p.shifts.map((s) => s._id),
      }),
      "VALIDATION",
    );
    const beas = await ask(bea, "2026-12-20", "2026-12-21");
    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    const counts = Object.fromEntries(
      inbox.items
        .filter((i) => i.type === "timeOff")
        .map((i) => [i._id, i.affectedShiftCount]),
    );
    expect(counts).toEqual({ [big]: 21, [beas]: 21 });
  });

  test("a full side cuts the inbox after its last row, so nothing sooner is missing", async () => {
    const { t, orgA, staffA, bea, orgId, ask, add, publish } = await setup();
    const open = await add(TUE, "07:00", "15:00");
    await publish();
    // 101 pending claims on Tuesday's shift: the shift side is full.
    await t.run(async (ctx) => {
      for (let i = 0; i < 101; i++) {
        await ctx.db.insert("shiftRequests", {
          orgId,
          shiftId: open,
          homeId: orgA.homeId,
          startsAt: at(TUE, "07:00"),
          endsAt: at(TUE, "15:00"),
          kind: "claim",
          requesterId: staffA.memberId,
          status: "pending",
        });
      }
    });
    const sooner = await ask(bea, MON, MON);
    await ask(staffA, WED, WED);
    const inbox = await orgA.admin.client.query(api.requests.inbox, {
      orgId,
      now: Date.now(),
    });
    expect(inbox.truncated).toBe(true);
    const timeOffIds = inbox.items.flatMap((i) =>
      i.type === "timeOff" ? [i._id] : [],
    );
    // Wednesday's request comes after the cut (a 102nd Tuesday claim could
    // be missing before it); Monday's stays.
    expect(timeOffIds).toEqual([sooner]);
    expect(inbox.items).toHaveLength(101);
  });
});
