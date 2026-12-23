/// <reference types="vite/client" />
// Regression tests for Convex Auth hardening (Step 5.0). These drive the
// real Convex Auth 0.0.100 flows (api.auth.signIn → auth:store) in
// convex-test. Codes are SHA-256 hashed at rest, so a test that needs to
// submit a code overwrites the stored hash with the hash of a known code.
import type { GoogleProfile } from "@auth/core/providers/google";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { googleProfileToUser } from "./auth";
import { rateLimiter } from "./lib/rateLimits";
import { expectError, newTestWithComponents, type Test } from "./test.helpers";

// Every password sign-up and sign-in runs Convex Auth's pure-JS scrypt
// (N=16384, a few hundred ms each). Under the full parallel run CPU
// contention pushed the multi-sign-in tests past vitest's 5s default, which
// was the "flaky rate-limit tests" failure: a timeout, not limiter state
// (each test has its own convexTest instance and component tables).
vi.setConfig({ testTimeout: 30_000 });

// The clock is frozen at this instant for every test, so token buckets
// never refill mid-test and every limit is exact, however slow the run.
const FROZEN_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);

const PASSWORD = "Passw0rdOne";
const NEW_PASSWORD = "Passw0rdTwo";

const ENV_KEYS = [
  "JWT_PRIVATE_KEY",
  "CONVEX_SITE_URL",
  "SITE_URL",
  "RESEND_API_KEY",
  "RESEND_TEST_MODE",
  "DEV_LOG_AUTH_LINKS",
  "CONVEX_CLOUD_URL",
] as const;
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
let jwtPrivateKey = "";

async function pemPrivateKey(): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey));
  const base64 = btoa(String.fromCharCode(...der));
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----`;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

beforeAll(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  jwtPrivateKey = await pemPrivateKey();
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(() => {
  process.env.JWT_PRIVATE_KEY = jwtPrivateKey;
  process.env.CONVEX_SITE_URL = "https://test.convex.site";
  process.env.SITE_URL = "http://localhost:3000";
  process.env.RESEND_API_KEY = "re_test_key";
  // Test mode off so any recipient is accepted; the component's scheduled
  // sends never run (setTimeout is faked) and fetch is stubbed to fail.
  process.env.RESEND_TEST_MODE = "false";
  delete process.env.DEV_LOG_AUTH_LINKS;
  delete process.env.CONVEX_CLOUD_URL;
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    now: FROZEN_NOW,
  });
  vi.stubGlobal("fetch", () => Promise.reject(new Error("network disabled in tests")));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type SignInResult = { tokens?: unknown; started?: boolean };

function password(t: Test, params: Record<string, string>): Promise<SignInResult> {
  return t.action(api.auth.signIn, { provider: "password", params });
}

function signUp(t: Test, email: string, firstName = "Test", lastName = "User") {
  return password(t, { flow: "signUp", email, password: PASSWORD, firstName, lastName });
}

async function passwordAccount(t: Test, email: string) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) =>
        q.eq("provider", "password").eq("providerAccountId", email),
      )
      .unique(),
  );
}

async function codeRow(t: Test, accountId: Id<"authAccounts">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("authVerificationCodes")
      .withIndex("accountId", (q) => q.eq("accountId", accountId))
      .unique(),
  );
}

// Replaces the outstanding code for `email`'s password account with `code`.
async function setKnownCode(t: Test, email: string, code: string) {
  const account = await passwordAccount(t, email);
  const row = await codeRow(t, account!._id);
  expect(row).not.toBeNull();
  const hash = await sha256Hex(code);
  await t.run(async (ctx) => ctx.db.patch(row!._id, { code: hash }));
  return { account: account!, row: row! };
}

async function getUser(t: Test, userId: Id<"users">) {
  return await t.run(async (ctx) => ctx.db.get(userId));
}

describe("sign-up and email verification", () => {
  test("normalizes the email and withholds the session until the code is verified", async () => {
    const t = newTestWithComponents();
    const result = await signUp(t, "  Ann.Smith@Example.COM ");
    expect(result.tokens).toBeNull();

    const account = await passwordAccount(t, "ann.smith@example.com");
    expect(account).not.toBeNull();
    const user = await getUser(t, account!.userId);
    expect(user?.email).toBe("ann.smith@example.com");
    expect(user?.emailVerificationTime).toBeUndefined();

    const row = await codeRow(t, account!._id);
    expect(row?.provider).toBe("password-verify");
    expect(row?.emailVerified).toBe("ann.smith@example.com");
    expect(row!.expirationTime).toBe(FROZEN_NOW + 15 * 60 * 1000);
  });

  test("the code verifies the email and signs in, whatever case is typed", async () => {
    const t = newTestWithComponents();
    await signUp(t, "bo@example.com");
    const { account, row } = await setKnownCode(t, "bo@example.com", "12345678");

    const result = await password(t, {
      flow: "email-verification",
      email: "BO@Example.com",
      code: "12345678",
    });
    expect(result.tokens).not.toBeNull();
    expect((await getUser(t, account.userId))?.emailVerificationTime).toBeTypeOf("number");
    expect(await t.run(async (ctx) => ctx.db.get(row._id))).toBeNull();
  });

  test("an unverified user signing in with the right password gets a code, not a session", async () => {
    const t = newTestWithComponents();
    await signUp(t, "cy@example.com");
    const result = await password(t, { flow: "signIn", email: "cy@example.com", password: PASSWORD });
    expect(result.tokens).toBeNull();
    const account = await passwordAccount(t, "cy@example.com");
    expect((await codeRow(t, account!._id))?.provider).toBe("password-verify");
  });

  test("rejects a malformed email", async () => {
    const t = newTestWithComponents();
    await expectError(signUp(t, "not-an-email"), "VALIDATION", "email");
  });
});

describe("bug A (fixed in 0.0.97): a code is bound to its account", () => {
  test("user B's verification code can't be used with user A's email", async () => {
    const t = newTestWithComponents();
    await signUp(t, "alice@example.com");
    await signUp(t, "bob@example.com");
    const alice = await passwordAccount(t, "alice@example.com");
    const { account: bob, row: bobCode } = await setKnownCode(t, "bob@example.com", "11112222");

    await expect(
      password(t, { flow: "email-verification", email: "alice@example.com", code: "11112222" }),
    ).rejects.toThrow("Could not verify code");

    // Nobody got verified, and B's code wasn't consumed.
    expect((await getUser(t, alice!.userId))?.emailVerificationTime).toBeUndefined();
    expect((await getUser(t, bob.userId))?.emailVerificationTime).toBeUndefined();
    expect(await t.run(async (ctx) => ctx.db.get(bobCode._id))).not.toBeNull();
  });

  test("a code submitted without a provider or email signs no one in", async () => {
    const t = newTestWithComponents();
    await signUp(t, "bob@example.com");
    const { account: bob } = await setKnownCode(t, "bob@example.com", "11112222");

    const result = await t.action(api.auth.signIn, { params: { code: "11112222" } });
    expect(result.tokens).toBeNull();
    expect((await getUser(t, bob.userId))?.emailVerificationTime).toBeUndefined();
  });

  test("user B's reset code can't reset user A's password", async () => {
    const t = newTestWithComponents();
    await signUp(t, "alice@example.com");
    await signUp(t, "bob@example.com");
    await password(t, { flow: "reset", email: "bob@example.com" });
    const { row: bobCode } = await setKnownCode(t, "bob@example.com", "33334444");
    expect(bobCode.provider).toBe("password-reset");

    await expect(
      password(t, {
        flow: "reset-verification",
        email: "alice@example.com",
        code: "33334444",
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toThrow("Could not verify code");
    expect(await t.run(async (ctx) => ctx.db.get(bobCode._id))).not.toBeNull();
  });
});

describe("bug B (fixed in 0.0.100): unverified sign-up can't touch a Google user", () => {
  test("Password sign-up with a Google user's email doesn't overwrite their profile", async () => {
    const t = newTestWithComponents();
    const googleUserId = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {
        name: "Gail Google",
        firstName: "Gail",
        lastName: "Google",
        email: "gail@example.com",
        emailVerificationTime: Date.now(),
      });
      await ctx.db.insert("authAccounts", {
        userId,
        provider: "google",
        providerAccountId: "google-sub-gail",
      });
      return userId;
    });

    const result = await signUp(t, "Gail@Example.com", "Mallory", "Attacker");
    expect(result.tokens).toBeNull();

    const gail = await getUser(t, googleUserId);
    expect(gail).toMatchObject({ name: "Gail Google", firstName: "Gail", lastName: "Google" });
    const usersWithEmail = await t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("email", (q) => q.eq("email", "gail@example.com"))
        .take(5),
    );
    expect(usersWithEmail).toHaveLength(1);
  });
});

describe("password reset", () => {
  test("gives a consistent response: unknown, Google-only and real accounts get the same answer", async () => {
    const t = newTestWithComponents();
    await signUp(t, "real@example.com");
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {
        email: "google-only@example.com",
        emailVerificationTime: Date.now(),
      });
      await ctx.db.insert("authAccounts", { userId, provider: "google", providerAccountId: "sub-g" });
    });

    const real = await password(t, { flow: "reset", email: "real@example.com" });
    const unknown = await password(t, { flow: "reset", email: "nobody@example.com" });
    const googleOnly = await password(t, { flow: "reset", email: "google-only@example.com" });
    expect(real).toEqual({ tokens: null });
    expect(unknown).toEqual(real);
    expect(googleOnly).toEqual(real);
  });

  test("a reset code sets the new password, verifies the email and signs in", async () => {
    const t = newTestWithComponents();
    await signUp(t, "dee@example.com");
    await password(t, { flow: "reset", email: "Dee@Example.com" });
    const { account } = await setKnownCode(t, "dee@example.com", "55556666");

    const result = await password(t, {
      flow: "reset-verification",
      email: "dee@example.com",
      code: "55556666",
      newPassword: NEW_PASSWORD,
    });
    expect(result.tokens).not.toBeNull();
    expect((await getUser(t, account.userId))?.emailVerificationTime).toBeTypeOf("number");

    const signedIn = await password(t, { flow: "signIn", email: "dee@example.com", password: NEW_PASSWORD });
    expect(signedIn.tokens).not.toBeNull();
    await expect(
      password(t, { flow: "signIn", email: "dee@example.com", password: PASSWORD }),
    ).rejects.toThrow("InvalidSecret");
  });
});

async function expectRateLimited(promise: Promise<unknown>) {
  await expect(promise).rejects.toSatisfy((err: unknown) => {
    const data = (err as { data?: { code?: unknown; retryAfter?: unknown } }).data;
    return (
      data?.code === "RATE_LIMITED" && typeof data.retryAfter === "number" && data.retryAfter > 0
    );
  }, "expected ConvexError RATE_LIMITED with a positive retryAfter");
}

// Counts console.warn calls with exactly `message` while `run` executes.
async function countWarnings(message: string, run: () => Promise<void>): Promise<number> {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await run();
    return warn.mock.calls.filter((call) => call[0] === message).length;
  } finally {
    warn.mockRestore();
  }
}

// Signing in to an unverified account sends a verification code without
// going through authCodeRequest (it needs the password).
function unverifiedSignIn(t: Test, email: string) {
  return password(t, { flow: "signIn", email, password: PASSWORD });
}

describe("authCodeRequest limit (5 code requests per hour per email)", () => {
  test("the sixth verification resend is RATE_LIMITED and the existing code still works", async () => {
    const t = newTestWithComponents();
    await signUp(t, "eve@example.com"); // a send, but not a code request
    for (let i = 0; i < 5; i++) {
      await password(t, { flow: "email-verification", email: "eve@example.com" });
    }
    const { row: known } = await setKnownCode(t, "eve@example.com", "12121212");
    const row = await t.run(async (ctx) => ctx.db.get(known._id));

    await expectRateLimited(password(t, { flow: "email-verification", email: "EVE@example.com" }));
    expect(await t.run(async (ctx) => ctx.db.get(known._id))).toEqual(row);

    const result = await password(t, {
      flow: "email-verification",
      email: "eve@example.com",
      code: "12121212",
    });
    expect(result.tokens).not.toBeNull();
  });

  test("a sixth reset answers like a sent code, replaces nothing, and the existing code still works", async () => {
    const t = newTestWithComponents();
    await signUp(t, "fay@example.com");
    for (let i = 0; i < 5; i++) {
      await password(t, { flow: "reset", email: "fay@example.com" });
    }
    const { row: known } = await setKnownCode(t, "fay@example.com", "34343434");
    const row = await t.run(async (ctx) => ctx.db.get(known._id));

    const refused = await countWarnings(
      "Password reset code not sent: authCodeRequest rate limit",
      async () => {
        expect(await password(t, { flow: "reset", email: "Fay@Example.com" })).toEqual({ tokens: null });
        expect(await password(t, { flow: "reset", email: "fay@example.com" })).toEqual({ tokens: null });
      },
    );
    expect(refused).toBe(2);
    expect(await t.run(async (ctx) => ctx.db.get(known._id))).toEqual(row);

    const result = await password(t, {
      flow: "reset-verification",
      email: "fay@example.com",
      code: "34343434",
      newPassword: NEW_PASSWORD,
    });
    expect(result.tokens).not.toBeNull();
  });

  test("a limited reset for an unknown email gets the same answer", async () => {
    const t = newTestWithComponents();
    for (let i = 0; i < 5; i++) {
      expect(await password(t, { flow: "reset", email: "nobody@example.com" })).toEqual({ tokens: null });
    }
    const refused = await countWarnings(
      "Password reset code not sent: authCodeRequest rate limit",
      async () => {
        expect(await password(t, { flow: "reset", email: "nobody@example.com" })).toEqual({ tokens: null });
      },
    );
    expect(refused).toBe(1);
  });
});

// Spends `count` authEmail tokens for `email` directly, so a test reaches the
// limit with one real send per path instead of ten scrypt-hashed sign-ins.
async function spendAuthEmail(t: Test, email: string, count: number) {
  await t.run(async (ctx) => {
    const { ok } = await rateLimiter.limit(ctx, "authEmail", { key: email, count });
    expect(ok).toBe(true);
  });
}

describe("authEmail limit (10 code emails per hour per email)", () => {
  test("the eleventh verification email is RATE_LIMITED", async () => {
    const t = newTestWithComponents();
    await signUp(t, "gil@example.com"); // send 1
    await spendAuthEmail(t, "gil@example.com", 8); // sends 2-9
    expect((await unverifiedSignIn(t, "gil@example.com")).tokens).toBeNull(); // send 10
    await expectRateLimited(unverifiedSignIn(t, "GIL@example.com"));
  });

  test("a reset past the limit sends nothing but answers like a sent code", async () => {
    const t = newTestWithComponents();
    await signUp(t, "hal@example.com"); // send 1
    await spendAuthEmail(t, "hal@example.com", 8); // sends 2-9
    await unverifiedSignIn(t, "hal@example.com"); // send 10
    const message = "Password reset code not sent: authEmail rate limit";
    expect(await countWarnings(message, async () => {})).toBe(0);
    const refused = await countWarnings(message, async () => {
      expect(await password(t, { flow: "reset", email: "hal@example.com" })).toEqual({ tokens: null });
    });
    expect(refused).toBe(1);
  });
});

describe("authEmailGlobal limit (100 code emails per hour in total)", () => {
  test("once spent, verification sends are RATE_LIMITED and resets send nothing", async () => {
    const t = newTestWithComponents();
    await signUp(t, "ivy@example.com"); // global send 1
    await t.run(async (ctx) => {
      // Spend the other 99 in one call rather than 99 sign-ups.
      const { ok } = await rateLimiter.limit(ctx, "authEmailGlobal", { count: 99 });
      expect(ok).toBe(true);
    });

    const verifyRefused = await countWarnings(
      "Verification code not sent: authEmailGlobal rate limit",
      async () => {
        await expectRateLimited(unverifiedSignIn(t, "ivy@example.com"));
      },
    );
    expect(verifyRefused).toBe(1);

    const resetRefused = await countWarnings(
      "Password reset code not sent: authEmailGlobal rate limit",
      async () => {
        expect(await password(t, { flow: "reset", email: "ivy@example.com" })).toEqual({ tokens: null });
      },
    );
    expect(resetRefused).toBe(1);
  });
});

describe("Google profile", () => {
  const base: GoogleProfile = {
    aud: "aud",
    azp: "azp",
    email: " Pat@Example.COM ",
    email_verified: true,
    exp: 0,
    family_name: "Lee",
    given_name: "Pat",
    hd: "",
    iat: 0,
    iss: "https://accounts.google.com",
    jti: "",
    locale: "",
    name: "Pat Lee",
    nbf: 0,
    picture: "",
    sub: "google-sub-pat",
  };

  test("a verified profile normalizes the email and is marked verified", () => {
    expect(googleProfileToUser(base)).toMatchObject({
      id: "google-sub-pat",
      email: "pat@example.com",
      emailVerified: true,
    });
  });

  // The OAuth callback calls profile() before it stores anything
  // (dist/server/implementation/index.js:206-215), so a throw here means no
  // user, account or session is created.
  test.each([false, undefined, "true"])(
    "an unverified profile (email_verified: %j) is refused with FORBIDDEN",
    (emailVerified) => {
      const profile = { ...base, email_verified: emailVerified } as unknown as GoogleProfile;
      expect(() => googleProfileToUser(profile)).toThrow(
        expect.objectContaining({ data: expect.objectContaining({ code: "FORBIDDEN" }) }),
      );
    },
  );

  async function googleSignIn(t: Test, profile: GoogleProfile, signature: string) {
    await t.run(async (ctx) => ctx.db.insert("authVerifiers", { signature }));
    const { id, ...userProfile } = googleProfileToUser(profile);
    await t.mutation(internal.auth.store, {
      args: { type: "userOAuth", provider: "google", providerAccountId: id, profile: userProfile, signature },
    });
    const account = await t.run(async (ctx) =>
      ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) => q.eq("provider", "google").eq("providerAccountId", id))
        .unique(),
    );
    return account!.userId;
  }

  async function verifiedPasswordUser(t: Test) {
    await signUp(t, "pat@example.com");
    await setKnownCode(t, "pat@example.com", "77778888");
    await password(t, { flow: "email-verification", email: "pat@example.com", code: "77778888" });
    return (await passwordAccount(t, "pat@example.com"))!.userId;
  }

  test("a verified Google email links to the verified user with the same email, any case", async () => {
    const t = newTestWithComponents();
    const passwordUserId = await verifiedPasswordUser(t);
    expect(await googleSignIn(t, base, "sig-2")).toBe(passwordUserId);
  });
});

describe("session lifetimes (Step 10a, §9.1)", () => {
  test("a new session lasts 7 days at most and its refresh token 12 hours unused", async () => {
    const t = newTestWithComponents();
    await signUp(t, "kim@example.com");
    const { account } = await setKnownCode(t, "kim@example.com", "13572468");
    await password(t, { flow: "email-verification", email: "kim@example.com", code: "13572468" });
    const { session, refreshToken } = await t.run(async (ctx) => {
      const session = await ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", account.userId))
        .unique();
      const refreshToken = await ctx.db
        .query("authRefreshTokens")
        .withIndex("sessionId", (q) => q.eq("sessionId", session!._id))
        .first();
      return { session, refreshToken };
    });
    // convex-test nudges the faked clock by a millisecond per write, so
    // allow a second.
    const lifetime = (expirationTime: number) => expirationTime - FROZEN_NOW;
    expect(lifetime(session!.expirationTime)).toBeGreaterThanOrEqual(7 * 24 * 60 * 60 * 1000);
    expect(lifetime(session!.expirationTime)).toBeLessThan(7 * 24 * 60 * 60 * 1000 + 1000);
    expect(lifetime(refreshToken!.expirationTime)).toBeGreaterThanOrEqual(12 * 60 * 60 * 1000);
    expect(lifetime(refreshToken!.expirationTime)).toBeLessThan(12 * 60 * 60 * 1000 + 1000);
  });
});

describe("RESEND_TEST_MODE", () => {
  test("a value other than \"true\" or \"false\" fails loudly instead of staying in test mode", async () => {
    const t = newTestWithComponents();
    process.env.RESEND_TEST_MODE = "False";
    await expect(signUp(t, "jo@example.com")).rejects.toThrow(
      'RESEND_TEST_MODE must be "true" or "false"',
    );
  });
});

describe("dev-only code logging (DEV_LOG_AUTH_LINKS)", () => {
  test("logs the code instead of sending when the flag names this deployment", async () => {
    const t = newTestWithComponents();
    delete process.env.RESEND_TEST_MODE; // test mode on
    process.env.CONVEX_CLOUD_URL = "https://unique-bandicoot-232.convex.cloud";
    process.env.DEV_LOG_AUTH_LINKS = "unique-bandicoot-232";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await signUp(t, "gus@example.com")).tokens).toBeNull();
      const line = log.mock.calls
        .map((call) => String(call[0]))
        .find((text) => text.startsWith("[DEV_LOG_AUTH_LINKS] verify code for gus@example.com: "));
      expect(line).toBeDefined();
      const code = line!.slice(-8);
      expect(code).toMatch(/^\d{8}$/);

      const result = await password(t, { flow: "email-verification", email: "gus@example.com", code });
      expect(result.tokens).not.toBeNull();
    } finally {
      log.mockRestore();
    }
  });

  test("without the flag, test mode refuses a real address and nothing is logged", async () => {
    const t = newTestWithComponents();
    delete process.env.RESEND_TEST_MODE;
    process.env.CONVEX_CLOUD_URL = "https://unique-bandicoot-232.convex.cloud";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await expect(signUp(t, "hal@example.com")).rejects.toThrow("Test mode is enabled");
      expect(log.mock.calls.some((call) => String(call[0]).includes("DEV_LOG_AUTH_LINKS"))).toBe(false);
    } finally {
      log.mockRestore();
    }
  });
});
