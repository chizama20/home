import { expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { newTest, signIn, type Test } from "./test.helpers";

async function snapshot(t: Test) {
  return await t.run(async (ctx) => ({
    users: await ctx.db.query("users").take(100),
    accounts: await ctx.db.query("authAccounts").take(100),
  }));
}

test("auditDuplicateEmails groups case-only duplicates, reports non-normalized rows, and writes nothing", async () => {
  const t = newTest();
  const { mixedCaseId, lowerId } = await t.run(async (ctx) => {
    const mixedCaseId = await ctx.db.insert("users", {
      name: "Ann Upper",
      email: "Ann@Example.com",
    });
    await ctx.db.insert("authAccounts", {
      userId: mixedCaseId,
      provider: "password",
      providerAccountId: "Ann@Example.com",
      secret: "hash-must-not-leak",
    });
    const lowerId = await ctx.db.insert("users", {
      name: "Ann Google",
      email: "ann@example.com",
      emailVerificationTime: Date.now(),
    });
    await ctx.db.insert("authAccounts", {
      userId: lowerId,
      provider: "google",
      providerAccountId: "google-sub-ann",
    });
    await ctx.db.insert("users", { name: "Solo", email: "solo@example.com" });
    await ctx.db.insert("users", { name: "No Email" });
    return { mixedCaseId, lowerId };
  });
  const before = await snapshot(t);

  const result = await t.query(internal.users.auditDuplicateEmails, {});

  expect(result.scanned).toBe(4);
  expect(result.truncated).toBe(false);
  expect(result.duplicateGroups).toHaveLength(1);
  const [group] = result.duplicateGroups;
  expect(group.email).toBe("ann@example.com");
  expect(group.users.map((user) => user.userId).sort()).toEqual([mixedCaseId, lowerId].sort());
  const google = group.users.find((user) => user.userId === lowerId);
  expect(google).toMatchObject({
    emailVerified: true,
    providers: [{ provider: "google", emailVerified: false }],
  });

  expect(result.nonNormalized.map((user) => user.userId)).toEqual([mixedCaseId]);
  expect(result.nonNormalized[0].email).toBe("Ann@Example.com");
  expect(JSON.stringify(result)).not.toContain("hash-must-not-leak");

  expect(await snapshot(t)).toEqual(before);
});

test("current reports whether the email is verified, and null when signed out", async () => {
  const t = newTest();
  expect(await t.query(api.users.current, {})).toBeNull();
  const ann = await signIn(t, "Ann");
  expect(await ann.client.query(api.users.current, {})).toMatchObject({
    email: "ann@example.com",
    emailVerified: false,
  });
  await t.run(async (ctx) =>
    ctx.db.patch("users", ann.userId, { emailVerificationTime: Date.now() }),
  );
  expect((await ann.client.query(api.users.current, {}))?.emailVerified).toBe(true);
});

test("current returns exactly the caller's own profile and userId", async () => {
  const t = newTest();
  const ann = await signIn(t, "Ann");
  const bob = await signIn(t, "Bob");
  expect(await ann.client.query(api.users.current, {})).toEqual({
    userId: ann.userId,
    name: "Ann",
    firstName: null,
    lastName: null,
    email: "ann@example.com",
    emailVerified: false,
  });
  expect((await bob.client.query(api.users.current, {}))?.userId).toBe(bob.userId);
});

test("sessionStartedAt is the current session's start; null signed out or once the session is gone", async () => {
  const t = newTest();
  const ann = await signIn(t, "Ann");
  const sessions = await t.run(async (ctx) => ctx.db.query("authSessions").take(10));
  expect(sessions).toHaveLength(1);
  expect(await ann.client.query(api.users.sessionStartedAt, {})).toBe(sessions[0]._creationTime);
  // A second session (another device) doesn't change the first one's answer.
  const bea = await signIn(t, "Bea");
  expect(await ann.client.query(api.users.sessionStartedAt, {})).toBe(sessions[0]._creationTime);
  expect(await bea.client.query(api.users.sessionStartedAt, {})).not.toBe(sessions[0]._creationTime);
  expect(await t.query(api.users.sessionStartedAt, {})).toBeNull();
  await t.run(async (ctx) => ctx.db.delete("authSessions", sessions[0]._id));
  expect(await ann.client.query(api.users.sessionStartedAt, {})).toBeNull();
});

test("clearStoredImages clears every stored image across pages and touches nothing else", async () => {
  vi.useFakeTimers();
  try {
    const t = newTest();
    await t.run(async (ctx) => {
      // More than one 200-user page, so the continuation runs.
      for (let i = 0; i < 205; i++) {
        await ctx.db.insert("users", {
          name: `User ${i}`,
          email: `user${i}@example.com`,
          ...(i % 2 === 0 ? { image: `https://example.com/${i}.jpg` } : {}),
        });
      }
    });
    await t.mutation(internal.users.clearStoredImages, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const users = await t.run(async (ctx) => ctx.db.query("users").take(300));
    expect(users).toHaveLength(205);
    expect(users.filter((user) => user.image !== undefined)).toEqual([]);
    expect(users.every((user, i) => user.email === `user${i}@example.com`)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
