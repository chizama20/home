# Step 3 — Phase 0 Research
## Homes + audit + full access layer

**Written:** 2026-11-06  
**Purpose:** Primary-source findings for backend-demon and frontend-god to build from. All claims cite their source.

---

## 1. Convex customFunction wrappers (convex-helpers)

**Primary source:** `get-convex/convex-helpers` — `packages/convex-helpers/server/customFunctions.ts` (read from `main` branch, 2026-11-06)  
**Secondary source:** [Customizing serverless functions without middleware](https://stack.convex.dev/custom-functions) — official Convex Stack blog

### What convex-helpers provides

Install (Step 3 adds this dep):
```
bun add convex-helpers
```

Import path: `convex-helpers/server/customFunctions`

Exports: `customQuery`, `customMutation`, `customAction`, `customCtx`, `customCtxAndArgs`, `CustomBuilder` (type), `CustomCtx<Builder>` (type), `NoOp`.

### Two patterns

**Pattern A — ctx-only (no extra args consumed):** use `customCtx`

```ts
import { query, mutation } from "./_generated/server";
import { customQuery, customMutation, customCtx } from "convex-helpers/server/customFunctions";
import { getAuthUserId } from "@convex-dev/auth/server";

const orgQuery = customQuery(
  query,
  customCtx(async (ctx) => {
    // All auth/membership checking goes here.
    // The return value is merged into ctx.
    // Return undefined for a field to remove it.
    return { db: ctx.db }; // extend as needed
  }),
);
```

**Pattern B — args consumed from client (orgId as arg):** use `{ args, input }`

```ts
import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { customMutation } from "convex-helpers/server/customFunctions";

const orgMutation = customMutation(mutation, {
  args: { orgId: v.id("orgs") },        // consumed; never reaches handler's args
  input: async (ctx, { orgId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw appError("UNAUTHENTICATED", "Sign in required");
    const member = await ctx.db
      .query("members")
      .withIndex("by_orgId_and_userId", (q) => q.eq("orgId", orgId).eq("userId", userId))
      .unique();
    if (!member || member.status !== "active")
      throw appError("FORBIDDEN", "Not a member");
    const org = await ctx.db.get("orgs", orgId);
    if (!org || org.status !== "approved")
      throw appError("ORG_INACTIVE", "Org is not active");
    return { ctx: { userId, orgId, member, org }, args: {} };
    // args: {} means nothing extra is passed to the handler's args
    // ctx patch is merged: handler sees ctx.userId, ctx.orgId, ctx.member, ctx.org
  },
});
```

### How ctx augmentation works (from source)

- Handler ctx = `{ ...original ctx, ...returned ctx patch }`. Fields set to `undefined` are removed.
- Args: keys declared in `customization.args` are stripped from client args before the handler runs. Handler only sees what `input` returns in `args: {}`.
- `onSuccess({ ctx, args, result })` runs after the handler returns (pre-augmentation ctx).
- Use `CustomCtx<typeof orgQuery>` to extract the augmented ctx type for shared helpers.

### Recommended wrappers for this app (Step 3)

| Wrapper | Base | Who uses it | What `input` does |
|---|---|---|---|
| `orgQuery` | `query` | Any query needing org membership | requireUser → requireMember → assertOrgActive |
| `orgMutation` | `mutation` | Any mutation needing org membership | same |
| `adminQuery` | `query` | Admin-only queries | orgQuery + `member.role === "admin"` check |
| `adminMutation` | `mutation` | Admin-only mutations | orgMutation + role check |

Pattern: define all four in `convex/lib/wrappers.ts`, export them, re-export from `convex/lib/access.ts`. All Convex functions use these instead of raw `query`/`mutation`.

### ESLint enforcement (from the Stack article, verbatim)

```js
// eslint.config.mjs — block bare imports from _generated/server outside convex/lib/
"no-restricted-imports": [
  "error",
  {
    patterns: [
      {
        group: ["*/_generated/server"],
        importNames: ["query", "mutation", "action",
                      "internalQuery", "internalMutation", "internalAction"],
        message: "Use convex/lib/wrappers.ts for org-scoped functions",
      },
    ],
  },
],
```

Allow-list: `users.ts`, `auth.ts`, `convex/lib/` itself, `http.ts`. See PLAN.md §3 Step 3.

### getOwned helper

```ts
// convex/lib/access.ts
export async function getOwned<T extends { orgId: Id<"orgs"> }>(
  ctx: QueryCtx,
  table: string,
  id: GenericId<string>,
  orgId: Id<"orgs">,
): Promise<T> {
  const doc = await ctx.db.get(id as any);
  if (doc === null || doc.orgId !== orgId) {
    throw appError("NOT_FOUND", "Not found");  // NOT FORBIDDEN — avoids probing
  }
  return doc as T;
}
```

---

## 2. Audit log design

**Primary source:** PLAN.md §3 Step 3, §5, §6  
**Reference:** Convex guidelines — `by_orgId` index pattern, `.take()` on all lists

### Schema

```ts
auditLog: defineTable({
  orgId:     v.id("orgs"),
  actorId:   v.id("members"),          // who did it
  action:    v.string(),               // e.g. "homes.create", "members.deactivate"
  table:     v.string(),               // e.g. "homes"
  docId:     v.string(),               // Id stored as string (table is dynamic)
  before:    v.optional(v.any()),      // snapshot before (null on create)
  after:     v.optional(v.any()),      // snapshot after (null on delete)
}).index("by_orgId", ["orgId"])
  .index("by_orgId_and_table", ["orgId", "table"]),
```

**Retention:** 6 years = 189,216,000,000 ms. Cron runs monthly, deletes rows where `createdAt < Date.now() - 189_216_000_000`. Use batch-delete with a continuation (Convex guidelines: batch + `scheduler.runAfter(0, ...)` for large deletes).

**No boilerplate:** define a single helper in `convex/lib/audit.ts`:

```ts
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export async function writeAudit(
  ctx: MutationCtx,
  opts: {
    orgId: Id<"orgs">;
    actorId: Id<"members">;
    action: string;
    table: string;
    docId: string;
    before?: unknown;
    after?: unknown;
  },
) {
  await ctx.db.insert("auditLog", opts);
}
```

Call at the end of every `orgMutation`/`adminMutation` handler. Consider calling it inside the `onSuccess` hook of the custom function wrappers so it's automatic — but test this carefully since `onSuccess` receives the pre-augmentation ctx and the return type is `void | Promise<void>`.

**Never audit:** passwords, tokens, auth secrets.

**What to audit in Step 3:** `homes.create`, `homes.update`, `homes.archive`; `members.setPrimaryHome`.

---

## 3. Timezone handling with Luxon

**Primary source:** Luxon API docs v3.7.2 — `https://moment.github.io/luxon/api-docs/index.html` (read 2026-11-06)

Install (Step 3 adds this dep):
```
bun add luxon
bun add -d @types/luxon
```

### Validating an IANA zone name

```ts
import { Info } from "luxon";

// Use at input validation time (Convex function args, form submission):
export function isValidIANAZone(zone: string): boolean {
  return Info.isValidIANAZone(zone);
}
// Source: Luxon API docs, Info.isValidIANAZone — "Return whether the specified
// zone is a valid IANA specifier."
// Alternative: IANAZone.isValidZone(name) — same semantics.
// Do NOT use: IANAZone.isValidSpecifier (deprecated, only checks format).
```

Use in Convex arg validation: check in the mutation handler before `ctx.db.insert`.

### "What day is it here?" — UTC ms → local date string

```ts
import { DateTime } from "luxon";

// Convert a UTC epoch ms timestamp to the home-local date string "YYYY-MM-DD".
export function localDateString(utcMs: number, ianaZone: string): string {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(ianaZone)
    .toISODate()!;
  // Source: Luxon API docs, DateTime.fromMillis (zone option) + DateTime.setZone
  // + DateTime.toISODate. setZone keeps the same instant, displays in that zone.
}
```

### Day boundaries (week grid, pay periods, overnight shifts)

```ts
// Start of a calendar day in a zone — returns UTC ms.
export function startOfDay(utcMs: number, ianaZone: string): number {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(ianaZone)
    .startOf("day")
    .toMillis();
}

// End of a calendar day (last ms of the day).
export function endOfDay(utcMs: number, ianaZone: string): number {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(ianaZone)
    .endOf("day")
    .toMillis();
}
// Source: Luxon API docs, DateTime.startOf / endOf. Example: 
// DateTime.local(2014,3,3,5,30).startOf('day').toISOTime() //=> '00:00.000-05:00'
```

**DST safety:** use `.plus({ days: 1 })` for calendar-day steps, **never** `.plus({ hours: 24 })`. On a DST night, 24 hours ≠ 1 calendar day. Source: Luxon docs, `DateTime.plus` — "Adding days shifts the calendar, accounting for DSTs."

### Storage pattern

- Store the IANA zone name as a plain string (e.g. `"America/Detroit"`) in the `homes` table.
- Store all timestamps as **UTC epoch milliseconds** (`v.number()`).
- Never store a fixed offset string like `"-05:00"` — it breaks across DST transitions.
- Derive local date/time at read time by calling `setZone(home.timezone)`.

### Luxon in Convex

Luxon works in both Node and edge runtimes. Use it in Convex mutations/actions freely. Do not call `DateTime.local()` in queries (no wall-clock reads in queries per Convex guidelines); pass `Date.now()` as an arg instead.

---

## 4. Home switcher — Next.js App Router + Convex

**Primary source:** React docs (hydration), Next.js App Router docs, [Next.js hydration mismatch fixes (2026)](https://www.iloveblogs.blog/post/nextjs-hydration-mismatch-fix)  
**Convex source:** Convex guidelines, `convex/_generated/ai/guidelines.md`

### The hydration problem

localStorage is not available on the server. Reading it at render time causes a server/client mismatch. `suppressHydrationWarning` only covers the element it's placed on, not children, and LogRocket flags it as hiding bugs rather than fixing them.

### Recommended pattern

```tsx
// src/features/homes/current-home-provider.tsx
"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type HomeCtx = {
  homeId: Id<"homes"> | null;
  setHomeId: (id: Id<"homes">) => void;
  ready: boolean;
};

const CurrentHomeContext = createContext<HomeCtx | null>(null);

export function CurrentHomeProvider({
  orgId,
  primaryHomeId,
  children,
}: {
  orgId: Id<"orgs">;
  primaryHomeId: Id<"homes"> | null;
  children: React.ReactNode;
}) {
  const [homeId, setHomeIdState] = useState<Id<"homes"> | null>(null);
  const [ready, setReady] = useState(false);

  // Read localStorage only after mount to avoid hydration mismatch.
  // Source: React docs + Next.js hydration guidance — render same output server/client,
  // then update from storage in useEffect.
  useEffect(() => {
    const key = `currentHome_${orgId}`;
    try {
      const stored = localStorage.getItem(key) as Id<"homes"> | null;
      setHomeIdState(stored ?? primaryHomeId);
    } catch {
      setHomeIdState(primaryHomeId);
    }
    setReady(true);
  }, [orgId, primaryHomeId]);

  function setHomeId(id: Id<"homes">) {
    setHomeIdState(id);
    try {
      localStorage.setItem(`currentHome_${orgId}`, id);
    } catch {}
  }

  return (
    <CurrentHomeContext.Provider value={{ homeId, setHomeId, ready }}>
      {children}
    </CurrentHomeContext.Provider>
  );
}

export function useCurrentHome() {
  const ctx = useContext(CurrentHomeContext);
  if (!ctx) throw new Error("useCurrentHome must be inside CurrentHomeProvider");
  return ctx;
}
```

**Nesting:** `CurrentHomeProvider` goes inside `CurrentOrgProvider` in `src/app/[orgSlug]/layout.tsx`. The layout already has the resolved org and member; pass `member.primaryHomeId` as the default.

**Admin "All homes":** decision deferred to Baba (see PLAN.md §12 Step 3 deferred fixes). Default: switcher shows only the current home; admin sees all homes from `homes.list`.

**Switcher component:** render `null` or a skeleton while `ready === false` to avoid a pop-in. See §12 deferred — the switcher slot needs a placeholder in `HeaderFrame` to prevent layout shift.

---

## 5. Settings → Homes UI

**Primary source:** [shadcn.io blocks — CRUD patterns](https://www.shadcn.io/blocks) (read 2026-11-06)  
**Design system:** PLAN.md §7 — tokens, `rounded-md`/`rounded-lg`, flat, `text-sm`

### Recommended pattern: compact table + edit-in-Sheet

shadcn.io blocks confirm this as the standard pattern for settings-style CRUD lists.

**List (table):**
- `Table`, `TableHeader`, `TableRow`, `TableCell` from shadcn
- Columns: Home name | Timezone | Status badge | Actions (Edit / Archive)
- Dense rows — `py-2 px-4`, no card grid (too spacious for settings)
- Empty state: "No homes yet. Add your first home." with "Add home" button

**Add / Edit (Sheet):**
- `Sheet`, `SheetContent`, `SheetHeader`, `SheetTitle`, `SheetFooter` from shadcn
- Slide in from the right, `side="right"`, `size="sm"` (400px)
- Form fields: Home name (text), Timezone (select/combobox with IANA zone list)
- Unsaved changes on close → inline discard prompt inside sheet footer (not a second dialog)
- Submit calls `homes.create` / `homes.update`

**Archive (inline confirmation):**
- Clicking Archive opens an `AlertDialog` ("Archive Merritt? Staff assigned here will keep their primary home setting.")
- Last active home: button is disabled + `Tooltip` explaining why. Guard also lives on the server.
- "Cannot archive" is a `CONFLICT` error thrown by the mutation.

**Timezone combobox:**
- Use a `Combobox` (shadcn Command + Popover) over a plain `<select>` — there are ~600 IANA zones; searchable is essential.
- Seed the list from `Intl.supportedValuesOf("timeZone")` (browser) or a curated subset. Validate the final value with `Info.isValidIANAZone(zone)` before submit.

**Onboarding first-home step:**
- After org creation, redirect to a "Create your first home" step before landing on `/[slug]/dash`.
- Same form fields. Store result, then redirect.

---

## 6. convex-test + vitest setup

**Primary source:** [docs.convex.dev/testing/convex-test](https://docs.convex.dev/testing/convex-test) (read 2026-11-06)

### Install (Step 3 adds these deps)

```
bun add -d convex-test vitest @edge-runtime/vm
```

### vitest.config.ts (Vitest 4 / projects approach — recommended by docs)

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "convex",
          include: ["convex/**/*.test.{ts,js}"],
          environment: "edge-runtime",
        },
      },
      {
        extends: true,
        test: {
          name: "frontend",
          include: ["**/*.test.{ts,tsx,js,jsx}"],
          exclude: ["convex/**"],
          environment: "jsdom",
        },
      },
    ],
  },
});
```

> Source: docs.convex.dev/testing/convex-test — vitest.config section, Vitest 4 form

### Test file structure

```ts
// convex/homes.test.ts
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("cross-org: member of org A cannot fetch org B home", async () => {
  const t = convexTest(schema, modules);

  // Seed org A with an admin and a home
  const asAdminA = t.withIdentity({ name: "Admin A" });
  const orgAId = await asAdminA.mutation(api.orgs.create, {
    name: "Org A", slug: "org-a",
  });
  const homeAId = await asAdminA.mutation(api.homes.create, {
    orgId: orgAId, name: "Home A", timezone: "America/Detroit",
  });

  // Seed org B with a separate admin
  const asAdminB = t.withIdentity({ name: "Admin B" });
  const orgBId = await asAdminB.mutation(api.orgs.create, {
    name: "Org B", slug: "org-b",
  });

  // Admin B tries to fetch org A's home — must get NOT_FOUND
  await expect(async () => {
    await asAdminB.query(api.homes.get, { orgId: orgBId, homeId: homeAId });
  }).rejects.toThrowError("Not found");
  // Note: check err.data.code === "NOT_FOUND" for code-based assertions (see below)
});

test("staff cannot call adminMutation", async () => {
  const t = convexTest(schema, modules);
  // ... seed org, add staff member ...
  const asStaff = t.withIdentity({ name: "Staff" });
  await expect(async () => {
    await asStaff.mutation(api.homes.archive, { orgId, homeId });
  }).rejects.toThrowError("FORBIDDEN");
});
```

### Checking ConvexError codes

The docs show `rejects.toThrowError("message substring")`. For structured error code checks, catch and inspect `err.data`:

```ts
try {
  await asStaff.mutation(api.homes.archive, { orgId, homeId });
  throw new Error("Should have thrown");
} catch (err: any) {
  expect(err.data?.code).toBe("FORBIDDEN");
}
```

### t.withIdentity

```ts
const asSarah = t.withIdentity({ name: "Sarah" });
// If not provided, issuer, subject, tokenIdentifier are auto-generated.
// Use t (no identity) for unauthenticated calls.
```

Source: docs.convex.dev — `t.withIdentity` section, verbatim.

### Cross-org test checklist (Step 3 required tests)

Per PLAN.md §3 Step 3:

| Test | Expected |
|---|---|
| Org A member calls a query with org B's orgId | `FORBIDDEN` |
| Org A member fetches org B's home by ID | `NOT_FOUND` |
| Staff calls `adminMutation` | `FORBIDDEN` |
| Archiving the last active home | `CONFLICT` |
| Unauthenticated call to any org function | `UNAUTHENTICATED` |

---

## Open questions for Baba

1. **Admin "All homes" in switcher:** should admins be able to view data across all homes at once? (affects home-switcher scope and many future queries)
2. **Michigan IANA zones for onboarding:** default timezone for new homes — `"America/Detroit"` or leave blank?
3. **Audit log retention cron:** 6-year retention confirmed. Run monthly or weekly?
4. **Onboarding flow:** after org creation, go directly to "create first home" or allow skipping?

---

## Sources

- convex-helpers customFunctions.ts: https://raw.githubusercontent.com/get-convex/convex-helpers/main/packages/convex-helpers/server/customFunctions.ts
- Stack article on custom functions: https://stack.convex.dev/custom-functions
- Luxon API docs v3.7.2: https://moment.github.io/luxon/api-docs/index.html#infoisvalidianazone
- Luxon timezone guide: https://moment.github.io/luxon/#/zones (page rendered as shell; API docs above were the working source)
- convex-test official docs: https://docs.convex.dev/testing/convex-test
- Next.js hydration mismatch (2026): https://www.iloveblogs.blog/post/nextjs-hydration-mismatch-fix
- shadcn.io CRUD blocks: https://www.shadcn.io/blocks
- PLAN.md §3, §5, §6, §7, §12 (project file)
- convex/_generated/ai/guidelines.md (project file)
