# Step 5 — Phase 0 Domain Model
## Team and invites

**Written:** 2026-12-20
**Inputs:** PLAN.md §3 Step 5, §5, §6, §11 (Dec 20 rows), §12 Step 5 · `docs/step-5-phase0-research.md` · `GLOSSARY.md` · ADRs 0001–0003
**Purpose:** the data shape, state machines, access rules, invariants and edge cases for backend-demon and frontend-god. Open questions are in §9 and get settled in grilling.

---

## 0. Order of work inside Step 5

Email verification has to be on before invites go live (Done-when), and the auth upgrade has to land before verification (§11 Dec 20). So:

1. **5.0 Auth hardening:** upgrade `@convex-dev/auth` to 0.0.100, normalize emails, OTP email verification and password reset, Google `email_verified`, the `redirectTo` deep-link fix, cleanup of duplicate dev users.
2. **5.1 Invites:** invites table, send/resend/revoke, the `/invite/[token]` page, accept.
3. **5.2 Team management:** team list, change role, set primary home, deactivate/reactivate, last-admin protection.
4. **5.3 Org picker:** `/` for users in more than one org.

Each sub-part ends green and can be reviewed alone. 5.1 depends on 5.0. 5.2 and 5.3 depend only on the schema.

---

## 1. The model in one picture

```
User (a login; has an email, verified or not)
 ├── Members: at most one per org, active | deactivated, admin | staff
 └── accepts → Invite (to one org, for one email, with a role and optional primary home)
                 Pending ──accept──▶ Accepted   (creates or reactivates the Member)
                    │ ├──revoke──▶ Revoked
                    │ └──time────▶ Expired      (derived from expiresAt, never stored)
                    └──resend────▶ Pending     (new token, new expiry)
```

- **An Invite is addressed to an email, not to a User.** Whoever accepts must be signed in as a User whose **verified** email equals the invite's email. Nothing ever looks up "the user for this email" to attach a membership (PLAN §5 rule 8).
- **A Member row is created once per (org, user) and then only patched.** Accepting an invite for someone with a deactivated row reactivates that row. It never inserts a second one, because a duplicate would lock the person out (`by_orgId_and_userId` + `.unique()`).

---

## 2. Schema changes

### 2.1 `invites` (new)

```ts
invites: defineTable({
  orgId:         v.id("orgs"),
  email:         v.string(),               // normalized: trim + lowercase
  role:          memberRoleValidator,
  primaryHomeId: v.optional(v.id("homes")),
  firstName:     v.optional(v.string()),   // for the email greeting only
  status:        inviteStatusValidator,    // "pending" | "accepted" | "revoked"
  tokenHash:     v.string(),               // hex SHA-256 of the raw token; the token itself is never stored
  expiresAt:     v.number(),               // UTC ms; sent time + 7 days
  invitedBy:     v.id("members"),
  lastSentAt:    v.number(),
  sendCount:     v.number(),               // idempotency key part: invite:<id>:<sendCount>
  acceptedAt:    v.optional(v.number()),
  acceptedBy:    v.optional(v.id("members")),
  revokedAt:     v.optional(v.number()),
  revokedBy:     v.optional(v.id("members")),
})
  .index("by_tokenHash", ["tokenHash"])
  .index("by_orgId_and_status", ["orgId", "status"])
  .index("by_orgId_and_email_and_status", ["orgId", "email", "status"]),
```

- **"Expired" is not a stored status.** Queries can't read `Date.now()` (guidelines), so `expiresAt` goes to the client, which shows "Expired" when it has passed. The accept mutation enforces expiry. This keeps a scheduler out of it, and an expired invite stays `pending` in the database until it's resent or revoked.
- **No `by_email` index** (PLAN §6 listed one). Nothing in Step 5 needs "all invites for this email across orgs". Add it with the feature that does.
- `by_orgId_and_email_and_status` answers "does this email already have a pending invite in this org?" in one lookup.
- Resend overwrites `tokenHash`, `expiresAt`, `lastSentAt` and bumps `sendCount`. The old link stops working.

### 2.2 `members` (index added)

```ts
.index("by_orgId_and_role_and_status", ["orgId", "role", "status"])
```

Used to count active admins for last-admin protection without scanning the org's members.

### 2.3 `users` (no schema change)

`emailVerificationTime` already exists (Convex Auth). From Step 5 on, `email` is stored normalized. Existing dev rows are deleted rather than migrated (§11 Dec 20).

### 2.4 New validators and error code

- `inviteStatusValidator` in `convex/lib/validators.ts`.
- `EMAIL_UNVERIFIED` added to `AppErrorCode` (§11 Dec 20).
- `AuditAction` gains: `invites.create`, `invites.resend`, `invites.revoke`, `invites.accept`, `members.setRole`, `members.deactivate`, `members.reactivate`.

### 2.5 Components

- `@convex-dev/resend` 0.2.10 (pinned while on convex 1.46), `testMode: true` in dev.
- `@convex-dev/rate-limiter` 0.5.0.
- `convex/crons.ts`: an hourly cleanup of stored email bodies in the Resend component.

---

## 3. State machines

### 3.1 Invite

| From | Event | To | Who | Guard |
|---|---|---|---|---|
| — | create | pending | admin | org approved; email valid; no active member with that email; no pending invite for that email in this org; home active and in this org |
| pending | resend | pending | admin | rotates token, expiry = now + 7 days, rate-limited |
| pending | revoke | revoked | admin | — |
| pending | accept | accepted | invitee | not expired; signed-in user's email verified and equal to the invite email; org approved |
| accepted / revoked | anything | — | — | `CONFLICT` for the admin; `NOT_FOUND` for the token holder |

An expired invite can be resent (which makes it live again) or revoked. It can't be accepted.

### 3.2 Member

| From | Event | To | Who | Guard |
|---|---|---|---|---|
| — | accept invite (no row) | active | invitee | as above |
| deactivated | accept invite | active | invitee | role and primary home taken from the invite |
| deactivated | reactivate | active | admin | keeps previous role and primary home |
| active | deactivate | deactivated | admin | not the last active admin |
| active | setRole | active | admin | demoting an admin: not the last active admin |
| active | setPrimaryHome | active | admin | exists (Step 3) |

Members are never deleted.

---

## 4. Function specs

### 4.1 `convex/invites.ts`

| Function | Wrapper | Args | Returns | Notes |
|---|---|---|---|---|
| `invites.create` | `adminMutation` | email, role, primaryHomeId?, firstName? | `Id<"invites">` | Normalizes the email. Active member with that email → `CONFLICT` (field `email`). Pending invite for it in this org → `CONFLICT` "already invited, use Resend". Generates a 32-byte token, stores the hash, enqueues the email in the same transaction, audits. Rate limit `inviteSend` keyed by org. |
| `invites.resend` | `adminMutation` | inviteId | `null` | `getOwned`. Must be pending (expired is fine). Rotates the token, bumps `sendCount`, enqueues the email, audits. Rate limit `inviteResend` keyed by invite. |
| `invites.revoke` | `adminMutation` | inviteId | `null` | `getOwned`. Must be pending. Audits. |
| `inviteLinks.preview` (moved out of `invites.ts`) | raw `query` (public, no auth needed) | token | `null` or `{ orgName, role, inviterFirstName: string \| null, maskedEmail, email: string \| null, expiresAt }` (`email` is non-null only when the signed-in viewer's email matches) | Hashes the token, looks it up. Unknown, revoked or accepted → `null`, the same for all three. Org not approved → `null`. Shows the full email only to a signed-in viewer whose email matches. |
| `inviteLinks.accept` (moved out of `invites.ts`) | raw `mutation` (signed in, no membership yet) | token | `{ slug }` | Order: `requireUser` → user → `emailVerificationTime` set else `EMAIL_UNVERIFIED` → hash and look up → pending and not expired else `NOT_FOUND` → email equal else `FORBIDDEN` → org approved else `ORG_INACTIVE` → look up the member by `by_orgId_and_userId`: active → `CONFLICT` "already a member"; deactivated → reactivate with the invite's role and home; none → insert → mark the invite accepted → audit with the new member as actor. Rate limit `inviteAccept` keyed by user. |
| `invites.list` | `adminQuery` | — | `{ invites, truncated }` (pending invites, cap 500) | Email, role, home, expiresAt, lastSentAt, inviter name. Never `tokenHash`. |

`invites.preview` and `invites.accept` go on the ESLint allow-list for raw builders, with comments, like `orgs.create`.

### 4.2 `convex/members.ts`

| Function | Wrapper | Args | Notes |
|---|---|---|---|
| `members.list` | `adminQuery` | — | Members with name, email, role, status, primary home. This is the `team.list` from §12 Step 5, and it's admin-only on the server. |
| `members.setRole` | `adminMutation` | memberId, role | `getOwned`, must be active, last-admin guard, audit. |
| `members.deactivate` | `adminMutation` | memberId | `getOwned`, last-admin guard, audit. |
| `members.reactivate` | `adminMutation` | memberId | `getOwned`, must be deactivated, keeps role and primary home (cleared if that home is archived), audit. |
| `members.setPrimaryHome` | — | — | Exists. |

### 4.3 `convex/orgs.ts`

- `myMemberships` already returns everything the org picker needs (name, slug, role, status).

### 4.4 Auth (`convex/auth.ts` + one email module)

- Password gets `verify` and `reset` via Convex Auth's `Email()` helper, with distinct ids, 8-digit codes and a 15-minute lifetime.
- `profile()` normalizes the email for both providers. Google passes `email_verified` through.
- `sendVerificationRequest` checks the `authEmail` rate limit (keyed by normalized email), then sends through Resend.

---

## 5. Access rules

| Who | Can |
|---|---|
| Anyone holding a token | See the invite preview: org name, role, inviter first name, masked email |
| Signed-in user, verified email equal to the invite's | Accept it |
| Admin of an approved org | Create, resend, revoke and list invites; list members; change role; deactivate; set primary home |
| Staff | None of the above. The Team rail item stays hidden, and the server guards are the real check. |
| Platform admin | Nothing inside an org (unchanged) |

---

## 6. Invariants

1. **At most one Member row per (org, user).** Accept reactivates; it never inserts when a row exists.
2. **At least one active admin per org.** Enforced by `setRole` and `deactivate` (and any future change of role or status) in the same transaction, counting with `by_orgId_and_role_and_status`.
3. **At most one pending invite per (org, email).**
4. **The raw token exists only in the email.** Never in the database, the audit log, logs or return values.
5. **Accepting binds to the signed-in user.** Nothing resolves a user from an email.
6. **Every invite and member change writes an audit row**, without the token or its hash.
7. **No resident data in any email** (§11 Dec 20).

---

## 7. Edge cases

### 7.1 Invitee already has an account under a different email
They sign in as `old@x.com`, but the invite is for `new@x.com`. Accept → `FORBIDDEN`. The page shows "Signed in as old@x.com. This invite is for n••@x.com. Switch account." The admin can revoke and re-invite the other address.

### 7.2 Invitee signs up through the invite but types a different email
Same as 7.1 after sign-up. No full-email prefill (Baba, Dec 20): the sign-up form shows the masked address as a hint and warns softly when the typed email's first character or domain doesn't match. A wrong address still verifies and lands on the 7.1 "switch account" screen, which is recoverable.

### 7.3 Two duplicate users share the invite email (password + Google)
Accept binds to whichever one is signed in, which is fine. After the auth upgrade, verification links new sign-ins. Existing dev duplicates are cleaned up before go-live (research §2.3).

### 7.4 The org is suspended between invite and accept
Accept → `ORG_INACTIVE`. The preview returns `null`. When the org is reinstated, pending invites work again if they haven't expired.

### 7.5 The inviting admin is deactivated before the invite is accepted
The invite stays valid. `invitedBy` still points at their (deactivated) row, which is fine because members are never deleted.

### 7.6 The invite's primary home is archived before accept
Accept sets `primaryHomeId` anyway (the "stale primary home" rule from Step 3 covers it), or clears it. Recommendation: **clear it** at accept time if the home is archived. It's simpler for readers.

### 7.7 The last admin demotes or deactivates themselves
Blocked with `CONFLICT`. With two admins, either one can demote or deactivate themselves *(Q3)*. Deactivating yourself takes you out of the org immediately.

### 7.8 Re-inviting an email that already has a pending invite
`CONFLICT` "already invited, use Resend" *(Q1)*.

### 7.9 A deactivated member is re-invited with a different role
Accept reactivates the row with the invite's role and home. The audit row records before and after.

### 7.10 An accepted user signs in with no memberships elsewhere
They land on the org through the accept redirect. Visiting `/` later goes to their membership, not `/onboarding`.

### 7.11 Staff of org A wants to create their own org
Today `orgs.create` refuses anyone with an active membership (`orgs.ts:36-45`). PLAN §4 says "one org *created* per person". The code is stricter than the rule *(Q4)*.

### 7.12 A user is in several orgs
`/` shows the org picker *(Q5 on remembering the last choice)*. `/onboarding/home` must stop guessing the first admin org and take `?org=<slug>` (§12 Step 5).

### 7.13 Token in a URL with a dot
Not possible: base64url has no `.`, so the proxy matcher always runs on `/invite/<token>`.

---

## 8. Glossary changes

Added to `GLOSSARY.md`: **Invite**, **Invite Status** (Pending, Accepted, Revoked, Expired), **Verified Email**, **Deactivated Member**, **Last Admin**, **Platform Admin**, **Org Status**.

"Pending" is now overloaded: a Pending Org (waiting for platform review) and a Pending Invite (not yet accepted). The glossary says always qualify it: "pending org" or "pending invite", never a bare "pending" in UI copy or code names.

---

## 9. Open questions (for grilling)

**Resolved by Baba, Dec 20:** Q1 `CONFLICT` · Q2 yes, a Reactivate button · Q3 yes · Q4 keep the block (use a separate account with a different email) · Q5 remember the last org · Q6 clear it. Recorded in PLAN.md §11.

- **Q1:** Re-inviting an email with a pending invite: `CONFLICT` "use Resend" (recommended), or silently resend with the new role and home?
- **Q2:** Reactivating a deactivated member: only by sending a new invite, or also a direct "Reactivate" button for admins (recommended, like Homebase's rehire; the user still has their account)?
- **Q3:** Can an admin demote or deactivate *themselves* when another admin exists? (Recommended: yes.)
- **Q4:** Staff of one org creating their own org: keep the current block, or allow it to match "one org *created* per person"?
- **Q5:** Org picker: show it every time for users in several orgs, or remember the last org per device and only show the picker from the account menu? (Recommended: remember the last org.)
- **Q6:** Invite to an archived primary home at accept time: clear it (recommended) or keep it stale?

---

## 10. Files to create or modify

- **New:** `convex/invites.ts`, `convex/invites.test.ts`, `convex/convex.config.ts` (components), `convex/crons.ts`, `convex/lib/email.ts` (Resend client + templates), `convex/lib/rateLimits.ts`, `src/app/invite/[token]/page.tsx`, `src/features/team/**`, `src/features/invites/**`, `src/lib/safe-redirect.ts`
- **Modified:** `convex/schema.ts`, `convex/members.ts` (+ tests), `convex/auth.ts`, `convex/lib/errors.ts`, `convex/lib/validators.ts`, `convex/lib/audit.ts`, `eslint.config.mjs` (allow-list), `src/proxy.ts`, the auth screens (OTP step, forgot password), `src/app/[orgSlug]/team/page.tsx`, `src/features/orgs/components/org-redirect.tsx` (picker), `src/features/homes/components/onboarding-home-screen.tsx` (`?org=`)

---

## 11. Grilling results (Dec 20, 2026)

Settled by Baba; full wording in PLAN.md §11.

- **Dev testing:** invite links logged on the dev deployment only, behind an env flag (default off, refused on prod), until a sending domain is verified.
- **Deactivated-only users:** "access ended" screen with a small "Create an organization" link, not onboarding.
- **Primary home:** required on staff invites, optional on admin invites.
- **Team page:** Active / Deactivated tabs; pending invites on Active; Reactivate on Deactivated; capped at 500.
- **Invites outlive their sender:** stay valid when the inviting admin is deactivated.
- **Invite = the invited email's account in that org:** roles in other orgs are irrelevant.
- **Roles on invite:** Staff or Admin; also changeable later on the Team page.
- **Joining by invite is always allowed;** only creating an org is blocked for existing members.

