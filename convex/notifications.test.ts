// Step 6b: shifts.publishWeek / publishWeekPreview / mine, notifications on
// live edits of published shifts, notifications.list / unreadCount /
// markRead / markAllRead, and the schedule emails (lib/email.ts
// sendScheduleEmail) sent by the scheduled notifications.sendEmails.
import { Resend } from "@convex-dev/resend";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { zonedWallToUtc } from "./lib/localTime";
import { rateLimiter } from "./lib/rateLimits";
import {
  addStaff,
  auditRows,
  expectCode,
  newTestWithComponents,
  seed,
  type SeededMember,
  type Test,
} from "./test.helpers";

const SITE_URL = "http://localhost:3000";
const TZ = "America/Detroit";
const ENV_KEYS = [
  "SITE_URL",
  "RESEND_API_KEY",
  "RESEND_TEST_MODE",
  "DEV_LOG_AUTH_LINKS",
  "CONVEX_CLOUD_URL",
] as const;
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

// "Now" is Mon 2026-12-14 7:00 AM in Detroit. The week published is
// Sun 12-20 .. Sat 12-26 (the org's week starts on Sunday). The 7-day email
// window ends Mon 12-21 7:00 AM: a 12-20 shift is inside it, 12-22 outside.
const NOW = Date.UTC(2026, 11, 14, 12, 0);
const WEEK = "2026-12-20";
const SUN = "2026-12-20";
const MON = "2026-12-21";
const TUE = "2026-12-22";
const WED = "2026-12-23";
const NOTE = "Resident Jane Doe needs meds at 6";

type SentEmail = { to: string; subject: string; text: string; idempotencyKey?: string };
// The unmocked method, captured before any spy wraps it.
const realSendEmail = Resend.prototype.sendEmail;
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
  process.env.SITE_URL = SITE_URL;
  process.env.RESEND_API_KEY = "re_test_key";
  // Test mode off so any recipient is accepted. The component's own batch
  // run (1 s later) never fires: timers only advance by 1 ms in runEmails.
  process.env.RESEND_TEST_MODE = "false";
  delete process.env.DEV_LOG_AUTH_LINKS;
  delete process.env.CONVEX_CLOUD_URL;
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", () => Promise.reject(new Error("network disabled in tests")));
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

// Runs the scheduled notifications.sendEmails (delay 0), not the Resend
// component's batch run.
async function runEmails(t: Test) {
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
}

async function verifyEmail(t: Test, member: SeededMember) {
  await t.run(async (ctx) =>
    ctx.db.patch("users", member.userId, { emailVerificationTime: Date.now() }),
  );
}

async function notificationsOf(t: Test, memberId: Id<"members">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
      .take(100),
  );
}

async function shiftRow(t: Test, shiftId: Id<"shifts">) {
  return await t.run(async (ctx) => ctx.db.get("shifts", shiftId));
}

// seed() plus a second verified staff member (Bea) and a second home in
// another zone. Both staff and the admin have verified emails.
async function setup() {
  const t = newTestWithComponents();
  const seeded = await seed(t);
  const { orgA, staffA } = seeded;
  const bea = await addStaff(t, orgA.orgId, "Bea");
  for (const m of [orgA.admin, staffA, bea]) await verifyEmail(t, m);
  const oakId = await orgA.admin.client.mutation(api.homes.create, {
    orgId: orgA.orgId,
    name: "Oak House",
    timezone: "America/Chicago",
  });
  const add = (
    date: string,
    startTime: string,
    endTime: string,
    extra: { memberId?: Id<"members">; homeId?: Id<"homes">; note?: string } = {},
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
  // As the UI does: preview with the client's clock, then confirm its count.
  const preview = (date = WEEK, homeId = orgA.homeId) =>
    orgA.admin.client.query(api.shifts.publishWeekPreview, {
      orgId: orgA.orgId,
      homeId,
      date,
      now: Date.now(),
    });
  const publish = async (date = WEEK, homeId = orgA.homeId) => {
    const { draftCount } = await preview(date, homeId);
    return await orgA.admin.client.mutation(api.shifts.publishWeek, {
      orgId: orgA.orgId,
      homeId,
      date,
      expectedDraftCount: draftCount,
    });
  };
  return { t, ...seeded, bea, oakId, add, preview, publish };
}

describe("shifts.publishWeek and publishWeekPreview", () => {
  test("preview counts drafts, needs-new-time and people; publish matches and skips needs-new-time", async () => {
    const { t, orgA, staffA, bea, add, preview, publish } = await setup();
    const a1 = await add(SUN, "07:00", "15:00", { memberId: staffA.memberId, note: NOTE });
    const a2 = await add(TUE, "07:00", "15:00", { memberId: staffA.memberId });
    const b1 = await add(MON, "15:00", "23:00", { memberId: bea.memberId });
    const open = await add(WED, "07:00", "15:00");
    // The caller's own shift publishes but they aren't notified.
    const self = await add(WED, "15:00", "23:00", { memberId: orgA.admin.memberId });
    const nextWeek = await add("2026-12-27", "07:00", "15:00", { memberId: staffA.memberId });
    const gap = await t.run(async (ctx) =>
      ctx.db.insert("shifts", {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        startsAt: zonedWallToUtc(MON, "03:00", TZ),
        endsAt: zonedWallToUtc(MON, "07:00", TZ),
        status: "draft",
        needsNewTime: true,
        createdBy: orgA.admin.memberId,
        updatedAt: Date.now(),
      }),
    );

    expect(await preview("2026-12-24")).toEqual({ // any day of the week
      weekStartDate: WEEK,
      draftCount: 5,
      needsNewTimeCount: 1,
      peopleToNotify: 2,
      truncated: false,
      warningCount: 0,
    });

    expect(await publish("2026-12-24")).toEqual({
      published: 5,
      notified: 2,
      skippedNeedsNewTime: 1,
    });
    const rows = await Promise.all([a1, a2, b1, open, self].map((id) => shiftRow(t, id)));
    const stamps = new Set(rows.map((r) => r?.publishedAt));
    expect(rows.every((r) => r?.status === "published")).toBe(true);
    expect(stamps.size).toBe(1);
    expect([...stamps][0]).toBeGreaterThanOrEqual(NOW);
    expect(await shiftRow(t, gap)).toMatchObject({ status: "draft", needsNewTime: true });
    expect((await shiftRow(t, nextWeek))?.status).toBe("draft");

    // One audit row per published shift, like copyWeek.
    const audit = await auditRows(t, orgA.orgId, "shifts.publishWeek");
    expect(new Set(audit.map((row) => row.docId))).toEqual(new Set([a1, a2, b1, open, self]));
    for (const row of audit) {
      expect(row).toMatchObject({
        table: "shifts",
        before: { status: "draft" },
        after: { status: "published", publishedAt: [...stamps][0] },
      });
    }
    expect(JSON.stringify(audit)).not.toContain("Jane");
  });

  test("is idempotent: publishing an already published week writes nothing and returns zeros", async () => {
    const { t, orgA, staffA, add, preview, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    expect(await publish()).toEqual({ published: 1, notified: 1, skippedNeedsNewTime: 0 });
    await runEmails(t);
    expect(sent).toHaveLength(1);

    expect(await publish()).toEqual({ published: 0, notified: 0, skippedNeedsNewTime: 0 });
    await runEmails(t);
    expect(sent).toHaveLength(1);
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "shifts.publishWeek")).toHaveLength(1);
    expect(await preview()).toMatchObject({ draftCount: 0, needsNewTimeCount: 0, peopleToNotify: 0 });
  });

  test("only that home's week: other homes and weeks stay drafts", async () => {
    const { t, staffA, oakId, add, publish } = await setup();
    const oak = await add(MON, "07:00", "15:00", { memberId: staffA.memberId, homeId: oakId });
    expect(await publish()).toEqual({ published: 0, notified: 0, skippedNeedsNewTime: 0 });
    expect((await shiftRow(t, oak))?.status).toBe("draft");
  });

  test("staff see the week's shifts only after it is published", async () => {
    const { orgA, staffA, bea, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await add(MON, "07:00", "15:00", { memberId: bea.memberId });
    await add(TUE, "07:00", "15:00");
    const args = { orgId: orgA.orgId, homeId: orgA.homeId, date: WEEK };

    const before = await staffA.client.query(api.shifts.listWeek, args);
    expect(before.shifts).toEqual([]);
    expect(before.members).toEqual([]);
    expect((await staffA.client.query(api.shifts.mine, { orgId: orgA.orgId, date: WEEK })).shifts).toEqual([]);

    await publish();
    const after = await staffA.client.query(api.shifts.listWeek, args);
    expect(after.shifts).toHaveLength(3);
    expect(after.shifts.every((s) => s.status === "published")).toBe(true);
    expect(after.members.map((m) => m.name).sort()).toEqual(["Bea", "StaffA"]);
    expect((await staffA.client.query(api.shifts.mine, { orgId: orgA.orgId, date: WEEK })).shifts).toHaveLength(1);
  });

  test("staff can't publish or preview; other orgs get FORBIDDEN or NOT_FOUND", async () => {
    const { orgA, orgB, staffA } = await setup();
    const asA = { orgId: orgA.orgId, homeId: orgA.homeId, date: WEEK };
    const pub = { expectedDraftCount: 0 };
    const now = { now: Date.now() };
    await expectCode(staffA.client.mutation(api.shifts.publishWeek, { ...asA, ...pub }), "FORBIDDEN");
    await expectCode(staffA.client.query(api.shifts.publishWeekPreview, { ...asA, ...now }), "FORBIDDEN");
    await expectCode(orgB.admin.client.mutation(api.shifts.publishWeek, { ...asA, ...pub }), "FORBIDDEN");
    const aHomeAsB = { orgId: orgB.orgId, homeId: orgA.homeId, date: WEEK };
    await expectCode(orgB.admin.client.mutation(api.shifts.publishWeek, { ...aHomeAsB, ...pub }), "NOT_FOUND");
    await expectCode(orgB.admin.client.query(api.shifts.publishWeekPreview, { ...aHomeAsB, ...now }), "NOT_FOUND");
  });
});

describe("publish notifications and digest emails", () => {
  test("one ids-only notification per affected member, rendered at read time", async () => {
    const { t, orgA, staffA, bea, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId, note: NOTE });
    await add(TUE, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();

    const rows = await notificationsOf(t, staffA.memberId);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["_creationTime", "_id", "homeId", "kind", "memberId", "orgId", "weekStartDate"].sort(),
    );
    expect(rows[0]).toMatchObject({ kind: "shiftsPublished", homeId: orgA.homeId, weekStartDate: WEEK });
    expect(await notificationsOf(t, bea.memberId)).toEqual([]);
    expect(await notificationsOf(t, orgA.admin.memberId)).toEqual([]);

    const list = await staffA.client.query(api.notifications.list, { orgId: orgA.orgId });
    expect(list).toEqual([
      {
        _id: rows[0]._id,
        kind: "shiftsPublished",
        title: "Schedule posted",
        body: "Your schedule for the week of Dec 20 at Maple House is posted.",
        read: false,
        createdAt: rows[0]._creationTime,
        weekDate: WEEK,
        opens: "myShifts",
        href: `/org-a/my-shifts?week=${WEEK}`,
      },
    ]);
  });

  test("digest email per member lists their shifts and a link, never the note", async () => {
    const { t, staffA, bea, oakId, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId, note: NOTE });
    await add(TUE, "23:00", "07:00", { memberId: staffA.memberId, note: NOTE });
    await add(MON, "07:00", "15:00", { memberId: bea.memberId, note: NOTE });
    // Another home's shift isn't in this home's digest.
    await add(WED, "07:00", "15:00", { memberId: staffA.memberId, homeId: oakId });
    await publish();
    await runEmails(t);

    expect(sent).toHaveLength(2);
    const toStaff = sent.find((e) => e.to === "staffa@example.com");
    const [staffRow] = await notificationsOf(t, staffA.memberId);
    expect(toStaff).toEqual({
      to: "staffa@example.com",
      from: "Home <onboarding@resend.dev>",
      subject: "Your schedule for the week of Dec 20 at Maple House is posted",
      text: [
        "Your schedule for the week of Dec 20 at Maple House is posted:",
        "",
        "Sun, Dec 20, 7:00 AM – 3:00 PM",
        "Tue, Dec 22, 11:00 PM – Wed 7:00 AM",
        "",
        "See your shifts:",
        `${SITE_URL}/org-a/my-shifts?week=${WEEK}`,
        "",
        "Home",
      ].join("\n"),
      idempotencyKey: `notification:${staffRow._id}`,
    });
    expect(sent.find((e) => e.to === "bea@example.com")?.text).toContain("Mon, Dec 21, 7:00 AM – 3:00 PM");
    for (const email of sent) {
      expect(email.subject + email.text).not.toContain("Jane");
      expect(email.subject + email.text).not.toContain("meds");
    }
  });

  test("no email without a verified address, or for a deactivated member; the in-app row stays", async () => {
    const { t, staffA, bea, add, publish } = await setup();
    await t.run(async (ctx) =>
      ctx.db.patch("users", staffA.userId, { emailVerificationTime: undefined }),
    );
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await add(MON, "07:00", "15:00", { memberId: bea.memberId });
    expect(await publish()).toMatchObject({ notified: 2 });
    await t.run(async (ctx) => ctx.db.patch("members", bea.memberId, { status: "deactivated" }));
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(1);
  });

  test("Resend test mode with a real address skips the email instead of failing the run", async () => {
    process.env.RESEND_TEST_MODE = "true";
    const { t, staffA, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(1);
  });
});

describe("publishing past shifts and stale confirms", () => {
  test("a past week publishes but notifies nobody; preview agrees", async () => {
    const { t, staffA, add, preview, publish } = await setup();
    await add("2026-12-08", "07:00", "15:00", { memberId: staffA.memberId });
    expect(await preview("2026-12-08")).toMatchObject({ draftCount: 1, peopleToNotify: 0 });
    expect(await publish("2026-12-08")).toEqual({ published: 1, notified: 0, skippedNeedsNewTime: 0 });
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(await notificationsOf(t, staffA.memberId)).toEqual([]);
  });

  test("this week: only people with a shift still to come are notified, and digests skip ended shifts", async () => {
    const { t, staffA, bea, add, preview, publish } = await setup();
    // Now is Mon 12-14 7:00 AM. Sun 12-13 has ended; Wed 12-16 hasn't.
    await add("2026-12-13", "07:00", "15:00", { memberId: bea.memberId });
    await add("2026-12-13", "15:00", "23:00", { memberId: staffA.memberId });
    await add("2026-12-16", "07:00", "15:00", { memberId: staffA.memberId });
    expect(await preview("2026-12-14")).toMatchObject({ draftCount: 3, peopleToNotify: 1 });
    expect(await publish("2026-12-14")).toMatchObject({ published: 3, notified: 1 });
    expect(await notificationsOf(t, bea.memberId)).toEqual([]);
    await runEmails(t);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Wed, Dec 16, 7:00 AM – 3:00 PM");
    expect(sent[0].text).not.toContain("Sun, Dec 13");
  });

  test("a double click: the second confirm is CONFLICT and changes nothing", async () => {
    const { t, orgA, staffA, add, preview } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    const { draftCount } = await preview();
    const args = { orgId: orgA.orgId, homeId: orgA.homeId, date: WEEK, expectedDraftCount: draftCount };
    expect(await orgA.admin.client.mutation(api.shifts.publishWeek, args)).toMatchObject({ published: 1 });
    await expectCode(orgA.admin.client.mutation(api.shifts.publishWeek, args), "CONFLICT");
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "shifts.publishWeek")).toHaveLength(1);
  });

  test("a stale confirm (a draft added since the preview) is CONFLICT and publishes nothing", async () => {
    const { t, orgA, staffA, add, preview } = await setup();
    const first = await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    const { draftCount } = await preview();
    await add(MON, "07:00", "15:00", { memberId: staffA.memberId });
    let message = "";
    try {
      await orgA.admin.client.mutation(api.shifts.publishWeek, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        date: WEEK,
        expectedDraftCount: draftCount,
      });
    } catch (err) {
      const data = (err as { data: { code: string; message: string } }).data;
      expect(data.code).toBe("CONFLICT");
      message = data.message;
    }
    expect(message).toBe(
      "The week of Dec 20, 2026 has changed since you checked: it now has 2 draft shifts to publish. Review it and publish again.",
    );
    expect((await shiftRow(t, first))?.status).toBe("draft");
    expect(await notificationsOf(t, staffA.memberId)).toEqual([]);
  });
});

describe("email send-time checks", () => {
  test("org suspended between publish and send: no email", async () => {
    const { t, orgA, staffA, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await t.run(async (ctx) => ctx.db.patch("orgs", orgA.orgId, { status: "suspended" }));
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("a digest whose shifts were all removed before sending is skipped", async () => {
    const { t, orgA, staffA, add, publish } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId, notify: false });
    await runEmails(t);
    expect(sent).toEqual([]);
  });

  test("SITE_URL unset: no email, logged as an error; the in-app row stays", async () => {
    delete process.env.SITE_URL;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { t, staffA, add, publish } = await setup();
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await runEmails(t);
    expect(sent).toEqual([]);
    expect(errors).toHaveBeenCalledWith("Schedule email not sent: SITE_URL is not set");
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(1);
  });

  test("one failing send doesn't stop or undo the rest of the batch", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { t, staffA, bea, add, publish } = await setup();
    // Bea's notification comes first (earlier shift) and her send throws.
    await add(SUN, "07:00", "15:00", { memberId: bea.memberId });
    await add(MON, "07:00", "15:00", { memberId: staffA.memberId });
    vi.spyOn(Resend.prototype, "sendEmail").mockImplementation(function (
      this: Resend,
      ...args: Parameters<Resend["sendEmail"]>
    ) {
      const email = args[1] as unknown as SentEmail;
      sent.push(email);
      if (email.to === "bea@example.com") throw new Error("boom");
      return realSendEmail.apply(this, args);
    });
    await publish();
    await runEmails(t);
    expect(sent.map((e) => e.to)).toEqual(["bea@example.com", "staffa@example.com"]);
  });

  test("the 300/h org limit skips the email without spending the member's tokens", async () => {
    const { t, orgA, staffA, add, publish } = await setup();
    await t.run(async (ctx) => {
      const { ok } = await rateLimiter.limit(ctx, "shiftEmailOrg", { key: orgA.orgId, count: 300 });
      expect(ok).toBe(true);
    });
    await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    await runEmails(t);
    expect(sent).toEqual([]);
    await t.run(async (ctx) => {
      const { ok } = await rateLimiter.limit(ctx, "shiftEmailMember", {
        key: staffA.memberId,
        count: 20,
      });
      expect(ok).toBe(true);
    });
  });
});

describe("email batching and rate limits", () => {
  test("more than one batch of recipients: the run continues until all are emailed", async () => {
    const { t, orgA, add, publish } = await setup();
    for (let i = 0; i < 30; i++) {
      const member = await addStaff(t, orgA.orgId, `Crew${i}`);
      await verifyEmail(t, member);
      await add(SUN, "07:00", "15:00", { memberId: member.memberId });
    }
    expect(await publish()).toMatchObject({ published: 30, notified: 30 });
    await runEmails(t);
    expect(sent).toHaveLength(25);
    await runEmails(t);
    expect(sent).toHaveLength(30);
    expect(new Set(sent.map((e) => e.to)).size).toBe(30);
  });

  test("one member gets at most 20 schedule emails an hour; in-app rows keep coming", async () => {
    const { t, orgA, staffA, add, publish } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", { memberId: staffA.memberId });
    await publish();
    for (let i = 0; i < 25; i++) {
      await orgA.admin.client.mutation(api.shifts.update, {
        orgId: orgA.orgId,
        shiftId,
        homeId: orgA.homeId,
        memberId: staffA.memberId,
        date: SUN,
        startTime: i % 2 === 0 ? "08:00" : "07:00",
        endTime: "15:00",
      });
    }
    await runEmails(t);
    expect(sent).toHaveLength(20);
    expect(await notificationsOf(t, staffA.memberId)).toHaveLength(26);
  });
});

describe("live edits of published shifts", () => {
  // A published shift of StaffA, Sun 12-20 (inside the 7-day window) unless
  // another date is given.
  async function published(date = SUN) {
    const s = await setup();
    const shiftId = await s.add(date, "07:00", "15:00", { memberId: s.staffA.memberId, note: NOTE });
    await s.publish(date);
    await runEmails(s.t);
    sent = [];
    const edit = (fields: Record<string, unknown>) =>
      s.orgA.admin.client.mutation(api.shifts.update, {
        orgId: s.orgA.orgId,
        shiftId,
        homeId: s.orgA.homeId,
        date,
        startTime: "07:00",
        endTime: "15:00",
        note: NOTE,
        ...fields,
      });
    const changeRows = async (memberId: Id<"members">) =>
      (await notificationsOf(s.t, memberId)).filter((n) => n.kind !== "shiftsPublished");
    return { ...s, shiftId, edit, changeRows };
  }

  test("a time change keeps it published and notifies the member in-app and by email", async () => {
    const { t, orgA, staffA, shiftId, edit, changeRows } = await published();
    await edit({ memberId: staffA.memberId, startTime: "09:00", endTime: "17:00" });
    expect(await shiftRow(t, shiftId)).toMatchObject({ status: "published" });

    const rows = await changeRows(staffA.memberId);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["_creationTime", "_id", "endsAt", "homeId", "kind", "memberId", "orgId", "startsAt"].sort(),
    );
    expect(rows[0]).toMatchObject({
      kind: "shiftChanged",
      startsAt: zonedWallToUtc(SUN, "09:00", TZ),
      endsAt: zonedWallToUtc(SUN, "17:00", TZ),
    });
    const list = await staffA.client.query(api.notifications.list, { orgId: orgA.orgId });
    expect(list[0]).toMatchObject({
      title: "Shift updated",
      body: "You're working Sun, Dec 20, 9:00 AM – 5:00 PM at Maple House.",
      weekDate: SUN,
    });

    await runEmails(t);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: "staffa@example.com",
      subject: "Schedule change at Maple House",
      idempotencyKey: `notification:${rows[0]._id}`,
    });
    expect(sent[0].text).toBe(
      [
        "You're working Sun, Dec 20, 9:00 AM – 5:00 PM at Maple House.",
        "",
        "See your shifts:",
        `${SITE_URL}/org-a/my-shifts?week=${SUN}`,
        "",
        "Home",
      ].join("\n"),
    );
    expect(sent[0].text).not.toContain("Jane");

    const [audit] = await auditRows(t, orgA.orgId, "shifts.update");
    expect(audit.after).toMatchObject({
      notify: true,
      notifiedMemberIds: [staffA.memberId],
      emailMemberIds: [staffA.memberId],
    });
    expect(JSON.stringify(audit)).not.toContain("Jane");
  });

  test("reassigning notifies both: the old member's removal and the new member's shift", async () => {
    const { t, orgA, staffA, bea, edit, changeRows } = await published();
    await edit({ memberId: bea.memberId });
    expect(await changeRows(staffA.memberId)).toMatchObject([
      { kind: "shiftRemoved", startsAt: zonedWallToUtc(SUN, "07:00", TZ) },
    ]);
    expect(await changeRows(bea.memberId)).toMatchObject([
      { kind: "shiftAssigned", startsAt: zonedWallToUtc(SUN, "07:00", TZ) },
    ]);
    expect((await staffA.client.query(api.notifications.list, { orgId: orgA.orgId }))[0]).toMatchObject({
      title: "Shift removed",
      body: "You're no longer working Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House.",
    });
    expect((await bea.client.query(api.notifications.list, { orgId: orgA.orgId }))[0]).toMatchObject({
      kind: "shiftAssigned",
      title: "New shift",
      body: "You're scheduled to work Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House.",
    });
    await runEmails(t);
    expect(sent.map((e) => e.to).sort()).toEqual(["bea@example.com", "staffa@example.com"]);
    expect(sent.find((e) => e.to === "bea@example.com")?.subject).toBe("New shift at Maple House");
    expect(sent.find((e) => e.to === "staffa@example.com")?.subject).toBe("Schedule change at Maple House");
    const [audit] = await auditRows(t, orgA.orgId, "shifts.update");
    expect(new Set(audit.after.notifiedMemberIds)).toEqual(new Set([staffA.memberId, bea.memberId]));
  });

  test("assigning an open published shift tells the new member: New shift", async () => {
    const { t, orgA, bea, add, publish } = await setup();
    const open = await add(SUN, "07:00", "15:00");
    await publish();
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId: open,
      homeId: orgA.homeId,
      memberId: bea.memberId,
      date: SUN,
      startTime: "07:00",
      endTime: "15:00",
    });
    expect(await notificationsOf(t, bea.memberId)).toMatchObject([{ kind: "shiftAssigned" }]);
    await runEmails(t);
    expect(sent).toMatchObject([{ to: "bea@example.com", subject: "New shift at Maple House" }]);
  });

  test("a home-only change is shiftChanged at the new home", async () => {
    const { orgA, staffA, oakId, edit, changeRows } = await published();
    await edit({ memberId: staffA.memberId, homeId: oakId });
    expect(await changeRows(staffA.memberId)).toMatchObject([{ kind: "shiftChanged", homeId: oakId }]);
    expect((await staffA.client.query(api.notifications.list, { orgId: orgA.orgId }))[0]).toMatchObject({
      title: "Shift updated",
      body: "You're working Sun, Dec 20, 7:00 AM – 3:00 PM at Oak House.",
    });
  });

  test("opening a published shift notifies the member who lost it", async () => {
    const { staffA, edit, changeRows } = await published();
    await edit({});
    expect(await changeRows(staffA.memberId)).toMatchObject([{ kind: "shiftRemoved" }]);
  });

  test("removing a published shift notifies its member", async () => {
    const { t, orgA, staffA, shiftId, changeRows } = await published();
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId });
    expect(await changeRows(staffA.memberId)).toMatchObject([
      { kind: "shiftRemoved", homeId: orgA.homeId, startsAt: zonedWallToUtc(SUN, "07:00", TZ) },
    ]);
    await runEmails(t);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("You're no longer working Sun, Dec 20, 7:00 AM – 3:00 PM at Maple House.");
    expect(sent[0].text).not.toContain("Jane");
    const [audit] = await auditRows(t, orgA.orgId, "shifts.remove");
    expect(audit.after).toEqual({
      notify: true,
      notifiedMemberIds: [staffA.memberId],
      emailMemberIds: [staffA.memberId],
    });
  });

  test("notify: false keeps the in-app notification but sends no email", async () => {
    const { t, orgA, staffA, shiftId, edit, changeRows } = await published();
    await edit({ memberId: staffA.memberId, startTime: "08:00", notify: false });
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId, notify: false });
    expect((await changeRows(staffA.memberId)).map((n) => n.kind)).toEqual(["shiftChanged", "shiftRemoved"]);
    await runEmails(t);
    expect(sent).toEqual([]);
    const [update] = await auditRows(t, orgA.orgId, "shifts.update");
    expect(update.after).toMatchObject({ notify: false, emailMemberIds: [] });
    const [remove] = await auditRows(t, orgA.orgId, "shifts.remove");
    expect(remove.after).toMatchObject({ notify: false, emailMemberIds: [] });
  });

  test("past the 7-day window: in-app only, even with notify true", async () => {
    const { t, orgA, staffA, edit, changeRows } = await published(TUE);
    await edit({ memberId: staffA.memberId, startTime: "08:00", notify: true });
    expect(await changeRows(staffA.memberId)).toHaveLength(1);
    await runEmails(t);
    expect(sent).toEqual([]);
    const [audit] = await auditRows(t, orgA.orgId, "shifts.update");
    expect(audit.after).toMatchObject({ notify: true, emailMemberIds: [] });
  });

  test("moving a shift from outside the window into it emails", async () => {
    const { t, staffA, edit } = await published(TUE);
    await edit({ memberId: staffA.memberId, date: SUN });
    await runEmails(t);
    expect(sent).toHaveLength(1);
  });

  test("note-only edits, draft edits and past shifts notify nobody", async () => {
    const { t, orgA, staffA, add, publish, edit, changeRows } = await published();
    await edit({ memberId: staffA.memberId, note: "Different note" });
    const draft = await add(MON, "07:00", "15:00", { memberId: staffA.memberId });
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId: draft,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: MON,
      startTime: "09:00",
      endTime: "17:00",
    });
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId: draft });

    const past = await add("2026-12-10", "07:00", "15:00", { memberId: staffA.memberId });
    expect(await publish("2026-12-10")).toMatchObject({ published: 1, notified: 0 });
    const pastBefore = (await notificationsOf(t, staffA.memberId)).length;
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId: past,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: "2026-12-10",
      startTime: "08:00",
      endTime: "15:00",
    });
    expect((await notificationsOf(t, staffA.memberId)).length).toBe(pastBefore);
    expect(await changeRows(staffA.memberId)).toEqual([]);
  });

  test("the acting admin isn't notified of their own shift's edit", async () => {
    const { t, orgA, add, publish } = await setup();
    const shiftId = await add(SUN, "07:00", "15:00", { memberId: orgA.admin.memberId });
    await publish();
    await orgA.admin.client.mutation(api.shifts.remove, { orgId: orgA.orgId, shiftId });
    expect(await notificationsOf(t, orgA.admin.memberId)).toEqual([]);
  });
});

describe("notifications.unreadCount, markRead, markAllRead", () => {
  async function withNotices() {
    const s = await setup();
    await s.add(SUN, "07:00", "15:00", { memberId: s.staffA.memberId });
    await s.add(SUN, "15:00", "23:00", { memberId: s.bea.memberId });
    await s.publish();
    await s.add("2026-12-27", "07:00", "15:00", { memberId: s.staffA.memberId });
    await s.publish("2026-12-27");
    return s;
  }

  test("counts, marks one, then all; read flags show in list", async () => {
    const { orgA, staffA } = await withNotices();
    const args = { orgId: orgA.orgId };
    expect(await staffA.client.query(api.notifications.unreadCount, args)).toEqual({ count: 2, more: false });
    const list = await staffA.client.query(api.notifications.list, args);
    expect(list.map((n) => n.weekDate)).toEqual(["2026-12-27", WEEK]); // newest first

    await staffA.client.mutation(api.notifications.markRead, { ...args, notificationId: list[1]._id });
    await staffA.client.mutation(api.notifications.markRead, { ...args, notificationId: list[1]._id });
    expect(await staffA.client.query(api.notifications.unreadCount, args)).toEqual({ count: 1, more: false });
    expect((await staffA.client.query(api.notifications.list, args)).map((n) => n.read)).toEqual([false, true]);

    expect(await staffA.client.mutation(api.notifications.markAllRead, args)).toEqual({ marked: 1, more: false });
    expect(await staffA.client.query(api.notifications.unreadCount, args)).toEqual({ count: 0, more: false });
  });

  test("markAllRead clears 500 per call and says when more remain", async () => {
    const { t, orgA, staffA } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 501; i++) {
        await ctx.db.insert("notifications", {
          orgId: orgA.orgId,
          memberId: staffA.memberId,
          homeId: orgA.homeId,
          kind: "shiftsPublished",
          weekStartDate: WEEK,
        });
      }
    });
    const args = { orgId: orgA.orgId };
    expect(await staffA.client.mutation(api.notifications.markAllRead, args)).toEqual({ marked: 500, more: true });
    expect(await staffA.client.mutation(api.notifications.markAllRead, args)).toEqual({ marked: 1, more: false });
  });

  test("unreadCount caps at 99", async () => {
    const { t, orgA, staffA } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 120; i++) {
        await ctx.db.insert("notifications", {
          orgId: orgA.orgId,
          memberId: staffA.memberId,
          homeId: orgA.homeId,
          kind: "shiftsPublished",
          weekStartDate: WEEK,
        });
      }
    });
    expect(await staffA.client.query(api.notifications.unreadCount, { orgId: orgA.orgId })).toEqual({
      count: 99,
      more: true,
    });
    expect(await staffA.client.query(api.notifications.list, { orgId: orgA.orgId })).toHaveLength(50);
  });

  test("another member's notification is NOT_FOUND, admins included; other orgs can't reach it", async () => {
    const { orgA, orgB, staffA, bea } = await withNotices();
    const [mine] = await staffA.client.query(api.notifications.list, { orgId: orgA.orgId });
    const asA = { orgId: orgA.orgId, notificationId: mine._id };
    await expectCode(bea.client.mutation(api.notifications.markRead, asA), "NOT_FOUND");
    await expectCode(orgA.admin.client.mutation(api.notifications.markRead, asA), "NOT_FOUND");
    await expectCode(orgB.admin.client.mutation(api.notifications.markRead, asA), "FORBIDDEN");
    await expectCode(
      orgB.admin.client.mutation(api.notifications.markRead, { orgId: orgB.orgId, notificationId: mine._id }),
      "NOT_FOUND",
    );
    // Bea's own list and markAllRead never touch StaffA's.
    const beaList = await bea.client.query(api.notifications.list, { orgId: orgA.orgId });
    expect(beaList.map((n) => n._id)).not.toContain(mine._id);
    await bea.client.mutation(api.notifications.markAllRead, { orgId: orgA.orgId });
    expect(await staffA.client.query(api.notifications.unreadCount, { orgId: orgA.orgId })).toEqual({
      count: 2,
      more: false,
    });
    expect(await orgB.admin.client.query(api.notifications.list, { orgId: orgB.orgId })).toEqual([]);
    await expectCode(orgB.admin.client.query(api.notifications.list, { orgId: orgA.orgId }), "FORBIDDEN");
  });

  test("a deactivated member or a suspended org can't read notifications", async () => {
    const { t, orgA, staffA } = await withNotices();
    await t.run(async (ctx) => ctx.db.patch("orgs", orgA.orgId, { status: "suspended" }));
    await expectCode(staffA.client.query(api.notifications.list, { orgId: orgA.orgId }), "ORG_INACTIVE");
    await t.run(async (ctx) => ctx.db.patch("orgs", orgA.orgId, { status: "approved" }));
    await t.run(async (ctx) => ctx.db.patch("members", staffA.memberId, { status: "deactivated" }));
    await expectCode(staffA.client.query(api.notifications.unreadCount, { orgId: orgA.orgId }), "FORBIDDEN");
  });
});

describe("shifts.mine", () => {
  test("the caller's published shifts across homes, with continuing ones, per home zone", async () => {
    const { t, orgA, orgB, staffA, bea, oakId, add, publish } = await setup();
    // Sat 12-19 23:00 -> Sun 07:00: continues into the week.
    const overnight = await add("2026-12-19", "23:00", "07:00", { memberId: staffA.memberId });
    const maple = await add(MON, "07:00", "15:00", { memberId: staffA.memberId, note: "Bring keys" });
    // Oak is in Chicago: Sat 12-26 22:00 there is Sun 12-27 in Detroit, but
    // it belongs to Oak's Saturday.
    const oak = await add("2026-12-26", "22:00", "23:30", { memberId: staffA.memberId, homeId: oakId });
    await add(TUE, "07:00", "15:00", { memberId: staffA.memberId }); // stays a draft
    await add(WED, "07:00", "15:00", { memberId: bea.memberId });
    await add("2026-12-27", "07:00", "15:00", { memberId: staffA.memberId }); // next week
    await publish("2026-12-19");
    await t.run(async (ctx) => {
      for (const id of [maple, oak]) {
        await ctx.db.patch("shifts", id, { status: "published", publishedAt: Date.now() });
      }
    });
    await publish("2026-12-27");

    const result = await staffA.client.query(api.shifts.mine, { orgId: orgA.orgId, date: WED });
    expect(result.weekStartDate).toBe(WEEK);
    expect(result.days).toHaveLength(7);
    expect(result.truncated).toBe(false);
    expect(result.shifts).toEqual([
      {
        _id: maple,
        homeId: orgA.homeId,
        homeName: "Maple House",
        timezone: TZ,
        startsAt: zonedWallToUtc(MON, "07:00", TZ),
        endsAt: zonedWallToUtc(MON, "15:00", TZ),
        note: "Bring keys",
        myRequestId: null,
        dayIndex: 1,
      },
      {
        _id: oak,
        homeId: oakId,
        homeName: "Oak House",
        timezone: "America/Chicago",
        startsAt: zonedWallToUtc("2026-12-26", "22:00", "America/Chicago"),
        endsAt: zonedWallToUtc("2026-12-26", "23:30", "America/Chicago"),
        myRequestId: null,
        dayIndex: 6,
      },
    ]);
    expect(result.continuing.map((s) => s._id)).toEqual([overnight]);

    // Other people and other orgs see none of it.
    expect((await bea.client.query(api.shifts.mine, { orgId: orgA.orgId, date: WED })).shifts.map((s) => s._id)).not.toContain(maple);
    expect(await orgB.admin.client.query(api.shifts.mine, { orgId: orgB.orgId, date: WED })).toMatchObject({
      shifts: [],
      continuing: [],
    });
    await expectCode(orgB.admin.client.query(api.shifts.mine, { orgId: orgA.orgId, date: WED }), "FORBIDDEN");
    await expectCode(staffA.client.query(api.shifts.mine, { orgId: orgA.orgId, date: "2026-13-01" }), "VALIDATION");
  });

  test("admins get their own shifts too", async () => {
    const { orgA, add, publish } = await setup();
    const own = await add(MON, "07:00", "15:00", { memberId: orgA.admin.memberId });
    await publish();
    const result = await orgA.admin.client.query(api.shifts.mine, { orgId: orgA.orgId, date: MON });
    expect(result.shifts.map((s) => s._id)).toEqual([own]);
  });
});
