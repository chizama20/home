# Group Home — The Plan

> **One living doc.** What we're building, where we are, what's next, and the rules.
> Read **§0** to pick up immediately. Update it at the end of every work session.

---

## 0. ▶ Pick up here

| | |
|---|---|
| **Current step** | **Steps 8, 9a, 10a, 10b ✅** · shared foundation F ✅ (click-through passed Dec 24) · 10c hardening built (CSP enforced, rate limits, breached-password check) → click-through · 11a backend built → review + screens · 12a backend building |
| **Next action** | 11a review + screens → click-through · 12a backend → review → screens · 10c CSP click-through (list under Step 10) · 9b when the payroll provider file arrives |
| **Steps 11/12 shared** | Sub-step **F** (shared foundation, building now): `convex/lib/settings.ts` + `settingsRevisions`, `agencySettings` + `residents.fundingAgencyKey`, `members.credentials`, facility fields on `homes`, `lib/signatures.ts` — source of truth: Step 12 doc §21. Then 11a and 12a in parallel |
| **Go-live list** | `docs/go-live-checklist.md` — partner agreements (BAAs, DWIHN written answers), legal docs, prod setup, remaining code |
| **Branch** | `develop` |
| **Last commit** | Shared foundation F done; 10c hardening + 11a backend + 12a backend in progress (pushed Dec 24) |
| **Blocked on** | nothing · Baba to-dos (not blocking): domain name, Sunday go-live date, payroll provider + sample import file, licensing-consultant question on home moves / pre-admission forms |
| **Pace** | Max speed (parallel agents) through Steps 11 and 12 too (Baba, Dec 23: "let's attack 11 and 12 as well"); same quality bar |
| **Last updated** | Dec 23, 2026 |

---

## 1. Progress

| Step | What | Status |
|---|---|---|
| 0 | Housekeeping (Google auth, proxy rename, tokens) | ✅ Done — `389b17b` |
| 1 | Org admin creates an org | ✅ Done — `4349ed9` |
| 2 | Sidebar shell | ✅ Done — `bb5949f` |
| 3 | Homes + audit + full access layer | ✅ Done — `46f1445` (backend), `088273e` (UI) |
| 4 | Org approval + pending screen | ✅ Done — `5a1e699` (backend), `01ad81f` (UI) |
| 5 | Team and invites | ✅ Done — 5.0 `a364e09`/`f1aa375` · 5.1 `eefd939` · 5.2 `6d9f9b9` · 5.3 org picker · click-throughs passed (Baba, Dec 21) |
| 6a | Shifts — model and week grid | ✅ Done — click-through passed (Baba, Dec 21) |
| 6b | Shifts — publish and notify | ✅ Done — click-through passed (Baba, Dec 22) |
| 6c | Shifts — open shifts and requests | ✅ Done — click-through passed (Baba, Dec 22) |
| 7a | Availability and its warnings | ✅ Done — click-through passed (Baba, Dec 22) |
| 7b | Time off and the Requests inbox | ✅ Done — click-through passed (Baba, Dec 22) |
| 8 | Time clock | ✅ Done — 8a + 8b reviewed and fixed, click-through passed (Baba, Dec 23); committed with 9/10 work in progress |
| 9 | Timesheets | 🔨 **9a ✅** — backend + UI reviewed and fixed, click-through passed (Baba, Dec 23) · 9b (Payroll ID, provider preset, staff view) waits on the payroll provider + sample file |
| 10 | Residents and launch readiness | 🔨 **10a ✅ + 10b ✅** — backend + UI reviewed and fixed, click-through passed (Baba, Dec 23) · 10c launch hardening next (CSP enforce, rate limits, final audits) |
| — | Responsive pass (every screen 320→1920+, 200% zoom) | ✅ code fixes on all built screens (Dec 23); to be confirmed by eye in each click-through |
| 11 | Daily logs | 🔨 Phase 0 research ✅ (`docs/step-11-phase0-research.md`: H2016/T1020 per-day codes, no EVV, versioned edits, 7-year retention) · defaults taken · domain model ✅ (`docs/step-11-phase0-domain-model.md`: 11a forms/settings/plans · 11b staff entry · 11c review + print) in pre-build review |
| 12 | Incident reports | 🔨 Phase 0 research ✅ (`docs/step-12-phase0-research.md`: BCHS-4607, DWIHN ORR 24 h fax, one report per resident, call-now prompt) · defaults taken · domain model ✅ (`docs/step-12-phase0-domain-model.md`: 12a report + file · 12b notify/deadlines/print · 12c settings/presets/photos) in pre-build review |

Legend: ✅ done · 🔨 in progress · ⬜ not started · ⛔ blocked

---

## 2. How we work

### The team

| Who | Does | Edits files? |
|---|---|---|
| **Baba** | Decisions, credentials/env vars, manual click-through testing, approves commits | — |
| **Claude (main session)** | Coordinates, runs agents/skills, small chores, keeps this doc updated (never commits unless told) | Yes |
| **backend-demon** | All Convex/backend code | Yes |
| **frontend-god** | All UI | Yes |
| **senior-architect** | Reviews each half before the next starts | No (read-only) |
| **`research` skill** | Phase 0 — finds best viable/safe/secure/beautiful approaches | No |
| **`domain-modeling` skill** | Phase 0 — models data shape and access patterns | No |
| **`grilling` skill** | Phase 0 — stress-tests the approach before any code | No |
| **Claude Docs** | Phase 0 — living step doc capturing decisions and grilling results | No |
| **`tdd` skill** | Phase 2 — writes and runs the step's tests | No |
| **`code-review` skill** | Phase 2 — reviews the full implementation | No |

Agents live in `.claude/agents/` (local only, never committed). Skills invoked via `mattpocock-skills:<name>`.

### The loop for every step

#### Phase 0 — Understand (before any code)

1. **`mattpocock-skills:research`** — find the best viable, secure, and UI-beautiful approach for the step's key problems
2. **`mattpocock-skills:domain-modeling`** — model the data shape and access patterns from the research
3. **`mattpocock-skills:grilling`** — stress-test the model: edge cases, security holes, UX traps, performance risks
4. **Claude Docs** — capture all findings in a living step doc (decision log, grilling results, open questions); link the doc in §14

#### Phase 1 — Build

5. **backend-demon** builds the backend for the step (informed by Phase 0 doc)
6. **senior-architect** reviews it — *before* any UI is built
7. **backend-demon** applies review fixes
8. **frontend-god** builds the UI against the backend's API

#### Phase 2 — Verify

9. **`mattpocock-skills:tdd`** — write and run the step's tests
10. **`mattpocock-skills:code-review`** — review the full implementation
11. **Baba** walks the Done-when list by hand
12. **senior-architect** final review; typecheck, lint, build, tests pass
13. **Claude** ticks the boxes here, updates §0 and reports "ready to commit" — **Baba commits** (Claude commits only when told to)

### Rules

- **Parallel pipeline (Baba, Dec 22; replaces "one step at a time"):** while one sub-step is in review or click-through, the next backend, the next screens and the next Phase 0 run in parallel on separate agents. Agents stay on disjoint files; Claude relays shape changes between them and posts an agent → task table after every hand-off. Max speed until Step 11 starts, then normal pace.
- **Quality bar never drops:** every sub-step still gets backend review → fixes → UI build → UI review → fixes → full checks → Baba's click-through → commit + push (a click-through approval authorizes the commit and push of that sub-step).
- **Responsive at every width (Baba, Dec 23):** every screen must fit from 320 px to 1920 px+ and at 200% zoom, with no sideways scroll or clipped controls. Prefer container queries where a layout depends on its own width (dialogs, grids). Part of every UI brief, review and click-through.
- **Simple first:** simple defaults, with the advanced path behind "More options".
- **Git:** commit on `develop`. `main` stays deployable and only gets merged from `develop`. Never commit `.claude/`.
- **Each step ends green:** `bunx tsc --noEmit`, `bun run lint`, `bun run build`, tests.
- **Small UX calls:** do what Homebase does. **Data, security, business calls:** ask Baba.
- **Read before writing:** `node_modules/next/dist/docs/` (Next 16 differs) and `convex/_generated/ai/guidelines.md`.

### Updating this doc

- Finishing a task → tick its box.
- Finishing a step → mark it ✅ in §1 with the commit hash, move `🔨 Current` to the next step, update §0.
- New decision → add a row to §11.
- Review finding that's deferred → add it to §12 under the step it belongs to.
- Anything waiting on Baba → put it in §0 "Waiting on Baba".

---

## 3. Steps

### Step 0 — Housekeeping ✅

- [x] Fix Google OAuth (`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, redirect URI `https://unique-bandicoot-232.convex.site/api/auth/callback/google`)
- [x] Rename `src/middleware.ts` → `src/proxy.ts`
- [x] Navy color tokens in `globals.css`
- [x] Replace hardcoded colors in auth screens with tokens
- [x] `develop` branch

---

### Step 1 — Org admin creates an org ✅

**Goal:** a signed-in user with no org creates one, becomes its admin, and lands on the org's page.

#### Backend — backend-demon

**Schema (`convex/schema.ts`)**

```ts
orgs: defineTable({
  name: v.string(),
  slug: v.string(),
  status: v.union(
    v.literal("pending"), v.literal("approved"),
    v.literal("rejected"), v.literal("suspended"),
  ),
  createdBy: v.id("users"),
}).index("by_slug", ["slug"]),

members: defineTable({
  orgId: v.id("orgs"),
  userId: v.id("users"),
  role: v.union(v.literal("admin"), v.literal("staff")),
  status: v.union(v.literal("active"), v.literal("deactivated")),
})
  .index("by_userId_and_status", ["userId", "status"])
  .index("by_orgId", ["orgId"])
  .index("by_orgId_and_userId", ["orgId", "userId"]),
```

- Org `status` → `"approved"` on create for now (approval gate is Step 5).
- Member `status` → `"active"` on create. Members are never deleted, only deactivated.
- `primaryHomeId` comes in Step 3 (needs `homes`).
- Don't touch the `users` table — Convex Auth needs its index names.

**Errors (`convex/lib/errors.ts`)** — `ConvexError({ code, message })` with the codes in §5.

**Access (`convex/lib/access.ts`)**
- `requireUser(ctx)` → `getAuthUserId`; null → `UNAUTHENTICATED`
- `requireMember(ctx, orgId)`, in order:
  1. `requireUser`
  2. member via `by_orgId_and_userId`; missing or not `active` → `FORBIDDEN`
  3. org `status !== "approved"` → `ORG_INACTIVE`
  4. return `{ userId, member, org }`

**Functions (`convex/orgs.ts`)**

| Function | Kind | Does |
|---|---|---|
| `orgs.create` | mutation | Args `name`, `slug`. Caller already has an active membership → `CONFLICT` (one org per person). Validates slug, creates org (`approved`), adds caller as active `admin`. Returns the slug. |
| `orgs.myMemberships` | query | My active orgs: `orgId`, `name`, `slug`, `role`. Bounded with `.take(n)`. |
| `orgs.resolveSlug` | query | `{ orgId, name, role }` if I'm an active member, else `null` — same `null` for "doesn't exist" and "not a member" so slugs can't be probed. |

**Slug rules** (shared in `convex/lib/slug.ts`, used by server and form): 3–40 chars, `^[a-z0-9]+(?:-[a-z0-9]+)*$` (no leading, trailing or double hyphens), unique. Reserved: `auth`, `onboarding`, `admin`, `api`, `settings`, `invite`, `new`, `pending`. Taken → `CONFLICT`; invalid/reserved → `VALIDATION`. `resolveSlug` matches exactly (an uppercase URL → `null` → redirected to the canonical one).

**Org name:** trimmed, 2–80 chars.

A user whose only membership is deactivated may create a new org (e.g. a former employee starting their own business).

#### Frontend — frontend-god

```
src/features/orgs/
  api/        use-my-memberships.ts, use-resolve-slug.ts, use-create-org.ts
  components/ create-org-form.tsx
src/lib/errors.ts   shared error mapper: codes → friendly messages (also plain-string auth errors)
```

- **`/onboarding`** — org name; slug auto-fills and stays editable. Submit → `orgs.create` → `/[slug]`. Already in an org → redirect to it.
- **`/`** — no org → `/onboarding`; otherwise → my org's `/[slug]`. (Picker comes in Step 4.)
- **`/[orgSlug]`** — placeholder: org name, my role, `<UserButton />`. `resolveSlug` null → `/`.
- Loading and error states on every page.
- Import slug/name rules from `convex/lib/slug.ts` — never a separate client slugify.
- Every org hook passes `"skip"` unless `useConvexAuth().isAuthenticated` (the queries throw `UNAUTHENTICATED` when signed out).
- Map errors on `err.data.code`, with a fallback for plain-string auth errors.
- Carry-over fixes (from Step 0 review): sign-in/sign-up toggle `<span onClick>` → real button; `String(err.data)` in `sign-up-card.tsx` → shared error mapper.

#### Tasks

- [x] backend-demon: schema, `errors.ts`, `access.ts`, `orgs.ts` (pushed to dev, uncommitted)
- [x] senior-architect: backend review — approved with changes
- [x] backend-demon: review fixes (`by_userId_and_status`, shared `lib/slug.ts`, exact-match `resolveSlug`, shared validators)
- [x] frontend-god: hooks, error mapper, form, three pages, carry-over fixes (uncommitted)
- [x] Baba: manual test (second account in a private window) — all passed
- [x] senior-architect: final review (ran after commit at Baba's call) — clean, nothing to fix
- [x] Commit on `develop`

#### Done when

- [x] New user signs in → lands on `/onboarding`
- [x] Creating an org → lands on `/[slug]`, shows org name and "admin"
- [x] Refresh stays on the org page
- [x] Taken or reserved slug shows a clear error on the form
- [x] User who already has an org can't create a second one
- [x] Second user visiting your slug gets redirected away
- [x] Signing out from the org page shows no error
- [x] Every function has arg and return validators
- [x] Typecheck, lint, build pass

---

### Step 2 — Sidebar shell ✅

**Goal:** the app frame every later feature drops into. Mostly frontend-god.

**Before coding** (from the Step 1 final review)
- Org is resolved **once** in `src/app/[orgSlug]/layout.tsx` and shared through `useCurrentOrg()` (context in `src/features/orgs/`). Pages never call `useResolveSlug` themselves. The redirect + skeleton logic from `org-home-screen.tsx` moves into the layout; the placeholder page becomes Dash.
- Team hidden for staff using the layout's resolved role. No Team query yet, so nothing to guard server-side until Step 4 — don't invent one.
- Dark-mode toggle: `next-themes` (tiny, shadcn standard — justify per §2) or ~20 lines of inline script. Either way: applied before first paint (no light flash), stored in localStorage (per device, no Convex query), `suppressHydrationWarning` on `<html>`.
- Sidebar tokens decided on the real rail; result recorded in §7.

- `[orgSlug]/layout.tsx` resolves the org once, guards membership, renders navy rail + header
- Rail: Dash, Shifts, Time, Residents, Team (admins only), Settings — empty pages
- Active item state, collapsed rail on small screens, user menu at the bottom (skeleton, not spinner)
- Light/dark toggle wired to the tokens (`suppressHydrationWarning` on `<html>`)
- Decide sidebar tokens on the real rail (see §12)
- Residents page stays empty — no resident names, even fake

**Done when:** every rail item routes · staff don't see Team · works at 375px · dark mode looks right

---

### Step 3 — Homes + audit + full access layer ✅

**Goal:** admins manage homes; the security layer becomes the full version. **Don't split this step** — it's what prevents another cross-org leak.

- Add deps: `convex-helpers`, `luxon`, `convex-test`, `vitest`
- Tables: `homes`, `auditLog`; add `members.primaryHomeId`
- `convex/lib/timezones.ts`, `convex/lib/audit.ts`
- `access.ts` → `orgQuery` / `orgMutation` / `adminQuery` / `adminMutation` + `getOwned` (`NOT_FOUND` for other orgs' docs)
- ESLint `no-restricted-imports` on `convex/_generated/server` outside `convex/lib/` (allow-list: `users.ts`, `auth.ts`, onboarding)
- Settings → Homes: list, add, edit, archive (not the last active home)
- Home switcher in the header 
- Onboarding also asks for the first home (name + time zone)
- Tests: cross-org → `FORBIDDEN`; other org's doc → `NOT_FOUND`; staff on admin mutation → `FORBIDDEN`; last-admin protection holds

**Done when:** homes CRUD works with audit rows · cross-org tests pass

**Status (Dec 20, 2026): done** (was reopened earlier the same day). Backend shipped in `46f1445`; the UI was never built, and Step 4's approval redirect lands on `/onboarding/home`.

- [x] Backend: homes CRUD, audit log, access wrappers, `getOwned`, ESLint guard, tests
- [x] frontend-god: Settings → Homes (list, add, edit, archive; last active home can't be archived)
- [x] frontend-god: home switcher in header + skeleton placeholder (`CurrentHomeProvider`, localStorage by `orgId`, defaults to primary home, archived → silent fallback, no "All homes")
- [x] frontend-god: `/onboarding/home` (name + time zone, default `America/Detroit`) → Dash
- [x] frontend-god: Step 3 deferred fixes in §12 (`[orgSlug]/error.tsx`, sub-page header titles, Dash "Add your first home")
- [x] backend-demon: add `primaryHomeId` (+ `memberId`) to `resolveSlug` active result → switcher defaults to primary home; share home field limits (2/80/200) from a `convex/lib` module instead of the copy in `src/features/homes/validation.ts`
- [x] senior-architect review · commit `088273e`
- [x] Baba manual test (Dec 20) — all passed

---

### Step 4 — Org approval + pending screen ✅

**User journey this step completes:** create org → submit for approval → pending screen (live-updating) → Baba approves → continues to `/onboarding/home`.

- New orgs start `pending` (one-line change — check already lives in `requireMember`)
- `myMemberships` returns org `status`; `resolveSlug` returns a tagged result (e.g. `{ kind: "inactive", status }`) instead of throwing `ORG_INACTIVE`, so `/` and `/[orgSlug]` render the pending screen instead of hitting the error boundary. Mutations keep throwing.
- Add to `orgs`: `reviewedBy?`, `reviewedAt?`, `reviewNote?`, `by_status` index
- Pending screen after org creation (not after home creation — approval comes first), updates live when approved
- After approval, pending screen redirects to `/onboarding/home` to create the first home
- `platformAdmins` table; `platform.grant` internal mutation from the CLI
- `/admin/orgs`: list by status, approve, reject with note, suspend; rejected can resubmit

**Done when:** pending org can't reach any `[orgSlug]` page · approval flips it live without refresh · approved org redirects to `/onboarding/home`

**Status (Dec 13, 2026):**
- ✅ Backend (uncommitted): `orgs` review fields + `by_status`, `platformAdmins`, new orgs start `pending`, tagged `resolveSlug` (inactive variant carries `name` + rejection note for admins only), `myMemberships` returns status, `platformAdminQuery`/`Mutation`, `convex/platform.ts` (`grant`, `viewer`, `listOrgs` w/ `createdBy`, `approveOrg`, `rejectOrg`, `suspendOrg`, `reinstateOrg`), `orgs.resubmit`, `platformAuditLog` table + `lib/platformAudit.ts`. 131/131 tests, lint clean.
- ✅ senior-architect review (Dec 12) — APPROVE WITH CHANGES; all blocking + must-fix items applied
- ✅ Frontend typecheck fix (`CurrentOrgProvider` narrows to `active`, inactive placeholder) — committed `5a1e699`
- ✅ UI (Dec 20): full pending/rejected/suspended screen (live, redirects to `/onboarding/home` on approval, resubmit form) and `/admin/orgs` (approve, reject, suspend, reinstate) — senior-architect APPROVE WITH CHANGES, all fixes applied
- ✅ Baba's manual test (Dec 20) — all passed

---

### Step 5 — Team and invites

**Gated by Step 4** — invites only work once the org is approved.

**Phase 0:** research → `docs/step-5-phase0-research.md` · domain model → `docs/step-5-phase0-domain-model.md` (sub-parts 5.0 auth hardening → 5.1 invites → 5.2 team management → 5.3 org picker) · decisions in §11 (Dec 20). Grilling next (open questions Q1–Q6 in the model).

- Add deps: `@convex-dev/resend` (0.2.10) + `@convex-dev/rate-limiter` (0.5.0); `@convex-dev/auth` → 0.0.100
- `invites` table — store a hash of the token, never the token
- Team page: list, invite (role + primary home), resend/revoke, change role, set primary home, deactivate
- `/invite/[token]`: sign up or sign in, then join
- Password reset + email verification (same email setup)
- `/` becomes an org picker for users in more than one org
- Invite acceptance looks up `by_orgId_and_userId` first and **reactivates** a deactivated row instead of inserting a second one (a duplicate would lock the person out)

**Done when:**
- [ ] Invited staff can join and only see staff screens
- [ ] Email verification is on **before** invites go live
- [ ] Accepting needs the token **and** a verified email matching the invite
- [ ] No mutation can leave an org with zero active admins
- [ ] Opening an invite link while signed out returns to the invite after sign-in

---

### Step 6 — Shifts (6a → 6b → 6c)

**Rule first:** a shift belongs to the home-local day of its `startsAt`. Duration = `endsAt - startsAt` in ms, never from clock times (overnight shifts are 7 or 9 h on DST nights). Free-form start/end — no shift-type enum.

- **6a — Model and week grid:** `shifts` table, week view by home (rows = members, columns = days), click to add, overlap check (`CONFLICT`), copy last week
- **6b — Publish and notify:** draft vs published, publish the week, staff only see published, notifications
- **6c — Open shifts and requests:** claim open shifts, drop/trade requests, admin approval queue

**Done when:** admin builds, publishes and fills a week across three homes · staff see and request changes

---

### Step 7 — Availability and time off
- Staff set weekly availability and request time off; admin approves/denies
- Schedule builder warns when assigning someone unavailable or on approved time off

### Step 8 — Time clock 🔨
Spec: `docs/step-8-phase0-domain-model.md`. 8a: clock in/out card on Dash (15 min early window, Late after 5 min, Unscheduled link), Who's on now, missed clock-out flag (scheduled per punch, no cron, no auto-close) + "Clock-outs to check" until an admin acts, Set clock-out / Check with a required note, My hours + admin punch list on Time, schedule guards. 8b: admin edit/add/void with history, staff "Ask for a fix" via Requests, staff in-app notice on edits.
- **8a done when:** staff clock in/out at the right shift; a forgotten clock-out reaches the person + admins and stays in review until an admin acts; Who's on now is right for early/late/unscheduled/past-due; punched shifts can't be deleted/reassigned/moved, deactivation and time-off approval never reopen them, archive is refused with open punches; reviewed, click-through passed.
- **8b done when:** admins edit/add/void with a note and history (originals kept, nothing deleted); staff fix requests flow through Requests; reviewed, click-through passed.

### Step 9 — Timesheets (Phase 0 🔨)
Spec: `docs/step-9-phase0-domain-model.md` (research: `docs/step-9-phase0-research.md`). Hours only, no rates. Starts after 8b is committed.
- **9a done when:** the org picks a pay period (weekly / every 2 weeks / twice a month / monthly); the Timesheets page shows each person's regular + OT hours (40 h per workweek across homes and periods) for a period; blockers (open or flagged punches, pending fixes, shifts with no clock-in) must be settled; admins approve per person or "Approve all", which locks those hours (Reopen with a note keeps the old version); basic CSV + print summary of approved hours; reviewed, click-through passed.
- **9b done when:** optional per-person Payroll ID; the one provider preset Precious AFC needs (once provider + sample file are known); per-home / per-day / draft exports behind More options; staff see their period hours; reviewed, click-through passed.

### Step 10 — Residents and launch readiness 🔨
Spec: `docs/step-10-phase0-domain-model.md` (research: `docs/step-10-phase0-research.md`).
- **10a done when:** residents grouped by home with a face sheet (DNR, allergies, diet, mobility) and contacts; admins add/edit/move out/move home/move back in/entered in error with duplicate handling; every list/profile open is logged first (access log page for admins); staff read-only; 15-min "Are you …?" lock + 12 h idle sign-out; no resident data in URLs or titles; reviewed, click-through passed.
- **10b done when:** documents (DNR order staff-visible, the rest admin-only) served only via the authenticated file action with logging; due dates with Due soon / Overdue; monthly weights; Dash "forms due" count; reviewed, click-through passed.
- **10c:** launch hardening (below).
- **10c CSP click-through** (enforced nonce CSP, Dec 24; DevTools open, Console filtered to "Content-Security-Policy", run on `bun run build && bun run start` and once on `bun run dev`). On every page: **DevTools console shows no CSP errors**.
  - [ ] `/auth` sign-in page loads, light and dark
  - [ ] Sign in with email + password
  - [ ] Sign in with Google (full redirect round trip); user menu shows initials
  - [ ] Dash, with live data updating (Convex websocket connects)
  - [ ] Schedule (week grid; open a shift, publish)
  - [ ] Residents: open a profile
  - [ ] Residents: open a PDF document (blob: iframe) and an image document (blob: img); "Open in new tab"
  - [ ] Timesheets: download the CSV
  - [ ] Invite link opened signed out
  - [ ] Theme switch light → dark → system, then hard reload in dark: no light flash
  - [ ] Response headers on a page: `Content-Security-Policy` with a fresh nonce per load, `Cache-Control: no-store` (prod server)
- Residents grouped by home
- Convex Professional + BAA, Resend BAA
- Production deploy, backups reviewed, real-data migration plan, final security pass

### Step 11 — Daily logs (DWIHN Daily Progress Note)

**Goal:** staff fill the DWIHN Daily Progress Note digitally; admin reviews; monthly PDF export for case managers and inspections.

#### Tables

```
residentPlans          — monthly IPOS template per resident
  orgId
  residentId           Id<"residents">
  homeId               Id<"homes">
  effectiveMonth       "2026-04"
  iposGoalsText        verbatim IPOS goals block (free text)
  scCmName             SC/CM name for the header (can change month-to-month)
  serviceType          "IDD" | "AMI"
  createdBy            Id<"members">
  createdAt

planObjectives         — rows in a plan (C1-C11 and/or P1-P7)
  orgId
  planId               Id<"residentPlans">
  residentId           Id<"residents">
  serviceCode          "CLS" | "PC"
  objectiveCode        "C1"…"C11" | "P1"…"P7"
  description          per-resident text ("WILL LEARN TO KEEP CLEANLINESS…")
  shifts               ("AM" | "PM" | "MN")[]   — which shifts this row appears in
  defaultMinutes       number                    — preloaded for staff, editable
  isActive             boolean

dailyLogs              — one per resident per calendar day (lazy creation)
  orgId
  homeId               Id<"homes">
  residentId           Id<"residents">
  planId               Id<"residentPlans">       — which month's plan was active
  date                 "2026-04-05"              — home-local date string, never UTC
  status               "open" | "submitted" | "reviewed"
  isLoa                boolean                   — resident on leave of absence that day
  supervisorMemberId?  Id<"members">
  supervisorSignedAt?  number
  createdAt

logEntries             — one per objective per shift per day
  orgId
  logId                Id<"dailyLogs">
  residentId           Id<"residents">
  shift                "AM" | "PM" | "MN"
  serviceCode          "CLS" | "PC"
  objectiveCode        "C1"…"C11" | "P1"…"P7"
  minutes              number        — staff-adjusted from plan default
  startTime            "07:00"       — home-local display string
  endTime              "09:30"
  taskId               "H"|"TC"|"M"|"PA"|"VP"|"HOH"|"R"|"I"|"ED"|"LOA"
  narrativeText        string        — per entry; structured for PDF export
  progressCode         "IP" | "DP" | "SP"
  authorMemberId       Id<"members">
  createdAt
```

Derived at read time (never stored): Total CLS Mins, Total PC Mins, CLS Hours, PC Hours.

#### Key behaviors

- **Lazy creation:** log materializes the moment the first staff member opens a resident's "Today's Log." No midnight cron. Pre-populated from the active monthly plan (all objectives, default minutes, shift assignments).
- **Collaborative:** multiple staff fill the same log. AM staff fills AM entries; PM staff opens the same log later, sees AM entries, fills PM entries.
- **Shift-scoped view:** staff only see the objectives assigned to their shift in the plan — no scrolling past irrelevant rows.
- **LOA days:** staff opens the log, marks `isLoa = true`, submits. That becomes the day's record.
- **Admin missing-log dashboard:** shows which residents have no entries today, which are partially filled (AM done, PM not), which are reviewed. Gaps show red by end of day.
- **Admin signs off:** admin reviews completed day and adds supervisory signature (tap to confirm).
- **Monthly plan prompt:** each month the admin is prompted: "Update [resident]'s plan or reuse last month's?" One tap to carry forward, or edit specific rows.
- **Editable after submission** (MVP — no locking yet).
- **PDF export:** data model is structured so every field maps to a named slot in the DWIHN Daily Progress Note PDF layout. Monthly export per resident for case managers and inspections.

#### Done when
- [ ] Admin can create a monthly plan (wizard) and copy it forward month-to-month
- [ ] Staff opens Today's Log → log created, pre-populated, shift-scoped entries visible
- [ ] AM staff fills AM entries; PM staff sees AM entries and fills PM entries
- [ ] Minutes are preloaded from plan defaults; staff can adjust
- [ ] Task ID and progress code per entry
- [ ] LOA day can be recorded
- [ ] Admin reviews and signs off
- [ ] Admin missing-log dashboard works
- [ ] Monthly PDF export per resident

---

### Step 12 — Incident reports (BCAL-4607)

**Goal:** digital LARA AFC Incident/Accident Report; admin submits, notifies required parties within 24 hours.

- BCAL-4607 fields: facility header, person involved (Resident / Employee / Visitor), witnesses, date/time/location, what happened, actions taken, corrective measures, treating physician
- Notifications grid: AFC Licensing, Physician/RN, Responsible Agency, Designated Rep/Guardian, APS, ORC, Law Enforcement, Other — each with notification date/time + written notice date
- Fax recipients within 24 hrs: ORC, AFC Licensing, DWIHN, Case Manager, Guardian, Home Manager (phone)
- Two signature lines (supervisor + reviewer)
- Admin-only: staff can flag an incident; admin fills and submits the formal report
- Storage: by month, by resident; admin dashboard shows open (unfiled) incidents

---

## 4. The product

**Group Home** is a workforce and operations platform for Adult Foster Care operators. It starts with the core of Homebase — scheduling, time clock, timesheets, time off — then grows into what general tools don't cover: residents, care logs, compliance.

- **First customer:** Precious AFC Home, Inc. — three Michigan homes: **Merritt**, **Dixie**, **Southfield**
- **Long-term:** multi-tenant SaaS for many AFC operators
- **Production software:** real staff data, later resident health information
- **Owner:** Baba — owner, primary developer, decision-maker

| | Homebase | Giv | Group Home |
|---|---|---|---|
| Focus | Hourly workforce | IDD / group home care | Workforce first, AFC second |
| Our approach | Copy patterns and UX | Borrow ideas, differentiate | Ship the base, layer AFC twists |

**Why the rebuild:** the old version had two overlapping shift systems, a cross-org leak in `homeAccess.ts`, a signup bypass, and no time zone handling.

### Tenancy

```
Org (an operator, e.g. Precious AFC Home)
 ├── Homes (Merritt, Dixie, Southfield) — each has its own time zone
 ├── Members (a user's role in this org: admin | staff, active | deactivated)
 │     └── primary home (schedulable at any home in the org)
 └── Everything else — always tagged with orgId
```

- **User** = a login. **Member** = that user's role in one org.
- **One org created per person** for now. Multiple locations = homes in one org. Joining other orgs via invite is fine.
- URLs scoped by slug: `/precious-afc/shifts`
- Org lifecycle: `pending` → `approved` (or `rejected` → resubmit) → can be `suspended`

### Roles
Admin and Staff only. Manager comes later.

---

## 5. Security rules (non-negotiable)

1. **Identity from the server only** — `getAuthUserId(ctx)`. Never trust `userId`, `role`, `orgId` or `actorId` from the client.
2. **One access layer** — all checks in `convex/lib/access.ts`. From Step 3, no org function uses raw `query`/`mutation` (ESLint-enforced).
3. **Ownership check on every fetch by ID** — `getOwned` → `NOT_FOUND` (not `FORBIDDEN`) for other orgs' docs.
4. **Validators everywhere** — args and returns. Return only what the screen needs.
5. **Role checks on the server** — hiding a button isn't security.
6. **Users table** — keep Convex Auth's index names; org data lives in `members`.
7. **Last-admin protection** — no org ever has zero active admins.
8. **Never look up users by email with `.unique()`** — same email can exist twice (password + Google) until verification is on.

### Error codes

`throw new ConvexError({ code, message })` — the client maps codes to friendly text.

| Code | When |
|---|---|
| `UNAUTHENTICATED` | not signed in |
| `FORBIDDEN` | not a member, deactivated, or wrong role |
| `ORG_INACTIVE` | org pending, rejected or suspended |
| `NOT_FOUND` | missing, or belongs to another org |
| `VALIDATION` | bad input |
| `CONFLICT` | duplicate slug, second org, last admin, overlapping shift |
| `EMAIL_UNVERIFIED` | action needs a verified email (Step 5: accepting an invite) |
| `RATE_LIMITED` | too many attempts; carries `retryAfter` (ms) |

---

## 6. Data rules

- **Time:** UTC milliseconds. Each home's IANA `timezone` decides display **and** "what day is it here" (schedule weeks, overnight shifts). **Exception (Step 9):** payroll days, workweeks and pay periods use one org payroll zone (default: oldest active home's zone, fixed after the first approval), because a workweek must be one fixed 168-hour block for staff who float between homes. Never compute day boundaries in UTC. Zone math via the dependency-free Intl helper in `convex/lib/localTime.ts` (Step 6).
- **Soft delete only:** homes `archivedAt`, members `status: "deactivated"`.
- **Audit log (Step 3+):** append-only, every org-data mutation writes a row, never passwords/tokens, six-year retention.
- **Indexes:** every org-owned table has `orgId` + `by_orgId`. Names include every field (`by_orgId_and_userId`). `.withIndex()`, never `.filter()` on a full table. Bound every list.
- **Fake data only** until the Convex BAA is signed. No resident names anywhere until Step 10.

### Data model by step

| Table | Step | Key fields | Indexes |
|---|---|---|---|
| `users` | — | name, firstName, lastName, email, image | Convex Auth's |
| `orgs` | 1 | name, slug, status, createdBy · reviewedBy?, reviewedAt?, reviewNote? (Step 4) | `by_slug` · `by_status` (Step 4) |
| `members` | 1 | orgId, userId, role, status · primaryHomeId? (Step 3) | `by_userId_and_status`, `by_orgId`, `by_orgId_and_userId` · `by_orgId_and_status` (Step 5.2) · `by_orgId_and_role_and_status` (Step 5) |
| `homes` | 3 | orgId, name, address?, timezone, archivedAt? | `by_orgId` |
| `auditLog` | 3 | orgId, actorId, action, table, docId, before?, after? | `by_orgId` |
| `platformAdmins` | 4 | userId | `by_userId` |
| `invites` | 5 | orgId, email (normalized), role, primaryHomeId?, firstName?, status (pending/accepted/revoked; expiry derived), tokenHash, expiresAt, invitedBy, lastSentAt, sendCount, acceptedAt?, acceptedBy?, revokedAt?, revokedBy? | `by_orgId`, `by_tokenHash`, `by_orgId_and_status`, `by_orgId_and_email_and_status` |
| `shifts` | 6 | orgId, homeId, memberId?, startsAt, endsAt, status, note?, publishedAt?, needsNewTime?, createdBy, updatedAt | `by_orgId_and_startsAt`, `by_homeId_and_startsAt`, `by_homeId_and_endsAt`, `by_memberId_and_startsAt` |
| `notifications` | 6 | orgId, memberId, kind, homeId?, weekDate?, startsAt?, endsAt?, readAt? (ids, dates and instants only — text rendered at read/send time) | `by_orgId`, `by_memberId`, `by_memberId_and_readAt` |
| `shiftRequests` | 6 | orgId, kind (claim\|drop), shiftId, requesterId, homeId, startsAt, endsAt, status (pending\|approved\|denied\|cancelled\|expired), closedBecause?, reason? (≤200, never emailed/audited), decidedBy?, decidedAt? | compound indexes starting with `orgId` (no literal `by_orgId`), plus by shift, requester and decidedAt; `shifts.by_orgId_and_status_and_memberId_and_startsAt` for open shifts |
| `availability` | 7 | orgId, memberId, timezone, versions[1..2]{effectiveFrom, ranges[]{weekday, startMin, endMin, kind}}, updatedBy, updatedAt | `by_orgId`, `by_memberId` |
| `timeOff` | 7 | orgId, memberId, startsAt, endsAt, reason?, status, decidedBy? | `by_orgId_and_status`, `by_memberId_and_startsAt` |
| `punches` | 8 | orgId, homeId, memberId, shiftId?, clockInAt, clockOutAt?, editedBy?, editNote? | `by_memberId_and_clockInAt`, `by_orgId_and_clockInAt`, `by_shiftId` |
| `timesheets` | 9 | orgId, memberId, periodStart, periodEnd, windowStartAt, periodEndAt, version, status (approved/reopened), frozen hours snapshot, approvedBy/At, reopen note? | `by_orgId_and_periodStart`, `by_memberId_and_status_and_periodEndAt` |
| `payrollSettings` | 9 | orgId, timezone, payPeriod rule history (≤24), workweek history | `by_orgId` |
| `noClockInReviews` | 9 | orgId, shiftId, memberId, shiftStartsAt, "didn't work" by/at | `by_orgId_and_shiftStartsAt` |
| `timesheetExports` | 9 | orgId, periodStart, format, draft?, by/at (no file stored) | `by_orgId_and_periodStart` |
| `residents` | 10a | orgId, homeId (current), status (current/moved_out/entered_in_error), firstName, lastName, preferredName?, dob, room?, dnrStatus, allergyStatus, allergies?, diet?, mobility?, mhwinId?, serviceType?, insuranceTypes? (type only), details? (admin-only), createdBy, updatedAt — no SSN/insurance IDs | `by_homeId_and_status_and_lastName`, `by_orgId_and_status`, `by_orgId_and_dob` |
| `residentStays` | 10a | orgId, residentId, homeId, admittedOn, admission, emergency?, dischargedOn?, discharge?, dischargeTo?, dischargeReason? (the register) | `by_residentId_and_admittedOn`, `by_homeId_and_admittedOn`, `by_orgId` |
| `residentContacts` | 10a | orgId, residentId, role, name, organization?, phone?, altPhone?, email?, address?, isEmergency, sortOrder, removedAt? | `by_residentId_and_removedAt`, `by_orgId` |
| `residentAccessLog` | 10a | orgId, memberId, sessionId, kind (list/profile/document_view/document_download/export), homeId?, residentId?, documentId? | `by_sessionId_and_kind_and_residentId`, `by_sessionId_and_kind_and_homeId`, `by_residentId`, `by_orgId`, `by_memberId` |
| `residentDocuments` | 10b | orgId, residentId, homeId, type (incl. dnrOrder / advanceDirective), title?, completedOn, storageId (never returned), contentType, size, staffCanView, replacesId?, uploadedBy, voidedAt?/By?/Reason? | `by_residentId_and_type_and_voidedAt_and_completedOn`, `by_residentId_and_staffCanView_and_voidedAt`, `by_residentId`, `by_storageId`, `by_orgId` |
| `residentWeights` | 10b | orgId, residentId, measuredOn, pounds, recordedBy, voidedAt?/By? | `by_residentId_and_voidedAt_and_measuredOn`, `by_orgId` |
| `residentPlans` | 11 | orgId, residentId, homeId, effectiveMonth, iposGoalsText, scCmName, serviceType, createdBy | `by_residentId`, `by_orgId_and_effectiveMonth` |
| `planObjectives` | 11 | orgId, planId, residentId, serviceCode, objectiveCode, description, shifts, defaultMinutes, isActive | `by_planId`, `by_residentId` |
| `dailyLogs` | 11 | orgId, homeId, residentId, planId, date, status, isLoa, supervisorMemberId?, supervisorSignedAt? | `by_residentId_and_date`, `by_orgId_and_date` |
| `logEntries` | 11 | orgId, logId, residentId, shift, serviceCode, objectiveCode, minutes, startTime, endTime, taskId, narrativeText, progressCode, authorMemberId | `by_logId`, `by_logId_and_shift` |
| `incidentReports` | 12 | orgId, homeId, residentId?, personType, date, location, description, actionsTaken, correctiveMeasures, notifications, status | `by_orgId`, `by_residentId` |

Only add a table when its step starts.

---

## 7. Design system

**Look:** Homebase-style layout — left rail, clean header, dense but friendly. Light default, dark toggle (account menu; also "System"), navy base. Tokens live in `src/app/globals.css`.

| Token | Light | Dark |
|---|---|---|
| background / foreground | `#F5F7FA` / `#13203A` | `#0B1526` / `#E6EBF3` |
| card, popover | `#FFFFFF` | `#12233F` |
| primary / -foreground | `#1F3A66` / `#FFFFFF` | `#8DB0EC` / `#0B1526` |
| secondary, muted | `#EEF1F6` | `#1A2B47` |
| muted-foreground | `#5B6880` | `#9AA7BD` |
| accent / -foreground | `#E8EEF8` / `#1F3A66` | `#1F3559` / `#E6EBF3` |
| destructive | `#B91C1C` | `#F87171` |
| border, input | `#E2E7EF` | `#22365A` |
| ring | `#1F3A66` | `#8DB0EC` |
| sidebar / -foreground | `#12233F` / `#B8C3D6` | `#0E1C33` / `#9AA7BD` |
| sidebar-accent / -border | `#1F3559` | `#1A2B47` |
| success / warning | `#15803D` / `#B45309` | `#4ADE80` / `#FBBF24` |
| sidebar-primary / -foreground | `#8DB0EC` / `#12233F` | `#8DB0EC` / `#12233F` |
| sidebar-ring | `#8DB0EC` | `#8DB0EC` |

**Rules**
- **Tokens only** — `bg-primary`, `text-muted-foreground`. Never hex or `text-blue-600`.
- **Color is earned** — navy = actions/brand, green = done/clocked in, amber = warning/late, red = urgent. Nothing else.
- Status badges are semantic only.
- Plus Jakarta Sans, 13–14px body, ~20px semibold titles.
- `rounded-md` / `rounded-lg`, never `rounded-2xl`. Flat — no gradients, no heavy shadows.
- Every screen: loading, empty, error, success states. Works at 375px.

**Navigation**

| Rail | Admin | Staff | Contents |
|---|---|---|---|
| Dash | ✓ | ✓ | Admin: who's on, open shifts, requests. Staff: next shift, clock in. |
| Shifts | ✓ | ✓ | Admin: week builder, publish. Staff: my shifts, open shifts. |
| Time | ✓ | ✓ | Admin: timesheets, missed clock-outs. Staff: clock in/out, hours. |
| Residents | ✓ | ✓ | By home |
| Team | ✓ | — | Members, invites, roles |
| Settings | ✓ | ✓ | Admin: org, homes. Everyone: profile. Theme lives in the account menu. |

Header: page title + home switcher.

### Homebase behaviors to copy
- Draft → publish in one action, notifies staff
- Open shifts can be claimed; trades/drops go through admin
- Who's working now is one glance from Dash
- Clock in is the biggest button during a shift
- Timesheets show scheduled vs actual, edits tracked
- Notifications: email + in-app (no SMS)

---

## 8. Tech stack and layout

| Layer | Choice |
|---|---|
| Framework | Next.js 16.3.8, App Router, Turbopack — **read `node_modules/next/dist/docs/`** |
| UI | React 19, Tailwind v4, shadcn/ui on Base UI (base-nova), lucide-react, Plus Jakarta Sans |
| Backend | Convex — **read `convex/_generated/ai/guidelines.md`** |
| Auth | Convex Auth (Password, Google) |
| Planned | Resend (Step 4), convex-helpers + convex-test + Vitest (Step 3) |
| Package manager | bun |
| Convex dev deployment | `unique-bandicoot-232` |

**Pattern:** each feature = `src/features/<name>/` (`api/` hooks + `components/`) + `convex/<name>.ts`. Pages in `app/` stay thin. Components call hooks, never `useQuery(api…)` directly.

```
src/app/  auth/  onboarding/  invite/[token]/  admin/  [orgSlug]/{dash,shifts,time,residents,team,settings}
src/features/  auth/ orgs/ homes/ team/ shifts/ time/ residents/
src/components/  ui/ (shadcn only)  shell/ (rail, header, home switcher)
convex/lib/  access.ts  audit.ts  errors.ts  timezones.ts
convex/  orgs  homes  members  invites  platform  shifts  shiftRequests  availability  timeOff  punches  timesheets  residents  logs  crons
```

**Conventions:** kebab-case files, PascalCase components, camelCase Convex verbs (`create`, `list`, `setRole`). No dead code. Forms disable while submitting and show errors inline.

---

## 9. Compliance

- **PHI** = resident data. Treat the whole app as sensitive.
- **BAAs before real resident data:** Convex (Professional+), Resend, any vendor touching PHI.
- Michigan: LARA licensing, DWIHN standards; keep data FHIR R4-friendly.
- HIPAA status and legal questions → a real lawyer.

---

## 10. Open questions

- Shift trades: admin approval or auto between staff? *(default: admin approval)*
- GPS check on clock-in? *(default: none)*
- Clock-in window length?
- Pay periods: weekly, biweekly, semimonthly?
- Platform admins besides Baba?
- Next app hosting (Vercel?) and whether it needs a BAA
- Email sending domain (Resend) — decides `SITE_URL` with hosting; Resend test mode until then
- Can rejected orgs resubmit forever?
- Does Michigan LARA require awake overnight staff / minimum ratios? (affects future coverage rules)

---

## 11. Decisions log

| Date | Decision |
|---|---|
| — | Homebase-style workforce base first, AFC features after |
| — | Multi-tenant from day one: org → homes → members |
| — | Next.js 16 + Convex + Convex Auth, fresh repo |
| — | Admin and Staff roles only for now |
| — | Staff have a primary home but are schedulable anywhere in the org |
| — | Staff see all residents, grouped by home |
| — | Free-form shifts, no AM/PM/Overnight enum; no daily shift gate |
| — | Wages not stored in the base system |
| — | Notifications: email + in-app |
| — | Web first, mobile-friendly; native later |
| — | Create-org signup with platform-admin approval; self-serve later behind a flag |
| — | Navy base, light default + dark mode |
| Oct 11, 2026 | One created org per person for now |
| Oct 11, 2026 | Daily logs moved after residents (Step 11) — they're PHI |
| Oct 11, 2026 | Index names include every field (`by_orgId_and_userId`) |
| Oct 11, 2026 | `/` goes to your org until Step 4, then a picker |
| Oct 11, 2026 | Commit directly on `develop`; `.claude/` never tracked; `PLAN.md` is committed |
| Oct 11, 2026 | Team: backend-demon, frontend-god, senior-architect (review) |
| Oct 11, 2026 | Product name is "Home" for now |
| Oct 11, 2026 | Shared error mapper lives in `src/lib/errors.ts` (used by every feature) |
| Oct 11, 2026 | Claude never commits — Baba commits (or says "commit") |
| Oct 11, 2026 | Dark mode via `next-themes`; sidebar accent + ring `#8DB0EC` (fg `#12233F`) in both themes |
| Oct 11, 2026 | Light is the default theme; "System" is opt-in from the account menu |
| Oct 11, 2026 | Dash lives at `/[orgSlug]/dash`; `/[orgSlug]` redirects there (temporary redirect — landing may vary by role later) |
| Oct 11, 2026 | Phones get a bottom tab bar (≤5 tabs); Settings moves into the account menu on phones |
| Oct 11, 2026 | Theme control lives in the account menu, not Settings |
| Oct 11, 2026 | Empty states have no action buttons until the thing they'd link to exists |
| Oct 23, 2026 | Daily logs = DWIHN Daily Progress Note (one per resident per calendar day, not per shift) |
| Oct 23, 2026 | Monthly resident plan (`residentPlans`) is the template; admin sets up at intake, prompted to update or reuse each month |
| Oct 23, 2026 | Full C1-C11 / P1-P7 grid always rendered; inactive rows greyed; no per-log picking |
| Oct 23, 2026 | Each objective assigned to specific shifts (AM/PM/MN) in the plan; staff only see their shift's rows |
| Oct 23, 2026 | Default minutes preloaded from plan; staff adjusts if needed |
| Oct 23, 2026 | Narrative text per entry (per objective per shift); structured for PDF export |
| Oct 23, 2026 | Task ID is per entry, not per shift |
| Oct 23, 2026 | Progress code (IP/DP/SP) per entry |
| Oct 23, 2026 | Daily logs use lazy creation — materialize on first staff touch, pre-populated from plan |
| Oct 23, 2026 | Multiple staff can fill the same daily log (AM / PM / MN staff each see prior entries) |
| Oct 23, 2026 | LOA days: staff marks isLoa = true and submits; that is the day's record |
| Oct 23, 2026 | Admin missing-log dashboard for compliance visibility (gaps show red by end of day) |
| Oct 23, 2026 | Admin reviews and signs off on completed daily log |
| Oct 23, 2026 | MHWIN ID lives on resident profile; SC/CM name on the monthly plan |
| Oct 23, 2026 | Incident reports (BCAL-4607) = Step 12, separate from daily logs |
| Oct 23, 2026 | Monthly PDF export per resident for case managers and inspections (data model structured for it) |
| Nov 14, 2026 | Steps 4 and 5 reordered: approval gate (Step 4) ships before invites (Step 5) — approval required before staff can be invited |
| Nov 14, 2026 | Onboarding flow: create org → pending → Baba approves → `/onboarding/home` (first home) → Dash. Approval comes before home creation. |
| Nov 14, 2026 | Home switcher: no "All homes" option for now — one home at a time for all roles |
| Nov 14, 2026 | Default timezone for new homes: `"America/Detroit"` |
| Nov 14, 2026 | Archived home in switcher: silent fallback to first active home (no toast) |
| Nov 14, 2026 | Audit log retention: monthly cron, 6-year window |
| Nov 14, 2026 | `auditLog.actorId` is `Id<"members">` not `Id<"users">` (see docs/adr/0003) |
| Nov 14, 2026 | `getOwned` returns NOT_FOUND (not FORBIDDEN) for other-org docs — avoids ID probing (see docs/adr/0001) |
| Nov 14, 2026 | `orgId` supplied by client, consumed and verified by wrapper (see docs/adr/0002) |
| Nov 14, 2026 | `homes.get` returns active homes only (NOT_FOUND for archived) — `archivedAt` dropped from return shape; a future archived-view gets its own `adminQuery` |
| Nov 14, 2026 | `localDateString` / `startOfLocalDay` deferred to Step 6 — Step 3 uses only `canonicalizeTimezone`; week/day boundaries designed with DST tests in Step 6 |
| Nov 14, 2026 | `setPrimaryHome` admin-only — staff cannot set their own preferred home for now |
| Dec 12, 2026 | Platform review actions (approve/reject/suspend/reinstate) audited in a separate `platformAuditLog` table (`actorId: Id<"platformAdmins">`, `by_orgId`) — keeps ADR 0003 intact and keeps platform actions out of org-visible audit |
| Dec 12, 2026 | Suspension is reversible via a separate `reinstateOrg` (suspended → approved), distinct from first-time approval |
| Dec 20, 2026 | Settings → Homes is a sub-page (`/[orgSlug]/settings/homes`, admin only); add/edit in a dialog, archive via confirm dialog |
| Dec 20, 2026 | Home switcher: selection per device in localStorage keyed by `memberId` (shared house tablets), syncs across tabs; order = saved → primary home → first active alphabetically; hidden when no homes |
| Dec 20, 2026 | Time zone picker: native select of 8 US zones, `America/Detroit` first; a saved zone outside the list is kept as an extra option |
| Dec 20, 2026 | Org picker for multi-org users moves to Step 5 (needs invites); until then `/` routes to the first membership. Supersedes the Oct 11 "then a picker" row |
| Dec 20, 2026 | Step 5: upgrade `@convex-dev/auth` 0.0.96 → 0.0.100 **before** enabling email verification (fixes OTP not bound to email — 0.0.97 — and Password sign-up overwriting a Google user's profile — 0.0.100); add regression tests. v2 migration is separate/later (see docs/step-5-phase0-research.md) |
| Dec 20, 2026 | Email verification + password reset: 8-digit OTP codes, 15-min TTL (not magic links); existing unverified users verify at next sign-in and when accepting an invite |
| Dec 20, 2026 | Invites expire after 7 days; email only (no "copy link") for now; resend issues a new token |
| Dec 20, 2026 | Emails normalized to lowercase from now on; dev test accounts and duplicate users may be deleted before verification goes live |
| Dec 20, 2026 | Inviting an existing active member → `CONFLICT`; one email may hold pending invites in several orgs |
| Dec 20, 2026 | New error code `EMAIL_UNVERIFIED` (client prompts "verify your email") |
| Dec 20, 2026 | Email via `@convex-dev/resend` (pin 0.2.10 while on convex 1.46) + hourly cleanup cron for stored bodies; Resend webhooks (bounces) later |
| Dec 20, 2026 | Rule: **no resident data / PHI in any email, ever** — Resend won't sign a BAA |
| Dec 20, 2026 | Sending domain + app hosting (`SITE_URL`) still open — Resend test mode until decided |
| Dec 20, 2026 | Re-inviting an email with a pending invite → `CONFLICT` "already invited, use Resend" |
| Dec 20, 2026 | Admins get a direct "Reactivate" for deactivated members (keeps previous role + primary home); re-invite also reactivates |
| Dec 20, 2026 | An admin may demote or deactivate themselves while another active admin exists; the last admin can't |
| Dec 20, 2026 | Anyone with an active membership (staff included) can't create an org; to start their own they use a separate account (different email — same email links to the same user) |
| Dec 20, 2026 | Org picker remembers the last org per device; switching lives in the account menu |
| Dec 20, 2026 | Invite whose primary home was archived before accept → primary home cleared at accept |
| Dec 20, 2026 | Dev-only invite-link logging behind an env flag (default off, refused on prod) until a sending domain is verified; production keeps "token only in the email" |
| Dec 20, 2026 | A user whose only membership is deactivated sees an "access ended" screen (with a small "Create an organization" link), not onboarding |
| Dec 20, 2026 | Primary home required on staff invites (org has homes by then); optional for admin invites |
| Dec 20, 2026 | Team page: Active / Deactivated tabs; pending invites on Active; Reactivate on Deactivated; list capped at 500 (paging → Later) |
| Dec 20, 2026 | Invites sent by an admin stay valid after that admin is deactivated (the invite belongs to the org) |
| Dec 20, 2026 | Invites are bound to the invited email: whoever is signed in with that verified email joins the org with the invite's role; roles in other orgs are irrelevant |
| Dec 20, 2026 | Invite form offers Staff or Admin; role can also be changed later on the Team page |
| Dec 20, 2026 | Joining another org by invite is always allowed (for now); only *creating* an org is blocked for existing members |
| Dec 20, 2026 | 5.0 review: new error code `RATE_LIMITED` (+ `retryAfter` ms) for every rate limit, auth and invites |
| Dec 20, 2026 | Code requests (reset, resend verification) limited 5/hour per email before a code is created, so spam can't keep cancelling a victim's live code; auth sends 10/hour per email + 100/hour global cap |
| Dec 20, 2026 | Accepted: account existence still leaks via sign-up, code resend and timing; the library's 10-wrong-codes lockout (1h targeted denial) can't be fixed in v1 |
| Dec 20, 2026 | Root tsconfig `target` → ES2020 (type-checking only) |
| Dec 20, 2026 | 5.0 backend and its screens land in **one** commit (verification breaks the old sign-in/sign-up screens) |
| Dec 20, 2026 | Invite page never shows the full email to signed-out visitors: masked hint ("use the address this invite was sent to") + soft mismatch warning on sign-up; full email only to a signed-in viewer whose email matches |
| Dec 20, 2026 | Accepted risk: raw invite link sits in the Resend component's stored body up to ~2h (a token alone can't join — accept needs the matching verified email) |
| Dec 20, 2026 | Google sign-in refused when Google reports the email unverified (keeps `emailVerificationTime` tied to the current email) |
| Dec 20, 2026 | Deactivated inviter → emails/preview say "An admin" instead of their name |
| Dec 20, 2026 | Invite sends stay 30/hour per org (resends included); revisit at launch |
| Dec 20, 2026 | `getErrorField` also routes `NOT_FOUND` fields (e.g. a home deleted while the invite form was open) |
| Dec 20, 2026 | Invite link functions (`preview`, `accept`) live in `convex/inviteLinks.ts` so the raw-builder lint exception covers only them |
| Dec 20, 2026 | Demoting an admin to staff with no primary home is allowed; the Team UI then prompts to set one (switcher falls back to the first active home) |
| Dec 20, 2026 | Reactivate with a pending invite of a different role is allowed; the UI warns first that the pending invite will be revoked (revoke is audited with `reactivatedMemberId`) |
| Dec 20, 2026 | Accepted risk: Google sign-in from an invite puts `redirectTo=/invite/<token>` in the Convex `/api/auth/signin/google` URL and a redirectTo cookie (may appear in Convex request logs); a token alone can't join |
| Dec 20, 2026 | Wrong-state member transitions (setRole, deactivate, reactivate, setPrimaryHome on a deactivated member) return `CONFLICT`; `members.list` omits `userId` (`isSelf` covers "You") |
| Dec 20, 2026 | Admins may set a staff member to "No primary home" from the Team page (consistent with demote-without-home); the UI shows a hint |
| Dec 21, 2026 | Step 6 zone math: small dependency-free `Intl.DateTimeFormat` helper (no Luxon, no Temporal — Temporal is absent in convex-test/Node 22); research vectors become `localTime` tests |
| Dec 21, 2026 | Week start day is an org setting, default Sunday (match Precious AFC's pay period) |
| Dec 21, 2026 | Edits to a published shift go live immediately, with a "notify staff?" checkbox (no held "unpublished changes" state in v1) |
| Dec 21, 2026 | Nonexistent local times (spring-forward gap) → `VALIDATION`; repeated hour (fall-back) resolves to the first occurrence |
| Dec 21, 2026 | ~~Maximum shift length 7 days~~ → superseded below by 4 days |
| Dec 21, 2026 | Open-shift claims need admin approval by default |
| Dec 21, 2026 | 6c ships claim and drop first; swaps only if time allows |
| Dec 21, 2026 | Copy-week conflicts become open draft shifts; never silently overwrite |
| Dec 21, 2026 | Email: publish digest per affected staff + edits/removals to published shifts starting within 7 days; everything else in-app (`notifications` table); web push later; no PHI in email |
| Dec 21, 2026 | Cross-org double-booking of one person is ignored in v1 |
| Dec 21, 2026 | `users.current` returns the caller's own `userId`, used only as a client-side device-storage key (never sent back as an argument); `members.list` still omits it |
| Dec 21, 2026 | Org picker: one org → straight there; several → last org on this device (per person) if still a membership, else the picker; a last org that isn't approved routes to its own status screen; "Switch organization" → `/?pick=1` |
| Dec 21, 2026 | `/onboarding/home?org=<slug>` validated against approved admin memberships; falls back to the single qualifying org only when no slug is given |
| Dec 21, 2026 | **Product rule (all features):** easy and convincing by default — fewest fields/decisions, sensible defaults — with the complex case still possible behind progressive disclosure ("More options"); never remove the advanced path |
| Dec 21, 2026 | Suspended last org still routes to its own status screen (with Switch organization) |
| Dec 21, 2026 | Copy last week into a non-empty week: warn with the count, then copy; clashing copies become open drafts |
| Dec 21, 2026 | A copied shift landing on a spring-forward gap time becomes an open draft reported as "needs a new time" |
| Dec 21, 2026 | Staff see coworkers' published shifts at the home they're viewing only; open shifts at every home in the org, labelled by home |
| Dec 21, 2026 | Deactivating a member turns their future shifts into open shifts (reported, audited) |
| Dec 21, 2026 | Archiving a home is blocked while it has future shifts |
| Dec 21, 2026 | Admins may edit/delete started or past shifts (audited); staff can't claim/drop once a shift starts |
| Dec 21, 2026 | Shift notes carry a "no resident information" hint and are never included in emails |
| Dec 21, 2026 | Maximum shift length **4 days** (Baba, 6a review; supersedes 7 days) — measured as "ends no later than the same wall time 4 local days later", so a stay across a clock change isn't refused; overlap look-back is 5 days |
| Dec 21, 2026 | Changing a home's time zone keeps shifts at the same instants (their wall times move), as When I Work and Sling do; the UI warns before saving |
| Dec 21, 2026 | Admin week-grid rows: this home's active primary members, then active members with no primary home, then anyone else on a shift that week |
| Dec 21, 2026 | Deactivation never fails on schedule size: access ends immediately, future shifts open in batches (rest via a scheduled internal mutation) |
| Dec 21, 2026 | Admins may edit a deactivated member's past/started shift without unassigning them, as long as it doesn't move into the future |
| Dec 21, 2026 | Copy last week: preview shows source/target counts; the copy carries the confirmed target count so a double-click or stale confirm is refused |
| Dec 21, 2026 | Week grid: multi-day shifts are chips on their start day with "All day"/"Until 7a" markers on later days (not spanning bars); drafts are dashed; Back steps through weeks; new shifts default to 7:00 AM–3:00 PM (templates later) |
| Dec 21, 2026 | Shift person picker offers every active member, grouped "At this home" / "Other homes" (covering from another home is normal) |
| Dec 22, 2026 | Publish: preview ("Publish 21 shifts? 8 people will be notified") then publish with the confirmed draft count (stale confirm/double-click → `CONFLICT`); needs-new-time drafts are skipped; a repeat confirm is refused (nothing is ever published twice); one audit row per shift |
| Dec 22, 2026 | Publishing a past week publishes silently — only shifts that haven't ended notify anyone; no notices for the admin's own edits, note-only edits, drafts or ended shifts |
| Dec 22, 2026 | Edits to published shifts always create an in-app notice; the checkbox is "Email staff about this change" (shown only when the shift starts within 7 days, rolling from now) |
| Dec 22, 2026 | Publish digest lists the person's upcoming published shifts at that home that week (no 7-day window); email and notification links open My shifts (`/<slug>/my-shifts?week=…`), which covers every home |
| Dec 22, 2026 | Notification rows keep times (not `shiftId`) so removed/reassigned shifts still read correctly; marking read is the person's own inbox state and writes no audit row (exception to §6 "every write audited") |
| Dec 22, 2026 | Schedule emails: verified addresses only, member still active and org approved at send time; 20/h per person, 300/h per org (revisit at launch) |
| Dec 22, 2026 | Staff nav: one "Shifts" tab that opens on My shifts, with a link to the home's week; open shifts (6c) sit one tap from My shifts. Admins: "Shifts" is the home grid; My shifts is in the rail and the account menu (5-tab max) |
| Dec 22, 2026 | "Email <name> about this change" shows above Save only when an email would actually go out (supersedes §9a "More options" placement); the UI always sends an explicit notify value |
| Dec 22, 2026 | Notification badge clears on clicking a notice or "Mark all as read", not on opening the bell |
| Dec 22, 2026 | Step 7 availability: hourly free ranges per weekday (overnight allowed, "Add hours" for more, "All day" one tap); no approval, audited; admins can edit; stored as wall-clock minutes in the primary home's zone |
| Dec 22, 2026 | Availability can be changed from a future date ("from Jan 5 …"); editing applies now by default, "Starts on" behind More options |
| Dec 22, 2026 | Not being scheduled is not time off — nothing is recorded for unscheduled days. Time off is a separate, basic request (whole days by default, hours behind More options; max 60 days; no types/blackouts/caps) |
| Dec 22, 2026 | Scheduling warns, never blocks, on unavailable times or approved time off ("Assign anyway"); approving time off opens the person's overlapping shifts ("Keep assigned" behind More options); staff can't claim open shifts during their own approved time off |
| Dec 22, 2026 | Admins get one Requests inbox (shift claims/drops + time off); emailed on new time-off requests (no note text); approve dialog warns if a home would have no staff on duty |
| Dec 22, 2026 | 6c requests: a pending request still waiting when its shift starts is closed as expired (a drop's requester is told they're still on the shift); admin edits settle requests (direct assign approves the assignee's claim and denies the others, opening approves the drop, time/home change or removal cancels) and people whose request was closed are told in-app |
| Dec 22, 2026 | Request emails only when someone's schedule changes or they must still show up (claim approved, drop approved, drop denied); a denied claim is in-app only. Admins get an in-app notice for new drops starting within 7 days. Caps: 20 pending per person, 50 claims per shift |
| Dec 22, 2026 | Open shifts for staff are an upcoming list across all homes (not by week), each marked "You're working then" when it clashes |
| Dec 22, 2026 | Step 7: admins can't enter pre-approved time off in v1; a time-off request may carry a short optional note (behind More options, admins only, never emailed); availability is picked in whole and half hours (server accepts 15-minute steps) |
| Dec 22, 2026 | Availability form adds "Copy to other days" (Weekdays / Every day); no read-only view for deactivated members (server refuses edits); availability lives at `/<slug>/my-shifts/availability`; staff see request answers ("Your requests") on My shifts too; admin Requests page is `/<slug>/dash/requests` |
| Dec 22, 2026 | An admin can cancel approved time off once it has started but not after it has ended ("It's already over") — keeps history timesheets will rely on |
| Dec 22, 2026 | Time-off note hint: "Only admins see this. Don't include medical details or resident information." |
| Dec 22, 2026 | Step 8 clock-in window: 15 min before the shift; late always allowed (tagged "Late"); pay uses actual punch times, no rounding (hours exported to 2 decimals) |
| Dec 22, 2026 | Clock in without a shift is allowed behind "Not on the schedule? Clock in anyway" (pick the home), tagged "Unscheduled" for admin review |
| Dec 22, 2026 | No breaks in v1 — all punched time is paid (no MI adult break rule; lone staff aren't completely relieved) |
| Dec 22, 2026 | Missed clock-out is flagged, never auto-closed: at shift end + 30 min (12 h after clock-in if no shift) notify the person (in-app + email) and admins (in-app, amber on Dash); staff answer "When did you leave?" via the Requests inbox; Step 9 won't approve a period with open punches |
| Dec 22, 2026 | No GPS / IP / photo checks in v1; no kiosk/PIN mode — everyone signs in as themselves ("Clocking in as Jane D. · Not you? Sign out") |
| Dec 22, 2026 | Admin punch edits need a note (≤200, no resident info; admins only, never in audit or email); staff are told in-app, not by email; staff can "Ask for a fix" (behind More options) via the Requests inbox but never edit punches |
| Dec 22, 2026 | Punches are voided, never deleted, and kept ≥3 years (MI R 408.702 / MCL 408.479; FLSA 29 CFR 516); a shift with punches can't be deleted, reassigned or moved to another home (time edits allowed) |
| Dec 22, 2026 | Sleep time is not deducted in the app — ask Precious AFC's payroll provider about 24h+ shifts under a sleep agreement; also ask about pay period and the "8 and 80" overtime option (Step 9) |
| Dec 22, 2026 | "Late" = first clock-in on a shift 5+ min after its start (computed, never stored; information only, no pay effect) |
| Dec 22, 2026 | "I forgot to clock in": the admin adds the punch ("Use scheduled times"); Step 9 timesheet review lists published shifts with no clock-in |
| Dec 22, 2026 | A missed clock-out stays in an admin's review list until an admin acts on it, however it was closed; Step 9 won't approve a period with unreviewed punches |
| Dec 22, 2026 | Step 9: pay period is a per-org setting (weekly, every 2 weeks, twice a month 1st–15th / 16th–end, monthly); Precious AFC uses twice a month. Export offers a basic spreadsheet (CSV) by default plus provider presets and a printable summary |
| Dec 22, 2026 | Payroll uses one org payroll zone (default oldest active home's zone; fixed after the first approval) for days, workweeks and pay periods; approval locks the hours by time range (period + its first workweek); no in-order approval rule |
| Dec 22, 2026 | Step 9 defaults (Baba): overtime = over 40 h per 7-day workweek, no 8-and-80 in v1; workweek starts on the existing org week-start day (Sunday); hours split at midnight; hours only, no wages (per-home split behind More options) |
| Dec 22, 2026 | Shifts with no clock-in must be settled ("Add clock-in" or "Didn't work") before approving; approve per person or "Approve all" once nothing blocks; only after the period ends; no staff sign-off in v1 |
| Dec 22, 2026 | Approval locks that person's hours for the period; Reopen needs a note and keeps the old version; approved timesheets kept forever as frozen copies |
| Dec 22, 2026 | Export: approved hours only (marked draft behind More options), one row per person per period (per-day / per-home behind More options), 2 decimals, no rounding before export; optional admin-only Payroll ID for provider presets |
| Dec 22, 2026 | Go-live: the first period's note explains hours before go-live aren't included; recommend Precious AFC starts clocking in on a Sunday (workweek start) |
| Dec 22, 2026 | Step 10 defaults (Baba): treat Precious AFC as a HIPAA covered entity (lawyer confirms); no Vercel BAA — PHI never touches Vercel (no resident data in URLs or server-side reads); Convex Professional + BAA signed before any real resident; PHI never emailed (Resend can't sign a BAA) |
| Dec 22, 2026 | Residents: staff see all residents read-only (face sheet + contacts), documents admin-only unless "Staff can view"; no SSN or insurance ID numbers (insurance type only); minimal monthly weight with a due flag; no MAR in v1; resident notes are Step 11 |
| Dec 22, 2026 | Security: server session ends after 12 h unused; Residents screens lock after 15 min idle; no MFA in v1 (encourage Google 2-Step); log every resident profile view and document view/download, admins see "Recent access", kept 6 years |
| Dec 22, 2026 | Daily backups + restore drill before launch + monthly offsite copy; operator exit = full export, 30-day grace, then permanent deletion (the one hard-delete exception); residents move between homes as one record with history (admin only); no inspector logins; current residents typed in by admins after the BAA (no bulk import) |
| Dec 22, 2026 | Step 10 review outcomes: a home move restarts the assessment plan + care agreement; session = 12 h unused (server) + client idle sign-out shared across tabs, 7-day total cap; only the DNR order document type is staff-visible by default (advance directives admin-only); no resident ids in URLs or names in page titles; operator-exit machinery deferred until an operator gives notice or a second org signs |
| Dec 12, 2026 | Org status machine: pending→approved/rejected · rejected→approved (platform) · rejected→pending (org admin `resubmit`) · approved→suspended · suspended→approved (`reinstate`); everything else `CONFLICT` |
| Dec 23, 2026 | Step 8 click-through passed; committed `bce0e6d` together with Steps 9/10 work in progress (Baba: "commit them") |
| Dec 23, 2026 | Max pace continues through Steps 11 and 12 (Baba: "let's attack 11 and 12 as well") |
| Dec 23, 2026 | Step 11 + Step 12: Baba took the defaults on all 14 + 14 research questions (see each research doc's "Questions for Baba") |
| Dec 23, 2026 | **Configurable, not one-size (Baba):** where operators differ (form presets per funder, shift times and day boundary, signature method, send method, notification recipients, event categories, retention), build per-org/per-home settings with a default preset matching Precious AFC/DWIHN/LARA, and turn edge cases into explicit options. Applies to Steps 11–12 and later features |
| Dec 23, 2026 | Step 11 signing (Baba): until DWIHN confirms e-signatures in writing, the paper note stays the record of truth and the app runs alongside with e-signatures; DWIHN yes → app becomes official, no → "paper" mode (daily print signed at the home); per-entry dual signing deferred |
| Dec 23, 2026 | Step 11/12 design questions — **recommended defaults applied, awaiting Baba's confirmation**: notes live inside Residents + a Dash card; staff read/write 7 days back; admins may review their own notes (marked on the print); Step 12 Q1–Q7 as recommended, with resident sex and "needs notice to leave" stored on the resident |
| Dec 23, 2026 | Go-live requirements tracked in `docs/go-live-checklist.md` (partners, legal, vendors, ops, code) |
| Dec 24, 2026 | Step 10c CSP: enforced, nonce-based, set per request in `src/proxy.ts` (builder `src/lib/csp.ts`). Scripts = `'self'` + nonce + `'strict-dynamic'` (dev adds `'unsafe-eval'`). `style-src` keeps `'unsafe-inline'` with **no** nonce: Base UI renders `style=""` attributes, which nonces don't cover, and a nonce would switch `'unsafe-inline'` off. connect-src names the exact Convex cloud/wss/site origins; production refuses to build or serve without `NEXT_PUBLIC_CONVEX_URL` + `NEXT_PUBLIC_CONVEX_SITE_URL` (wildcards dev only). Every page is dynamic and `Cache-Control: no-store` |

---

## 12. Deferred fixes

Findings from reviews, parked under the step that fixes them.

**Review with Baba at the end (before go-live)**
- [ ] Password rules: today 8+ chars with upper/lower/number; NIST SP 800-63B-4 says 15+ (or 12) with no composition rules. Baba: keep as is for now, review with the other end-of-build changes

**Step 1**
- [x] Sign-in/sign-up toggle is `<span onClick>` — not keyboard reachable → `<button type="button">`
- [x] `String(err.data)` in `sign-up-card.tsx` → shared error mapper (keep handling plain-string auth errors)

**Step 2**
- [x] Sidebar tokens: `--sidebar-primary: #8DB0EC` / fg `#12233F`, `--sidebar-ring: #8DB0EC` → recorded in §7
- [x] `md:w-[550px]` on auth screen → `max-w-md`
- [x] Spinner in user-button → skeleton
- [ ] Dark mode: card `#12233F` vs auth background — now `bg-background` `#0B1526` (better, still close; card outline separates it) — **Baba judges by eye**
- [x] `shadow-lg` in `components/ui/dropdown-menu.tsx`
- [x] `src/lib/errors.ts` imports `AppErrorData` from `convex/lib/errors.ts`

**Step 3** (from Step 2 final review)
- [x] Decide home-switcher storage before building: home NOT in the URL; `CurrentHomeProvider` inside `CurrentOrgProvider`, reads `homes.list` via `orgQuery`, selection in localStorage keyed by `orgId`, defaults to `members.primaryHomeId`. Decide on admin "All homes".
- [x] Switcher slot in `app-header.tsx` **and** a placeholder in the shared `HeaderFrame` skeleton (no layout shift)
- [x] Add `src/app/[orgSlug]/error.tsx` once real org queries land (keeps the rail on page errors)
- [x] Header titles for sub-pages (e.g. Settings → Homes); today the title comes from the top-level nav item only
- [x] Admin Dash empty state gets an "Add your first home" action

- [x] Dash "Add your first home" action (Step 3) replaced by Step 4's `FirstHomeGate` redirect for zero-home admins

**Step 4**
- [x] `resolveSlug` must never return `null` for an org that `myMemberships` still lists — otherwise `/` ↔ `/x/dash` redirect loop. The tagged result avoids it; keep it explicit. *(verified by senior-architect, Dec 12)*
- [x] `CurrentOrgProvider` must narrow `resolveSlug` to `kind: "active"` and route `inactive` to the pending screen — fixes the current tsc errors in `app-shell.tsx` / `section-empty.tsx`; must land in the same commit as the backend
- [x] `/admin/orgs` guarded by `platform.viewer` (UI routing only — server guard stays in `platformAdminQuery`/`Mutation`)

**Later** (from Step 4 review)
- [ ] `platform.listOrgs` caps at `take(100)` — switch to `.paginate()` once orgs exceed ~100; at the same time make the pending queue oldest-first (FIFO) instead of `order("desc")`
- [ ] Slug not editable on resubmit (only the name is) — fine for now since the slug is the org's URL; revisit later (Baba, Dec 20)
- [ ] Access-ended screen sign-out shows a blank moment before `/auth` (fold into the `useSessionEndedRedirect` work)
- [ ] Support contact for the suspended-org screen (copy says "Contact the Home team"; no email/link yet) — after core features (Baba, Dec 20)
- [ ] Platform admin revoke must be a soft-delete (`revokedAt`), never a hard delete — `orgs.reviewedBy` and `platformAuditLog.actorId` reference it

**Step 5**
- [ ] Account linking: password + Google with the same email = two users. Solved by email verification before invites.
- [x] **Skeleton hangs if client auth is lost** (refresh token expires/revoked with tab open): in `CurrentOrgProvider`, when `useConvexAuth()` is not loading and not authenticated → `router.replace("/auth")`. Do with the `redirectTo` work below.
- [x] `team.list` must be an `adminQuery` — `AdminOnly` is UI only, never the guard *(done in 5.2 backend)*
- [x] `/onboarding/home` picks the *first* approved admin org — once a user can admin two orgs, pass `?org=<slug>` and validate it against memberships *(done in 5.3)*
- [x] **Deep links lost at sign-in:** proxy sends to `/auth`, sign-in goes to `/`, so `/invite/[token]` would lose the token. Proxy adds `?redirectTo=<path>`; sign-in follows it **only** for relative paths starting with `/` and not `//` (no open redirect).
- [ ] Sign-up errors: `convex/auth.ts` throws plain-string `ConvexError`s for name/password checks (no `code`/`field`) → move to `appError` with `field` so the sign-up form highlights fields (deferred by Baba, Dec 20)
- [x] 5.1: proxy matcher skips any path containing a dot → invite tokens are base64url (no `.`); make `/invite/[token]` a public route (research §5.2.6)
- [ ] 5.0 UI nice-to-haves (review, Dec 20): code field `readOnly` + `aria-busy` instead of `disabled` if iOS drops the keyboard (check on a phone); "Send a new code" / "Use a different email" tap areas overlap ~8px; "Use a different email" after sign-up loses typed names; reset card hint "Signed up with Google? Use Continue with Google"; site-wide `Referrer-Policy` header; `useSessionEndedRedirect` hook for `/`, `/onboarding/*`, `/admin/orgs`; `AuthCard` title `text-2xl` vs ~20px
- [x] 5.2: the invite form infers "already invited" from the pending list; once Reactivate exists, a reactivated member can still have a pending invite → either `members.reactivate` revokes pending invites for that email, or the server returns distinct machine-readable reasons for the two `CONFLICT`s *(done in 5.2 backend)*
- [x] **Last-admin protection test** — no mutation changes member role/status until Step 5; write the "can't remove last admin" test then. *(done in 5.2 backend)*

**Step 10**
- [ ] Verify on prod that `/api/auth` errors still carry `Uncaught ConvexError: <json>` (submit a malformed-email sign-up; the field error must appear) — `src/features/auth/lib/auth-error.ts` depends on it
- [ ] Rule: resident identifiers never go in URLs (a signed-out tab's path can carry into the next person's sign-in as `redirectTo`)
- [ ] Add `src/app/robots.ts` — `[orgSlug]` currently catches `/robots.txt` and `/sitemap.xml`

**Step 3** (with the error/wrapper work)
- [x] Add optional `field` to `AppErrorData` (`{ code, message, field?: "name" | "slug" }`); the create-org form currently routes server errors to fields by matching message text

**Needs Baba**
- [x] Product name for the browser tab → "Home" for now

**Anytime**
- [x] `dropdown-menu.tsx`: comment the `py-3 md:py-1` edits so a future `shadcn add dropdown-menu` doesn't silently undo them *(Dec 23)*
- [x] `app-shell-skeleton.tsx`: `TAB_ITEMS = 5` but staff see 4 → small tab-bar shift on load *(Dec 23: empty bar, same height)*
- [ ] `MobileNavFrame`: add `pb-[env(safe-area-inset-bottom)]` if `viewport-fit=cover` is ever turned on
- [x] `ui/card.tsx` still uses `rounded-xl` (§7 says `rounded-md`/`rounded-lg`) *(Dec 23)*
- [x] Stray `C:\Users\Chi\package.json` / `package-lock.json` → moved to `C:\Users\Chi\stray-npm-backup\`
- [x] `.gitattributes` for line endings (LF)

---

**Step 6** (from the 6a reviews)
- [x] Week grid: roving-focus arrow-key navigation (today every cell has its own tab stop) *(done Dec 23: one tab stop, arrows/Home/End, `grid-focus.ts` + tests)*
- [ ] "Other homes" picker list throws to the error boundary on failure (same as Team) → inline error
- [ ] Shift `remove` is a hard delete: Step 8 punches must refuse deleting a shift with punches, or switch to soft delete
- [ ] `listWeek` hook keep-previous-week logic untested (edge-runtime Vitest has no hook tests) → extract to a pure function or add a DOM test env
- [x] 6b `publishWeek` skips shifts that still need a new time
- [ ] 6c claim approval must call `findOverlappingShift`; 6c adds the `requestDecided` notification kind on the same email path
- [ ] Notifications cleanup: cron deleting read rows older than ~90 days; paging for `notifications.list`; maybe coalesce repeated change emails for one shift (Later)
- [ ] Org schedule-email cap (300/h) silently skips digests for very large orgs — revisit at launch
- [ ] 7a: deactivated members' availability docs count toward the 500-doc warning cap (oldest first), and `publishWeekPreview` ignores that truncation — consider deleting availability on deactivation (audit keeps history); years away for Precious AFC (Later)
- [x] 7b: make `shiftRequests.pending` internal once the UI reads `requests.inbox` (+ a test that it isn't public) — before 7b is marked done
- [ ] 7b: drop `opens`/`weekDate` from `notifications.list` once the bell navigates by `href`
- [x] Flaky test: `convex/auth.test.ts` rate-limit tests sometimes fail under the full parallel run (pass alone) — make them independent of shared limiter state — fixed Dec 22: scrypt timeouts under load; frozen clock in auth tests + 20s suite timeout
- [ ] 7b: no UI yet for an admin to cancel someone else's approved time off (server supports it until it ends) — likely from the week grid's "Off" badge or the person's Team row (Later)
- [ ] **Activity (Baba, Dec 22 — build near the end):** a full "Activity" page behind the bell ("See all": paged history beyond the newest 50, filter by type) plus notices for account events not covered yet — role changed, primary home changed, an admin edited your availability, invite accepted (for admins), and Step 8 punch edits/missed clock-outs. Same rules: ids only in rows, no notes/PHI, in-app by default
- [ ] Launch: security headers + `robots.ts` done (Dec 22); nonce-based strict CSP enforced (Dec 24, §11); HSTS preload once the prod domain is final; CSP `report-to` endpoint
- [ ] Step 9: read open punches via `by_orgId_and_status_and_clockInAt`, not the week range — `punches.list`/`mine` only carry in punches that started ≤5 days before the week (8b review)
- [ ] 10a: register pages can come back short (entered-in-error stays filtered in code) — add an index-level flag on the stay if it ever matters
- [x] 10b: `markEnteredInError` must also refuse when the resident has documents or weights *(done in 10b backend, Dec 23)*
- [ ] 10c: rate-limit `residents.openProfile` (access log can be flooded) in the launch rate-limit pass
- [x] 8b: Add a punch for a deactivated member (e.g. their last shift) *(done in 8b review fixes; "No access" label; click-through passed Dec 23)*
- [x] 10a: `details` extras, post-add prompts, dev double-open dedupe *(done in 10a review fixes, Dec 23)*
- [ ] 10a: archived homes' registers behind ⋯ — waiting on `homes.listArchived` (backend in progress)
- [ ] 10b: bind resident uploads to org/member via an upload HTTP action before a second org signs up (today storage ids are unbound; `create` accepts only uploads under 1 h old)
- [ ] Convex "AI files are out of date" notice — run `npx convex ai-files install` at a quiet moment

## 13. Later backlog

**AFC:** required logs before clock-out · certifications with expiry alerts · resident-specific training · MAR with sign-off · incidents with escalation (needs Manager) · vitals, appointments, documents · resident funds ledger · safety checks, training management

**Workforce:** Manager role · announcements · shift tasks/checklists · payroll via Check · labor cost (needs wages) · native mobile + push

**Integrations:** Epic FHIR R4 · openFDA · OCR document import

---

## 14. Session log

Newest first. One or two lines per session.

- **Dec 22–23, 2026** — Max-speed parallel run (Baba). Step 8: 8a backend + UI and 8b backend built, reviewed, fixed; 8b UI wired and reviewed (one blocker: stale-edit check; fixes in progress). Step 9: Baba's defaults, pay-period/overtime/CSV libs + UI groundwork, 9a backend building. Step 10: Baba's defaults, security headers + `robots.ts`, 10a backend built/reviewed/fixed (zone tests, role × cross-org matrix, session expiry), 10a UI wired and in review, 10b backend + screens started. Responsive audit of every built screen (week grid now switches on its own width; dialogs scroll at short heights; auth cards scroll at 200%). Later Dec 23: 8b UI fixes, 9a + 10b backend review fixes, idle sign-out loop + lock fixes, polish (week-grid arrow keys); Step 11 + 12 research done. **Step 8 click-through passed → committed** with Steps 9/10 in progress (Baba: "commit them"). 1,575 tests; tsc/lint/build green.

- **Dec 22, 2026** — 6c UI (open shifts, Request / Can't make it, admin queue) + 7a (availability with scheduled changes, warn-never-block grid markers/picker/publish warnings) + 7b (time off with whole-day default, one Requests inbox, approve dialog with affected shifts + coverage gaps, `requests.pendingCount` badge, bell `href`). Every backend and UI piece reviewed, fixes applied; `shiftRequests.pending` removed. 1035 tests. Click-through passed. **Step 7 ✅.** In parallel: Step 8 research, Baba's 13 defaults, domain model, pre-build review (approve with changes). Baba asked for an Activity page (logged, near the end).
- **Dec 21, 2026** — 5.3 org picker built (`/` routing + picker, last org per person per device via shared `device-storage`, Switch organization in the account menu, `/onboarding/home?org=`); `users.current` returns `userId`. Reviewed APPROVE WITH CHANGES; all fixes applied; committed. **Step 5 ✅.** Step 6 Phase 0: research (`docs/step-6-phase0-research.md`), Baba's defaults logged (max shift length 7 days), domain model drafted, grilling round 1 asked.
- **Dec 21, 2026** — Step 6a: plan confirmed; `localTime` Intl helper (fuzzed vs Temporal), `shifts` table, week start setting, add/edit/delete with 4-day max (wall-time rule) and cross-home overlap check, copy last week (preview + count-guarded confirm), continuing shifts, deactivation opens future shifts in batches, archive blocked by unfinished shifts; week grid (desktop) + day list (375px), simple-first add dialog, staff read-only. Backend and UI each reviewed APPROVE WITH CHANGES; all fixes applied; 604 tests; click-through passed. **6a ✅.**
- **Dec 22, 2026** — Pushed Steps 3–6a. Step 6b: publish preview + count-guarded publish, live edits with "Email <name> about this change", `notifications` (bell, mark read), email digest/changes (no PHI), My shifts, staff "Shifts" tab opening on My shifts. Shared `notificationRules` used by server and UI. Reviewed backend + UI, fixes applied, click-through passed. **6b ✅.** In parallel (Baba: speed over usage): 6c backend (claim/drop, admin queue, stored expiry, `unassignShift`, open shifts upcoming list) built + reviewed + fixed; Step 7 research, decisions, domain model, pre-build review → split 7a/7b. 745 tests.
- **Dec 20, 2026** — 5.2 team management: `members.list/setRole/deactivate/reactivate`, last-admin guard (OCC reasoning + three-admin `take(2)` test), reactivate revokes that email's pending invites, `orgs.myEndedMemberships`; Team page Active/Deactivated tabs, row actions, self-action redirects (no error flash, verified against Convex client), access-ended screen at `/`. Backend and UI each reviewed APPROVE WITH CHANGES, all fixes applied. 414 tests. Committed.
- **Dec 20, 2026** — 5.1 invites: backend (invites table, `invites.*`, `inviteLinks.preview`/`accept`, rate limits, audit) reviewed twice + fixed; UI (Team invites, `/invite/[token]`, sign-up mask hint) reviewed — APPROVE WITH CHANGES, all fixes applied (live-list Resend, "Go to Dash", `pickInviteView` + tests, shared token pattern). Google sign-in refused for unverified emails. 355 tests. Committed.
- **Dec 20, 2026** — 5.0 auth hardening built: `@convex-dev/auth` 0.0.100 (bug A/B regression tests), OTP verify + reset (8 digits, 15 min), lowercase emails, Google `email_verified`, Resend component + rate limiter (`authCodeRequest` 5/h, `authEmail` 10/h, global 100/h), hourly email cleanup, `RATE_LIMITED`, dev-only code logging; UI: code step, forgot password, `redirectTo` + `safeRedirect`, session-ended redirect. senior-architect APPROVE WITH CHANGES on backend, all fixes applied. 237 tests. UI not yet reviewed or clicked through.
- **Dec 20, 2026** — Step 5 grilling done: Baba settled model Q1–Q6 and grilling Q1–Q9 (dev-only link logging, access-ended screen, staff primary home required, Active/Deactivated tabs, 500 cap, invites outlive their sender, invite = the invited email's account, Staff/Admin on invite, joining by invite always allowed). Logged in §11.
- **Dec 20, 2026** — Step 5 domain model written (`docs/step-5-phase0-domain-model.md`): invites table + state machine, member transitions, last-admin index, 7 invariants, 13 edge cases; glossary gains Invite, Invite Status, Verified Email, Deactivated Member, Last Admin, Platform Admin, Org Status ("pending" must be qualified).
- **Dec 20, 2026** — Step 5 Phase 0 research done (`docs/step-5-phase0-research.md`): Convex Auth 0.0.96 has security bugs that go live with email verification → upgrade to 0.0.100 first. Baba took all recommended defaults (§11). Domain modeling next.
- **Dec 20, 2026** — Baba granted platform admin and clicked through Steps 3 + 4: all passed. Steps 3 and 4 marked ✅. Step 5 Phase 0 started.
- **Dec 20, 2026** — Committed Step 3 UI (`088273e`) + README (`18e6dc5`). frontend-god built Step 4 UI (pending/rejected/suspended screen with resubmit, `FirstHomeGate` approval redirect, `/admin/orgs`). senior-architect: APPROVE WITH CHANGES; all fixes applied, 151 tests green (`resolveSlug` inactive adds `orgId`/`role`, shared `lib/platformRules.ts`, `note` error field, note carry-over key, dead `AddFirstHomeAction`). Support contact → Later; org picker → Step 5.
- **Dec 20, 2026** — Committed Step 4 backend (`5a1e699`). Reopened Step 3; frontend-god built Settings → Homes, home switcher, `/onboarding/home`, `[orgSlug]/error.tsx`, sub-page titles, Dash first-home action. backend-demon added `primaryHomeId`/`memberId` to `resolveSlug` + shared `lib/homeRules.ts`. senior-architect: APPROVE WITH CHANGES; all must-fix + nice-to-haves applied (focus handling, mid-save close guard, 375px dialog/select, server errors carry `field`, per-member switcher key). tsc/lint/build/146 tests green. Uncommitted.
- **Dec 20, 2026** — Project audit: tsc/lint/build/131 tests green. Rewrote `README.md` (was create-next-app boilerplate). Found Step 3 UI never built (Settings → Homes, home switcher, `/onboarding/home`), which Step 4's approval redirect depends on. Waiting on Baba's call.
- **Dec 13, 2026** — senior-architect reviewed Step 4 backend (approve with changes). Baba chose separate `platformAuditLog` + reinstate. backend-demon applied all fixes: `resubmit`, `reinstateOrg`, `viewer`, richer `resolveSlug`/`listOrgs`, platform audit. 131/131 tests.
- **Dec 12, 2026** — Synced PLAN.md with the working tree: Step 4 backend found built (uncommitted, 98/98 tests green); UI, resubmit and review still to do. Fixed progress table (added Steps 7 and 12), reordered §14/§15.
- **Oct 23, 2026** — Requirements session: DWIHN Daily Progress Note form analyzed; Step 11 (Daily Logs) and Step 12 (Incident Reports) fully specced; data model finalized; all design decisions logged.
- **Nov 14, 2026** — Phase 0 for Step 3 complete. Research, domain model, grilling done. Steps 4↔5 reordered (approval before invites). Decisions logged. Claude Doc pending. Ready for backend-demon.
- **Nov 1, 2026** — Step 2 passed Baba's manual test. Marked done (`bb5949f`). Step 3 is next.
- **Oct 11, 2026** — Step 2 built (frontend-god finished the shell: `[orgSlug]` layout + 6 section pages, bottom tab bar on phones, theme in account menu, Dash at `/dash`). senior-architect approved; default theme fixed to light. tsc/lint/build green.
- **Oct 11, 2026** — Paused mid-Step 2 (frontend-god building the shell, uncommitted). Rule added: Claude never commits; Baba does.
- **Oct 11, 2026** — Step 1 done: orgs + members, access layer, onboarding, org page; Baba's manual test passed. App titled "Home".
- **Oct 11, 2026** — Merged the two planning docs into this `PLAN.md`. Built the agent team. Step 0 done (Google auth fixed, proxy rename, navy tokens) → `389b17b` on `develop`. Next: Step 1 backend.

---

## 15. Phase 0 — Grilling + Docs setup

Each step gets a Claude Doc created at the start of Phase 0. Format:

```
Title:   Step N — <step name> · Phase 0 decisions
Sections:
  Research findings     — best approaches found (viable / secure / UI-beautiful)
  Domain model          — tables, fields, access patterns, edge cases
  Grilling results      — every weakness, edge case, and assumption surfaced
  Decisions             — what we chose and why (links to §11)
  Open questions        — anything waiting on Baba
```

**How to run Phase 0 for a step:**
1. Invoke `mattpocock-skills:research` with the step's goal and constraints
2. Feed results into `mattpocock-skills:domain-modeling`
3. Feed the model into `mattpocock-skills:grilling`
4. Claude creates the Claude Doc, fills all four sections from the outputs
5. Link the doc here and in §14 session log
6. Decisions from the doc → §11 Decisions log before coding starts

**Step 3 doc:** *(to be created when Step 3 Phase 0 starts)*
