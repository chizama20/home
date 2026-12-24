// Step 6c: shifts.openShifts, shiftRequests.claim / drop / cancel / mine /
// pending / approve / deny, and how shift edits, removals and deactivation
// resolve pending requests.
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
import { makeFunctionReference } from "convex/server";
import * as shiftRequestsModule from "./shiftRequests";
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

// "Now" is Mon 2026-12-14 7:00 AM in Detroit. The week used is
// Sun 12-20 .. Sat 12-26. The 7-day email window ends Mon 12-21 7:00 AM:
// a Sunday shift is inside it, Tuesday's outside.
const NOW = Date.UTC(2026, 11, 14, 12, 0);
const WEEK = "2026-12-20";
const SUN = "2026-12-20";
const TUE = "2026-12-22";
const REASON = "Resident Jane Doe has an appointment";
const NOTE = "Resident John Roe needs meds";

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

// Runs the scheduled notifications.sendEmails.
async function runEmails(t: Test) {
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
}

async function verifyEmail(t: Test, member: SeededMember) {
  await t.run(async (ctx) =>
    ctx.db.patch("users", member.userId, { emailVerificationTime: Date.now() }),
  );
}

// seed() plus two more verified staff (Bea, Cy) and a second home (Oak,
// Chicago). Helpers create and publish shifts as the admin.
async function setup() {
  const t = newTestWithComponents();
  const seeded = await seed(t);
  const { orgA } = seeded;
  const bea = await addStaff(t, orgA.orgId, "Bea");
  const cy = await addStaff(t, orgA.orgId, "Cy");
  for (const m of [orgA.admin, seeded.staffA, bea, cy]) await verifyEmail(t, m);
  const oakId = await orgA.admin.client.mutation(api.homes.create, {
    orgId: orgA.orgId,
    name: "Oak House",
    timezone: "America/Chicago",
  });
  const add = (
    date: string,
    startTime: string,
    endTime: string,
    extra: {
      memberId?: Id<"members">;
      homeId?: Id<"homes">;
      note?: string;
    } = {},
  ) =>
    orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: extra.homeId ?? orgA.homeId,
      date,
      startTime,
      endTime,
      ...(extra.memberId === undefined ? {} : { memberId: extra.memberId }),
      ...(extra.note === undefined ? {} : { note: extra.note }),
    });
  const publish = async (homeId: Id<"homes"> = orgA.homeId) => {
    const { draftCount } = await orgA.admin.client.query(
      api.shifts.publishWeekPreview,
      {
        orgId: orgA.orgId,
        homeId,
        date: WEEK,
        now: Date.now(),
      },
    );
    await orgA.admin.client.mutation(api.shifts.publishWeek, {
      orgId: orgA.orgId,
      homeId,
      date: WEEK,
      expectedDraftCount: draftCount,
    });
    // The publish digests aren't what these tests look at.
    await runEmails(t);
    sent = [];
  };
  // An open published shift at Maple, Sunday 7-3 unless told otherwise.
  const openShift = async (
    date = SUN,
    startTime = "07:00",
    endTime = "15:00",
  ) => {
    const shiftId = await add(date, startTime, endTime, { note: NOTE });
    await publish();
    return shiftId;
  };
  const claim = (who: SeededMember, shiftId: Id<"shifts">) =>
    who.client.mutation(api.shiftRequests.claim, {
      orgId: orgA.orgId,
      shiftId,
    });
  const drop = (who: SeededMember, shiftId: Id<"shifts">, reason?: string) =>
    who.client.mutation(api.shiftRequests.drop, {
      orgId: orgA.orgId,
      shiftId,
      ...(reason === undefined ? {} : { reason }),
    });
  const approve = (requestId: Id<"shiftRequests">) =>
    orgA.admin.client.mutation(api.shiftRequests.approve, {
      orgId: orgA.orgId,
      requestId,
    });
  const deny = (requestId: Id<"shiftRequests">) =>
    orgA.admin.client.mutation(api.shiftRequests.deny, {
      orgId: orgA.orgId,
      requestId,
    });
  // The Requests inbox (requests.inbox), as of now.
  const queue = () =>
    orgA.admin.client.query(api.requests.inbox, {
      orgId: orgA.orgId,
      now: Date.now(),
    });
  // The inbox's shift request ids in order.
  const queueIds = async () =>
    (await queue()).items.flatMap((item) =>
      item.type === "shift" ? [item._id] : [],
    );
  const mine = (who: SeededMember) =>
    who.client.query(api.shiftRequests.mine, { orgId: orgA.orgId });
  // The admin edits a Maple shift on SUN 07:00-15:00, changing only what's given.
  const editShift = (
    shiftId: Id<"shifts">,
    change: {
      memberId?: Id<"members">;
      homeId?: Id<"homes">;
      startTime?: string;
      note?: string;
      notify?: boolean;
    },
  ) =>
    orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId,
      homeId: change.homeId ?? orgA.homeId,
      date: SUN,
      startTime: change.startTime ?? "07:00",
      endTime: "15:00",
      ...(change.memberId === undefined ? {} : { memberId: change.memberId }),
      ...(change.note === undefined ? {} : { note: change.note }),
      ...(change.notify === undefined ? {} : { notify: change.notify }),
    });
  // Runs the scheduled expiry as if its time had come (the clock must be
  // past the shift's start).
  const expire = (requestId: Id<"shiftRequests">) =>
    t.mutation(internal.shiftRequests.expire, { requestId });
  const request = (requestId: Id<"shiftRequests">) =>
    t.run(async (ctx) => ctx.db.get("shiftRequests", requestId));
  const shift = (shiftId: Id<"shifts">) =>
    t.run(async (ctx) => ctx.db.get("shifts", shiftId));
  const notices = (memberId: Id<"members">) =>
    t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
        .take(100),
    );
  // A member's notices other than publish digests.
  const requestNotices = async (memberId: Id<"members">) =>
    (await notices(memberId)).filter((n) => n.kind !== "shiftsPublished");
  return {
    t,
    ...seeded,
    bea,
    cy,
    oakId,
    add,
    publish,
    openShift,
    claim,
    drop,
    approve,
    deny,
    queue,
    queueIds,
    mine,
    editShift,
    expire,
    requestNotices,
    request,
    shift,
    notices,
  };
}

// Asserts a CONFLICT whose message matches `pattern`.
async function expectConflict(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: { code?: string; message?: string } }).data;
    return data?.code === "CONFLICT" && pattern.test(data.message ?? "");
  }, `expected CONFLICT matching ${pattern}`);
}

describe("permissions", () => {
  test("the old approval queue (shiftRequests.pending) is gone from the public api", async () => {
    // @ts-expect-error -- removed in Step 7b; the inbox is requests.inbox.
    void api.shiftRequests.pending;
    expect("pending" in shiftRequestsModule).toBe(false);
    const { orgA } = await setup();
    await expect(
      orgA.admin.client.query(
        makeFunctionReference<"query">("shiftRequests:pending"),
        { orgId: orgA.orgId },
      ),
    ).rejects.toThrow();
  });

  test("staff can't see the queue or decide", async () => {
    const { orgA, staffA, openShift, claim } = await setup();
    const requestId = await claim(staffA, await openShift());
    await expectCode(
      staffA.client.query(api.requests.inbox, {
        orgId: orgA.orgId,
        now: Date.now(),
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staffA.client.mutation(api.shiftRequests.approve, {
        orgId: orgA.orgId,
        requestId,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staffA.client.mutation(api.shiftRequests.deny, {
        orgId: orgA.orgId,
        requestId,
      }),
      "FORBIDDEN",
    );
  });

  test("another org can't claim, drop, decide, cancel or list: NOT_FOUND / nothing", async () => {
    const { orgA, orgB, staffA, openShift, claim } = await setup();
    const shiftId = await openShift();
    const requestId = await claim(staffA, shiftId);
    const asB = { orgId: orgB.orgId };
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.claim, { ...asB, shiftId }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.drop, { ...asB, shiftId }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.approve, {
        ...asB,
        requestId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.deny, { ...asB, requestId }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.cancel, {
        ...asB,
        requestId,
      }),
      "NOT_FOUND",
    );
    expect(
      (await orgB.admin.client.query(api.requests.inbox, { ...asB, now: NOW }))
        .items,
    ).toEqual([]);
    expect(
      (
        await orgB.admin.client.query(api.shifts.openShifts, {
          ...asB,
          now: NOW,
        })
      ).shifts,
    ).toEqual([]);
    // Org A's id with an org B caller is refused at the door.
    await expectCode(
      orgB.admin.client.mutation(api.shiftRequests.approve, {
        orgId: orgA.orgId,
        requestId,
      }),
      "FORBIDDEN",
    );
  });

  test("cancel is own-only: another member's request is NOT_FOUND, admins included", async () => {
    const { orgA, staffA, bea, openShift, claim, request } = await setup();
    const requestId = await claim(staffA, await openShift());
    await expectCode(
      bea.client.mutation(api.shiftRequests.cancel, {
        orgId: orgA.orgId,
        requestId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgA.admin.client.mutation(api.shiftRequests.cancel, {
        orgId: orgA.orgId,
        requestId,
      }),
      "NOT_FOUND",
    );
    expect((await request(requestId))?.status).toBe("pending");
  });

  test("a deactivated member can't request", async () => {
    const { orgA, bea, openShift, claim } = await setup();
    const shiftId = await openShift();
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: bea.memberId,
    });
    await expectCode(claim(bea, shiftId), "FORBIDDEN");
  });
});

describe("claim", () => {
  test("refuses drafts (NOT_FOUND), assigned, own, started and duplicate (CONFLICT)", async () => {
    const { staffA, bea, add, publish, openShift, claim } = await setup();
    const draft = await add(TUE, "07:00", "15:00");
    await expectCode(claim(staffA, draft), "NOT_FOUND");

    const beas = await add(TUE, "15:00", "23:00", { memberId: bea.memberId });
    await publish();
    await expectCode(claim(staffA, beas), "CONFLICT");
    await expectCode(claim(bea, beas), "CONFLICT");

    const open = await openShift();
    await claim(staffA, open);
    await expectConflict(claim(staffA, open), /already asked/);

    vi.setSystemTime(zonedWallToUtc(SUN, "07:00", TZ));
    await expectConflict(claim(bea, open), /already started/);
  });

  test("refuses a shift overlapping one the caller works at any home", async () => {
    const { staffA, oakId, add, publish, openShift, claim, mine } =
      await setup();
    // Oak is Chicago: 6:00-10:00 there is 7:00-11:00 in Detroit.
    await add(SUN, "06:00", "10:00", {
      memberId: staffA.memberId,
      homeId: oakId,
    });
    await publish(oakId);
    const open = await openShift();
    await expectConflict(
      claim(staffA, open),
      /^You're already working .* at Oak House/,
    );
    expect((await mine(staffA)).pending).toEqual([]);
  });

  test("records a pending request, audited without free text, expiry scheduled at the start", async () => {
    const { t, orgA, staffA, openShift, claim, request } = await setup();
    const shiftId = await openShift();
    const requestId = await claim(staffA, shiftId);
    const startsAt = zonedWallToUtc(SUN, "07:00", TZ);
    expect(await request(requestId)).toMatchObject({
      orgId: orgA.orgId,
      shiftId,
      homeId: orgA.homeId,
      kind: "claim",
      requesterId: staffA.memberId,
      status: "pending",
      startsAt,
    });
    const audit = await auditRows(t, orgA.orgId, "shiftRequests.claim");
    expect(audit).toMatchObject([
      {
        actorId: staffA.memberId,
        after: { status: "pending", hasReason: false },
      },
    ]);
    const scheduled = await t.run(async (ctx) =>
      ctx.db.system.query("_scheduled_functions").take(50),
    );
    expect(
      scheduled.filter(
        (f) => f.name.includes("shiftRequests") && f.name.includes("expire"),
      ),
    ).toMatchObject([{ scheduledTime: startsAt, args: [{ requestId }] }]);
  });

  test("20 pending per person: the 21st is refused until one is cancelled", async () => {
    const { t, orgA, staffA, add, publish, claim } = await setup();
    // A fresh staffRequest bucket before each claim: this tests the cap,
    // not the rate limit (rateLimits.test.ts).
    const resetLimit = () =>
      t.run(async (ctx) => rateLimiter.reset(ctx, "staffRequest", { key: staffA.memberId }));
    const shiftIds: Id<"shifts">[] = [];
    for (let day = 0; day < 7; day++) {
      for (const [start, end] of [
        ["07:00", "08:00"],
        ["09:00", "10:00"],
        ["11:00", "12:00"],
      ]) {
        shiftIds.push(await add(`2026-12-${20 + day}`, start, end));
      }
    }
    await publish();
    const requestIds = [];
    for (const shiftId of shiftIds.slice(0, 20)) {
      await resetLimit();
      requestIds.push(await claim(staffA, shiftId));
    }
    await resetLimit();
    await expectConflict(claim(staffA, shiftIds[20]), /20 requests waiting/);
    await staffA.client.mutation(api.shiftRequests.cancel, {
      orgId: orgA.orgId,
      requestId: requestIds[0],
    });
    await claim(staffA, shiftIds[20]);
  });

  test("50 claims per shift: the 51st is refused; filling a shift with 50 claims commits", async () => {
    const { t, orgA, openShift, claim, editShift, queueIds } = await setup();
    const shiftId = await openShift();
    const claimers: SeededMember[] = [];
    for (let i = 0; i < 51; i++)
      claimers.push(await addStaff(t, orgA.orgId, `Claimer${i}`));
    for (const who of claimers.slice(0, 50)) await claim(who, shiftId);
    await expectConflict(claim(claimers[50], shiftId), /a lot of requests/);

    await editShift(shiftId, { memberId: claimers[7].memberId });
    expect(await queueIds()).toEqual([]);
    const rows = await t.run(async (ctx) =>
      ctx.db
        .query("shiftRequests")
        .withIndex("by_shiftId_and_status", (q) => q.eq("shiftId", shiftId))
        .take(100),
    );
    expect(rows.filter((r) => r.status === "denied")).toHaveLength(49);
    expect(
      rows.filter((r) => r.status === "approved").map((r) => r.requesterId),
    ).toEqual([claimers[7].memberId]);
  });
});

describe("approve and deny", () => {
  test("two claims on one shift: approving one assigns it and denies the other; only the approval is emailed", async () => {
    const {
      t,
      orgA,
      staffA,
      bea,
      cy,
      openShift,
      claim,
      approve,
      request,
      shift,
      queue,
      queueIds,
      requestNotices,
    } = await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    const b = await claim(bea, shiftId);
    // Oldest request first within one shift.
    const { items } = await queue();
    expect(
      items.map((r) =>
        r.type === "shift" ? [r._id, r.requesterName, r.shiftId] : null,
      ),
    ).toEqual([
      [a, "StaffA", shiftId],
      [b, "Bea", shiftId],
    ]);
    expect(items[0]).toMatchObject({ homeName: "Maple House", timezone: TZ });

    await approve(b);
    expect((await shift(shiftId))?.memberId).toBe(bea.memberId);
    expect(await request(b)).toMatchObject({
      status: "approved",
      decidedBy: orgA.admin.memberId,
    });
    expect(await request(a)).toMatchObject({
      status: "denied",
      closedBecause: "shiftFilled",
    });
    expect(await queueIds()).toEqual([]);

    expect(await requestNotices(bea.memberId)).toMatchObject([
      { kind: "requestDecided", requestKind: "claim", outcome: "approved" },
    ]);
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", requestKind: "claim", outcome: "denied" },
    ]);
    expect(await requestNotices(cy.memberId)).toEqual([]);

    await runEmails(t);
    expect(sent.map((e) => [e.to, e.subject])).toEqual([
      ["bea@example.com", "Shift request approved at Maple House"],
    ]);
    const list = await staffA.client.query(api.notifications.list, {
      orgId: orgA.orgId,
    });
    expect(list[0]).toMatchObject({
      kind: "requestDecided",
      title: "Request not approved",
      body: "You didn't get the open shift Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House.",
      weekDate: SUN,
      opens: "myShifts",
    });
  });

  test("a second approval after the first has committed is CONFLICT (convex-test runs mutations one at a time, so OCC itself isn't exercised)", async () => {
    const { staffA, bea, openShift, claim, approve, shift } = await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    const b = await claim(bea, shiftId);
    const results = await Promise.allSettled([approve(a), approve(b)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(
      (r) => r.status === "rejected",
    ) as PromiseRejectedResult;
    expect((rejected.reason as { data?: { code?: string } }).data?.code).toBe(
      "CONFLICT",
    );
    expect([staffA.memberId, bea.memberId]).toContain(
      (await shift(shiftId))?.memberId,
    );
  });

  test("approve re-checks overlap: CONFLICT if the claimer was booked meanwhile", async () => {
    const { staffA, add, openShift, claim, approve, request, shift } =
      await setup();
    const shiftId = await openShift();
    const requestId = await claim(staffA, shiftId);
    await add(SUN, "10:00", "18:00", { memberId: staffA.memberId });
    await expectConflict(approve(requestId), /^StaffA is already working/);
    expect((await request(requestId))?.status).toBe("pending");
    expect((await shift(shiftId))?.memberId).toBeUndefined();
  });

  test("approve and deny refuse answered and started requests", async () => {
    const { staffA, bea, openShift, claim, approve, deny } = await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    const b = await claim(bea, shiftId);
    await deny(a);
    await expectConflict(approve(a), /no longer waiting for an answer/);
    await expectConflict(deny(a), /no longer waiting for an answer/);
    vi.setSystemTime(zonedWallToUtc(SUN, "07:00", TZ));
    await expectConflict(approve(b), /already started/);
    await expectConflict(deny(b), /already started/);
  });

  test("deny leaves the shift alone, tells the claimer in-app only; audited", async () => {
    const { t, orgA, staffA, openShift, claim, deny, shift, requestNotices } =
      await setup();
    const shiftId = await openShift();
    const requestId = await claim(staffA, shiftId);
    await deny(requestId);
    expect((await shift(shiftId))?.memberId).toBeUndefined();
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", outcome: "denied" },
    ]);
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(await auditRows(t, orgA.orgId, "shiftRequests.deny")).toMatchObject([
      {
        actorId: orgA.admin.memberId,
        before: { status: "pending" },
        after: { status: "denied" },
      },
    ]);
  });

  test("an admin approving their own claim gets no notice", async () => {
    const { orgA, openShift, claim, approve, shift, requestNotices } =
      await setup();
    const shiftId = await openShift();
    const requestId = await claim(orgA.admin, shiftId);
    await approve(requestId);
    expect((await shift(shiftId))?.memberId).toBe(orgA.admin.memberId);
    expect(await requestNotices(orgA.admin.memberId)).toEqual([]);
  });
});

describe("drop", () => {
  test("approving a drop opens the shift (still published), emailed; the admin can reassign it", async () => {
    const {
      t,
      orgA,
      staffA,
      bea,
      add,
      publish,
      drop,
      approve,
      request,
      shift,
      requestNotices,
      editShift,
    } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    await publish();
    const requestId = await drop(staffA, shiftId, "  Family thing  ");
    expect(await request(requestId)).toMatchObject({
      kind: "drop",
      reason: "Family thing",
    });
    // Still theirs until approved.
    expect((await shift(shiftId))?.memberId).toBe(staffA.memberId);

    await approve(requestId);
    expect((await shift(shiftId))?.status).toBe("published");
    expect((await shift(shiftId))?.memberId).toBeUndefined();
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", requestKind: "drop", outcome: "approved" },
    ]);
    await runEmails(t);
    expect(sent.map((e) => e.subject)).toEqual([
      "Shift request approved at Maple House",
    ]);
    const shiftAudit = await auditRows(t, orgA.orgId, "shifts.update");
    expect(shiftAudit.at(-1)).toMatchObject({
      before: { memberId: staffA.memberId },
      after: { requestId },
    });

    await editShift(shiftId, { memberId: bea.memberId });
    expect((await shift(shiftId))?.memberId).toBe(bea.memberId);
  });

  test("a denied drop is emailed inside 7 days (they must still show up), in-app only beyond", async () => {
    const { t, staffA, bea, add, publish, drop, deny, requestNotices } =
      await setup();
    const near = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    const far = await add(TUE, "07:00", "15:00", { memberId: bea.memberId });
    await publish();
    await deny(await drop(staffA, near));
    await deny(await drop(bea, far));
    await runEmails(t);
    expect(sent.map((e) => [e.to, e.subject])).toEqual([
      ["staffa@example.com", "Shift request not approved at Maple House"],
    ]);
    expect(await requestNotices(bea.memberId)).toMatchObject([
      { kind: "requestDecided", outcome: "denied" },
    ]);
  });

  test("refuses someone else's shift, a started one, a duplicate and a long reason", async () => {
    const { staffA, bea, add, publish, drop } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    await publish();
    await expectConflict(drop(bea, shiftId), /not working this shift/);
    await expectError(
      drop(staffA, shiftId, "x".repeat(201)),
      "VALIDATION",
      "reason",
    );
    await drop(staffA, shiftId);
    await expectConflict(drop(staffA, shiftId), /already asked/);
    vi.setSystemTime(zonedWallToUtc(SUN, "08:00", TZ));
    await expectConflict(drop(staffA, shiftId), /already started/);
  });

  test("admins hear in-app about drops starting within 7 days, not later ones; never emailed", async () => {
    const { t, orgA, staffA, add, publish, drop, requestNotices } =
      await setup();
    const near = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    const far = await add(TUE, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await drop(staffA, near);
    await drop(staffA, far);
    expect(await requestNotices(orgA.admin.memberId)).toMatchObject([
      {
        kind: "dropRequested",
        requesterId: staffA.memberId,
        startsAt: zonedWallToUtc(SUN, "07:00", TZ),
      },
    ]);
    const list = await orgA.admin.client.query(api.notifications.list, {
      orgId: orgA.orgId,
    });
    expect(list[0]).toMatchObject({
      kind: "dropRequested",
      title: "Drop request",
      body: "StaffA can't make Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House.",
      opens: "requests",
    });
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("an admin dropping their own shift isn't told about it", async () => {
    const { orgA, add, publish, drop, requestNotices } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: orgA.admin.memberId,
    });
    await publish();
    await drop(orgA.admin, shiftId);
    expect(await requestNotices(orgA.admin.memberId)).toEqual([]);
  });
});

describe("cancel, mine and expiry", () => {
  test("cancel closes the caller's pending request once; mine lists pending and recent", async () => {
    const {
      orgA,
      staffA,
      openShift,
      add,
      publish,
      claim,
      drop,
      mine,
      request,
    } = await setup();
    const open = await openShift();
    const own = await add(TUE, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    const c = await claim(staffA, open);
    const d = await drop(staffA, own, "Sick");

    const before = await mine(staffA);
    expect(before.pending.map((r) => [r._id, r.kind, r.status])).toEqual([
      [c, "claim", "pending"],
      [d, "drop", "pending"],
    ]);
    expect(before.pending[1]).toMatchObject({
      homeName: "Maple House",
      timezone: TZ,
      reason: "Sick",
    });
    expect(before.recent).toEqual([]);

    await staffA.client.mutation(api.shiftRequests.cancel, {
      orgId: orgA.orgId,
      requestId: c,
    });
    expect(await request(c)).toMatchObject({
      status: "cancelled",
      decidedBy: staffA.memberId,
    });
    await expectConflict(
      staffA.client.mutation(api.shiftRequests.cancel, {
        orgId: orgA.orgId,
        requestId: c,
      }),
      /no longer waiting for an answer/,
    );
    const after = await mine(staffA);
    expect(after.pending.map((r) => r._id)).toEqual([d]);
    expect(after.recent).toMatchObject([
      { _id: c, status: "cancelled", closedBecause: null },
    ]);
  });

  test("a drop still pending at the start expires: recent shows it, cancel is CONFLICT, the person is told in-app", async () => {
    const {
      t,
      orgA,
      staffA,
      add,
      publish,
      drop,
      mine,
      expire,
      request,
      queueIds,
      requestNotices,
    } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    await publish();
    const d = await drop(staffA, shiftId);
    // Too early: left alone.
    await expire(d);
    expect((await request(d))?.status).toBe("pending");

    vi.setSystemTime(zonedWallToUtc(SUN, "07:00", TZ));
    await expire(d);
    expect(await request(d)).toMatchObject({
      status: "expired",
      decidedAt: Date.now(),
    });
    expect(await queueIds()).toEqual([]);
    const view = await mine(staffA);
    expect(view.pending).toEqual([]);
    expect(view.recent).toMatchObject([{ _id: d, status: "expired" }]);
    await expectConflict(
      staffA.client.mutation(api.shiftRequests.cancel, {
        orgId: orgA.orgId,
        requestId: d,
      }),
      /no longer waiting for an answer/,
    );
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", requestKind: "drop", outcome: "expired" },
    ]);
    const list = await staffA.client.query(api.notifications.list, {
      orgId: orgA.orgId,
    });
    expect(list[0].body).toBe(
      "Nobody answered your request to drop Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House; you're still on this shift.",
    );
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(
      await auditRows(t, orgA.orgId, "shiftRequests.expire"),
    ).toMatchObject([
      { actorId: staffA.memberId, after: { status: "expired" } },
    ]);
  });

  test("an expired claim tells nobody", async () => {
    const { staffA, openShift, claim, expire, request, requestNotices } =
      await setup();
    const c = await claim(staffA, await openShift());
    vi.setSystemTime(zonedWallToUtc(SUN, "07:00", TZ));
    await expire(c);
    expect((await request(c))?.status).toBe("expired");
    expect(await requestNotices(staffA.memberId)).toEqual([]);
  });

  test("recent lists the most recently closed first", async () => {
    const { staffA, openShift, claim, deny, mine } = await setup();
    const first = await claim(staffA, await openShift(SUN));
    const second = await claim(staffA, await openShift(TUE));
    await deny(second);
    vi.setSystemTime(Date.now() + 1000);
    await deny(first);
    expect((await mine(staffA)).recent.map((r) => r._id)).toEqual([
      first,
      second,
    ]);
  });

  test("the inbox is bounded at 100 shift requests with truncated", async () => {
    const { t, orgA, staffA, openShift, queue } = await setup();
    const shiftId = await openShift();
    await t.run(async (ctx) => {
      for (let i = 0; i < 101; i++) {
        await ctx.db.insert("shiftRequests", {
          orgId: orgA.orgId,
          shiftId,
          homeId: orgA.homeId,
          startsAt: zonedWallToUtc(SUN, "07:00", TZ),
          endsAt: zonedWallToUtc(SUN, "15:00", TZ),
          kind: "claim",
          requesterId: staffA.memberId,
          status: "pending",
        });
      }
    });
    const view = await queue();
    expect(view.truncated).toBe(true);
    expect(view.items).toHaveLength(100);
  });
});

describe("shift changes resolve pending requests", () => {
  test("removing a shift cancels its requests; claimers are told in-app", async () => {
    const {
      t,
      orgA,
      staffA,
      bea,
      openShift,
      claim,
      request,
      requestNotices,
      mine,
    } = await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    const b = await claim(bea, shiftId);
    await orgA.admin.client.mutation(api.shifts.remove, {
      orgId: orgA.orgId,
      shiftId,
    });
    for (const id of [a, b]) {
      expect(await request(id)).toMatchObject({
        status: "cancelled",
        closedBecause: "shiftRemoved",
      });
    }
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", outcome: "shiftRemoved" },
    ]);
    await runEmails(t);
    expect(sent).toEqual([]);
    expect((await mine(staffA)).recent).toMatchObject([
      {
        _id: a,
        status: "cancelled",
        closedBecause: "shiftRemoved",
        homeName: "Maple House",
      },
    ]);
  });

  test("assigning directly approves the assignee's claim and denies the others", async () => {
    const {
      orgA,
      staffA,
      bea,
      cy,
      openShift,
      claim,
      request,
      requestNotices,
      editShift,
    } = await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    const b = await claim(bea, shiftId);
    await editShift(shiftId, { memberId: bea.memberId });
    expect(await request(b)).toMatchObject({
      status: "approved",
      decidedBy: orgA.admin.memberId,
    });
    expect(await request(a)).toMatchObject({
      status: "denied",
      closedBecause: "shiftFilled",
    });
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", outcome: "denied" },
    ]);
    // Bea hears through shiftAssigned only.
    expect(await requestNotices(bea.memberId)).toMatchObject([
      { kind: "shiftAssigned" },
    ]);
    expect(await requestNotices(cy.memberId)).toEqual([]);
  });

  test("notify: false emails nobody; everyone is still told in-app", async () => {
    const { t, staffA, bea, openShift, claim, editShift, requestNotices } =
      await setup();
    const shiftId = await openShift();
    await claim(staffA, shiftId);
    await editShift(shiftId, { memberId: bea.memberId, notify: false });
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { outcome: "denied" },
    ]);
    expect(await requestNotices(bea.memberId)).toMatchObject([
      { kind: "shiftAssigned" },
    ]);
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("changing the times cancels pending requests and tells the requester; a note-only edit doesn't", async () => {
    const { staffA, openShift, claim, request, editShift, requestNotices } =
      await setup();
    const shiftId = await openShift();
    const a = await claim(staffA, shiftId);
    await editShift(shiftId, { note: "Bring keys" });
    expect((await request(a))?.status).toBe("pending");
    await editShift(shiftId, { startTime: "08:00" });
    expect(await request(a)).toMatchObject({
      status: "cancelled",
      closedBecause: "shiftChanged",
    });
    expect(await requestNotices(staffA.memberId)).toMatchObject([
      { kind: "requestDecided", outcome: "shiftChanged" },
    ]);
  });

  test("a home-only change cancels a pending drop; the dropper hears both notices", async () => {
    const {
      staffA,
      oakId,
      add,
      publish,
      drop,
      request,
      editShift,
      requestNotices,
    } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    await publish();
    const d = await drop(staffA, shiftId);
    await editShift(shiftId, { memberId: staffA.memberId, homeId: oakId });
    expect(await request(d)).toMatchObject({
      status: "cancelled",
      closedBecause: "shiftChanged",
    });
    expect(
      (await requestNotices(staffA.memberId)).map((n) => [
        n.kind,
        n.kind === "requestDecided" ? n.outcome : null,
      ]),
    ).toEqual([
      ["shiftChanged", null],
      ["requestDecided", "shiftChanged"],
    ]);
  });

  test("reassigning or opening a shift with a pending drop approves the drop", async () => {
    const { orgA, staffA, bea, add, publish, drop, request, editShift } =
      await setup();
    const reassigned = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    const opened = await add(SUN, "07:00", "15:00", { memberId: bea.memberId });
    await publish();
    const d1 = await drop(staffA, reassigned);
    const d2 = await drop(bea, opened);
    await editShift(reassigned, { memberId: orgA.admin.memberId });
    await editShift(opened, {});
    for (const id of [d1, d2]) {
      expect(await request(id)).toMatchObject({
        status: "approved",
        decidedBy: orgA.admin.memberId,
      });
    }
  });

  test("deactivating a member cancels their pending requests", async () => {
    const {
      t,
      orgA,
      staffA,
      openShift,
      add,
      publish,
      claim,
      drop,
      request,
      queueIds,
    } = await setup();
    const open = await openShift();
    const own = await add(TUE, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    const c = await claim(staffA, open);
    const d = await drop(staffA, own);
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    for (const id of [c, d]) {
      expect(await request(id)).toMatchObject({
        status: "cancelled",
        closedBecause: "memberDeactivated",
      });
    }
    expect(await queueIds()).toEqual([]);
    expect(await auditRows(t, orgA.orgId, "shiftRequests.cancel")).toHaveLength(
      2,
    );
  });
});

describe("privacy", () => {
  test("reasons and notes never reach notifications, emails or audit rows", async () => {
    const { t, orgA, staffA, add, publish, drop, approve, queue } =
      await setup();
    const shiftId = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
      note: NOTE,
    });
    await publish();
    const requestId = await drop(staffA, shiftId, REASON);
    // Admins see the reason in the inbox.
    expect((await queue()).items).toMatchObject([
      { _id: requestId, kind: "drop", requesterName: "StaffA", reason: REASON },
    ]);
    await approve(requestId);
    await runEmails(t);
    expect(sent).toHaveLength(1);
    const everything = JSON.stringify({
      sent,
      staffList: await staffA.client.query(api.notifications.list, {
        orgId: orgA.orgId,
      }),
      adminList: await orgA.admin.client.query(api.notifications.list, {
        orgId: orgA.orgId,
      }),
      rows: await t.run(async (ctx) =>
        ctx.db
          .query("notifications")
          .withIndex("by_orgId", (q) => q.eq("orgId", orgA.orgId))
          .take(100),
      ),
      audit: await t.run(async (ctx) =>
        ctx.db
          .query("auditLog")
          .withIndex("by_orgId", (q) => q.eq("orgId", orgA.orgId))
          .take(500),
      ),
    });
    expect(everything).not.toContain("Jane");
    expect(everything).not.toContain("John");
    expect(await auditRows(t, orgA.orgId, "shiftRequests.drop")).toMatchObject([
      { after: { hasReason: true } },
    ]);
  });

  test("unverified emails get the notice but no email", async () => {
    const { t, cy, openShift, claim, approve, notices } = await setup();
    await t.run(async (ctx) =>
      ctx.db.patch("users", cy.userId, { emailVerificationTime: undefined }),
    );
    await approve(await claim(cy, await openShift()));
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(
      (await notices(cy.memberId)).filter((n) => n.kind === "requestDecided"),
    ).toHaveLength(1);
  });
});

describe("shifts.openShifts and shifts.mine", () => {
  test("upcoming published open shifts at every home, soonest first, with request and clash", async () => {
    const { orgA, staffA, bea, oakId, add, publish, claim } = await setup();
    const maple = await add(SUN, "07:00", "15:00");
    // 7:00-13:00 in Chicago is 8:00-14:00 in Detroit: clear of Bea's shift.
    const oak = await add(TUE, "07:00", "13:00", { homeId: oakId });
    const clashing = await add(TUE, "15:00", "23:00");
    // Bea works Tue 15:00-23:00 at Maple, overlapping `clashing`.
    await add(TUE, "15:00", "23:00", { memberId: bea.memberId });
    await publish();
    await publish(oakId);
    await add(SUN, "15:00", "23:00"); // a draft: hidden
    const requestId = await claim(staffA, maple);

    const view = await bea.client.query(api.shifts.openShifts, {
      orgId: orgA.orgId,
      now: Date.now(),
    });
    expect(view.truncated).toBe(false);
    expect(
      view.shifts.map((s) => [s._id, s.homeName, s.date, s.clash]),
    ).toEqual([
      [maple, "Maple House", SUN, false],
      [oak, "Oak House", TUE, false],
      [clashing, "Maple House", TUE, true],
    ]);
    const forStaff = await staffA.client.query(api.shifts.openShifts, {
      orgId: orgA.orgId,
      now: Date.now(),
    });
    expect(forStaff.shifts.map((s) => s.myRequestId)).toEqual([
      requestId,
      null,
      null,
    ]);

    const later = await staffA.client.query(api.shifts.openShifts, {
      orgId: orgA.orgId,
      now: zonedWallToUtc(SUN, "07:00", TZ),
    });
    expect(later.shifts.map((s) => s._id)).toEqual([oak, clashing]);
  });

  test("shifts.mine marks a shift with the caller's pending drop", async () => {
    const { orgA, staffA, add, publish, drop } = await setup();
    const asked = await add(SUN, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    const other = await add(TUE, "07:00", "15:00", {
      memberId: staffA.memberId,
    });
    await publish();
    const requestId = await drop(staffA, asked);
    const view = await staffA.client.query(api.shifts.mine, {
      orgId: orgA.orgId,
      date: WEEK,
    });
    expect(view.shifts.map((s) => [s._id, s.myRequestId])).toEqual([
      [asked, requestId],
      [other, null],
    ]);
  });
});
