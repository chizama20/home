# Step 5 — Phase 0 Research
## Team and invites: email verification, password reset, Resend, secure invite tokens, deep links

**Written:** 2026-12-20
**Purpose:** Primary-source findings for backend-demon and frontend-god to build from. Every claim cites its source. Most sources are the installed package source in `node_modules/` (exact version and line numbers given), backed by official docs and specs. Claims I could not verify are marked **⚠ unverified**. Version-sensitive claims are marked **⏱ version-sensitive**.

---

## 0. Installed versions (from `package.json` + `bun.lock`)

| Package | Installed | Latest on npm (2026-12-20) | Notes |
|---|---|---|---|
| `@convex-dev/auth` | **0.0.96** (`bun.lock:110`) | v1 line: **0.0.100** (2026-12-09) · v2 line: **2.1.0** (2026-11-19) | ⏱ 0.0.97–0.0.100 fix security bugs that matter for this step (see §1.6). v2 is a component-based rewrite (see §1.7). |
| `convex` | **1.46.0** (`bun.lock:600`) | 1.52.0 | `defineApp({ env })` is in 1.46 (`node_modules/convex/dist/esm-types/server/components/index.d.ts:273`) |
| `convex-helpers` | 0.1.135 (`bun.lock:602`) | — | |
| `next` | **16.3.8** (`bun.lock:1060`) | — | `middleware` was renamed to `proxy` in v16 (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md:11,806`) |
| `@auth/core` | 0.41.3 (`bun.lock:46`) | — | Supplies `@auth/core/providers/resend` and `google` |
| `@oslojs/crypto` | 1.0.1 (transitive, `bun.lock:316`) | — | Used by Convex Auth for `generateRandomString`/`sha256`. Add it as a direct dependency if app code imports it. |
| `resend` (SDK) | not installed | 6.50.0 | |
| `@convex-dev/resend` | not installed | **0.2.10** (peer `convex ^1.43.0`) | ⏱ GitHub `main` is 0.2.11 (unreleased). It needs `convex ^1.47.0` and component env vars. Pin 0.2.10, or upgrade `convex` first. |
| `@convex-dev/rate-limiter` | not installed | 0.5.0 (peer `convex ^1.43.0`) | |

npm data comes from `https://registry.npmjs.org/<pkg>` (read 2026-12-20). There is no `convex/convex.config.ts` yet, so the first component added in Step 5 also creates that file.

---

## 1. Email verification + password reset (Password provider + Resend)

**Primary sources:** `node_modules/@convex-dev/auth/src/providers/Password.ts` (0.0.96) · `.../server/implementation/signIn.ts` · `.../mutations/verifyCodeAndSignIn.ts` · `.../server/implementation/users.ts` · [labs.convex.dev/auth/config/passwords](https://labs.convex.dev/auth/config/passwords) · [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

### 1.1 The official pattern: the `verify` and `reset` options

- `Password({ verify, reset })` each take an Auth.js **email provider** config (`Password.ts:94-103`). "Email verification is not required unless you pass an email provider to the `verify` option" (`Password.ts:112-113`).
- Flows chosen by the `flow` param: `signUp`, `signIn`, `reset`, `reset-verification`, `email-verification` (`Password.ts:3-12`).
- **With `verify` set:**
  - `signUp` creates the account with `shouldLinkViaEmail: true` (`Password.ts:145-151`).
  - After `signUp` **or** `signIn`, if `!account.emailVerified` the provider sends a code and does **not** finish sign-in (`Password.ts:228-234`).
  - The client gets `{ signingIn: false }` (`src/react/client.tsx:256-259`) and must show a code step that calls `signIn("password", { flow: "email-verification", email, code })` (`Password.ts:208-219`; docs: "Email verification setup").
- **Reset:**
  - `flow: "reset"` looks up the password account and sends a code (`Password.ts:166-177`).
  - `flow: "reset-verification"` takes `code` + `newPassword` (`Password.ts:178-205`). It validates the new password (`:123-135`), checks that the code belongs to the same user (`:196-198`), changes the secret (`:200-203`), and then **invalidates every other session** (`:204`).
  - It returns a session, so **the user is signed in after a reset** (`:205`).
- Both email providers are registered as `extraProviders` (`Password.ts:246`). Give them **different ids**. The docs give both examples `id: "resend-otp"`, which would collide if copied as written.

### 1.2 OTP code vs magic link

| | OTP code (recommended) | Magic link |
|---|---|---|
| Official docs example | Yes. 8-digit numeric code via `generateVerificationToken` (passwords page, "ResendOTP"/"ResendOTPPasswordReset") | Docs note that link-based reset "needs routing so the app knows to show the second step" |
| Interaction with our proxy | None | ⚠ `convexAuthNextjsMiddleware` takes **any** `?code=` on a GET HTML request and tries to sign in with it (`src/nextjs/server/request.ts:35-75`). A reset link would be consumed before the page could ask for a new password, unless you set `shouldHandleCode`. |
| Cross-device (staff open email on phone, app on house tablet) | Works. Type the code anywhere. | Link opens on the phone |
| Default token without `generateVerificationToken` | — | 32 chars of `[0-9A-Za-z]` (`signIn.ts:124-128`) |

Use **OTP codes** for both verify and reset.

### 1.3 Token TTLs (⏱ version-sensitive)

| Source of the email provider | Default `maxAge` |
|---|---|
| Provider has no `maxAge` | **24 h** (`signIn.ts:27`, used at `:129-131`) |
| `@auth/core/providers/resend` (the docs example) | **24 h** (`node_modules/@auth/core/providers/resend.js:9`) |
| Convex Auth's `Email()` helper (`@convex-dev/auth/providers/Email`) | **1 h** (`src/providers/Email.ts:43`) |

- The docs example doesn't set `maxAge`, so codes live for 24 h. Set it explicitly (recommend 15 min for both).
- Codes are stored as **SHA-256 hashes** (`createVerificationCode.ts:283`). Issuing a new code deletes the old one for that account (`:273-279`).
- Verifying a code consumes it (`verifyCodeAndSignIn.ts:495`). Expired codes are deleted when presented (`:426-431`).
- Failed attempts are limited to `signIn.maxFailedAttempsPerHour`, **default 10/hour** per identifier (`server/types.ts:97-105`, `implementation/rateLimit.ts:4`, `verifyCodeAndSignIn.ts:330-356`).

### 1.4 What the user record looks like after verification

- On a successful code, Convex Auth upserts with `profile: { email, emailVerified: true }` (`verifyCodeAndSignIn.ts:497-515`). This:
  - sets **`users.emailVerificationTime = Date.now()`** and patches `users.email` (`users.ts:74-78, 126-134`);
  - sets **`authAccounts.emailVerified = <email string>`** on the password account (`users.ts:212-214`).
- Our schema already declares `users.emailVerificationTime: v.optional(v.number())` (`convex/schema.ts`, users table).
- **Google users:** with the default callback, an OAuth provider counts as verified unless `allowDangerousEmailAccountLinking === false` (`users.ts:74-77`). Every Google sign-in therefore sets `emailVerificationTime` (`users.ts:127`).
  - Our `profile()` in `convex/auth.ts` does **not** pass Google's `email_verified` claim, so the library assumes it is true.
  - Google documents `email_verified` as "True if the user's e-mail address has been verified; otherwise false" ([Google OIDC docs](https://developers.google.com/identity/openid-connect/openid-connect)).
  - Recommend returning `emailVerified: googleProfile.email_verified === true` from the Google `profile()`. The library honours `profile.emailVerified` when it is set (`users.ts:74-75`).
  - Google also warns not to use `email` as a unique identifier (use `sub`). Convex Auth keys the Google account on `sub` (`convex/auth.ts` → `id: googleProfile.sub`), which is correct.

### 1.5 Requiring a verified email server-side before invite acceptance

There is no built-in guard. Check it in the accept mutation:

1. `userId = getAuthUserId(ctx)`, then `user = ctx.db.get(userId)`.
2. Require `user.emailVerificationTime !== undefined`.
3. Require `normalize(user.email) === invite.email`. Invites store a normalized email; see §3.
4. Never look up "the user for this email". Use the **signed-in** user (PLAN §5 rule 8: duplicates can exist).

Why `users.*` and not `authAccounts.emailVerified`: Google accounts never get `authAccounts.emailVerified` with our current `profile()`, because `users.ts:212` only patches when `profile.emailVerified` is truthy. `users.emailVerificationTime` covers both providers.

**Email case:** our Password `profile()` uses `params.email` as typed (`convex/auth.ts`), and the default profile does the same (`Password.ts:257-261`). So `Bob@x.com` and `bob@x.com` are different password accounts. The docs suggest validating and normalizing the email in `profile` (passwords page, "Customize email address validation"). ⚠ Changing normalization strands existing mixed-case accounts, so check dev data first.

### 1.6 Bugs in the installed 0.0.96 that matter once `verify` is on (⏱ fixed in 0.0.97–0.0.100)

I diffed the npm tarballs of 0.0.97, 0.0.98, 0.0.99 and 0.0.100 against the installed source.

| # | Behaviour in 0.0.96 (installed) | Fixed in | Fix location (0.0.100 `src/`) |
|---|---|---|---|
| A | **The code is not bound to the account.** `email-verification` looks up the account by email, but the code is verified globally by hash, without the `accountId` (`signIn.ts:108-121` drops `args.accountId`; `verifyCodeAndSignIn.ts:409-413`). The `@auth/core` Resend provider has **no `authorize`** that checks the email (`resend.js`; `provider_utils.ts:95-105` only merges options). A valid code for user B submitted with attacker A's email signs the caller in **as B**. The rate limit is keyed on the client-supplied email (`verifyCodeAndSignIn.ts:330`), so rotating emails gets around it. The low success odds (≈ outstanding codes / 10⁸ per guess) are the only protection. | **0.0.97** | `verifyCodeAndSignIn.ts:187-196` (accountId/identifier binding), `:29,164-177` (low-entropy guard) |
| B | **Profile overwrite on unverified link.** With `verify` on, `signUp` links to an existing verified user with the same email **before** the OTP is entered (`Password.ts:149`, `users.ts:79-111`). It then patches that user with the sign-up profile (`users.ts:126-134`). An attacker who signs up with a Google user's email overwrites that user's `firstName`/`lastName`/`name` without ever verifying. | **0.0.100** | `users.ts:85,113,135` (`linkedWithoutVerification` skips the patch) |
| C | Sign-up against an existing account is not rate-limited, so it works as a password oracle (`createAccountFromCredentials.ts:46-56`) | **0.0.99** | `createAccountFromCredentials.ts:23-24,55-69` |
| D | `email-verification` can be called on an already verified account. `reset` silently accepts a `code` param. | 0.0.100 | `Password.ts:172, 222` |

A and B are **source-reading findings, not reproduced by a test** (⚠). Using Convex Auth's own `Email()` helper, whose `authorize` checks that the email matches (`src/providers/Email.ts:44-56`), closes A on 0.0.96 too. Upgrading closes all four. 0.0.100 keeps the same peer deps (`@auth/core ^0.41.1`, `convex ^1.17.0`).

### 1.7 Convex Auth v2 exists (⏱)

- [docs.convex.dev/auth/convex-auth](https://docs.convex.dev/auth/convex-auth) says: "These are the docs for Convex Auth v2, the current stable release. It is built on Convex Components." and "Convex Auth v1 will receive security updates while we work to close some feature gaps in v2."
- The [migration page](https://docs.convex.dev/auth/convex-auth/migrating/from-convex-auth-v1) says v2 "actually has fewer features than Convex Auth v1" and that "Migration tooling will be available soon." It lists no steps.
- v2's email+password method has built-in verification (link-based) and reset, and "Emails are sent through the @convex-dev/resend component" ([v2 email-password](https://docs.convex.dev/auth/convex-auth/methods/email-password)).
- v2 2.x peers on `convex ^1.48.0`, `next ^16`, `@convex-dev/resend ^0.2.8` (npm registry).
- The `labs.convex.dev/auth` pages used in this doc describe **v1**, which is what we run.

### 1.8 Existing unverified users

- **Password users:** once `verify` is on, their next `signIn` sends a code and returns `signingIn: false` (`Password.ts:228-234`). The sign-in form, not just sign-up, needs the code step.
- **Already signed-in sessions stay valid until they expire.** Defaults: session 30 days total and inactive (`server/types.ts:40-53`), JWT 1 h (`:57-63`). So the invite-accept check in §1.5 is the real gate. Optionally show a "Verify your email" banner that triggers `flow: "email-verification"` while signed in.
  - Note: "Using any authentication method while the user is logged-in will invalidate their existing session" and creates a new one ([labs.convex.dev/auth/advanced](https://labs.convex.dev/auth/advanced)).
- **Google users** are verified automatically on their next Google sign-in (`users.ts:127`). Existing Google rows should already have `emailVerificationTime`.
- **Duplicate users (password + Google, same email):** see §2.3. List them before turning `verify` on.

### 1.9 OWASP points against library behaviour

| OWASP (Forgot Password CS) | Convex Auth v1 |
|---|---|
| "Return a consistent message for both existent and non-existent accounts." | `flow: "reset"` for an unknown email throws `InvalidAccountId` (`server/implementation/index.ts:598-601`). In prod this is redacted to "Server Error" ([Convex error handling](https://docs.convex.dev/functions/error-handling/)), but it is still distinguishable from success. **The UI must show the same "If an account exists, we sent a code" message on both paths.** Response timing still differs (⚠ residual). |
| "Don't automatically log the user in" | `reset-verification` returns a session (`Password.ts:205`). Accept this as library behaviour, or sign out right after. |
| "Ask the user if they want to invalidate all of their existing sessions" | The library always invalidates the others (`Password.ts:204`). Stricter than OWASP asks, which is fine. |
| "Implement protections against excessive automated submissions such as rate-limiting on a per-account basis" | Built in for failed codes (§1.3). There is **no** limit on how often `reset` / `email-verification` *send* emails, so add one (§3.6). |
| "Referrer Policy tag with the no-referrer value" on the reset page | Set `referrer: 'no-referrer'` via Next metadata (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md:365`) on `/auth` reset and `/invite/[token]` |

---

## 2. Account linking (Password + Google, same email)

**Primary sources:** `node_modules/@convex-dev/auth/src/server/implementation/users.ts` (0.0.96) · `server/types.ts:107-270` · [labs.convex.dev/auth/advanced](https://labs.convex.dev/auth/advanced) "Account linking"

### 2.1 What the default code does

- **Trusted vs untrusted** (docs): email/OTP methods are trusted. "OAuth providers are trusted by default." Password **without** required verification is untrusted.
- Code path (`users.ts:45-164`):
  - `emailVerified = profile.emailVerified ?? (oauth && allowDangerousEmailAccountLinking !== false)` (`:74-77`)
  - `shouldLinkViaEmail = args.shouldLinkViaEmail || emailVerified || provider.type === "email"` (`:79-80`)
  - For a new account, it links to the **unique** user with that email **and** `emailVerificationTime` set (`:85-111`, `uniqueUserWithVerifiedEmail` `:166-173`, which uses `.take(2)` and returns `null` if there are **two**).
- Why we have two users today: the Password provider has no `verify`, so `shouldLinkViaEmail: false` (`Password.ts:149`) and password users never get `emailVerificationTime`. A later Google sign-in therefore finds no verified user and inserts a second one (`:118-124, 143-145`).
- **After `verify` is on:**
  - Google after Password: the password user gets `emailVerificationTime` on OTP success, and Google links to it.
  - Password after Google: `signUp` passes `shouldLinkViaEmail: true` and links to the Google user, but sign-in still needs the OTP (`Password.ts:228-234`). On 0.0.96 it also overwrites the profile (§1.6 B).

### 2.2 `createOrUpdateUser` / other callbacks

- `callbacks.createOrUpdateUser(ctx, { existingUserId, type, provider, profile, shouldLink })`: "If specified, this callback is responsible for creating or updating the user document" (`types.ts:150-180`). The docs add: "When you provide this callback, the library doesn't create or update users at all."
- For credentials providers it runs only when `createAccount` is called (`types.ts:159-160`).
- `afterUserCreatedOrUpdated` runs **only if** `createOrUpdateUser` is not set (`types.ts:236-243`, `users.ts:146-162`).
- `beforeSessionCreation(ctx, { userId })` runs before every session and can throw to block sign-in (`types.ts:181-226`).
- The default callback does not link Google to an *unverified* password user. That is the safe choice: linking to an unverified account would let a pre-registered attacker take over the victim's Google sign-in.

### 2.3 Safe approach for this app

1. **Turn on `verify`** for Password. That is what the plan already intends (PLAN §12 Step 5). It makes Password a "verified" method and lets the default linking work.
2. **Upgrade to `@convex-dev/auth` 0.0.100 first** (§1.6).
3. **Pass Google's `email_verified`** through `profile()` (§1.4) so an unverified Google email never links or counts as verified.
4. **Don't write a custom `createOrUpdateUser`.** The default plus the 0.0.100 fixes covers our case. A custom callback must reimplement every provider (docs).
5. **One-off duplicate audit before go-live:**
   - List emails with more than one `users` row (read via the `email` index).
   - If two rows with the same email both end up verified, `uniqueUserWithVerifiedEmail` returns `null` and **linking stops for that email forever** (`users.ts:166-173`).
   - Dev data is fake (PLAN §6), so deleting duplicates in dev is probably enough. ⚠ Confirm with Baba.
6. **Keep PLAN §5 rule 8.** Duplicates are still possible even with verification. Example: an attacker pre-registers a password account for the victim's email, then the victim resets it, which verifies it while a Google user also exists. Never `.unique()` users by email. Invites bind to the signed-in user.

---

## 3. Secure invite tokens on Convex

**Primary sources:** Convex backend source [`get-convex/convex-backend`](https://github.com/get-convex/convex-backend) (`main`, read 2026-12-20) · [docs.convex.dev/functions/runtimes](https://docs.convex.dev/functions/runtimes) · [docs.convex.dev/functions/mutation-functions](https://docs.convex.dev/functions/mutation-functions) · `convex/_generated/ai/guidelines.md` · [OWASP Session Management CS](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

### 3.1 Randomness in the Convex runtime

The public docs list `crypto`/`SubtleCrypto` as supported globals and say `Math.random()` is "seeded" in queries/mutations ([runtimes](https://docs.convex.dev/functions/runtimes)). They **do not** say what `crypto.getRandomValues` does (⚠ undocumented). From the backend source:

| API | Queries / mutations | Actions | Source |
|---|---|---|---|
| `crypto.getRandomValues`, `crypto.randomUUID` | ✅ allowed. Filled from a **ChaCha12 RNG seeded per execution**. | ✅ same per-execution ChaCha12 RNG | `crates/isolate/src/ops/crypto.rs:11-36` → `provider.rng()`; `environment/udf/phase.rs:48,410-426,448-467`; `environment/action/mod.rs:1640-1642` |
| Seed origin | `self.rt.rng().random()` in the function runner, per request | same | `crates/function_runner/src/server.rs:399, 612` |
| "System" crypto RNG (`crypto.subtle.generateKey`, `encrypt`, `sign`, …) | ❌ throws `NoCryptoRngInQueriesOrMutations`, "This is unavailable in deterministic UDFs" | ✅ | `environment/udf/mod.rs:299-301`; `environment/crypto_rng.rs:1-4`; `ops/subtle_crypto/mod.rs:348-354, 423, 503` |
| `crypto.subtle.digest("SHA-256", …)` | ✅ (needs no RNG) | ✅ | `ops/subtle_crypto/mod.rs:450-455` |
| `Date.now()` | Fixed at function start. **Don't read it in queries** (guidelines). Fine in mutations. | Real time | runtimes page; `guidelines.md:90` |

What this means:

- ChaCha12 is a CSPRNG and the 32-byte seed comes from the server's runtime RNG and is never exposed. So `getRandomValues` in a **mutation** gives tokens a client cannot predict.
- Convex Auth relies on exactly this: it mints OAuth one-time codes with `crypto.getRandomValues` inside a mutation (`mutations/userOAuth.ts:59` → `utils.ts:19-27`).
- ⚠ Two caveats: this is not documented as security-grade, and the backend source deliberately keeps "system randomness" away from mutations. Generating the token in an **action** gives no stronger guarantee, because actions use the same seeded RNG for `getRandomValues` (`action/mod.rs:1640`). So generate the token in the mutation.

### 3.2 Token shape and storage

- **32 random bytes → base64url** (43 chars, 256 bits). OWASP asks for ≥64 bits of entropy for session IDs and "a CSPRNG … with a size of at least 128 bits" for custom IDs.
- base64url has no `.`, which matters because our proxy matcher **skips any path containing a dot** (`src/proxy.ts`, matcher `"/((?!.*\\..*|_next).*)"`).
- **Store only `tokenHash = hex(SHA-256(token))`.** This is the pattern Convex Auth itself uses for verification codes: hash on insert (`createVerificationCode.ts:283`), look up via the `code` index on the hash (`verifyCodeAndSignIn.ts:409-413`). SHA-256 is available via `crypto.subtle.digest` in mutations (§3.1) or synchronously via `@oslojs/crypto/sha2` (what Convex Auth uses, `utils.ts:15-17`).
  - A fast hash (not scrypt/argon2) is fine here: the input is 256 random bits, not a guessable password. ⚠ That is analysis, not a cited rule.
- The raw token goes **only** into the email link. Never put it in the DB, `auditLog`, logs or return values. The invite mutation can return it to the admin UI only if you want "copy link" (open question).
- Build the link from the Convex env `SITE_URL`, **never from a request `Host` header**. OWASP: "Don't rely on the Host header while creating the reset URLs to avoid Host Header Injection attacks." Convex Auth reads `SITE_URL` the same way (`redirects.ts:56-58`).

### 3.3 Expiry, single use, revoke, lookup

- **Lookup:** add an index named after its field, `by_tokenHash` (PLAN §6 already lists it; guidelines `:46`). Use `.withIndex("by_tokenHash", q => q.eq("tokenHash", h)).unique()`. Hashes are unique in practice.
- **Single use:** in the accept **mutation**, check `acceptedAt === undefined && revokedAt === undefined && expiresAt > Date.now()`, then patch `acceptedAt` and insert or reactivate the member in the same mutation.
  - "Mutations run transactionally … All database writes get committed together … If the mutation … throws an error, no data is actually written" ([mutation docs](https://docs.convex.dev/functions/mutation-functions)). Two concurrent accepts can't both commit.
- **Reactivate, don't duplicate:** look up `members.by_orgId_and_userId` first (PLAN §3 Step 5).
- **Resend = rotate:** issue a new token and hash and overwrite `tokenHash` and `expiresAt`. The old link dies, which is safer than re-sending the same token.
- **Expiry in queries:** the invite preview query can't read `Date.now()` (guidelines `:90`). Either
  - (a) return `expiresAt` and let the client compare for display only, with the mutation enforcing it; or
  - (b) schedule `ctx.scheduler.runAt(expiresAt, internal.invites.expire, …)` to set a status field ("materialize time state with scheduled mutations", guidelines `:90`).
- **Schema additions beyond PLAN §6:** `revokedAt?`, `lastSentAt?`, and an index `by_orgId_and_email` (normalized email) to block duplicate pending invites. Normalize emails (trim + lowercase) on write and on compare.

### 3.4 Timing considerations

- App code never compares the secret directly. It hashes the token and does an equality index lookup.
- An attacker can't choose inputs that produce chosen hash prefixes, so index-lookup timing leaks nothing useful about other tokens. ⚠ Analysis. No primary source states this for Convex specifically; it is the same design Convex Auth uses (`verifyCodeAndSignIn.ts:409-413`).
- Return the **same error** for unknown, expired, revoked and used tokens (`NOT_FOUND`, consistent with ADR 0001). The one exception: for a valid but already accepted token, show a friendlier "already joined" message only to the user who accepted it.

### 3.5 What the token page reveals

- Showing the org name and inviter's first name to whoever holds the token is fine. The token is the capability.
- Don't show the invitee's full email to a different signed-in user. Show a masked version and "Signed in as X. Switch account."

### 3.6 Rate limiting (`@convex-dev/rate-limiter` 0.5.0)

**Source:** [README](https://github.com/get-convex/rate-limiter/blob/main/README.md) · `guidelines.md:80` ("For per-key quotas, cooldowns, or throttling, use `@convex-dev/rate-limiter`; hand-rolled counters … race")

- API: `new RateLimiter(components.rateLimiter, { name: { kind: "token bucket" | "fixed window", rate, period, capacity? } })`, then `limit(ctx, name, { key, throws? })`, `check`, `reset`, `credit`.
  - `throws: true` raises a `ConvexError` with `{ kind, name, retryAfter }` data.
- **Pitfall:** "Transactional evaluation: all rate limit changes will roll back if your mutation fails." If `acceptInvite` throws on a bad token, the consumed token is rolled back too. So counting *failed* attempts requires the mutation to **commit**, i.e. return a tagged failure result instead of throwing.
- Brute-forcing a 256-bit token isn't feasible, so an accept limit is defence in depth only. Rate limits matter most for **sending**: invite send/resend and Convex Auth `reset`/`email-verification` sends, which have no built-in send limit (§1.9). They protect cost, Resend's 10 req/s team limit ([Resend API intro](https://resend.com/docs/api-reference/introduction)) and domain reputation.
- Convex Auth's sign-in flows run inside its own `auth:store` mutation, so the app can't wrap them with `limit()`. Options for send limits on `reset`/`email-verification`:
  - call the limiter from the email provider's `sendVerificationRequest`, which receives the action `ctx` (§4.4), and **throw** to refuse; or
  - accept the residual risk.
  - ⚠ Calling the component from `sendVerificationRequest` is not documented by Convex Auth.
- Suggested limits:
  - `inviteSend`: token bucket 30/hour, key `orgId`
  - `inviteResend`: fixed window 1 per 60 s plus 10/day, key `inviteId`
  - `inviteAccept`: 10/hour, key `userId`
  - `authEmail`: 5/hour, key normalized email
- Testing: the package exports `@convex-dev/rate-limiter/test` for registering with `convex-test` (npm `exports`, 0.5.0).

---

## 4. Sending email from Convex via Resend

**Primary sources:** [`get-convex/resend` README](https://github.com/get-convex/resend) · `src/client/index.ts` and `src/component/{schema,lib}.ts` at tag **v0.2.10** · [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys) · [Resend test emails](https://resend.com/docs/dashboard/emails/send-test-emails) · [Resend security FAQ](https://resend.com/security)

### 4.1 Component vs raw SDK

| | `@convex-dev/resend` 0.2.10 | Raw `resend` SDK in an action |
|---|---|---|
| Called from | **Mutation or action** (`sendEmail(ctx: MutationCtx \| ActionCtx, …)`, `client/index.ts:275-311`). Enqueuing is transactional with your writes. | Action only (third-party calls are action-only; mutations "cannot call third party APIs") |
| Retries | Durable via workpool. Defaults: `retryAttempts: 5`, `initialBackoffMs: 30000` (`v0.2.10 client/index.ts:43-51`) | Yours to write |
| Idempotency | Sends Resend idempotency keys per batch. Optional enqueue-time `idempotencyKey` returns the existing `EmailId` (README "Enqueue-time idempotency"). | Pass the `Idempotency-Key` header yourself. Resend keeps keys **24 h**, max 256 chars. Same key with a different payload → `409 invalid_idempotent_request`. |
| Queueing / rate | Batches to `/emails/batch`, `BATCH_SIZE = 100`. Self-limits to 1 call / 600 ms (`lib.ts:34-37, 85-91`) | None (Resend default **10 req/s per team**, 429 when exceeded) |
| Test mode | **`testMode: true` by default.** Only test addresses are allowed until set to `false` (README; `client/index.ts:49`). | None |
| Webhooks | `handleResendEventWebhook(ctx, req)` on an `http.ts` route. Verified with `RESEND_WEBHOOK_SECRET` (svix). `onEmailEvent` callback. | Build it yourself |
| Status / cancel | `status(ctx, id)`, `cancelEmail` | — |
| Error feedback to user | Asynchronous. `sendEmail` succeeds on **enqueue**, and delivery failures surface later (status or webhook). | Synchronous. Throw → user sees "Could not send". |
| Email body storage | ⚠ **Stores html/text in its `content` table** (`schema.ts:6-11, 33-34`). Kept until cleanup: finalized emails 7 days, "abandoned" 30 days by default (`lib.ts:38-40`). Without a webhook, sent emails are never "finalized" (finalization comes from webhook events, `lib.ts:900-915`), so they sit until `cleanupAbandonedEmails`. | Not stored by us (Resend still keeps a copy) |
| Cost of adding it | New `convex/convex.config.ts`. Sub-components `@convex-dev/workpool` and `@convex-dev/rate-limiter ^0.3.0` (npm deps). Extra tables (`emails`, `content`, `deliveryEvents`, …) and background functions in our deployment. ⚠ No component-specific pricing found. Assume normal function and storage usage. | One dependency |
| Testing | `@convex-dev/resend/test` export for `convex-test` | Mock `fetch` / the SDK |

**Body storage vs "store only a hash":** a raw invite token or OTP inside the email HTML ends up in the component's `content` table for days. Mitigate with an hourly cron that calls `cleanupOldEmails` and `cleanupAbandonedEmails` with a short `olderThan` (README "Data retention"; `lib.ts:95-116, 1032-1056`), e.g. 1 day, or with webhooks plus a short finalized retention.

### 4.2 Env vars (⏱ version-sensitive)

- **0.2.10:** the client reads `process.env.RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` from the app deployment (`v0.2.10 client/index.ts:43-46`). `npx convex env set RESEND_API_KEY …`.
- **0.2.11 (main, unreleased):** passes them as component env vars through `defineApp({ env })` + `app.use(resend, { env })` (README "Get Started"), and needs `convex ^1.47.0`.

### 4.3 Dev testing

- Use `delivered@resend.dev`, `bounced@resend.dev`, `complained@resend.dev` (labels like `delivered+invite-1@resend.dev` work), and `suppressed@resend.dev` (no labels).
- The component only accepts labels matching `[a-zA-Z0-9_-]*` (README).
- Resend advises against "sending to fake email addresses", and test sends count against quota ([test emails](https://resend.com/docs/dashboard/emails/send-test-emails)). Example/test domains get **422** ([KB](https://resend.com/docs/knowledge-base/what-email-addresses-to-use-for-testing)).
- Keep `testMode: true` on the dev deployment, e.g. drive it from an env flag. ⚠ Sending to arbitrary recipients requires a verified sending domain in Resend; I did not find the exact restriction stated on the pages I read.

### 4.4 Does the same mechanism serve Convex Auth's verify/reset emails?

Yes:

- Convex Auth calls `provider.sendVerificationRequest(params, ctx)` and passes the **action ctx** as the second argument (`signIn.ts:152-171`, with `// @ts-expect-error Figure out typing for email providers so they can access ctx.` and `request: … // TODO: Document`).
- Because `resend.sendEmail` accepts an `ActionCtx`, the provider can enqueue through the component.
- ⏱ This relies on an **undocumented, untyped** argument in v1.
- The documented path is a raw SDK call inside `sendVerificationRequest` (docs' `ResendOTP`, which uses `new Resend(provider.apiKey).emails.send`).
- v2 makes the component the official path (§1.7), so building on the component now lines up with a future migration.

### 4.5 Compliance flag

Resend: "**Resend is not HIPAA compliant and cannot sign a Business Associate Agreement.**" ([resend.com/security](https://resend.com/security), FAQ). PLAN §9 lists "BAAs before real resident data: … Resend". Step 5 emails (invites, OTP, reset) carry no resident data, so this is fine **as long as no email ever contains PHI**. Later steps (incident alerts, logs) must not route resident details through Resend.

---

## 5. Preserving deep links through sign-in without an open redirect

**Primary sources:** `node_modules/@convex-dev/auth/src/nextjs/server/{index.tsx,request.ts}` · `src/server/implementation/redirects.ts` · `src/server/types.ts:107-150` · [labs.convex.dev/auth/authz/nextjs](https://labs.convex.dev/auth/authz/nextjs) · `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` · [OWASP Unvalidated Redirects CS](https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html)

### 5.1 What exists

- **`nextjsMiddlewareRedirect(request, route)`**:
  - clones `request.nextUrl`, parses `route` against a dummy origin, sets the pathname, **clears** the existing search params and copies the route's own params (`nextjs/server/index.tsx:307-334`);
  - so `nextjsMiddlewareRedirect(request, "/auth?redirectTo=" + encodeURIComponent(path))` works, and the docstring shows `"/login?next=/app/dashboard"` (`:303-304`);
  - the Next docs page doesn't cover return-to-URL (labs nextjs page).
- **`signIn(provider, { redirectTo })`** only affects **OAuth and magic links**: "Convex Auth performs redirect only during OAuth sign-in" (`types.ts:127-129`).
  - The client passes `redirectTo` to the Convex HTTP route (`signIn.ts:244-251`), which stores it in a short-lived cookie (`server/implementation/index.ts:265-268`; `server/cookies.ts:12-16`).
  - After the callback it resolves `redirectAbsoluteUrl` (`index.ts:301-304`).
- **Default redirect callback** (`redirects.ts:21-35`):
  - values starting with `?` or `/` become `SITE_URL + value`;
  - absolute URLs must start with `SITE_URL` followed by end, `?` or `/`;
  - everything else throws.
  - So server-side, the OAuth redirect **can't leave `SITE_URL`**. `//evil.com` becomes `https://site//evil.com`, a same-origin path.
- **Password sign-in returns tokens, not a redirect** (`react/client.tsx:253-257`). Navigating after a password sign-in is the app's job, and that is where an open redirect could happen.
- **The OAuth return lands on `SITE_URL + redirectTo + ?code=…`.** The proxy swaps the code for cookies and redirects to the same URL minus `code` (`nextjs/server/request.ts:35-64`). So `redirectTo: "/invite/<token>"` brings a Google user straight back to the invite.
  - **Never use a query param named `code`** on our own pages. The proxy takes it on GET HTML requests unless `shouldHandleCode` says otherwise (`request.ts:37-44`; `index.tsx:171-180`).
- **Next 16:** the file is `proxy.ts`, which "defaults to using the Node.js runtime"; `runtime` config is not allowed (`proxy.md:253-255`). Next recommends using Proxy only when no other option exists (`proxy.md:783`). Our use, optimistic auth redirects, is the case the auth guide shows (`02-guides/authentication.md:1028-1030`).

### 5.2 Safe design

1. **Proxy:** when signed out on a protected page, redirect to `/auth?redirectTo=<pathname+search>`, built from `request.nextUrl` (never from `Host`).
2. **Validate on use, not just on write.** OWASP says: "use a framework helper that rejects non-local destinations", "Reject userinfo and ambiguous input", and avoid "raw prefix or suffix matching". So:
   - require `typeof v === "string"`, that it starts with `/`, and that it doesn't start with `//` or `/\`, and contains no `\`;
   - then `const u = new URL(v, window.location.origin)` and require `u.origin === window.location.origin`;
   - use `u.pathname + u.search + u.hash`;
   - on any failure fall back to `/`.
   - Optionally allow-list prefixes (`/invite/`, `/<orgSlug>/…`).
3. **Password path:** after `signIn` resolves `signingIn: true`, `router.replace(validated)`. Carry `redirectTo` through the OTP step: the verify step is a second `signIn` call on the same page, so keep it in component state.
4. **Google path:** `signIn("google", { redirectTo: validated })`. Convex re-checks it against `SITE_URL` (§5.1).
5. **Proxy rule "signed-in user on `/auth` → `/`"** (`src/proxy.ts`): honour a *validated* `redirectTo` there too. Otherwise a signed-in user who hits `/auth?redirectTo=/invite/x` loses the link.
6. **`/invite/[token]` should be a public route** in the proxy so signed-out invitees see the preview ("Join Precious AFC as Staff, then sign in / create account"). Its buttons carry `redirectTo=/invite/<token>`. Don't let the "signed-in → /" rule apply to it.
7. **`SITE_URL`** (Convex env) must equal the Next app origin per deployment. It is read for every OAuth redirect (`redirects.ts:56-58`).
8. **Pair with the deferred fix "Skeleton hangs if client auth is lost"** (PLAN §12 Step 5): `router.replace("/auth?redirectTo=…")`.

---

## 6. Team-invite UX: Homebase and When I Work (short)

**When I Work** ([User Invite Statuses](https://help.wheniwork.com/articles/user-invite-statuses/), [Registering With Your Workplace](https://help.wheniwork.com/articles/registering-with-your-workplace-computer/), [Reminding a User to Accept](https://help.wheniwork.com/articles/reminding-a-user-to-accept-an-invite-computer/))
- Statuses in the users list: **Registered**, **Not Invited**, **Pending Acceptance**, **Missing Contact Info**, **Pending Approval** (self-requested join).
- "Invitation links expire 24 hours after being sent." Managers resend from the Users page, including bulk "send to all unregistered". Registered users can't be re-invited.
- Add-user form has email and/or mobile, plus a "Send a When I Work invite" checkbox so the profile can be saved without inviting yet.
- Invitee: welcome email → "Accept Your Invite" → set password ("Set Password"). Mobile prompts an app install.

**Homebase** ([Adding Your Team](https://support.joinhomebase.com/s/article/Step-2-Adding-Your-Team-to-Homebase), [Team Member FAQs](https://support.joinhomebase.com/s/article/Team-Member-Emloyee-FAQs))
- "Only a first name is needed to save an employee." Phone and email are recommended so they can "be sent an invite to join Homebase."
- The Team Roster shows a **Status** with a **Resend invite** button beside it.
- "Each email and phone number can only belong to one person's Homebase profile at a time."
- ⚠ Search snippets also mention a green "Signed In" label and invites going by email **and** text. The roster article itself returned 401 to the fetcher, so this is unverified.

**Takeaways for us:**
- invite form = email + role + primary home, with an optional first name for the pending row;
- the team list shows pending invites inline with status (Pending, Expired) and Resend and Revoke actions;
- the invitee lands on a page naming the org and role, then signs up or signs in.

---

## 7. Recommendations for Step 5

### Per question

1. **Verification + reset**
   - **Upgrade `@convex-dev/auth` to 0.0.100** (stays on v1, same peers) before anything else.
   - Add `verify` and `reset` to `Password` using Convex Auth's **`Email()` helper** (its `authorize` enforces the email match). Give them distinct ids (e.g. `password-verify`, `password-reset`), an 8-digit `generateVerificationToken`, and `maxAge: 15 * 60`.
   - Use OTP codes, not links.
   - Add the code step to **both** sign-up and sign-in forms, plus "Forgot password" (two steps) with an enumeration-safe message.
   - Accepting an invite requires `users.emailVerificationTime` and `normalize(users.email) === invite.email` on the signed-in user.
   - Add a "Verify your email" prompt for already signed-in unverified users.
   - Pass Google `email_verified` through `profile()`.
2. **Linking**
   - Keep the default `createOrUpdateUser`. After the upgrade, verification makes it safe.
   - Run a duplicate-email audit and clean up dev data before enabling.
   - Keep the never-`.unique()`-by-email rule.
3. **Tokens**
   - 32 bytes from `crypto.getRandomValues` in the invite mutation → base64url. Store `SHA-256` hex in `tokenHash` (`by_tokenHash`).
   - Expiry checked in the accept mutation; single use via `acceptedAt` in the same transaction; resend rotates the token; revoke sets `revokedAt`; uniform `NOT_FOUND`.
   - Build links from `SITE_URL`.
   - Add `@convex-dev/rate-limiter` for invite send/resend, auth-email sends (from `sendVerificationRequest`) and accept (non-throwing failure path if failures should count).
4. **Email**
   - Use **`@convex-dev/resend` pinned to 0.2.10** (or upgrade `convex` to ≥1.47 and take 0.2.11) for invites: transactional enqueue from the invite mutation, retries, idempotency key `invite:<inviteId>:<sendCount>`.
   - Use it for Convex Auth emails via the `ctx` argument too. If you prefer documented-only APIs, use a raw `resend` SDK call there, which also gives synchronous "could not send" feedback at sign-up.
   - Add an hourly cleanup cron with a short `olderThan` so tokens and codes don't linger in the component tables.
   - Keep `testMode` on in dev. Webhook: optional now (open question).
   - Never put PHI in email.
5. **Deep links**
   - Proxy adds `?redirectTo=`. One shared `safeRedirect()` validates it (starts with `/`, not `//` or `/\`, no `\`, same origin after `new URL`), used for password navigation, for `signIn("google", { redirectTo })` and in the proxy's signed-in-on-`/auth` rule.
   - `/invite/[token]` is public, has `referrer: no-referrer`, and uses no `code` query param.
6. **UX**
   - Team page with members and pending invites in one list (status badges: Pending, Expired), Resend and Revoke, invite dialog (email, role, primary home, optional first name).
   - Invitee page: org + role + inviter, then "Create account" / "Sign in". Wrong-account state: "Signed in as X — switch account".

### Open questions for Baba

1. **Upgrade Convex Auth 0.0.96 → 0.0.100 now?** (Recommended: yes, it fixes §1.6 A–D.) And treat v2 as a later, separate migration once tooling ships?
2. **Sending domain:** which domain or subdomain sends mail (e.g. `mail.<domain>`)? It needs DNS verification in Resend. Is production hosting decided (PLAN §10)? `SITE_URL` depends on it.
3. **Invite expiry:** 7 days (recommended for shift workers), or 24 h like When I Work? Resend always issues a fresh link.
4. **Email normalization:** lowercase + trim all emails from Step 5 on? Can dev users and duplicates be wiped rather than migrated?
5. **New error code?** Add `EMAIL_UNVERIFIED` to §5 error codes, or reuse `FORBIDDEN` with a `field`?
6. **Existing unverified signed-in users:** force verification right away (banner or blocking screen), or only at their next sign-in and at invite acceptance?
7. **"Copy invite link" for admins** (shows the raw token once), or email-only?
8. **Resend webhooks now** (bounce/complaint status on the team page) or later?
9. **Auth emails through the component** (durable but asynchronous, undocumented `ctx`) or the raw SDK (documented, synchronous error)?
10. Confirm that **no resident data ever goes in email**, given Resend won't sign a BAA. Future PHI notifications would need a BAA-capable provider.
11. Invite a person who is **already an active member** → `CONFLICT`? And can the **same email have pending invites in two orgs**? (Recommended: yes.)

### Risks

- **Library security bugs on 0.0.96** (§1.6). Enabling `verify` without upgrading exposes cross-account code acceptance (A) and profile overwrite (B). Add `convex-test` cases for both after upgrading.
- **Convex Auth v1 is in maintenance;** v2 is a different architecture (auth tables in components, link-based verification). Step 5 adds more v1-specific surface (custom email providers, `Password` flows). Keep that code isolated in `convex/auth.ts` and one email module.
- **Duplicate verified users silently disable linking** for that email (`users.ts:166-173`).
- **Secrets in email bodies are stored** in the Resend component tables until cleanup (§4.1).
- **Randomness in mutations** is seeded ChaCha12, which is sound per the source but not documented as security-grade (§3.1).
- **The proxy consumes `?code=`** on any page (§5.1). Name app query params accordingly.
- **Rate-limiter rollback on throw** (§3.6). Failed attempts don't count unless the mutation commits.
- **Reset enumeration and timing** are only partly mitigable in v1 (§1.9).
- **Version drift:** `@convex-dev/resend` main needs `convex ^1.47`, and v2 auth needs `^1.48`. Pin versions deliberately.
- **Resend `testMode` defaults to true.** Forgetting to flip it in prod means real invites won't be accepted for sending.

---

## Sources

- `node_modules/@convex-dev/auth/src/**` (installed 0.0.96): `providers/Password.ts`, `providers/Email.ts`, `server/types.ts`, `server/implementation/{signIn,users,redirects,rateLimit,index,utils}.ts`, `server/implementation/mutations/{createAccountFromCredentials,createVerificationCode,verifyCodeAndSignIn,retrieveAccountWithCredentials,userOAuth}.ts`, `server/cookies.ts`, `server/provider_utils.ts`, `nextjs/server/{index.tsx,request.ts}`, `react/client.tsx`
- npm tarballs `@convex-dev/auth` 0.0.97 / 0.0.98 / 0.0.99 / 0.0.100: `https://registry.npmjs.org/@convex-dev/auth/-/auth-<v>.tgz` (diffed 2026-12-20)
- `node_modules/@auth/core/providers/resend.js`, `oauth.d.ts`
- `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md`, `02-guides/authentication.md`, `03-api-reference/04-functions/generate-metadata.md`
- `node_modules/convex/dist/esm-types/server/components/index.d.ts`
- Convex Auth v1 docs: https://labs.convex.dev/auth/config/passwords · https://labs.convex.dev/auth/advanced · https://labs.convex.dev/auth/authz/nextjs
- Convex Auth v2 docs: https://docs.convex.dev/auth/convex-auth · https://docs.convex.dev/auth/convex-auth/migrating/from-convex-auth-v1 · https://docs.convex.dev/auth/convex-auth/methods/email-password
- Convex docs: https://docs.convex.dev/functions/runtimes · https://docs.convex.dev/functions/mutation-functions · https://docs.convex.dev/functions/error-handling/
- Convex backend source (main): https://github.com/get-convex/convex-backend — `crates/isolate/src/ops/crypto.rs`, `ops/random.rs`, `ops/subtle_crypto/mod.rs`, `environment/udf/{mod,phase}.rs`, `environment/action/mod.rs`, `environment/crypto_rng.rs`, `crates/function_runner/src/server.rs`
- `@convex-dev/resend`: https://github.com/get-convex/resend (README on main; `src/client/index.ts`, `src/component/{schema,lib}.ts` at tag v0.2.10)
- `@convex-dev/rate-limiter`: https://github.com/get-convex/rate-limiter (README on main)
- Resend: https://resend.com/docs/dashboard/emails/idempotency-keys · https://resend.com/docs/dashboard/emails/send-test-emails · https://resend.com/docs/knowledge-base/what-email-addresses-to-use-for-testing · https://resend.com/docs/api-reference/introduction · https://resend.com/security
- Google: https://developers.google.com/identity/openid-connect/openid-connect
- OWASP: https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html · https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html · https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- When I Work: https://help.wheniwork.com/articles/user-invite-statuses/ · https://help.wheniwork.com/articles/registering-with-your-workplace-computer/ · https://help.wheniwork.com/articles/reminding-a-user-to-accept-an-invite-computer/
- Homebase: https://support.joinhomebase.com/s/article/Step-2-Adding-Your-Team-to-Homebase · https://support.joinhomebase.com/s/article/Team-Member-Emloyee-FAQs
- Project: PLAN.md §3 Step 5, §5, §6, §9, §11, §12 · `convex/_generated/ai/guidelines.md` · `convex/auth.ts` · `convex/schema.ts` · `src/proxy.ts`
