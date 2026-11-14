# Step 3 — Phase 0 Domain Model
## Homes + audit + full access layer

**Written:** 2026-11-06  
**Purpose:** Finalized schema, function specs, access patterns, edge cases, and open questions for backend-demon.

---

## 1. Schema additions

### `homes`

```ts
homes: defineTable({
  orgId:      v.id("orgs"),
  name:       v.string(),            // trimmed, 2–80 chars (validate in handler)
  address:    v.optional(v.string()),
  timezone:   v.string(),            // IANA zone — validated with Info.isValidIANAZone
  archivedAt: v.optional(v.number()), // UTC ms; absent = active
})
  .index("by_orgId", ["orgId"]),
```

**Why no `by_orgId_and_archivedAt` index:** filtering active/archived homes happens after an `orgId` index lookup on a small set (≤50 homes per org). A full-table `.filter()` is not needed; a `.withIndex("by_orgId", …).filter(q => q.eq(q.field("archivedAt"), undefined))` is fine per Convex guidelines.

### `auditLog`

```ts
auditLog: defineTable({
  orgId:    v.id("orgs"),
  actorId:  v.id("members"),        // who (see ADR 0003)
  action:   v.string(),             // "homes.create" | "homes.update" | "homes.archive" | "members.setPrimaryHome"
  table:    v.string(),             // "homes" | "members"
  docId:    v.string(),             // Id stored as string (table is dynamic)
  before:   v.optional(v.any()),    // snapshot before change; absent on create
  after:    v.optional(v.any()),    // snapshot after change; absent on delete
})
  .index("by_orgId", ["orgId"])
  .index("by_orgId_and_table", ["orgId", "table"]),
```

### `members` addition

Add `primaryHomeId` to the existing `members` table:

```ts
// In schema.ts — members table gets one new optional field:
primaryHomeId: v.optional(v.id("homes")),
```

**Stale primaryHomeId invariant:** `primaryHomeId` is NOT cleared when a home is archived. See edge case §3.1. Callers that consume `primaryHomeId` must treat an archived home as equivalent to unset.

---

## 2. Access layer wrappers (`convex/lib/access.ts`)

Add to the bottom of the existing `access.ts`. Do **not** create a separate `wrappers.ts` file.

```ts
import { customQuery, customMutation } from "convex-helpers/server/customFunctions";
import { query, mutation } from "../_generated/server";
import { v } from "convex/values";

// Shared input logic: verify membership and org status.
async function resolveMembership(ctx: QueryCtx, orgId: Id<"orgs">) {
  const userId = await requireUser(ctx);
  const member = await getActiveMember(ctx, orgId, userId);
  if (member === null) throw appError("FORBIDDEN", "You don't have access");
  const org = await ctx.db.get("orgs", orgId);
  if (org === null) throw appError("FORBIDDEN", "You don't have access");
  assertOrgActive(org);
  return { userId, member, org };
}

// Any signed-in active member may call this.
export const orgQuery = customQuery(query, {
  args: { orgId: v.id("orgs") },
  input: async (ctx, { orgId }) => {
    const { userId, member, org } = await resolveMembership(ctx, orgId);
    return { ctx: { userId, orgId, member, org }, args: {} };
  },
});

export const orgMutation = customMutation(mutation, {
  args: { orgId: v.id("orgs") },
  input: async (ctx, { orgId }) => {
    const { userId, member, org } = await resolveMembership(ctx, orgId);
    return { ctx: { userId, orgId, member, org }, args: {} };
  },
});

// Admin-only variants.
export const adminQuery = customQuery(query, {
  args: { orgId: v.id("orgs") },
  input: async (ctx, { orgId }) => {
    const { userId, member, org } = await resolveMembership(ctx, orgId);
    if (member.role !== "admin") throw appError("FORBIDDEN", "Admins only");
    return { ctx: { userId, orgId, member, org }, args: {} };
  },
});

export const adminMutation = customMutation(mutation, {
  args: { orgId: v.id("orgs") },
  input: async (ctx, { orgId }) => {
    const { userId, member, org } = await resolveMembership(ctx, orgId);
    if (member.role !== "admin") throw appError("FORBIDDEN", "Admins only");
    return { ctx: { userId, orgId, member, org }, args: {} };
  },
});
```

**Augmented ctx shape** (available in every handler after the wrapper):

| Field | Type | Source |
|---|---|---|
| `ctx.db` | Convex DB | original |
| `ctx.auth` | Convex Auth | original |
| `ctx.scheduler` | Convex Scheduler | original (mutations only) |
| `ctx.userId` | `Id<"users">` | derived from auth token |
| `ctx.orgId` | `Id<"orgs">` | from consumed client arg |
| `ctx.member` | `Doc<"members">` | active member row |
| `ctx.org` | `Doc<"orgs">` | approved org row |

### `getOwned` helper

```ts
export async function getOwned<T extends { orgId: Id<"orgs"> }>(
  ctx: QueryCtx,
  id: GenericId<string>,
  orgId: Id<"orgs">,
): Promise<T> {
  const doc = await ctx.db.get(id as any);
  if (doc === null || (doc as any).orgId !== orgId) {
    throw appError("NOT_FOUND", "Not found");   // same for missing + wrong org (ADR 0001)
  }
  return doc as T;
}
```

### ESLint rule (add to `eslint.config.mjs`)

```js
"no-restricted-imports": ["error", {
  patterns: [{
    group: ["*/_generated/server"],
    importNames: ["query", "mutation", "action",
                  "internalQuery", "internalMutation", "internalAction"],
    message: "Use convex/lib/access.ts wrappers for org-scoped functions",
  }],
}],
```

**Allow-list exceptions** (must be listed in the ESLint config): `convex/lib/access.ts`, `convex/lib/audit.ts`, `convex/users.ts`, `convex/auth.ts`, `convex/http.ts`, `convex/crons.ts`.

---

## 3. Function specs

### `convex/homes.ts`

#### `homes.list` — `orgQuery`
- **Index:** `by_orgId`
- **Filter:** `archivedAt === undefined` (active homes only)
- **Bound:** `.take(100)` (an org won't have more than 100 homes)
- **Returns:**
  ```ts
  v.array(v.object({
    _id: v.id("homes"),
    name: v.string(),
    timezone: v.string(),
    address: v.optional(v.string()),
  }))
  ```
- **Guard:** none beyond wrapper

#### `homes.get` — `orgQuery`
- **Args:** `homeId: v.id("homes")`
- **Uses:** `getOwned(ctx, homeId, ctx.orgId)`
- **Returns:** same shape as list row + archivedAt
- **Guard:** `getOwned` → NOT_FOUND if archived or wrong org

#### `homes.create` — `adminMutation`
- **Args:** `name: v.string(), timezone: v.string(), address: v.optional(v.string())`
- **Validation:** name trimmed 2–80 chars; `Info.isValidIANAZone(timezone)` → VALIDATION
- **Action:** insert home; write audit row (`action: "homes.create"`, `before: undefined`, `after: { name, timezone, address }`)
- **Returns:** `v.id("homes")` (so UI can select the new home)

#### `homes.update` — `adminMutation`
- **Args:** `homeId: v.id("homes"), name: v.string(), timezone: v.string(), address: v.optional(v.string())`
- **Guard:** `getOwned` first
- **Validation:** same as create
- **Action:** patch; write audit row (`before: { name, timezone, address }` snapshot, `after: new values`)
- **Returns:** `v.null()`

#### `homes.archive` — `adminMutation`
- **Args:** `homeId: v.id("homes")`
- **Guard:** `getOwned` first; then last-active-home check (see §3.1)
- **Action:** set `archivedAt = Date.now()`; write audit row (`before: home snapshot`, `after: undefined`)
- **Returns:** `v.null()`

### `convex/members.ts` (addition)

#### `members.setPrimaryHome` — `orgMutation`
- **Args:** `memberId: v.id("members"), homeId: v.optional(v.id("homes"))`
- **Guard:** 
  1. `getOwned(ctx, memberId, ctx.orgId)` — the target member must be in this org
  2. If `homeId` is set: `getOwned(ctx, homeId, ctx.orgId)` AND `home.archivedAt === undefined` → VALIDATION if archived
  3. Admin can set for any member; staff can only set for themselves (`memberId === ctx.member._id` else FORBIDDEN)
- **Action:** patch member `primaryHomeId`; write audit row
- **Returns:** `v.null()`

---

## 4. Edge cases and invariants

### 4.1 — Archived home with stale `primaryHomeId`

**Scenario:** Admin archives Home H. Staff member M has `primaryHomeId === H._id`.

**Invariant:** archive does NOT clear M's `primaryHomeId`. The archive mutation is not responsible for fixing foreign keys.

**Callers' responsibility:**
- `homes.list` returns only active homes (archivedAt absent).
- `CurrentHomeProvider` stores homeId in localStorage. If the stored home is archived, queries using that homeId will fail silently or return an error. The UI should catch a stale home and fall back to the first active home.
- `members.setPrimaryHome` rejects archived homes (`home.archivedAt !== undefined` → VALIDATION).

### 4.2 — Last active home guard

**Scenario:** Org has exactly 1 active home. Admin tries to archive it.

```ts
// In homes.archive handler, after getOwned:
const activeHomes = await ctx.db
  .query("homes")
  .withIndex("by_orgId", q => q.eq("orgId", ctx.orgId))
  .filter(q => q.eq(q.field("archivedAt"), undefined))
  .take(2);
if (activeHomes.length < 2) {
  throw appError("CONFLICT", "You can't archive your last home");
}
```

`.take(2)` avoids collecting the full set — we only need to know if there are 2+ active homes.

### 4.3 — Invalid timezone at the DB level

`v.string()` in the schema accepts any string. The mutation validates with `Info.isValidIANAZone` before insert. If a row somehow has an invalid zone (direct DB write in development), `localDateString(ms, invalidZone)` will throw at read time. Treat as a data integrity error, not a user-facing error.

### 4.4 — Cross-org `setPrimaryHome`

If a client passes a `homeId` that belongs to a different org, `getOwned(ctx, homeId, ctx.orgId)` throws `NOT_FOUND`. The client cannot assign a foreign-org home as a primary home.

### 4.5 — `writeAudit` called inline, not via `onSuccess`

The `onSuccess` hook receives the pre-augmentation ctx and cannot access `ctx.orgId`, `ctx.member`, etc. `writeAudit` is called explicitly at the end of each mutation handler where the augmented ctx is available.

---

## 5. `convex/lib/audit.ts`

```ts
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export async function writeAudit(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: { _id: Id<"members"> } },
  opts: {
    action: string;
    table: string;
    docId: string;
    before?: unknown;
    after?: unknown;
  },
) {
  await ctx.db.insert("auditLog", {
    orgId: ctx.orgId,
    actorId: ctx.member._id,
    ...opts,
  });
}
```

Usage in a handler:
```ts
await writeAudit(ctx, {
  action: "homes.create",
  table: "homes",
  docId: homeId,
  after: { name, timezone, address },
});
```

---

## 6. `convex/lib/timezones.ts`

```ts
import { Info, DateTime } from "luxon";

export function isValidIANAZone(zone: string): boolean {
  return Info.isValidIANAZone(zone);
}

// Convert UTC ms to home-local date string "YYYY-MM-DD".
export function localDateString(utcMs: number, ianaZone: string): string {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(ianaZone)
    .toISODate()!;
}

// Start of a local calendar day, returned as UTC ms.
export function startOfLocalDay(utcMs: number, ianaZone: string): number {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(ianaZone)
    .startOf("day")
    .toMillis();
}
```

---

## 7. Open questions for Baba

| # | Question | Default if Baba doesn't answer |
|---|---|---|
| 1 | Should admins see an "All homes" option in the home switcher, or only their primary home? | Show all homes; switcher defaults to primary |
| 2 | Default timezone for new homes in onboarding? | Blank (required field, user must choose) |
| 3 | Audit log retention cron: monthly or weekly? | Monthly |
| 4 | After org creation, go directly to "create first home" in onboarding, or allow skipping? | Required — can't reach Dash without at least one home |

---

## 8. Files to create/modify in Step 3

| File | Change |
|---|---|
| `convex/schema.ts` | Add `homes`, `auditLog`; add `primaryHomeId` to `members` |
| `convex/lib/access.ts` | Add `orgQuery`, `orgMutation`, `adminQuery`, `adminMutation`, `getOwned` |
| `convex/lib/errors.ts` | No change |
| `convex/lib/audit.ts` | **New** — `writeAudit` helper |
| `convex/lib/timezones.ts` | **New** — `isValidIANAZone`, `localDateString`, `startOfLocalDay` |
| `convex/homes.ts` | **New** — `list`, `get`, `create`, `update`, `archive` |
| `convex/members.ts` | **New** (or addition) — `setPrimaryHome` |
| `eslint.config.mjs` | Add `no-restricted-imports` rule for raw `query`/`mutation` |
| `src/features/homes/` | **New** — API hooks + components |
| `src/app/[orgSlug]/settings/homes/` | **New** — Homes settings page |
| `src/components/shell/home-switcher.tsx` | **New** — header switcher |
| `src/features/homes/current-home-provider.tsx` | **New** — `CurrentHomeProvider`, `useCurrentHome` |
