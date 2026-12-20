/// <reference types="vite/client" />
// Shared convex-test setup. The two dots in this file name keep the Convex
// bundler from deploying it (it skips multi-dot files), and vitest only
// collects *.test.ts, so this module exists only for the test suites.
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import resendTest from "@convex-dev/resend/test";
import { convexTest } from "convex-test";
import { expect } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import type { AppErrorCode, AppErrorField } from "./lib/errors";

const modules = import.meta.glob("./**/*.ts");

// A fresh, empty database per call.
export function newTest() {
  return convexTest(schema, modules);
}

export type Test = ReturnType<typeof newTest>;

// A fresh database with the components from convex.config.ts registered,
// for tests that reach code using them (auth emails, rate limits).
export function newTestWithComponents(): Test {
  const t = newTest();
  resendTest.register(t);
  rateLimiterTest.register(t);
  return t;
}
export type Client = ReturnType<Test["withIdentity"]>;

export type SignedInUser = { userId: Id<"users">; client: Client };

// Inserts a user plus a Convex Auth session and returns a client whose
// identity subject is "userId|sessionId", the shape getAuthUserId parses.
export async function signIn(t: Test, name: string): Promise<SignedInUser> {
  const { userId, sessionId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {
      name,
      email: `${name.toLowerCase()}@example.com`,
    });
    const sessionId = await ctx.db.insert("authSessions", {
      userId,
      expirationTime: Date.now() + 24 * 60 * 60 * 1000,
    });
    return { userId, sessionId };
  });
  return {
    userId,
    client: t.withIdentity({ subject: `${userId}|${sessionId}`, name }),
  };
}

export type SeededMember = SignedInUser & { memberId: Id<"members"> };

export type SeededOrg = {
  orgId: Id<"orgs">;
  homeId: Id<"homes">;
  admin: SeededMember;
};

// Creates an org through orgs.create (so the caller becomes its first
// admin) and returns it still pending.
export async function createPendingOrg(
  t: Test,
  label: string,
): Promise<{ orgId: Id<"orgs">; slug: string; admin: SeededMember }> {
  const user = await signIn(t, `Admin${label}`);
  const slug = `org-${label.toLowerCase()}`;
  await user.client.mutation(api.orgs.create, { name: `Org ${label}`, slug });
  const { orgId, memberId } = await t.run(async (ctx) => {
    const org = await ctx.db
      .query("orgs")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    const member = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_userId", (q) =>
        q.eq("orgId", org!._id).eq("userId", user.userId),
      )
      .unique();
    return { orgId: org!._id, memberId: member!._id };
  });
  return { orgId, slug, admin: { ...user, memberId } };
}

// A pending org, approved directly in the database, plus one home through
// homes.create.
async function seedOrg(
  t: Test,
  label: string,
  homeName: string,
): Promise<SeededOrg> {
  const { orgId, admin } = await createPendingOrg(t, label);
  await t.run(async (ctx) => {
    await ctx.db.patch("orgs", orgId, { status: "approved" });
  });
  const homeId = await admin.client.mutation(api.homes.create, {
    orgId,
    name: homeName,
    timezone: "America/Detroit",
  });
  return { orgId, homeId, admin };
}

// A signed-in user granted platform admin through platform.grant.
export async function signInPlatformAdmin(
  t: Test,
  name: string,
): Promise<SignedInUser & { platformAdminId: Id<"platformAdmins"> }> {
  const user = await signIn(t, name);
  const platformAdminId = await t.mutation(internal.platform.grant, {
    userId: user.userId,
  });
  return { ...user, platformAdminId };
}

// Inserts an active staff membership directly; invites arrive in Step 5.
export async function addStaff(
  t: Test,
  orgId: Id<"orgs">,
  name: string,
): Promise<SeededMember> {
  const user = await signIn(t, name);
  const memberId = await t.run(async (ctx) =>
    ctx.db.insert("members", {
      orgId,
      userId: user.userId,
      role: "staff",
      status: "active",
    }),
  );
  return { ...user, memberId };
}

// Two approved orgs, each with one admin and one active home, plus an
// active staff member in org A.
export async function seed(t: Test) {
  const orgA = await seedOrg(t, "A", "Maple House");
  const orgB = await seedOrg(t, "B", "Birch House");
  const staffA = await addStaff(t, orgA.orgId, "StaffA");
  return { orgA, orgB, staffA };
}

// Asserts the promise rejects with a ConvexError carrying `code`.
export async function expectCode(
  promise: Promise<unknown>,
  code: AppErrorCode,
): Promise<void> {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: { code?: unknown } }).data;
    return data?.code === code;
  }, `expected ConvexError with code ${code}`);
}

// Asserts the promise rejects with a ConvexError carrying `code` and exactly
// `field`: undefined means the error must have no `field` key at all.
export async function expectError(
  promise: Promise<unknown>,
  code: AppErrorCode,
  field: AppErrorField | undefined,
): Promise<void> {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: Record<string, unknown> }).data;
    if (data?.code !== code) return false;
    return field === undefined ? !("field" in data) : data.field === field;
  }, `expected ConvexError with code ${code} and field ${field ?? "(none)"}`);
}

// Audit rows in an org with the given action, oldest first.
export async function auditRows(
  t: Test,
  orgId: Id<"orgs">,
  action: string,
) {
  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("auditLog")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .take(100),
  );
  return rows.filter((row) => row.action === action);
}
