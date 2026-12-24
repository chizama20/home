# Step 6 — Phase 0 Research
## Shifts: home-local time math, shift model + indexes, draft/publish, open shifts + requests, notifications, week-grid UI

**Written:** 2026-12-21
**Purpose:** Primary-source findings for backend-demon and frontend-god to build Step 6 (6a model + week grid → 6b publish + notify → 6c open shifts + requests) from. Every claim cites its source. Sources are the installed packages in `node_modules/` (versions given), the Convex backend source on GitHub, official Convex docs, W3C specs, and first-party help centers. Claims I could not verify are marked **⚠ unverified**. Version-sensitive claims are marked **⏱ version-sensitive**. Every time-zone vector in §1 was **computed by running code** (Node and Bun) and cross-checked against native `Temporal`. None was worked out by hand.

---

## 0. Installed versions and project context

| Thing | Value | Source |
|---|---|---|
| `convex` | **1.46.0** | `node_modules/convex/package.json` |
| `@convex-dev/resend` | 0.2.10 (mounted) | `package.json`, `convex/convex.config.ts:31` |
| `@convex-dev/rate-limiter` | 0.5.0 (mounted) | same |
| `convex-test` | ^0.0.71, Vitest `environment: "edge-runtime"` | `package.json`, `vitest.config.ts` |
| Local Node (runs `convex-test`) | v22.15.0, V8 12.4, ICU 76.1, tz 2025a | `node -e "process.versions"` |
| Local Bun | 1.4.2 (JavaScriptCore) | `bun --version` |
| Luxon / date-fns / `@date-fns/tz` | **none installed** | `ls node_modules` |

Project rules this research builds on:
- PLAN §3 Step 6: "a shift belongs to the home-local day of its `startsAt`. Duration = `endsAt - startsAt` in ms, never from clock times (overnight shifts are 7 or 9 h on DST nights). Free-form start/end — no shift-type enum."
- PLAN §6 says "**Luxon for zone math**", but Luxon is not installed, and §1 below recommends against adding it (open question 1).
- PLAN §11 (Nov 14): `localDateString` / `startOfLocalDay` were deferred to Step 6. "week/day boundaries designed with DST tests in Step 6".
- PLAN §11 also records "Free-form shifts, no AM/PM/Overnight enum; no daily shift gate" and "Default timezone for new homes: `America/Detroit`".
- `convex/lib/timezones.ts` already uses `Intl.DateTimeFormat(..., { timeZone })` and `Intl.supportedValuesOf("timeZone")` in the Convex runtime, so the Intl time-zone APIs are proven to work there.
- Shift fields planned in PLAN §6: `shifts` (orgId, homeId, memberId?, startsAt, endsAt, status, note?, publishedAt?) and `shiftRequests` (orgId, type, shiftId, requesterId, targetMemberId?, status, decidedBy?).

---

## 1. Time-zone math in the Convex runtime

### 1.1 What the runtime gives you

**`Intl.DateTimeFormat` with IANA zones: yes, and already in use.**
- `convex/lib/timezones.ts` runs in Convex today.
- The Convex runtime docs say only that it is "based on V8" and has "access to most web standard globals". They don't mention `Intl` or `Temporal` ([docs.convex.dev/functions/runtimes](https://docs.convex.dev/functions/runtimes)).
- Convex patches `Intl.DateTimeFormat.prototype.format`/`formatToParts` so that a call **with no date argument** uses the frozen function time, not V8's clock (`npm-packages/udf-runtime/src/00_temporal.ts`, `patchDateTimeFormat`, convex-backend `main` @ `26984c6`, 2026-12-21). Always pass an explicit ms value anyway.

**`Temporal`: present in the backend source, but not usable for us yet.**
- convex-backend `main` pins `rusty_v8` 149.2.12 = **V8 14.9.207.2** (`Cargo.toml:282` → `convex/rusty_v8@f96ea50` `Cargo.toml:3`, `README.md`). It builds with `v8_enable_temporal_support = true` (`.gn:90`).
- The UDF runtime calls `setupTemporal(global)`. It overrides `Temporal.Now.*` to return the frozen UDF time (`npm-packages/udf-runtime/src/00_temporal.ts`; `setup.ts:39-41`: "V8 installs Temporal when deserializing a context, after snapshot setup").
- ⏱ ⚠ unverified: whether the **cloud** deployment we use runs this exact build. The open-source `main` is strong evidence but not proof.
- **Blocker: `convex-test` runs in `@edge-runtime/vm` on local Node 22, and `typeof Temporal` there is `"undefined"`.** I ran `new EdgeVM().evaluate('typeof Temporal')` → `undefined`. Plain Node 22 (V8 12.4) is the same.
- Code that uses `Temporal` would pass in production and crash in every test. **Don't use `Temporal` in Step 6.** Revisit once the test runtime has it.
- Bun 1.4.2 does have `Temporal` (`typeof Temporal === "object"`). I used it only as an independent oracle to cross-check the Intl results.

**Wall clock.** `Date.now()` is frozen for the whole function ([runtimes docs](https://docs.convex.dev/functions/runtimes)), and the guidelines say "Do not read the wall clock in a query. Pass current time as an argument" (`convex/_generated/ai/guidelines.md:90`). Queries such as "my upcoming shifts" and "this week" therefore take the week start (or `now`) as an argument from the client.

**tz data.**
- Convex links ICU data crate `icudtl = "0.77.1"` (convex-backend `Cargo.toml:113`). Local Node has ICU 76.1 / tz 2025a.
- US DST rules (second Sunday in March, first Sunday in November, 2:00 local) have been stable since 2007. Both engines agree on every vector below.

### 1.2 Options compared

| Option | Works in Convex prod | Works in `convex-test` (Node 22 edge VM) | Works in browser | Size | Verdict |
|---|---|---|---|---|---|
| Hand-written helper on `Intl.DateTimeFormat#formatToParts` (§1.4) | Yes (same API as `timezones.ts`) | Yes (verified) | Yes | ~60 lines, 0 deps | **Recommended** |
| `@date-fns/tz` 1.5.0 (`TZDate`, `tz()`, `tzOffset`, `tzScan`) | ⚠ likely (the README says Hermes needs `Intl.DateTimeFormat` polyfills, which implies it is Intl-based) | likely | Yes | `TZDateMini` "only 916 B", `TZDate` ~1.2 kB ([github.com/date-fns/tz](https://github.com/date-fns/tz)) | Fine fallback. The README is silent on gap/fold handling. The repo has "moved to the date-fns monorepo". |
| Luxon 3.7.2 (PLAN §6) | likely (Intl-based) | likely | Yes | Much larger, own `DateTime` type | Not needed for the handful of operations we use |
| Native `Temporal` | ⏱ yes on backend `main` | **No** | uneven ⚠ | 0 | Not until the tests can run it |

### 1.3 The operations Step 6 needs

1. **`localDateString(ms, zone)`** gives the home-local `YYYY-MM-DD`. This is what "a shift belongs to the local day of `startsAt`" means.
2. **`startOfLocalDay(dateStr, zone)`** gives the UTC ms of local 00:00. Local midnight always exists in America/Detroit, because the transitions happen at 02:00.
3. **`zonedWallToUtc(date, time, zone)`** converts the admin's free-form "Mar 7, 23:00" into UTC ms. It has to choose a policy for:
   - **gap** (spring-forward, e.g. 02:30 on 2026-03-08 doesn't exist);
   - **fold** (fall-back, e.g. 01:30 on 2026-11-01 happens twice).
   Temporal's `disambiguation: "compatible"` moves gaps forward and takes the **earlier** fold instant. I reproduced that policy and it matches Temporal on all vectors.
4. **Calendar arithmetic on date strings** (`addDays`, `weekday`, `weekStart(date, weekStartsOn)`). Do it with `Date.UTC` on the date parts, never by adding `n * 86_400_000` to an instant.
5. **Week bounds:** `[startOfLocalDay(weekStart), startOfLocalDay(addDays(weekStart, 7)))`. A DST week is **167 h or 169 h** long.

**Performance note (measured).**
- 10,000 `formatToParts` calls with a cached formatter took about 160 ms on Node 22. Queries and mutations have **1 s of user-code time** ([limits](https://docs.convex.dev/production/state/limits)).
- So a week-grid query should compute **8 day boundaries once** and place each shift in a column by comparing `startsAt` against them. Don't format every shift.

### 1.4 Reference helper (verified)

This is the exact code that produced the vectors in §1.5 (scratch file `intl.mjs`). It is a starting point for `convex/lib/localTime.ts`, which should live where both `convex/` and `src/` can import it, because the **browser must convert wall time using the home's zone, not the browser's zone**.

```ts
const fmt = new Map<string, Intl.DateTimeFormat>();
function dtf(zone: string) {
  let f = fmt.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fmt.set(zone, f);
  }
  return f;
}
function parts(ms: number, zone: string) {
  const o: Record<string, number> = {};
  for (const p of dtf(zone).formatToParts(ms)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}
function offsetMs(ms: number, zone: string) { // local − UTC
  const p = parts(ms, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
export function zonedWallToUtc(y: number, m: number, d: number, hh: number, mm: number, zone: string) {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const offs = new Set([wall - 14 * 36e5, wall + 14 * 36e5, wall].map((t) => offsetMs(t, zone)));
  const valid = [...offs].map((o) => wall - o).filter((t) => offsetMs(t, zone) === wall - t).sort((a, b) => a - b);
  if (valid.length) return valid[0];              // fold → earlier instant
  return wall - offsetMs(wall - 14 * 36e5, zone); // gap → push forward ("compatible")
}
```

For production, add input validation (`VALIDATION` for a bad date or time) and decide whether a gap time should be **rejected** instead of pushed forward (open question 4).

### 1.5 Test vectors: America/Detroit 2026 + 2027 (computed and cross-checked)

**How they were produced.**
- `node vectors.mjs` used the Intl helper on Node 22.
- `bun vectors.mjs` ran the same helper on JavaScriptCore.
- `bun temporal.mjs` used native `Temporal` (`PlainDate#toZonedDateTime`, `hoursInDay`, `disambiguation`).
- All three outputs are identical; `diff` showed only JSON key order. The scripts live in the session scratchpad and can be pasted straight into `convex/lib/localTime.test.ts`.

**DST dates:**

| Year | Spring forward | Fall back |
|---|---|---|
| 2026 | Sun **2026-03-08** | Sun **2026-11-01** |
| 2027 | Sun **2027-03-14** | Sun **2027-11-07** |

**Local midnights (`startOfLocalDay`) and day lengths**

| Local date | UTC ms | ISO (UTC) | Day length |
|---|---|---|---|
| 2026-03-07 | 1772859600000 | 2026-03-07T05:00:00.000Z | 24 h |
| 2026-03-08 | 1772946000000 | 2026-03-08T05:00:00.000Z | **23 h** |
| 2026-03-09 | 1773028800000 | 2026-03-09T04:00:00.000Z | 24 h |
| 2026-10-31 | 1793419200000 | 2026-10-31T04:00:00.000Z | 24 h |
| 2026-11-01 | 1793505600000 | 2026-11-01T04:00:00.000Z | **25 h** |
| 2026-11-02 | 1793595600000 | 2026-11-02T05:00:00.000Z | 24 h |
| 2027-03-13 | 1804914000000 | 2027-03-13T05:00:00.000Z | 24 h |
| 2027-03-14 | 1805000400000 | 2027-03-14T05:00:00.000Z | **23 h** |
| 2027-03-15 | 1805083200000 | 2027-03-15T04:00:00.000Z | 24 h |
| 2027-11-06 | 1825473600000 | 2027-11-06T04:00:00.000Z | 24 h |
| 2027-11-07 | 1825560000000 | 2027-11-07T04:00:00.000Z | **25 h** |
| 2027-11-08 | 1825650000000 | 2027-11-08T05:00:00.000Z | 24 h |

**Overnight 23:00 → 07:00 shifts**

| Shift (local) | `startsAt` | `endsAt` | `endsAt − startsAt` | Belongs to |
|---|---|---|---|---|
| 2026-03-07 23:00 → 03-08 07:00 | 1772942400000 | 1772967600000 | **7 h** | 2026-03-07 |
| 2026-10-31 23:00 → 11-01 07:00 | 1793502000000 | 1793534400000 | **9 h** | 2026-10-31 |
| 2027-03-13 23:00 → 03-14 07:00 | 1804996800000 | 1805022000000 | **7 h** | 2027-03-13 |
| 2027-11-06 23:00 → 11-07 07:00 | 1825556400000 | 1825588800000 | **9 h** | 2027-11-06 |
| 2026-03-08 23:00 → 03-09 07:00 (control) | 1773025200000 | 1773054000000 | 8 h | 2026-03-08 |

**Edge vectors**

| Case | Result |
|---|---|
| Gap: 2026-03-08 02:30 (doesn't exist) → "compatible" | 1772955000000 = 2026-03-08T07:30Z = **03:30 EDT** |
| Fold: 2026-11-01 01:30 → earlier | 1793511000000 (01:30 **EDT**, UTC−4); local day 2026-11-01 |
| Day ownership at the boundary | `1793505599999` → **2026-10-31**; `1793505600000` → **2026-11-01** (half-open `[start, nextStart)`) |
| Week starting Sun 2026-11-01 | `[1793505600000, 1794114000000)` = **169 h** |

**Week starts** (Sun-start / Mon-start):

| Date | Sunday-start week | Monday-start week |
|---|---|---|
| 2026-03-08 | 2026-03-08 | 2026-03-02 |
| 2026-11-01 | 2026-11-01 | 2026-10-26 |
| 2027-03-14 | 2027-03-14 | 2027-03-08 |
| 2027-11-07 | 2027-11-07 | 2027-11-01 |

**Copy-last-week must add 7 *local* days, not 7 × 24 h** (same wall time one week later):

| Source shift start (local) | Source ms | Copied (+7 local days) ms | Real gap |
|---|---|---|---|
| 2026-03-01 23:00 | 1772424000000 | 1773025200000 (03-08 23:00) | **167 h** |
| 2026-10-25 09:00 | 1792933200000 | 1793541600000 (11-01 09:00) | **169 h** |
| 2027-03-07 07:00 | 1804420800000 | 1805022000000 (03-14 07:00) | 167 h |
| 2027-10-31 15:00 | 1825009200000 | 1825617600000 (11-07 15:00) | 169 h |

Adding `7 * 86_400_000` would move these shifts by an hour (e.g. 23:00 → 22:00 or 00:00, which also lands on the wrong local day).
- Copy **both ends by wall time**. A copied 23:00–07:00 shift then has the correct 7/8/9 h duration for its new week.
- Native `Temporal` (`ZonedDateTime#add({ days: 7 })`) produced identical numbers.

### 1.6 Week start day

- `new Intl.Locale("en-US").getWeekInfo()` returns `firstDay: 7` (Sunday) on both Node 22 and Bun (run locally). Sunday is the US convention.
- When I Work lets you view the scheduler by "week (default), day, 2 weeks, or month" ([schedule views](https://help.wheniwork.com/articles/schedule-views-computer)).
- Week start should be an **org setting**, because it should line up with the pay period that Step 9 timesheets use. Default Sunday (open question 2).

---

## 2. Shift data model and indexing on Convex

**Sources:** [indexes docs](https://docs.convex.dev/database/reading-data/indexes/) · [limits](https://docs.convex.dev/production/state/limits) · [OCC](https://docs.convex.dev/database/advanced/occ) · [How Convex Works](https://stack.convex.dev/how-convex-works) · `convex/_generated/ai/guidelines.md`

### 2.1 Index rules that shape the design

- A range is "0 or more `.eq`", then optional `.gt/.gte`, then optional `.lt/.lte`. "Each equality expression must compare a different index field, starting from the beginning and in order" ([indexes](https://docs.convex.dev/database/reading-data/indexes/)).
- A query "will scan the rows in the range you specify", and "`.filter()` doesn't affect which documents are scanned" (same page).
- Indexes can have up to 16 fields, with 32 indexes per table (same page).
- `_creationTime` is the final tie-breaker in index order (same page; guidelines:99).
- Name every field and bound every list (guidelines:46, 91; PLAN §6).

### 2.2 Week grid by home (rows = members, columns = days)

- **Query:** `by_homeId_and_startsAt`, `q.eq("homeId", h).gte("startsAt", weekStartMs).lt("startsAt", weekEndMs)`, with `.take(N)` (e.g. 1,000).
- Because a shift belongs to the local day of `startsAt`, this half-open range is **exactly** the week. No look-back is needed for display.
- Place shifts into columns using the 8 precomputed boundaries (§1.3). Group into rows by `memberId`. Open shifts (`memberId` unset) go in an "Open shifts" row (When I Work's OpenShifts row is the model; §4).
- Before querying, check the home with `getOwned` (PLAN §5 rule 3). `homeId` then implies `orgId`, so the index doesn't need `orgId` first.
- **Staff "my shifts":** `by_memberId_and_startsAt` over a bounded window, then `status === "published"`. A post-filter is fine here because the range is one member × one or two weeks.
- An optional index `by_homeId_and_status_and_startsAt` would let 6b list drafts in a week without scanning published rows. At AFC scale (a few homes × ~3 shifts/day) a post-filter on the week range is cheap. Add the index only if a query needs it.

### 2.3 Overlap detection (`CONFLICT`) for one member across homes

**Two intervals `[s1,e1)` and `[s2,e2)` overlap iff `s1 < e2 && s2 < e1`.** An index can range on only one field (`startsAt`), so bound the look-back with a maximum shift length:

```
MAX_SHIFT_MS = 24h (enforced on every write: 0 < endsAt − startsAt ≤ MAX_SHIFT_MS)
candidates = by_memberId_and_startsAt
             .eq("memberId", m)
             .gt("startsAt", newStart − MAX_SHIFT_MS)
             .lt("startsAt", newEnd)
conflict   = candidates.some(c => c._id !== editingId && c.endsAt > newStart)
```

- Because `memberId` is per org (`members` row), this catches overlaps **across all homes in the org**, which is what PLAN Step 6 asks for.
- It does **not** catch the same human working in two different orgs. That would need a `users`-level index. Out of scope; noted as a risk.
- Check drafts **and** published shifts. A draft that collides with a published shift is still a real conflict.
- At most ~2 shifts fall in that window per member, so the scan is tiny.
- **Concurrency safety:** "After querying the index, we record the index range we scanned in the transaction's read set" ([How Convex Works](https://stack.convex.dev/how-convex-works)).
  - If two admins concurrently assign the same member to overlapping shifts, each mutation's insert lands inside the range the other read. One commits. The other conflicts and is retried "at a new begin timestamp past the conflict write" (same source), sees the first shift, and throws `CONFLICT`.
  - Convex "provides true serializability" ([OCC](https://docs.convex.dev/database/advanced/occ)). No locks or unique constraints are needed.

### 2.4 Copy last week at scale

**Limits** (per query/mutation, [limits page](https://docs.convex.dev/production/state/limits)):

| Limit | Value |
|---|---|
| Data read | **16 MiB** |
| Data written | **16 MiB** |
| Documents scanned | **32,000** |
| Index ranges read (`db.get` + `db.query` calls) | **4,096** |
| Documents written | **16,000** |
| User-code execution time | **1 s** (excludes database operations) |
| Scheduled functions per mutation | **1,000** |
| Total scheduled-function args per mutation | 16 MiB |
| Document size | 1 MiB |
| Function args | 16 MiB |
| Array elements | 8,192 |

**Budget for one home-week copy.**
- Sizing assumption: 3 shifts/day × 7 days = ~21 shifts (an over-generous 100). For each shift: 1 overlap range read + 1 shift insert + 1 audit row.
- That comes to ~100 index ranges and ~200 writes, under 2% of the limits. Even "copy all three homes" in one mutation is far below them.
- The limit that matters is index ranges: **4,096 ÷ 1 overlap query per shift** caps one mutation at roughly 4,000 copied shifts.
- If a home ever needed more, the guidelines' pattern applies: "process a batch and schedule a continuation with `ctx.scheduler.runAfter(0, …)`" and watch `await ctx.meta.getTransactionMetrics()` (guidelines:94; `node_modules/convex/dist/esm-types/server/meta.d.ts:127`). Convex 1.41+ also lets nested calls tighten `transactionLimits` (guidelines:29).

**Copy semantics:**
- Wall-time +7 local days for both ends (§1.5).
- Copies land as **drafts**.
- Choose a conflict policy. When I Work offers "Allow Conflicts", "Avoid Conflicts" (conflicting copies move to OpenShifts; conflicts include "existing scheduled shifts and pending or approved time off requests"), "Overwrite Conflicts", and "Copy Previous Week's Shifts to OpenShifts", plus a per-user "Copy [user]'s Previous Week" ([copying shifts](https://help.wheniwork.com/articles/copying-shifts-and-schedules-computer)).
- For v1, recommend **Avoid**: a conflicting copy becomes an open draft shift and is reported back as "N shifts became open".
- Also skip members who are now deactivated by making their copies open.

### 2.5 Suggested shape (refines PLAN §6; final call belongs to backend-demon + senior-architect)

```
shifts: orgId, homeId, memberId?, startsAt, endsAt, status: "draft" | "published",
        note?, publishedAt?, createdBy, updatedAt
  indexes: by_homeId_and_startsAt, by_memberId_and_startsAt, by_orgId_and_startsAt
shiftRequests: orgId, homeId, shiftId, type: "claim" | "drop" | "swap",
        requesterId, targetMemberId?, targetShiftId?, status, decidedBy?, decidedAt?, note?
  indexes: by_orgId_and_status, by_shiftId, by_requesterId_and_status (staff "my requests")
notifications (6b): orgId, memberId, kind, homeId?, shiftId?, weekStart?, readAt?
  indexes: by_memberId_and_readAt (unread badge, bounded take)
```

- **Open shift** = `memberId` unset. That needs no extra enum, and it keeps PLAN's "no shift-type enum" rule.
- Index rows with an unset `memberId` sort together (`undefined` is an indexable value), so open shifts don't pollute any member's range.

---

## 3. Draft vs published: how the products model it

**Sources:** When I Work help center (fetched) · Sling help center (fetched) · 7shifts and Homebase help centers. **⚠** 7shifts returned HTTP 403 and Homebase's help center returned 401/redirect to the fetch tool. Their claims below come from the official pages' text **as quoted in search-engine results** (official URLs given), not from a direct fetch.

| | Publish unit | What staff see before publish | Edits after publish | "Unpublished" indicator | Notify options |
|---|---|---|---|---|---|
| **When I Work** | View range: "publish the schedule for the day, week, or month that you're currently viewing". Advanced: users, positions, date range. Single shift via "Create & Publish". | "the employee cannot see the shift until you publish it" | Saving a change to a published shift is a notification trigger. The orange button means "only new changes will be published by clicking the button". | "Unpublished shifts have diagonal lines" | "Notify users with changes" / "Notify all users". Re-send to all or individuals. "Users are not notified when their shifts are unpublished." ([publishing](https://help.wheniwork.com/articles/publishing-the-schedule-computer)) |
| **Sling** | Mass-publish a day, week, month or custom range. Employees get one summary notification. Filtered-out shifts stay unpublished. | "Unpublished shifts are visible only to admins and managers." | "Sling automatically sends notifications to employees when they are assigned to shifts, when their existing shifts are edited, or when available shifts are published." | (unpublished state) | Automatic ([publishing the schedule](https://support.getsling.com/en/articles/2772240-publishing-the-schedule), [publish specific shifts](https://support.getsling.com/en/articles/1997150-publish-specific-shifts)) ⚠ via search excerpt |
| **7shifts** ⚠ | Per department/week. Single assigned or open shift can be published alone. | Draft colour, hidden from employees | Changes to a published schedule "won't reach your team until you publish again". **Publish Changes** button. | Draft colour | "Only those with changes" (default) / "Everyone" / "No one". Push if app, else email ([Make Changes to a Published Schedule](https://kb.7shifts.com/hc/en-us/articles/31600949391891), [Publish a Schedule](https://kb.7shifts.com/hc/en-us/articles/4417514210067-Publish-a-Schedule)) |
| **Homebase** ⚠ | Publish the schedule (week) | — | Hit Publish again so staff get the changes | — | "everyone, only those employees with changes, or no-one". Email + push; SMS on paid plans ([Scheduling](https://support.joinhomebase.com/hc/en-us/articles/360050896152-Scheduling), [Scheduling 101](https://support.joinhomebase.com/hc/en-us/articles/115003397932-Scheduling-101)) |

**Takeaways for us.**
- All four keep **per-shift publish state**, plus a bulk "publish this range" action.
- Three of them (When I Work, 7shifts, Homebase) treat edits to a published schedule as **pending changes** that need a republish. The default notify option is "only people with changes".
- Building true "pending edits to a published shift" (staff keep seeing the old time until republish) means storing a **published snapshot** next to the draft values (e.g. `published: { startsAt, endsAt, memberId }`).
- The simpler v1 is the Sling behaviour: an edit to a published shift goes live immediately and notifies the affected people. Drafts stay hidden until "Publish week". Open question 3.
- "Users are not notified when their shifts are unpublished" (When I Work) is a trap for an AFC staffing app. If a published shift is deleted or reassigned, **the person who loses it must be told**.

---

## 4. Open shifts and requests (claim, drop, swap) + atomic claims

### 4.1 Product flows

**When I Work** ([OpenShifts](https://help.wheniwork.com/articles/publishing-openshifts), [get your shifts covered](https://help.wheniwork.com/articles/get-your-shifts-covered-computer), [processing shift requests](https://help.wheniwork.com/articles/processing-shift-requests-computer)):
- Open shifts:
  - Default is first come, first served: "The first user to view and accept the OpenShift gets it automatically."
  - Optional "Require pick up approval" lets users bid, and a manager picks one.
  - Eligibility: qualified position, "not already scheduled for a published shift", not on approved time off.
- Release / drop / swap:
  - Staff can release a shift to OpenShifts, drop it to a coworker, or swap it.
  - "Require Manager Review for Swaps and Drops" adds a Pending Approval state.
  - The original worker keeps the shift until someone accepts.
  - Managers can narrow the offered users or shifts before approving.

**Sling** ([available shifts, swaps, offers](https://support.getsling.com/en/articles/12824084-available-shifts-shift-swaps-and-shift-offers)):
- Three flows: available shifts (posted by managers or released by staff), swaps ("within 2 weeks"), and offers (to a named coworker).
- Approval depends on settings: "If automatic approval is enabled, the shift will be assigned to you immediately."
- "You are still responsible for the shift until someone else takes it and/or a manager approves the swap."
- The page doesn't say who wins when several people apply.

**7shifts** ⚠ ([Shift Pool overview](https://kb.7shifts.com/hc/en-us/articles/31854832817299), [approve/deny](https://kb.7shifts.com/hc/en-us/articles/4417505005459), [settings](https://kb.7shifts.com/hc/en-us/articles/33771308977555)):
- The Shift Pool is the hub for these requests. Employees "bid" on dropped shifts.
- "Manager Approval for Shift Changes": when off, trades take effect when the other employee accepts. When on, managers must approve.
- Bids are listed oldest first.

**Homebase** ⚠ ([shift swapping](https://www.joinhomebase.com/employee-scheduling/shift-swapping), marketing page):
- Employees arrange covers or trades, then "send requests for manager approval".
- Open shifts can be claimed in the app.
- This matches PLAN §7: "Open shifts can be claimed; trades/drops go through admin".

### 4.2 State machine that fits all of the above

**`claim`** (staff → open published shift):
- If `approvalRequired`: `pending` → `approved` | `denied` | `cancelled` | `expired`. Approving one claim auto-denies the other pending claims on that shift.
- Otherwise: an immediate assign, recorded as an `approved` request for audit.

**`drop`** (staff gives up an assigned published shift):
- `pending` → `approved` (shift becomes open, `memberId` cleared) | `denied` | `cancelled` | `expired`.
- The requester stays responsible until approval (Sling, When I Work).

**`swap`** (requester's shift ↔ target member's shift, or a give-away to a named target):
- `pending_target` → `pending_admin` → `approved` | `denied`. Either side can `cancel`.
- `expired` once the shift starts.

**Invalidation:** editing, deleting, reassigning or unpublishing a shift cancels its open requests in the same mutation.

### 4.3 Atomic claims with Convex OCC

- **Every mutation is a serializable transaction.** "the writes all commit if every version in the read set is still the latest version of that record", and Convex "provides true serializability" ([OCC](https://docs.convex.dev/database/advanced/occ)).
- On conflict, "The function runner will then retry … at a new begin timestamp past the conflict write". Retrying is safe because writes are buffered until commit ([How Convex Works](https://stack.convex.dev/how-convex-works)). The guidelines warn that "transactions split across calls can race" (guidelines:27). So the claim check and the write must live in **one** mutation, not in an action that calls a query and then a mutation.
- **First-come claim:** one mutation does all of the following.
  1. `getOwned(shift)`.
  2. Assert `status === "published" && memberId === undefined && startsAt > now`.
  3. Run the overlap check for the claimer (§2.3).
  4. `patch(shift, { memberId })`.
  5. Write the request/audit row.
- Two staff tapping "Claim" at once both read the shift at the same version. One commits. The other is retried, now sees `memberId` set, and throws `CONFLICT` ("Someone already picked this up"). No locks are needed.
- **Approval flows:** the approve mutation must **re-check everything at decision time**:
  - shift still published;
  - still assigned to the requester (drop/swap) or still open (claim);
  - not started;
  - no overlap for the receiving member.
  The request may be hours old, and OCC makes the re-check plus write atomic.
- **Hot spots:** an OCC retry costs only a re-run. Contention would matter only if hundreds of people hit one document. A group home's open shift won't.

---

## 5. Notifications from Convex

| Channel | What it takes | Fit for v1 |
|---|---|---|
| **Email via `@convex-dev/resend` 0.2.10** (already mounted, `convex/convex.config.ts:31`) | `resend.sendEmail(ctx: MutationCtx \| ActionCtx, …)` (`node_modules/@convex-dev/resend/dist/client/index.d.ts:1294`). Enqueued inside the publishing mutation, so it is transactional: no email if the publish rolls back. Idempotency key supported (`index.d.ts:1233`). The hourly cleanup cron already purges stored bodies (`convex/crons.ts`). | **Yes:** one digest per affected member per publish ("Your schedule for the week of Mar 8 at <home> was published — open the app"), plus "your shift changed/was removed" for published edits. |
| **In-app `notifications` table** | A plain table + an indexed unread query. Convex reactivity pushes badge updates live. Works on every device with zero setup. | **Yes:** source of truth. Email is a nudge to open the app. |
| **Web push (PWA)** | Next 16 docs: supported on "iOS 16.4+ for applications installed to the home screen", Safari 16 on macOS 13+, Chromium, Firefox. Needs a service worker, VAPID keys, a stored `PushSubscription`, and the `web-push` npm library (`node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md:84-95, 417-447`). `web-push` is a Node library, so on Convex it would run in a `"use node"` action (guidelines:107). | **Later.** iOS staff would have to install the PWA first. That is real setup plus a subscriptions table for little v1 gain. |

**PHI rule.**
- Resend won't sign a BAA (`docs/step-5-phase0-research.md` §4.5; PLAN §10 lists the Resend BAA under Step 10).
- Shift emails must therefore carry **no resident data**: only the staff member's own name, home name, dates and times, and a link.
- Shift data itself isn't PHI. A home name alone identifies no resident (⚠ judgment call, not legal advice).
- **Notification preferences** (7shifts and When I Work both honour per-user settings) can wait. v1 can send in-app always and email for publish and changes.

---

## 6. Week-grid UI: desktop, 375 px, accessibility

### 6.1 Product patterns

**When I Work desktop.**
- "Users" view: employees in the left column, days across the top.
- "Positions" view: one row per position.
- Week is the default range, with day, 2-week and month also available ([schedule views](https://help.wheniwork.com/articles/schedule-views-computer)).
- OpenShifts get their own row ([OpenShifts](https://help.wheniwork.com/articles/publishing-openshifts)).
- Unpublished shifts use a diagonal-stripe pattern ([publishing](https://help.wheniwork.com/articles/publishing-the-schedule-computer)).

**When I Work iPhone.**
- Views: "All Shifts", "OpenShifts", "My Shifts".
- Each shows one week, with a week strip at the top: tap a date to jump to it, and "A dot under a date indicates there are shifts on that day".
- Swipe to change weeks. Daily and weekly hour totals. "Add a Shift" control ([iPhone schedule views](https://help.wheniwork.com/articles/schedule-views-iphoneipad)).
- In short, on a phone the member × day matrix collapses into **a week strip plus a day list**.

**Homebase** ⚠: hover a shift to move, edit, copy or delete it (Homebase marketing/guide pages via search excerpt). We don't copy this: hover doesn't exist on touch and isn't keyboard-reachable.

### 6.2 Accessibility (WAI-ARIA APG + WCAG 2.2)

**Table vs grid.**
- A table is "a static tabular structure". "The grid pattern is used to make an interactive widget that has a tabular structure." "If the number of widgets is large, replacing the table with a grid can dramatically reduce the length of the page tab sequence." The APG's note still prefers native HTML `table` where possible ([table pattern](https://www.w3.org/WAI/ARIA/apg/patterns/table/)).
- For scale: 15 members × 7 days of "add" buttons plus shift chips is 100+ tab stops. That is exactly the case the APG describes.

**Grid behaviour** ([grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)):
- "Only one of the focusable elements contained by the grid is included in the page tab sequence."
- Arrows move one cell. Home/End move within the row. Ctrl+Home/End jump to the first/last cell. Page Up/Down move "an author-determined number of rows".
- Enter/F2 switch to the cell's widget. "Escape: restores grid navigation."
- Roles: `grid` / `row` / `columnheader` / `rowheader` / `gridcell`; `aria-readonly` on cells that can't be edited.
- "If the grid role is applied to an HTML `table`, it is not necessary to use ARIA roles for rows and cells."
- Focus technique: "Managing Focus Within Components Using a Roving `tabindex`" (`tabindex="0"` on the active cell, `-1` elsewhere) ([keyboard interface practices](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)).

**WCAG 2.2.**
- 2.5.7 Dragging Movements (AA): any drag-to-move needs a single-pointer alternative ([Understanding 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)).
- 2.5.8 Target Size (Minimum) (AA): 24×24 CSS px ([Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)).
- Matters for shift chips at 375 px.

**Recommended pattern.**
- **Desktop:** a native `<table role="grid">`.
  - `<th scope="col">` day headers show date + weekday + total hours.
  - `<th scope="row">` member cells show name + weekly hours.
  - Roving tabindex across cells.
  - Enter on an empty cell opens the "Add shift" dialog prefilled with member + day. Enter on a shift opens its editor.
  - No inline text editing in cells; the dialog does the editing.
  - Each shift chip's accessible name reads like "Jane Doe, Saturday March 7, 11:00 PM to 7:00 AM next day, 7 hours, draft".
- **375 px:** the When I Work-style week strip (dots on days with shifts) plus a day list grouped by member, an "Open shifts" section, and a sticky "Add shift" button. Same dialog.
- **Drafts:** shown with a pattern (stripes or dashed border) **plus** a "Draft" text label. PLAN §7 says "Color is earned", so the draft state can't rely on colour alone.
- **Header:** "N unpublished changes · Publish week" for 6b.

---

## 7. Recommendations for Step 6

**Time.**
1. Add `convex/lib/localTime.ts`:
   - functions: `localDateString`, `startOfLocalDay`, `zonedWallToUtc`, `addDays`, `weekStart`, `weekBounds`;
   - built on `Intl.DateTimeFormat#formatToParts`, with no dependency;
   - importable from `src/` so the browser converts with the **home's** zone.
2. Turn the §1.5 vectors into `localTime.test.ts` as written.
3. Change PLAN §6 "Luxon for zone math" to "Intl helper in `convex/lib/localTime.ts`".
4. Don't use `Temporal` until the test runtime has it (§1.1).

**Model (6a).**
1. `shifts` as in §2.5. An open shift is one with `memberId` unset.
2. Enforce `0 < endsAt − startsAt ≤ MAX_SHIFT_MS` (24 h) on every write.
3. Week grid = one `by_homeId_and_startsAt` half-open range plus 8 precomputed boundaries.
4. Overlap check = bounded `by_memberId_and_startsAt` range (look-back `MAX_SHIFT_MS`) → `CONFLICT`. It covers all homes in the org and checks drafts too. OCC makes it race-free.
5. Copy last week:
   - one mutation, wall-time +7 local days on both ends;
   - copies land as drafts;
   - "avoid conflicts" policy (a conflicting or deactivated-member copy becomes an open draft);
   - report counts back to the admin.
6. Audit every write (PLAN §6). Bulk ops write one audit row per shift, which stays well inside the limits.

**Publish (6b).**
1. Per-shift `status: "draft" | "published"` and `publishedAt`.
2. "Publish week" publishes every draft in `[weekStart, weekEnd)` for the home in one mutation.
3. Staff queries return published shifts only.
4. v1 edit semantics (pending Baba): an edit or delete of a published shift goes live immediately and notifies the old and new assignee. Drafts stay hidden.
5. The header shows the draft count for the week.

**Notifications.**
1. A `notifications` table is the source of truth.
2. Plus one Resend email per affected member per publish, enqueued in the same mutation, with an idempotency key such as `publish:<homeId>:<weekStart>:<publishedAt>:<memberId>`.
3. Also email for changes or removals to published shifts.
4. No resident data in any email.
5. Web push later.

**Requests (6c).**
1. `shiftRequests` with claim/drop/swap and the §4.2 state machine.
2. Every approve or claim mutation re-checks the shift state and overlap at decision time.
3. Editing, deleting or reassigning a shift cancels its open requests.
4. Admin queue on Dash: `by_orgId_and_status` with `status = "pending" | "pending_admin"`, bounded.

**UI.**
1. Desktop `<table role="grid">` with roving tabindex and dialog editing.
2. At 375 px: week strip + day list.
3. Draft = pattern + text label.
4. No hover-only or drag-only actions.

### Open questions for Baba

1. **Zone library:** replace PLAN §6 "Luxon" with the dependency-free Intl helper? *Recommended: yes.* It is already verified on our engines, and `@date-fns/tz` is the fallback.
2. **Week start day:** Sunday or Monday, and should it be an org setting? *Recommended: org setting, default **Sunday**, matched to Precious AFC's pay period* (confirm with their payroll, which also feeds Step 9).
3. **Editing a published shift:**
   - (a) It goes live immediately and notifies the affected staff (Sling-style, simpler), or
   - (b) it stays as an "unpublished change" until republish (7shifts, When I Work, Homebase; needs a published snapshot)?
   *Recommended: (a) for v1*, plus a "notify?" checkbox on the edit dialog. Revisit (b) if admins ask.
4. **DST gap times:** if an admin types 02:30 on spring-forward night, reject it ("this time doesn't exist") or move it to 03:30? *Recommended: reject with `VALIDATION`* and a clear message. For the fall-back 01:00–02:00 fold, default to the first (EDT) occurrence.
5. **Maximum shift length:** 24 h? Do any Precious AFC staff work longer (live-in or 48 h weekends)? *Recommended: 24 h cap.* A longer stretch becomes two shifts.
6. **Open-shift claims:** first come, first served, or admin approval? *Recommended: admin approval by default*, since AFC staffing needs qualified people (med-passer training, ratios). Make it an org setting later.
7. **Swaps in v1?** *Recommended: ship claim + drop in 6c first, then swap if time allows.* Swap needs a two-party acceptance step.
8. **Copy-week conflicts:** "avoid conflicts" (conflicting copies become open drafts)? *Recommended: yes.* Never silently overwrite.
9. **Email for every published-shift edit, or only publish digests?** *Recommended: publish digest + edits/removals to published shifts starting within the next 7 days.* In-app for everything.
10. **Cross-org double booking** (same person employed by two orgs): ignore for v1? *Recommended: yes, ignore.* Members are per org, so it would need a `users`-level check.

### Risks

- **Test/prod runtime mismatch:** `Temporal` exists in prod (⏱ backend `main`) but not in `convex-test`. A stray `Temporal` call passes review and fails in tests, or the reverse once tests gain it. Add an ESLint `no-restricted-globals` rule for `Temporal` in `convex/`.
- **Wall-time conversion in the browser** must use the home zone. Using `new Date(y, m, d, h)` (browser-local) is the most likely bug. Share one helper and test it with a non-Detroit zone.
- **"+7 days" via ms arithmetic** silently breaks copy-week on DST weeks (§1.5).
- **Silent unpublish/removal** (When I Work doesn't notify) is dangerous for coverage. Always notify the person who loses a shift.
- **Stale approvals:** approving an old request without re-validating can double-book someone (§4.3).
- **Help-center drift:** the 7shifts and Homebase details were read from search excerpts of official pages (the direct fetch was blocked). Recheck them in a browser before copying exact UX.

---

## Sources

- Project: PLAN.md §3 Step 6, §5, §6, §7, §11 · `convex/_generated/ai/guidelines.md` (lines 27–29, 46, 80, 89–94, 99, 107) · `convex/lib/timezones.ts` · `convex/convex.config.ts` · `convex/crons.ts` · `convex/schema.ts` · `vitest.config.ts` · `docs/step-5-phase0-research.md` §4
- Installed packages: `node_modules/convex/package.json` (1.46.0), `node_modules/convex/dist/esm-types/server/meta.d.ts:127` · `node_modules/@convex-dev/resend/dist/client/index.d.ts:1233,1294` · `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` · `node_modules/@edge-runtime/vm` (`typeof Temporal` check)
- Convex backend source (main @ `26984c6`, read 2026-12-21): https://github.com/get-convex/convex-backend — `Cargo.toml` (v8 pin line 282, `icudtl` line 113), `npm-packages/udf-runtime/src/{00_temporal.ts,setup.ts,00_misc.ts}`, `crates/isolate/src/client.rs` (V8 flags) · https://github.com/convex/rusty_v8/tree/f96ea50cada46b69131b119534da94efe3606dc3 (`Cargo.toml`, `README.md`, `.gn`)
- Convex docs: https://docs.convex.dev/production/state/limits · https://docs.convex.dev/functions/runtimes · https://docs.convex.dev/database/reading-data/indexes/ · https://docs.convex.dev/database/advanced/occ · https://stack.convex.dev/how-convex-works
- Libraries: https://github.com/date-fns/tz (README) · npm registry: `@date-fns/tz` 1.5.0, `luxon` 3.7.2, `date-fns` 4.4.0 (`npm view`, 2026-12-21)
- Verification scripts (session scratchpad, not committed): `intl.mjs`, `vectors.mjs`, `temporal.mjs`, `copy.mjs`, run with Node v22.15.0 and Bun 1.4.2
- When I Work: https://help.wheniwork.com/articles/publishing-the-schedule-computer · https://help.wheniwork.com/articles/publishing-openshifts · https://help.wheniwork.com/articles/copying-shifts-and-schedules-computer · https://help.wheniwork.com/articles/schedule-views-computer · https://help.wheniwork.com/articles/schedule-views-iphoneipad · https://help.wheniwork.com/articles/get-your-shifts-covered-computer · https://help.wheniwork.com/articles/processing-shift-requests-computer
- Sling: https://support.getsling.com/en/articles/12824084-available-shifts-shift-swaps-and-shift-offers · https://support.getsling.com/en/articles/2772240-publishing-the-schedule · https://support.getsling.com/en/articles/1997150-publish-specific-shifts
- 7shifts (⚠ via search excerpts; direct fetch 403): https://kb.7shifts.com/hc/en-us/articles/31600949391891 · https://kb.7shifts.com/hc/en-us/articles/4417514210067-Publish-a-Schedule · https://kb.7shifts.com/hc/en-us/articles/31854832817299 · https://kb.7shifts.com/hc/en-us/articles/4417505005459 · https://kb.7shifts.com/hc/en-us/articles/33771308977555
- Homebase (⚠ via search excerpts; help center 401 to the fetch tool): https://support.joinhomebase.com/hc/en-us/articles/360050896152-Scheduling · https://support.joinhomebase.com/hc/en-us/articles/115003397932-Scheduling-101 · https://www.joinhomebase.com/employee-scheduling/shift-swapping
- W3C: https://www.w3.org/WAI/ARIA/apg/patterns/grid/ · https://www.w3.org/WAI/ARIA/apg/patterns/table/ · https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/ · https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html · https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
