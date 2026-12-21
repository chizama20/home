# Home — Group Home Platform

A multi-tenant workforce and operations platform for **Adult Foster Care (AFC)** operators.
It starts with the core of an hourly-workforce tool (scheduling, time clock, timesheets, time off)
and then layers on what general tools don't cover: residents, daily care logs (DWIHN Daily
Progress Note) and incident reports (LARA BCAL-4607).

- **First customer:** one Michigan operator with three homes (fake data only until BAAs are signed)
- **Long term:** multi-tenant SaaS for many AFC operators
- **Production software:** real staff data, and later resident health information (PHI)

> **The source of truth is [`PLAN.md`](PLAN.md).** Read §0 ("Pick up here") before starting any work.
> This README is the overview; the plan holds the steps, decisions, deferred fixes and session log.

---

## Status

| Step | What | Status |
|---|---|---|
| 0 | Housekeeping (Google auth, proxy rename, design tokens) | ✅ Done |
| 1 | Org admin creates an org | ✅ Done |
| 2 | App shell (rail, header, mobile tab bar, dark mode) | ✅ Done |
| 3 | Homes, audit log, full access layer | ✅ Done |
| 4 | Org approval + pending screen | ✅ Done |
| 5 | Team and invites | 🔨 In progress (5.0 auth hardening, 5.1 invites, 5.2 team management done) |
| 6a–c | Shifts: week grid, publish/notify, open shifts and requests | ⬜ |
| 7 | Availability and time off | ⬜ |
| 8 | Time clock | ⬜ |
| 9 | Timesheets | ⬜ |
| 10 | Residents and launch readiness (BAAs, prod deploy) | ⬜ |
| 11 | Daily logs (DWIHN Daily Progress Note) | ⬜ |
| 12 | Incident reports (BCAL-4607) | ⬜ |

Typecheck, lint, build and 414 tests all pass.

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack). It differs from older Next: read `node_modules/next/dist/docs/` |
| UI | React 19, Tailwind CSS v4, shadcn/ui on Base UI, lucide-react, `next-themes` |
| Backend | [Convex](https://convex.dev). Read `convex/_generated/ai/guidelines.md` before writing Convex code |
| Auth | Convex Auth: email/password and Google OAuth |
| Helpers | `convex-helpers` (custom function wrappers) |
| Tests | Vitest + `convex-test` (edge-runtime environment) |
| Package manager | bun |

---

## Getting started

### Prerequisites

- [bun](https://bun.sh) (the version is pinned in `package.json`)
- A Convex account

### Setup

```bash
bun install

# Logs in, links or creates a dev deployment, writes .env.local, and watches convex/
bunx convex dev
```

`bunx convex dev` writes these to `.env.local` (git-ignored):

| Variable | Purpose |
|---|---|
| `CONVEX_DEPLOYMENT` | Dev deployment used by the CLI |
| `NEXT_PUBLIC_CONVEX_URL` | Convex client URL |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | HTTP actions URL (auth callbacks) |

Auth also needs **Convex deployment env vars**, set in the Convex dashboard or with `bunx convex env set`:

| Variable | Purpose |
|---|---|
| `SITE_URL` | App origin, e.g. `http://localhost:3000` |
| `JWT_PRIVATE_KEY`, `JWKS` | Convex Auth signing keys (generate with `bunx @convex-dev/auth`) |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client. Redirect URI: `<CONVEX_SITE_URL>/api/auth/callback/google` |
| `RESEND_API_KEY` | Resend key (sending access) for verification, reset and invite emails |
| `RESEND_TEST_MODE` | `true` (default) or `false`. Test mode only delivers to Resend test addresses; set `false` only with a verified sending domain |
| `EMAIL_FROM` | Sender, e.g. `Home <no-reply@mail.yourdomain.com>` (needs a verified domain) |
| `DEV_LOG_AUTH_LINKS` | **Dev only.** Set to the dev deployment's own name (e.g. `unique-bandicoot-232`) to write codes and invite links to the Convex logs while test mode is on. Never set it on production |

Email verification is on: password users get an 8-digit code at sign-up and on an unverified sign-in.
To check for duplicate users (read-only): `bunx convex run users:auditDuplicateEmails`.

Then, in a second terminal:

```bash
bun dev   # http://localhost:3000
```

### Becoming a platform admin

New orgs start as `pending` and must be approved by a platform admin. To bootstrap the
first one, find your `users` id in the Convex dashboard and run:

```bash
bunx convex run platform:grant "{userId: '<users id>', note: 'founder'}"
```

The argument is JSON5, so this form works in bash and in Windows PowerShell (PowerShell strips
double quotes nested inside single quotes).

`grant` is an internal mutation, so it can only be run from the CLI or dashboard, never from a client.

### Scripts

| Command | Does |
|---|---|
| `bun dev` | Next dev server |
| `bun run build` | Production build |
| `bun run lint` | ESLint (it also blocks raw Convex builders outside the access layer) |
| `bun run test` | Vitest: the backend permission and behavior tests |
| `bunx tsc --noEmit` | Typecheck |

**Every step must end green on all four:** `tsc`, `lint`, `build`, `test`.

---

## Project layout

```
convex/
  schema.ts            tables: orgs, members, homes, auditLog, platformAdmins, platformAuditLog (+ auth tables)
  lib/
    access.ts          THE permission layer: requireUser/requireMember, orgQuery/orgMutation,
                       adminQuery/adminMutation, platformAdminQuery/Mutation, getOwned
    errors.ts          appError(code, message): typed ConvexError codes
    audit.ts           writeAudit: an append-only org audit row per org-data mutation
    platformAudit.ts   audit trail for platform review actions (approve/reject/suspend/reinstate)
    slug.ts            slug + org-name rules shared by server and client form
    timezones.ts       IANA time zone canonicalization
    validators.ts      shared validators (roles, statuses)
  orgs.ts              create, resubmit, myMemberships, resolveSlug
  homes.ts             list, get, create, update, archive
  members.ts           setPrimaryHome
  platform.ts          grant (internal), viewer, listOrgs, approve/reject/suspend/reinstateOrg
  *.test.ts            convex-test suites (test.helpers.ts seeds users, orgs, members)

src/
  app/                 thin route files
    auth/  onboarding/  [orgSlug]/{dash,shifts,time,residents,team,settings}
  features/<name>/     api/ (hooks wrapping useQuery/useMutation) + components/
    auth/  orgs/
  components/
    ui/                shadcn components only
    shell/             rail, header, mobile nav, skeletons
  lib/errors.ts        maps error codes to friendly messages
  proxy.ts             auth gate (Next 16's renamed middleware)

docs/
  adr/                 architecture decision records
  step-3-*.md          Phase 0 research + domain model for Step 3
GLOSSARY.md            domain language (Org, Home, Member, Staff, ...)
PLAN.md                living plan: steps, decisions, rules, session log
```

**Feature pattern:** each feature is `src/features/<name>/` plus `convex/<name>.ts`.
Pages stay thin, and components call hooks, never `useQuery(api…)` directly.

---

## Architecture

### Tenancy

```
User (a login)
 └── Member (that user's role in one org: admin | staff, active | deactivated)
       └── Org (an operator) ── pending → approved ⇄ suspended; rejected ⇄ pending (resubmit)
             ├── Homes (each with its own IANA time zone, soft-archived)
             └── everything else, always tagged with orgId
```

URLs are scoped by slug (`/<org-slug>/dash`). Each person can create one org; joining
other orgs (by invite) comes in Step 5.

### Security model (non-negotiable; see PLAN.md §5)

1. **Identity only from the server**: `getAuthUserId(ctx)`. A `userId` or `role` sent by the client is never trusted.
2. **One access layer**: every org function is built with `orgQuery` / `orgMutation` / `adminQuery` /
   `adminMutation` from `convex/lib/access.ts`. These consume `orgId`, verify an active membership in an
   approved org, and inject `{ userId, orgId, member, org }` into `ctx`. ESLint forbids importing the raw
   `query`/`mutation` builders elsewhere (the few exceptions carry an explicit disable comment).
3. **Ownership on every fetch by ID**: `getOwned` returns `NOT_FOUND` (not `FORBIDDEN`) for other orgs'
   documents, so IDs can't be probed (ADR 0001).
4. **Validators on every argument and return value**, returning only what the screen needs.
5. **Role checks on the server**, never by hiding UI.
6. **Last-admin protection**: no org can end up with zero active admins.
7. **Audit everything**: every org-data mutation writes an `auditLog` row in the same transaction
   (actor = member, ADR 0003). Platform actions go to a separate `platformAuditLog`.

Error codes: `UNAUTHENTICATED`, `FORBIDDEN`, `ORG_INACTIVE`, `NOT_FOUND`, `VALIDATION`, `CONFLICT`.

### Data rules

- Time is stored as UTC milliseconds; **each home's time zone decides what day it is there**. Day
  boundaries are never computed in UTC.
- Only soft deletes: homes get `archivedAt`, members get `status: "deactivated"`.
- Index names include every field (`by_orgId_and_userId`). Every list is bounded.
- **No real resident data** until the Convex and Resend BAAs are signed (Step 10).

---

## Workflow

- Branch: work on `develop`; `main` only receives merges from `develop`.
- One step at a time. For each step: Phase 0 (research, domain model, grilling), then build
  (backend → architect review → UI), then verify (tests, code review, manual walkthrough).
- `.claude/` and `.agents/` are local only and never committed.

See PLAN.md §2 for the full loop.
