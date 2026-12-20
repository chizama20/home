// Step 5.1 invites: invites.create/resend/revoke/list (admin) and
// inviteLinks.preview (public) and inviteLinks.accept (signed in). The raw token only exists in the enqueued email, so
// tests read it from the captured Resend sendEmail call.
import { Resend } from "@convex-dev/resend";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { INVITE_TTL_MS } from "./lib/inviteRules";
import { rateLimiter } from "./lib/rateLimits";
import {
  auditRows,
  expectCode,
  expectError,
  newTestWithComponents,
  seed,
  signIn,
  type SignedInUser,
  type Test,
} from "./test.helpers";

const SITE_URL = "http://localhost:3000";
const ENV_KEYS = [
  "SITE_URL",
  "RESEND_API_KEY",
  "RESEND_TEST_MODE",
  "DEV_LOG_AUTH_LINKS",
  "CONVEX_CLOUD_URL",
] as const;
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

type SentEmail = { to: string; subject: string; text: string; idempotencyKey?: string };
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
  // Test mode off so any recipient is accepted. The component's scheduled
  // sends never run (timers are faked) and fetch is stubbed to fail.
  process.env.RESEND_TEST_MODE = "false";
  delete process.env.DEV_LOG_AUTH_LINKS;
  delete process.env.CONVEX_CLOUD_URL;
  // Date is faked too, so expiry and rate-limit tests can move the clock
  // with vi.setSystemTime without firing the component's timers.
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.stubGlobal("fetch", () => Promise.reject(new Error("network disabled in tests")));
  sent = [];
  const original = Resend.prototype.sendEmail;
  vi.spyOn(Resend.prototype, "sendEmail").mockImplementation(function (
    this: Resend,
    ...args: Parameters<Resend["sendEmail"]>
  ) {
    // Parameters<> sees the deprecated positional overload; the app only
    // uses the options-object form, whose second argument is the email.
    sent.push(args[1] as unknown as SentEmail);
    return original.apply(this, args);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function tokenFromEmail(email: SentEmail): string {
  const match = new RegExp(`^${SITE_URL}/invite/([A-Za-z0-9_-]{43})$`, "m").exec(email.text);
  expect(match).not.toBeNull();
  return match![1];
}

function lastToken(): string {
  expect(sent.length).toBeGreaterThan(0);
  return tokenFromEmail(sent[sent.length - 1]);
}

// Moves the faked clock. convex-test runs each transaction at
// max(now, last commit + 1 ms), so with a frozen clock function time creeps
// ahead of the test's Date.now() by about 1 ms per call: compare times with
// expectNow, and step past boundaries with a margin.
function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
}

const CLOCK_SLACK_MS = 1000;

function expectNow(time: number | undefined) {
  expect(time).toBeGreaterThanOrEqual(Date.now());
  expect(time).toBeLessThan(Date.now() + CLOCK_SLACK_MS);
}

// A signed-in user whose email is verified (signIn creates unverified ones
// with email `${name.toLowerCase()}@example.com`).
async function verifiedUser(t: Test, name: string): Promise<SignedInUser> {
  const user = await signIn(t, name);
  await t.run(async (ctx) =>
    ctx.db.patch("users", user.userId, { emailVerificationTime: Date.now() }),
  );
  return user;
}

type Org = Awaited<ReturnType<typeof seed>>["orgA"];

// Invites `email` to `org` as staff at its home (or as `role`), returning
// the invite ID and the token from the email.
async function invite(
  org: Org,
  email: string,
  options: { role?: "admin" | "staff"; primaryHomeId?: Id<"homes"> } = {},
): Promise<{ inviteId: Id<"invites">; token: string }> {
  const role = options.role ?? "staff";
  const inviteId = await org.admin.client.mutation(api.invites.create, {
    orgId: org.orgId,
    email,
    role,
    primaryHomeId: options.primaryHomeId ?? (role === "staff" ? org.homeId : undefined),
  });
  return { inviteId, token: lastToken() };
}

async function getInvite(t: Test, inviteId: Id<"invites">) {
  return (await t.run(async (ctx) => ctx.db.get("invites", inviteId)))!;
}

async function membersOf(t: Test, orgId: Id<"orgs">, userId: Id<"users">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("members")
      .withIndex("by_orgId_and_userId", (q) => q.eq("orgId", orgId).eq("userId", userId))
      .take(10),
  );
}

// Every value stored anywhere in the app's invites and auditLog tables.
async function storedJson(t: Test, orgId: Id<"orgs">): Promise<string> {
  return await t.run(async (ctx) =>
    JSON.stringify({
      invites: await ctx.db
        .query("invites")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(100),
      audit: await ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(100),
    }),
  );
}

describe("create", () => {
  test("stores only the token's hash and emails the link", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "  New.Person@Example.COM ");

    const row = await getInvite(t, inviteId);
    expect(row).toMatchObject({
      orgId: orgA.orgId,
      email: "new.person@example.com",
      role: "staff",
      primaryHomeId: orgA.homeId,
      status: "pending",
      invitedBy: orgA.admin.memberId,
      sendCount: 1,
    });
    expectNow(row.lastSentAt);
    expect(row.expiresAt).toBe(row.lastSentAt + INVITE_TTL_MS);
    expect(row.tokenHash).toBe(await sha256Hex(token));
    expect(Object.values(row)).not.toContain(token);

    expect(sent).toHaveLength(1);
    const [email] = sent;
    expect(email.to).toBe("new.person@example.com");
    expect(email.idempotencyKey).toBe(`invite:${inviteId}:1`);
    expect(email.subject).toBe("AdminA invited you to Org A on Home");
    expect(email.text).toContain("AdminA invited you to join Org A on Home as a staff member.");
    expect(email.text).toContain(`${SITE_URL}/invite/${token}`);
    expect(email.text).toContain("expires in 7 days");
  });

  test("audits without the token or its hash", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com", { role: "admin" });
    const [row] = await auditRows(t, orgA.orgId, "invites.create");
    expect(row).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "invites",
      docId: inviteId,
      after: { email: "ann@example.com", role: "admin", status: "pending" },
    });
    const json = JSON.stringify(row);
    expect(json).not.toContain(token);
    expect(json).not.toContain((await getInvite(t, inviteId)).tokenHash);
  });

  test("first name is trimmed into the greeting; blank means none; bad ones are VALIDATION", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const base = { orgId: orgA.orgId, role: "admin" as const };
    const id = await orgA.admin.client.mutation(api.invites.create, {
      ...base,
      email: "ann@example.com",
      firstName: "  Ann ",
    });
    expect((await getInvite(t, id)).firstName).toBe("Ann");
    expect(sent[0].text.startsWith("Hi Ann,\n")).toBe(true);

    const blank = await orgA.admin.client.mutation(api.invites.create, {
      ...base,
      email: "bo@example.com",
      firstName: "   ",
    });
    expect((await getInvite(t, blank)).firstName).toBeUndefined();
    expect(sent[1].text.startsWith("Hi,\n")).toBe(true);

    for (const firstName of ["x".repeat(51), "Ann\nClick here"]) {
      await expectError(
        orgA.admin.client.mutation(api.invites.create, { ...base, email: "cy@example.com", firstName }),
        "VALIDATION",
        "firstName",
      );
    }
  });

  test("an invalid email is VALIDATION on the email field", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "not-an-email",
        role: "admin",
      }),
      "VALIDATION",
      "email",
    );
    expect(sent).toHaveLength(0);
  });

  test("staff need a primary home (VALIDATION on primaryHomeId); admins don't", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "staff@example.com",
        role: "staff",
      }),
      "VALIDATION",
      "primaryHomeId",
    );
    const { inviteId } = await invite(orgA, "admin2@example.com", { role: "admin" });
    expect((await getInvite(t, inviteId)).primaryHomeId).toBeUndefined();
  });

  test("an archived home is VALIDATION; another org's or a missing home is NOT_FOUND; all on primaryHomeId", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB } = await seed(t);
    const second = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Second House",
      timezone: "America/Detroit",
    });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: second });
    const args = { orgId: orgA.orgId, email: "s@example.com", role: "staff" as const };
    await expectError(
      orgA.admin.client.mutation(api.invites.create, { ...args, primaryHomeId: second }),
      "VALIDATION",
      "primaryHomeId",
    );
    await expectError(
      orgA.admin.client.mutation(api.invites.create, { ...args, primaryHomeId: orgB.homeId }),
      "NOT_FOUND",
      "primaryHomeId",
    );
    // A deleted ID reads the same as another org's (ADR 0001).
    const gone = await t.run(async (ctx) => {
      const id = await ctx.db.insert("homes", {
        orgId: orgA.orgId,
        name: "Gone",
        timezone: "America/Detroit",
      });
      await ctx.db.delete("homes", id);
      return id;
    });
    await expectError(
      orgA.admin.client.mutation(api.invites.create, { ...args, primaryHomeId: gone }),
      "NOT_FOUND",
      "primaryHomeId",
    );
    expect(sent).toHaveLength(0);
  });

  test("an active member's email is CONFLICT, even behind an older non-member user with that email", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    // Two user rows with one email (password + Google, PLAN.md §5 rule 8).
    // The older one isn't a member, so the email index returns it first;
    // only checking every match finds the newer one's active membership.
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { name: "Dup Password", email: "dup@example.com" });
      const google = await ctx.db.insert("users", { name: "Dup Google", email: "dup@example.com" });
      await ctx.db.insert("members", {
        orgId: orgA.orgId,
        userId: google,
        role: "staff",
        status: "active",
        primaryHomeId: orgA.homeId,
      });
    });
    await expectError(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "Dup@Example.com",
        role: "admin",
      }),
      "CONFLICT",
      "email",
    );
    expect(sent).toHaveLength(0);
  });

  test("a deactivated member's email can be invited", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    await t.run(async (ctx) => ctx.db.patch("members", staffA.memberId, { status: "deactivated" }));
    await invite(orgA, "staffa@example.com");
  });

  test("a second invite to the same email in the same org is CONFLICT; other orgs are fine", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB } = await seed(t);
    await invite(orgA, "ann@example.com");
    await expectError(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "ANN@example.com",
        role: "admin",
      }),
      "CONFLICT",
      "email",
    );
    await invite(orgB, "ann@example.com");
  });

  test("an expired pending invite still blocks a new one (use Resend)", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    await invite(orgA, "ann@example.com");
    advance(INVITE_TTL_MS + CLOCK_SLACK_MS);
    await expectCode(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "ann@example.com",
        role: "admin",
      }),
      "CONFLICT",
    );
  });

  test("a revoked invite doesn't block a new one", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    await orgA.admin.client.mutation(api.invites.revoke, { orgId: orgA.orgId, inviteId });
    await invite(orgA, "ann@example.com");
  });

  test("without SITE_URL nothing is created", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    delete process.env.SITE_URL;
    await expect(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "ann@example.com",
        role: "admin",
      }),
    ).rejects.toThrow("SITE_URL is not set");
    expect(await storedJson(t, orgA.orgId)).not.toContain("ann@example.com");
  });
});

describe("dev-only invite link logging (DEV_LOG_AUTH_LINKS)", () => {
  test("logs the link and skips a send test mode would refuse", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    delete process.env.RESEND_TEST_MODE; // test mode on
    process.env.CONVEX_CLOUD_URL = "https://unique-bandicoot-232.convex.cloud";
    process.env.DEV_LOG_AUTH_LINKS = "unique-bandicoot-232";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const inviteId = await orgA.admin.client.mutation(api.invites.create, {
      orgId: orgA.orgId,
      email: "ann@example.com",
      role: "admin",
    });
    const line = log.mock.calls
      .map((call) => String(call[0]))
      .find((text) => text.startsWith("[DEV_LOG_AUTH_LINKS] invite link for ann@example.com: "));
    expect(line).toBeDefined();
    const token = /\/invite\/([A-Za-z0-9_-]{43})$/.exec(line!)![1];
    expect((await getInvite(t, inviteId)).tokenHash).toBe(await sha256Hex(token));
    expect(sent).toHaveLength(0);
  });

  test("without the flag nothing is logged", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await invite(orgA, "ann@example.com", { role: "admin" });
    expect(log.mock.calls.some((call) => String(call[0]).includes("DEV_LOG_AUTH_LINKS"))).toBe(false);
  });
});

describe("admin-only and cross-org", () => {
  test("staff can't create, resend, revoke or list", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    const orgId = orgA.orgId;
    await expectCode(
      staffA.client.mutation(api.invites.create, { orgId, email: "x@example.com", role: "admin" }),
      "FORBIDDEN",
    );
    await expectCode(staffA.client.mutation(api.invites.resend, { orgId, inviteId }), "FORBIDDEN");
    await expectCode(staffA.client.mutation(api.invites.revoke, { orgId, inviteId }), "FORBIDDEN");
    await expectCode(staffA.client.query(api.invites.list, { orgId }), "FORBIDDEN");
  });

  test("an admin of B can't resend, revoke or list A's invites", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    const before = await getInvite(t, inviteId);

    // Through B's own org: the invite isn't B's.
    const asB = { orgId: orgB.orgId, inviteId };
    await expectCode(orgB.admin.client.mutation(api.invites.resend, asB), "NOT_FOUND");
    await expectCode(orgB.admin.client.mutation(api.invites.revoke, asB), "NOT_FOUND");
    // Naming A's org: not a member.
    const asA = { orgId: orgA.orgId, inviteId };
    await expectCode(orgB.admin.client.mutation(api.invites.resend, asA), "FORBIDDEN");
    await expectCode(orgB.admin.client.mutation(api.invites.revoke, asA), "FORBIDDEN");
    await expectCode(orgB.admin.client.query(api.invites.list, { orgId: orgA.orgId }), "FORBIDDEN");
    expect(await orgB.admin.client.query(api.invites.list, { orgId: orgB.orgId })).toEqual({
      invites: [],
      truncated: false,
    });

    expect(await getInvite(t, inviteId)).toEqual(before);
    expect(sent).toHaveLength(1);
  });

  test("a deactivated admin can't use the admin functions", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    await t.run(async (ctx) => ctx.db.patch("members", orgA.admin.memberId, { status: "deactivated" }));
    await expectCode(
      orgA.admin.client.mutation(api.invites.revoke, { orgId: orgA.orgId, inviteId }),
      "FORBIDDEN",
    );
  });

  test("a suspended org's admin gets ORG_INACTIVE", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    await t.run(async (ctx) => ctx.db.patch("orgs", orgA.orgId, { status: "suspended" }));
    await expectCode(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "ann@example.com",
        role: "admin",
      }),
      "ORG_INACTIVE",
    );
  });
});

describe("list", () => {
  test("pending invites only, newest first, with the fields the Team page needs and no secrets", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const first = await invite(orgA, "ann@example.com");
    advance(1000);
    const second = await invite(orgA, "bo@example.com", { role: "admin" });
    const revoked = await invite(orgA, "cy@example.com", { role: "admin" });
    await orgA.admin.client.mutation(api.invites.revoke, {
      orgId: orgA.orgId,
      inviteId: revoked.inviteId,
    });

    const { invites: list, truncated } = await orgA.admin.client.query(api.invites.list, {
      orgId: orgA.orgId,
    });
    expect(truncated).toBe(false);
    expect(list.map((row) => row._id)).toEqual([second.inviteId, first.inviteId]);
    const stored = await getInvite(t, first.inviteId);
    expect(list[1]).toEqual({
      _id: first.inviteId,
      email: "ann@example.com",
      firstName: null,
      role: "staff",
      primaryHome: { _id: orgA.homeId, name: "Maple House", archived: false },
      invitedByName: "AdminA",
      expiresAt: stored.expiresAt,
      lastSentAt: stored.lastSentAt,
    });
    expect(list[0].primaryHome).toBeNull();
    const json = JSON.stringify(list);
    expect(json).not.toContain("tokenHash");
    expect(json).not.toContain(first.token);
  });
});

describe("list cap", () => {
  test("returns at most 500 and says when there are more", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    async function insertPending(count: number) {
      await t.run(async (ctx) => {
        const existing = await ctx.db
          .query("invites")
          .withIndex("by_orgId", (q) => q.eq("orgId", orgA.orgId))
          .take(1000);
        for (let i = existing.length; i < existing.length + count; i++) {
          await ctx.db.insert("invites", {
            orgId: orgA.orgId,
            email: `p${i}@example.com`,
            role: "admin",
            status: "pending",
            tokenHash: `hash-${i}`,
            expiresAt: Date.now() + INVITE_TTL_MS,
            invitedBy: orgA.admin.memberId,
            lastSentAt: Date.now(),
            sendCount: 1,
          });
        }
      });
    }
    const list = () => orgA.admin.client.query(api.invites.list, { orgId: orgA.orgId });

    await insertPending(500);
    const atCap = await list();
    expect(atCap.invites).toHaveLength(500);
    expect(atCap.truncated).toBe(false);

    await insertPending(1);
    const over = await list();
    expect(over.invites).toHaveLength(500);
    expect(over.truncated).toBe(true);
    // Newest first: the 501st insert is shown, the oldest is the one cut.
    expect(over.invites[0].email).toBe("p500@example.com");
    expect(over.invites.map((row) => row.email)).not.toContain("p0@example.com");
  });
});

describe("revoke", () => {
  test("revokes once, audits, and kills the link", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    await orgA.admin.client.mutation(api.invites.revoke, { orgId: orgA.orgId, inviteId });
    const revokedRow = await getInvite(t, inviteId);
    expect(revokedRow).toMatchObject({ status: "revoked", revokedBy: orgA.admin.memberId });
    expectNow(revokedRow.revokedAt);
    const [row] = await auditRows(t, orgA.orgId, "invites.revoke");
    expect(row).toMatchObject({ docId: inviteId, before: { status: "pending" }, after: { status: "revoked" } });

    await expectCode(
      orgA.admin.client.mutation(api.invites.revoke, { orgId: orgA.orgId, inviteId }),
      "CONFLICT",
    );
    expect(await t.query(api.inviteLinks.preview, { token })).toBeNull();
    const ann = await verifiedUser(t, "Ann");
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "NOT_FOUND");
  });
});

describe("resend", () => {
  test("rotates the token: the old link dies, the new one works", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token: oldToken } = await invite(orgA, "ann@example.com");
    const before = await getInvite(t, inviteId);
    advance(2 * 60 * 1000);

    await orgA.admin.client.mutation(api.invites.resend, { orgId: orgA.orgId, inviteId });
    const newToken = lastToken();
    expect(newToken).not.toBe(oldToken);
    expect(sent[1].idempotencyKey).toBe(`invite:${inviteId}:2`);

    const after = await getInvite(t, inviteId);
    expect(after).toMatchObject({
      status: "pending",
      sendCount: 2,
      tokenHash: await sha256Hex(newToken),
    });
    expectNow(after.lastSentAt);
    expect(after.expiresAt).toBe(after.lastSentAt + INVITE_TTL_MS);
    expect(after.tokenHash).not.toBe(before.tokenHash);

    const [row] = await auditRows(t, orgA.orgId, "invites.resend");
    expect(row).toMatchObject({ before: { sendCount: 1 }, after: { sendCount: 2 } });
    const stored = await storedJson(t, orgA.orgId);
    for (const secret of [oldToken, newToken, before.tokenHash]) {
      expect(stored).not.toContain(secret);
    }
    expect(JSON.stringify(row)).not.toContain(after.tokenHash);

    expect(await t.query(api.inviteLinks.preview, { token: oldToken })).toBeNull();
    const ann = await verifiedUser(t, "Ann");
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token: oldToken }), "NOT_FOUND");
    await ann.client.mutation(api.inviteLinks.accept, { token: newToken });
  });

  test("an expired invite can be resent and accepted again", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    advance(INVITE_TTL_MS + CLOCK_SLACK_MS);
    await orgA.admin.client.mutation(api.invites.resend, { orgId: orgA.orgId, inviteId });
    const ann = await verifiedUser(t, "Ann");
    expect(await ann.client.mutation(api.inviteLinks.accept, { token: lastToken() })).toEqual({
      slug: "org-a",
    });
  });

  test("an accepted or revoked invite can't be resent", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const accepted = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");
    await ann.client.mutation(api.inviteLinks.accept, { token: accepted.token });
    const revoked = await invite(orgA, "bo@example.com");
    await orgA.admin.client.mutation(api.invites.revoke, {
      orgId: orgA.orgId,
      inviteId: revoked.inviteId,
    });
    for (const { inviteId } of [accepted, revoked]) {
      await expectCode(
        orgA.admin.client.mutation(api.invites.resend, { orgId: orgA.orgId, inviteId }),
        "CONFLICT",
      );
    }
  });
});

async function expectRateLimited(promise: Promise<unknown>) {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: { code?: unknown; retryAfter?: unknown } }).data;
    return data?.code === "RATE_LIMITED" && typeof data.retryAfter === "number" && data.retryAfter > 0;
  }, "expected ConvexError RATE_LIMITED with a positive retryAfter");
}

describe("rate limits", () => {
  test("resend right after create is refused: create starts the cooldown", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    const args = { orgId: orgA.orgId, inviteId };
    await expectRateLimited(orgA.admin.client.mutation(api.invites.resend, args));
    expect(sent).toHaveLength(1);
    expect((await getInvite(t, inviteId)).sendCount).toBe(1);
    advance(60 * 1000 + CLOCK_SLACK_MS);
    await orgA.admin.client.mutation(api.invites.resend, args);
    expect(sent).toHaveLength(2);
  });

  test("resend: once a minute per invite", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    const args = { orgId: orgA.orgId, inviteId };
    advance(60 * 1000 + CLOCK_SLACK_MS);
    await orgA.admin.client.mutation(api.invites.resend, args);
    await expectRateLimited(orgA.admin.client.mutation(api.invites.resend, args));
    expect((await getInvite(t, inviteId)).sendCount).toBe(2);
    advance(60 * 1000 + CLOCK_SLACK_MS);
    await orgA.admin.client.mutation(api.invites.resend, args);
  });

  test("resend: ten a day per invite", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com");
    const args = { orgId: orgA.orgId, inviteId };
    for (let i = 0; i < 10; i++) {
      advance(60 * 1000 + CLOCK_SLACK_MS);
      await orgA.admin.client.mutation(api.invites.resend, args);
    }
    advance(60 * 1000 + CLOCK_SLACK_MS);
    await expectRateLimited(orgA.admin.client.mutation(api.invites.resend, args));
  });

  test("invite emails: 30 an hour per org, shared by create and resend", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB } = await seed(t);
    const { inviteId } = await invite(orgA, "ann@example.com", { role: "admin" });
    // Past the resend cooldown, so only the org limit can refuse the resend.
    // (61 s refills half a token at 30/hour: still short of one.)
    advance(60 * 1000 + CLOCK_SLACK_MS);
    await t.run(async (ctx) => {
      const { ok } = await rateLimiter.limit(ctx, "inviteSend", { key: orgA.orgId, count: 29 });
      expect(ok).toBe(true);
    });
    await expectRateLimited(
      orgA.admin.client.mutation(api.invites.create, {
        orgId: orgA.orgId,
        email: "bo@example.com",
        role: "admin",
      }),
    );
    await expectRateLimited(
      orgA.admin.client.mutation(api.invites.resend, { orgId: orgA.orgId, inviteId }),
    );
    // Nothing was written by the refused create.
    expect(await storedJson(t, orgA.orgId)).not.toContain("bo@example.com");
    // Other orgs are unaffected.
    await invite(orgB, "bo@example.com", { role: "admin" });
  });

  test("accept: ten an hour per user", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const ann = await verifiedUser(t, "Ann");
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    await t.run(async (ctx) => {
      const { ok } = await rateLimiter.limit(ctx, "inviteAccept", { key: ann.userId, count: 10 });
      expect(ok).toBe(true);
    });
    await expectRateLimited(ann.client.mutation(api.inviteLinks.accept, { token }));
    expect((await getInvite(t, inviteId)).status).toBe("pending");
  });
});

describe("preview", () => {
  test("shows the invite to anyone holding the link, with the email masked", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "nina@example.com");
    expect(await t.query(api.inviteLinks.preview, { token })).toEqual({
      orgName: "Org A",
      role: "staff",
      inviterFirstName: "AdminA",
      maskedEmail: "n••@example.com",
      email: null,
      expiresAt: (await getInvite(t, inviteId)).expiresAt,
    });
  });

  test("the full email only for a signed-in viewer with that email", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "Nina@Example.com");
    const nina = await signIn(t, "Nina");
    const other = await signIn(t, "Other");
    expect((await nina.client.query(api.inviteLinks.preview, { token }))?.email).toBe("nina@example.com");
    expect((await other.client.query(api.inviteLinks.preview, { token }))?.email).toBeNull();
  });

  test("an expired invite still previews; the client compares expiresAt", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "nina@example.com");
    advance(INVITE_TTL_MS + CLOCK_SLACK_MS);
    const preview = await t.query(api.inviteLinks.preview, { token });
    expect(preview!.expiresAt).toBeLessThan(Date.now());
  });

  test("malformed, unknown, accepted and suspended-org tokens all return null", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB } = await seed(t);
    const accepted = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");
    await ann.client.mutation(api.inviteLinks.accept, { token: accepted.token });
    const suspended = await invite(orgB, "bo@example.com");
    await t.run(async (ctx) => ctx.db.patch("orgs", orgB.orgId, { status: "suspended" }));

    const unknown = "A".repeat(43);
    for (const token of ["", "short", `${accepted.token}.x`, unknown, accepted.token, suspended.token]) {
      expect(await t.query(api.inviteLinks.preview, { token })).toBeNull();
    }
  });
});

describe("accept", () => {
  test("creates the membership with the invite's role and home, and returns the slug", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");

    expect(await ann.client.mutation(api.inviteLinks.accept, { token })).toEqual({ slug: "org-a" });

    const [member] = await membersOf(t, orgA.orgId, ann.userId);
    expect(member).toMatchObject({ role: "staff", status: "active", primaryHomeId: orgA.homeId });
    const acceptedRow = await getInvite(t, inviteId);
    expect(acceptedRow).toMatchObject({ status: "accepted", acceptedBy: member._id });
    expectNow(acceptedRow.acceptedAt);
    // The new member sees staff screens only.
    await expectCode(ann.client.query(api.invites.list, { orgId: orgA.orgId }), "FORBIDDEN");
    expect(await ann.client.query(api.homes.list, { orgId: orgA.orgId })).toHaveLength(1);

    const acceptRows = await auditRows(t, orgA.orgId, "invites.accept");
    expect(acceptRows.map((row) => [row.table, row.actorId])).toEqual([
      ["invites", member._id],
      ["members", member._id],
    ]);
    // The membership row traces to the invite and the admin who sent it.
    expect(acceptRows[1].after).toMatchObject({
      role: "staff",
      status: "active",
      inviteId,
      invitedBy: orgA.admin.memberId,
    });
    expect(await storedJson(t, orgA.orgId)).not.toContain(token);
  });

  test("joining a second org by invite is allowed", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB, staffA } = await seed(t);
    await t.run(async (ctx) =>
      ctx.db.patch("users", staffA.userId, { emailVerificationTime: Date.now() }),
    );
    const { token } = await invite(orgB, "staffa@example.com", { role: "admin" });
    expect(await staffA.client.mutation(api.inviteLinks.accept, { token })).toEqual({ slug: "org-b" });
    expect((await membersOf(t, orgA.orgId, staffA.userId))[0].status).toBe("active");
    expect((await membersOf(t, orgB.orgId, staffA.userId))[0].role).toBe("admin");
  });

  test("signed out is UNAUTHENTICATED", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "ann@example.com");
    await expectCode(t.mutation(api.inviteLinks.accept, { token }), "UNAUTHENTICATED");
  });

  test("an unverified email is EMAIL_UNVERIFIED", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    const ann = await signIn(t, "Ann");
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "EMAIL_UNVERIFIED");
    expect((await getInvite(t, inviteId)).status).toBe("pending");
    expect(await membersOf(t, orgA.orgId, ann.userId)).toEqual([]);
  });

  test("a different email is FORBIDDEN", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    const bo = await verifiedUser(t, "Bo");
    await expectCode(bo.client.mutation(api.inviteLinks.accept, { token }), "FORBIDDEN");
    expect((await getInvite(t, inviteId)).status).toBe("pending");
    expect(await membersOf(t, orgA.orgId, bo.userId)).toEqual([]);
  });

  test("an expired invite is NOT_FOUND", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");
    advance(INVITE_TTL_MS + CLOCK_SLACK_MS);
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "NOT_FOUND");
  });

  test("unknown and malformed tokens are NOT_FOUND", async () => {
    const t = newTestWithComponents();
    await seed(t);
    const ann = await verifiedUser(t, "Ann");
    for (const token of ["A".repeat(43), "nope"]) {
      await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "NOT_FOUND");
    }
  });

  test("a used invite is NOT_FOUND the second time", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");
    await ann.client.mutation(api.inviteLinks.accept, { token });
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "NOT_FOUND");
    expect(await membersOf(t, orgA.orgId, ann.userId)).toHaveLength(1);
  });

  test("a suspended org is ORG_INACTIVE", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { token } = await invite(orgA, "ann@example.com");
    await t.run(async (ctx) => ctx.db.patch("orgs", orgA.orgId, { status: "suspended" }));
    const ann = await verifiedUser(t, "Ann");
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "ORG_INACTIVE");
  });

  test("an already active member is CONFLICT and the invite stays pending", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token } = await invite(orgA, "ann@example.com");
    const ann = await verifiedUser(t, "Ann");
    // Ann joined some other way after the invite was sent.
    await t.run(async (ctx) =>
      ctx.db.insert("members", { orgId: orgA.orgId, userId: ann.userId, role: "staff", status: "active" }),
    );
    await expectCode(ann.client.mutation(api.inviteLinks.accept, { token }), "CONFLICT");
    expect((await getInvite(t, inviteId)).status).toBe("pending");
    expect(await membersOf(t, orgA.orgId, ann.userId)).toHaveLength(1);
  });

  // StaffA starts with orgA's home as primary, then is deactivated.
  async function deactivatedStaffA(t: Test) {
    const seeded = await seed(t);
    const { orgA, staffA } = seeded;
    await t.run(async (ctx) => {
      await ctx.db.patch("members", staffA.memberId, {
        status: "deactivated",
        primaryHomeId: orgA.homeId,
      });
      await ctx.db.patch("users", staffA.userId, { emailVerificationTime: Date.now() });
    });
    return seeded;
  }

  test("a deactivated member is reactivated in place; an admin invite with no home clears the old primary home", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await deactivatedStaffA(t);
    const { inviteId, token } = await invite(orgA, "staffa@example.com", { role: "admin" });

    await staffA.client.mutation(api.inviteLinks.accept, { token });

    const rows = await membersOf(t, orgA.orgId, staffA.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ _id: staffA.memberId, role: "admin", status: "active" });
    expect(rows[0].primaryHomeId).toBeUndefined();

    const [reactivation] = await auditRows(t, orgA.orgId, "members.reactivate");
    expect(reactivation).toMatchObject({
      actorId: staffA.memberId,
      table: "members",
      docId: staffA.memberId,
      before: { role: "staff", status: "deactivated", primaryHomeId: orgA.homeId },
      // The admin grant traces to the invite and the admin who sent it.
      after: { role: "admin", status: "active", inviteId, invitedBy: orgA.admin.memberId },
    });
    expect((reactivation.after as Record<string, unknown>).primaryHomeId).toBeUndefined();
    // The invite row plus the reactivation; no "new member" row.
    expect((await auditRows(t, orgA.orgId, "invites.accept")).map((row) => row.table)).toEqual([
      "invites",
    ]);
  });

  test("reactivating by a staff invite to another home replaces the old primary home", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await deactivatedStaffA(t);
    const second = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Second House",
      timezone: "America/Detroit",
    });
    const { token } = await invite(orgA, "staffa@example.com", { primaryHomeId: second });

    await staffA.client.mutation(api.inviteLinks.accept, { token });

    const [member] = await membersOf(t, orgA.orgId, staffA.userId);
    expect(member).toMatchObject({ role: "staff", status: "active", primaryHomeId: second });
    const [reactivation] = await auditRows(t, orgA.orgId, "members.reactivate");
    expect(reactivation).toMatchObject({
      before: { primaryHomeId: orgA.homeId },
      after: { primaryHomeId: second },
    });
  });

  test("a primary home archived since the invite is cleared", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const second = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Second House",
      timezone: "America/Detroit",
    });
    const { token } = await invite(orgA, "ann@example.com", { primaryHomeId: second });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: second });
    const ann = await verifiedUser(t, "Ann");
    await ann.client.mutation(api.inviteLinks.accept, { token });
    const [member] = await membersOf(t, orgA.orgId, ann.userId);
    expect(member.primaryHomeId).toBeUndefined();
  });

  test("the invite stays valid after the inviting admin is deactivated, but stops naming them", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const { inviteId, token: firstToken } = await invite(orgA, "ann@example.com");
    expect((await t.query(api.inviteLinks.preview, { token: firstToken }))?.inviterFirstName).toBe(
      "AdminA",
    );
    // The inviter is deactivated; a second admin resends.
    const admin2 = await signIn(t, "Admin2");
    await t.run(async (ctx) => {
      await ctx.db.patch("members", orgA.admin.memberId, { status: "deactivated" });
      await ctx.db.insert("members", {
        orgId: orgA.orgId,
        userId: admin2.userId,
        role: "admin",
        status: "active",
      });
    });
    expect((await t.query(api.inviteLinks.preview, { token: firstToken }))?.inviterFirstName).toBeNull();

    advance(60 * 1000 + CLOCK_SLACK_MS);
    await admin2.client.mutation(api.invites.resend, { orgId: orgA.orgId, inviteId });
    const resent = sent[sent.length - 1];
    expect(resent.subject).toBe("An admin invited you to Org A on Home");
    expect(resent.text).toContain("An admin invited you to join Org A on Home");
    expect(resent.text).not.toContain("AdminA");

    const token = lastToken();
    const ann = await verifiedUser(t, "Ann");
    expect(await ann.client.mutation(api.inviteLinks.accept, { token })).toEqual({ slug: "org-a" });
  });
});
