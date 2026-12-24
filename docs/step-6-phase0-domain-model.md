# Step 6 — Phase 0 Domain Model
## Shifts: model and week grid, publish and notify, open shifts and requests

**Inputs:** PLAN.md §3 Step 6, §5, §6, §11 (Dec 21 rows), `docs/step-6-phase0-research.md`, GLOSSARY.md.
**Status:** draft for grilling (Dec 21, 2026). Nothing here is built.

---

## 0. Order of work inside Step 6

1. **6a Model and week grid:** `localTime` helper + tests, `shifts` table, org week-start setting, create/edit/delete/assign, overlap check, copy last week, admin week grid by home.
2. **6b Publish and notify:** publish a home's week, staff see published only, edits to published shifts go live (with "notify staff?"), `notifications` table, email digests.
3. **6c Open shifts and requests:** claim (admin approval) and drop requests, admin queue on Dash. Swaps only if time allows.

Each sub-part ends green, reviewed and click-tested. 6b depends on 6a; 6c depends on 6b (only published shifts can be claimed or dropped).

---

## 1. The model in one picture

```
Org ──< Home ──< Shift >── Member?            (memberId unset = open shift)
                   │
                   ├──< ShiftRequest (claim | drop [| swap])  >── Member (requester)
                   │
Member ──< Notification (in-app; email digest queued alongside)
Org.weekStartDay  (0 = Sunday … 6 = Saturday; default 0)
```

- A **Shift** belongs to one Home and, through the Home, one Org. It covers `[startsAt, endsAt)` in UTC ms.
- A shift's **day** is the home-local calendar day of `startsAt` (PLAN rule). Its **week** is the home-local week (per the org's week start) containing that day.
- **Duration** is `endsAt − startsAt` in ms, never derived from clock times.

---

## 2. Time (`convex/lib/localTime.ts`, 6a)

Dependency-free, built on `Intl.DateTimeFormat#formatToParts`. Importable from `src/` so the browser converts with the **home's** zone, never the device's.

| Function | Meaning |
|---|---|
| `localDateString(ms, tz)` | `"YYYY-MM-DD"` home-local date of an instant |
| `zonedWallToUtc(date, "HH:mm", tz)` | wall time → UTC ms; throws `VALIDATION` for a spring-forward gap time; fall-back fold → first occurrence |
| `startOfLocalDay(date, tz)` | UTC ms of local midnight |
| `addLocalDays(date, n)` | calendar arithmetic on `"YYYY-MM-DD"` |
| `weekStartDate(date, weekStartDay)` | the local date the week begins |
| `weekBounds(weekStartDate, tz)` | 8 UTC ms boundaries (7 days, half-open) |

Rules:
- **Never** add `7 × 24h` to move a shift a week. Copy = same wall times on the date 7 local days later, re-resolved with `zonedWallToUtc`.
- An ESLint `no-restricted-globals` rule bans `Temporal` in `convex/` and `src/` (absent in convex-test/Node 22).
- `localTime.test.ts` carries the research §1.5 America/Detroit 2026/2027 vectors plus one non-Detroit zone.

---

## 3. Schema changes

### 3.1 `orgs` (field added, 6a)
- `weekStartDay?: number` (0–6). Missing = 0 (Sunday). Admin edits it in Settings → Organization (6a builds the field and the setting; Step 9 pay periods reuse it).

### 3.2 `shifts` (new, 6a; status used from 6b)
| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | tenancy |
| homeId | Id<homes> | must be an active home of the org on create |
| memberId? | Id<members> | unset = open shift; must be an active member of the org when set |
| startsAt, endsAt | number | UTC ms; `endsAt > startsAt` and ends no later than the same wall time 4 local days later (Baba, Dec 21; supersedes 7 days) |
| status | "draft" \| "published" | 6a creates drafts only |
| publishedAt? | number | set on publish |
| note? | string | ≤ 500 chars; **no resident information** (staff-visible, may be emailed in 6b — the email shows time and home only) |
| createdBy | Id<members> | |
| updatedAt | number | |

Indexes: `by_homeId_and_startsAt` (week grid), `by_memberId_and_startsAt` (overlap + "my shifts"), `by_orgId_and_startsAt` (Dash "who's on" across homes).

### 3.3 `shiftRequests` (new, 6c)
| Field | Type | Notes |
|---|---|---|
| orgId, homeId, shiftId | ids | |
| type | "claim" \| "drop" | ("swap" later) |
| requesterId | Id<members> | |
| status | "pending" \| "approved" \| "denied" \| "cancelled" | expiry derived: `shift.startsAt ≤ now` while pending ⇒ shown as Expired |
| note?, decisionNote? | string | ≤ 500 |
| decidedBy?, decidedAt? | | |

Indexes: `by_orgId_and_status` (admin queue, bounded), `by_shiftId_and_status`, `by_requesterId_and_status` (my requests).

### 3.4 `notifications` (new, 6b)
`orgId, memberId, kind ("shiftsPublished" | "shiftAssigned" | "shiftChanged" | "shiftRemoved" | "requestDecided"), homeId?, weekDate?, startsAt?, endsAt?, readAt?` · indexes `by_orgId`, `by_memberId`, `by_memberId_and_readAt` (unread badge, bounded `take`). No `shiftId`: a removed or reassigned shift must still read correctly (*6b review*). Text is rendered from the kind + ids at read time; rows hold no free text.

---

## 4. State machines

### 4.1 Shift
```
(create) → draft ──publish──→ published
draft:      edit / assign / unassign / delete freely (no notifications)
published:  edit / reassign / unassign / delete go live immediately;
            "notify staff?" (default on) → notifications to old + new assignee
            any change cancels the shift's pending requests (6c)
```
No "unpublish" in v1 (delete or edit instead). Started shifts (`startsAt ≤ now`) can still be edited by admins (corrections) but not claimed or dropped.

### 4.2 Shift request (6c)
- **claim** (staff, open published shift not started): `pending` → `approved` (assigns, re-checks overlap; auto-denies the other pending claims on that shift) | `denied` | `cancelled` (by requester, or by any change to the shift).
- **drop** (assignee, published shift not started): `pending` → `approved` (shift becomes open) | `denied` | `cancelled`. Requester stays responsible until approved.
- At most one pending request per (shift, requester).

---

## 5. Function specs (summary)

**6a — `convex/shifts.ts`**
- `listWeek` (orgQuery) `{ orgId, homeId, date }` (any day of the week) → `{ weekStartDate, days[7], timezone, members, shifts, continuing, truncated }` — `shifts` start in the week, `continuing` started up to 5 days earlier and run into it; staff get published only. Admin rows: this home's active primary members, then active members with no primary home, then anyone else on a shift (*as built after the 6a review*).
- `create` / `update` (adminMutation) — `{ homeId, memberId?, date, startTime, endTime, note? }` in home wall time; end ≤ start means next day; validate duration (≤ 4 days, wall-time rule) and gap times; end date is explicit when a shift spans more than one night; overlap check → `CONFLICT` (field `memberId`).
- `remove` (adminMutation).
- `copyWeekPreview` (adminQuery) `{ homeId, fromDate }` → `{ fromWeekStartDate, toWeekStartDate, sourceCount, targetCount }`.
- `copyWeek` (adminMutation) `{ homeId, fromDate, expectedTargetCount }` → `{ copied, openedDueToClash, needsNewTime, openedInactive }` — drafts, wall time +7 local days; `CONFLICT` if the target count changed since the preview (stops double-clicks); 500-shift cap per home-week.
- `orgs.setWeekStartDay` (adminMutation).

**6b** (*as built*) — `shifts.publishWeekPreview` (adminQuery `{ homeId, date, now }` → `{ weekStartDate, draftCount, needsNewTimeCount, peopleToNotify, truncated }`), `shifts.publishWeek` (adminMutation `{ homeId, date, expectedDraftCount }` → `{ published, notified, skippedNeedsNewTime }`), `update`/`remove` take `notify?`, `shifts.mine` (orgQuery `{ date }`, published only, each home's own week), `notifications.list` / `unreadCount` / `markRead` / `markAllRead`, emails queued by a scheduled internal mutation with idempotency key `notification:<id>`; links open `/<slug>/my-shifts?week=…`.

**6c** — `shiftRequests.claim` / `drop` / `cancel` (orgMutation, staff or admin acting for themselves), `approve` / `deny` (adminMutation, re-check everything at decision time), `queue` (adminQuery), `mine` (orgQuery). `shifts.openShifts` (orgQuery, published, not started, bounded).

All writes audited (`shifts.create/update/remove/copyWeek/publishWeek`, `shiftRequests.*`). Bulk ops write one audit row per shift.

---

## 6. Access rules

| | Admin | Staff |
|---|---|---|
| Week grid, drafts, create/edit/delete/copy/publish | ✓ (any home in org) | ✗ |
| Own published shifts | ✓ | ✓ |
| Other staff's published shifts | ✓ | ✓ **same home only** (see §9 Q3) |
| Open published shifts | ✓ | ✓ (any home? see §9 Q4) |
| Claim / drop / cancel own request | ✓ | ✓ |
| Approve / deny requests | ✓ | ✗ |

Cross-org ids → `NOT_FOUND` (ADR 0001). Staff never see drafts, `createdBy`, or request notes of others.

---

## 7. Invariants

1. Every shift ends after it starts and no later than the same wall time 4 local days later; overlap and continuing-shift look-back is 5 days.
2. No member has two overlapping shifts in the org (drafts included), enforced in every write that sets `memberId` or times.
3. A shift's `homeId` and `memberId` belong to its `orgId`.
4. Staff queries never return drafts.
5. At most one pending request per (shift, requester); approving a claim leaves no other pending claim on that shift.
6. Week boundaries always come from `localTime` with the home's zone.
7. No resident data in shift notes shown in emails (email shows home name, date, times only).

---

## 8. Edge cases

1. **Overnight on DST nights:** 23:00→07:00 is 7 h (March) or 9 h (November); stored duration is the true ms span.
2. **Gap time** (02:30 on spring-forward) → `VALIDATION` "That time doesn't exist on this date (clocks spring forward)."
3. **Copy across DST:** same wall times, re-resolved; a copied 02:30 start that lands in a gap → becomes an open draft? or skipped? → §9 Q2.
4. **Member deactivated** with future shifts → see §9 Q5.
5. **Home archived** with future shifts → see §9 Q6.
6. **Primary home vs other homes:** an admin assigns staff to a home that isn't their primary home — allowed (overlap check spans homes).
7. **Week start changed** mid-schedule: grid simply regroups; no data changes.
8. **Multi-day shifts** (up to 4 days, e.g. live-in stays): a shift still belongs to its start day; the week grid shows its chip on the start day and an "All day" / "Until 7a" marker on each later day, including a "From last week" marker at the start of next week's grid. The overlap look-back is 5 days, still a small bounded read per member.
9. **Two admins edit the same shift:** last write wins per field set; both audited (OCC serializes).

---

## 9. Open questions (for grilling)

Resolved Dec 21, 2026 (Baba: defaults for all):
1. Copy into a non-empty week → warn with the count, then copy; clashes become open drafts.
2. Copy onto a spring-forward gap time → open draft, reported "needs a new time".
3. Staff see coworkers' published shifts at the home they're viewing only.
4. Staff see open shifts at every home in the org, labelled by home.
5. Deactivating a member turns their future shifts into open shifts (reported, audited).
6. Archiving a home is blocked while it has future shifts.
7. Admins may edit/delete started or past shifts (audited); staff requests lock at start.
8. Notes carry a "no resident information" hint and never appear in emails.

## 9a. Simple-first design (Baba's product rule, Dec 21)

Every screen defaults to the common case; the rare case is one click away, never removed.
- **Add a shift:** click a cell (person × day) → dialog prefilled with that person and day; just start and end time (end earlier than start = ends next morning, shown as "ends Tue 7:00 AM"). **More options:** end date (multi-day, up to 4 days), note, leave it open.
- **Week grid:** one home, this week, opens on today. Prev/next week and a "Today" button. Open shifts sit in their own row at the top.
- **Copy last week:** one button, one confirm showing what will happen ("21 shifts will be copied as drafts"); conflicts handled automatically and summarised afterwards.
- **Publish (6b):** one "Publish week" button showing the draft count; email to affected staff happens automatically.
- **Staff (6b/6c):** "My shifts" list first; open shifts one tap away with a single "Request" button.
- Advanced knobs (week start day, notify-staff checkbox, approval rules) live in Settings or behind "More options", with good defaults.

---

## 10. Glossary changes

Added: **Shift**, **Open Shift**, **Draft Shift / Published Shift**, **Shift Request** (Claim, Drop), **Week Start**. "Pending" stays qualified ("pending request").

## 11. Files to create or modify (6a)

`convex/lib/localTime.ts` (+test), `convex/lib/shiftRules.ts`, `convex/shifts.ts` (+test), `convex/schema.ts`, `convex/orgs.ts` (week start), `convex/lib/audit.ts`, `eslint.config.mjs` (Temporal ban); `src/features/shifts/**`, `src/app/[orgSlug]/shifts/page.tsx`, Settings → Organization week-start field.
