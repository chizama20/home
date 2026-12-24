# Step 7: Phase 0 Domain Model
## Availability and time off: weekly free hours, time-off requests, warnings in the schedule

**Inputs:** PLAN.md §3 Step 7, §5, §6, §11 (Dec 21–22 rows and the simple-first rule), `docs/step-7-phase0-research.md`, `docs/step-6-phase0-domain-model.md`, GLOSSARY.md, and the current code: `convex/shifts.ts`, `convex/shiftRequests.ts` + `lib/shiftRequests.ts` (6c, in progress), `convex/notifications.ts` + `lib/notifications.ts` / `notificationRules.ts` / `notificationText.ts`, `lib/localTime.ts`, `lib/shifts.ts`, `lib/shiftRules.ts`, `convex/schema.ts`.
**Status:** revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 22, 2026). Baba settled the open questions on Dec 22 (§9b). Nothing here is built. Items marked **(rec.)** are recommendations the review accepted.

---

## 0. Order of work inside Step 7

**Both parts start after 6c is committed.** 7a reads 6c's claim flow (the inbox tag) and 7b extends 6c's queue and unassign path.

1. **7a Availability and its warnings:**
   - backend:
     - `localTime` additions;
     - `lib/availabilityRules.ts` (pure, with tests);
     - `lib/memberZone.ts`;
     - the `availability` table;
     - `availability.mine/ofMember/set/removeUpcoming`;
     - the availability part of `checkMember`;
     - `scheduleWarnings.assignmentCheck` (availability only);
     - the publish preview's `warningCount` (outside hours).
   - UI:
     - the "My availability" screen;
     - admin editing from the Team page;
     - the picker's "Not free then" tag;
     - the grid's "Not free" and "Free 7a–3p" markers;
     - "Assign anyway".
2. **7b Time off, the inbox and time-off warnings:**
   - backend:
     - `lib/timeOffRules.ts` and `lib/coverage.ts` (pure, with tests);
     - the `timeOff` table;
     - `timeOff.request/cancel/mine/approvePreview/approve/deny` and `internal.timeOff.expire`;
     - `requests.inbox` (the only public queue query);
     - the time-off notification kinds and email, with `noticeLink`;
     - the time-off part of `checkMember`, `assignmentCheck` and the publish `warningCount`;
     - copy week (approved time off opens the copy);
     - the claim refusal ("You're off then");
     - deactivation.
   - UI:
     - the approve dialog (the shifts to open plus the coverage warning);
     - the staff "Time off" list and request sheet;
     - the picker and grid time-off badges.

Each part ends green, reviewed and click-tested.

**During 6c (rec.):** build the Dash requests card against an item union (`{ type: "shift", kind: "claim" | "drop", … }`), so 7b only adds `type: "timeOff"` (§5.2).

---

## 1. The model in one picture

```
Org ──< Member ──1 Availability  (one doc per member; one timezone for the doc)
                    └── versions[1..2]: { effectiveFrom (local date),
                                          ranges[≤21]: { weekday, startMin, endMin, kind:"free" } }
          Member ──< TimeOff  (pending → approved | denied | cancelled | expired)
                       allDay, startDate, endDate, timezone, startsAt, endsAt, note?
          Member ──< Shift   (Step 6; approval may unassign the overlapping ones)

Requests inbox (admin) = shiftRequests(pending) ∪ timeOff(pending), one public query
```

- **Availability** is a wall-clock weekly rule in the **member's zone**, never stored as UTC. It is resolved into instants on demand.
- **Time off** is a span of instants. All-day requests also keep the local dates the person picked, and every request keeps the zone it was made in.
- **Not being scheduled is not time off.** Nothing is stored for days someone simply doesn't work, and nothing warns about them.
- **A member with no availability saved is free at all times.** An unknown pattern means no warnings. Once a version is saved, any time outside its ranges is "not free".

### 1.1 The member zone (shared rule, 7a)

`memberZone(ctx, member)` decides which zone a member's availability and time off are written in:
1. their primary home's zone, if that home is active;
2. otherwise the zone of the org's oldest active home (`homes.by_orgId_and_archivedAt`, `eq(undefined).first()`);
3. otherwise `CONFLICT` "Add a home first" (field-less). This is unreachable in practice, because archiving the last home is refused, but it fails closed.

The zone is stamped on each saved row and never re-derived on its own:
- the availability document's single `timezone` (M2);
- each time-off request's `timezone`.

Moving someone to a home in another zone doesn't silently shift their "Dec 25 off". Their availability moves to the new zone only on the next save, which re-stamps the whole document (§3.1).

---

## 2. Helpers

### 2.1 `localTime.ts` (Step 6, reused, two tiny additions)

Used as-is: `resolveWallTime` ("compatible": a gap moves forward, a fold takes the first occurrence), `zonedWallToUtc` (a gap → `VALIDATION`), `startOfLocalDay`, `addLocalDays`, `localDateString`, `weekBounds`.

Added:
- `localWeekday(date) → 0..6`.
- `minutesToWallTime(min) → "HH:mm"` for 0–1439. Callers turn `endMin ≥ 1440` into (next date, `endMin − 1440`) first.

### 2.2 `lib/availabilityRules.ts` (new, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `MAX_RANGES_PER_DAY = 3` | the "Add hours" cap |
| `MINUTE_STEP = 15` | the server accepts multiples of 15; the UI pickers offer half hours (Baba, Dec 22) |
| `normalizeRanges(ranges)` | sorts by (weekday, startMin) and returns a validation error or the sorted list. Rules: weekday 0–6; `0 ≤ startMin < 1440`; `startMin < endMin ≤ startMin + 1440` (≤ 24 h; may end the next day, up to 2880); steps; ≤ 3 per weekday; **ranges starting on the same weekday don't overlap.** Ranges on different weekdays may overlap (a Sat 11 PM – Sun 7 AM range and a Sun 6 AM range): that is allowed, because the check takes their union |
| `ALL_DAY = { startMin: 0, endMin: 1440 }` | the one-tap "All day" |
| `versionFor(versions, date)` | the version with the greatest `effectiveFrom ≤ date`, or null (the date is before availability was first saved) |
| `freeIntervals(doc, fromMs, toMs)` | merged free instants over `[fromMs, toMs)` (§2.5) |
| `outsideHours(doc, startsAt, endsAt)` | the parts of `[startsAt, endsAt)` not covered by free intervals: `Interval[]`, empty = fine |
| `describeDay(version, weekday)` | "All day" / "7:00 AM – 3:00 PM" / "Not free" |

### 2.3 `lib/timeOffRules.ts` (new, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `MAX_TIME_OFF_DAYS = 60` | Baba, Dec 22 |
| `TIME_OFF_LOOKBACK_MS = 61 days` | 60 local days plus DST slack. Bounds every look-back range (§2.5, §2.6) |
| `MAX_LIVE_TIME_OFF_PER_MEMBER = 20` | not-ended pending plus approved requests per member. A **size bound** that keeps every per-member read small, not a staffing policy |
| `MAX_DAYS_AHEAD = 365` | a request starts within a year |
| `TIME_OFF_NOTE_MAX = 200` | the optional note (kept, Baba, Dec 22) |
| `resolveTimeOff(input, tz)` | all-day `{ startDate, endDate }` → `startsAt = startOfLocalDay(startDate)`, `endsAt = startOfLocalDay(endDate + 1)`. Specific hours `{ startDate, startTime, endDate, endTime }` → `zonedWallToUtc` for both (a gap → `VALIDATION` on that field). Checks `endsAt > startsAt` and the 60-day limit |
| `formatTimeOff(row)` | "Dec 24–26" / "Thu, Dec 24" / "Thu, Dec 24, 6:00 PM – Fri, Dec 25, 7:00 AM", always in the row's own zone |

**The 60-day limit** is measured like the 4-day shift maximum, in local calendar terms:
- all-day: `endDate ≤ startDate + 59` (60 dates inclusive);
- specific hours: `endsAt ≤` the same wall time 60 local days after the start (`resolveWallTime`, compatible).

### 2.4 `lib/coverage.ts` (new, pure)

`coverageGaps(opening, homeShifts) → { homeId, startsAt, endsAt }[]`. The definition is in §5.4.

### 2.5 The bounded "is this member free in [startsAt, endsAt)?" check

`checkMember(ctx, memberId, startsAt, endsAt)` in `lib/scheduleWarnings.ts` returns:

```
{ hasAvailability: boolean,
  outsideHours: Interval[],             // empty when free throughout, or no availability saved   (7a)
  approvedTimeOff: TimeOffSummary[],    // overlapping, status approved → a conflict               (7b)
  pendingTimeOff: TimeOffSummary[] }    // overlapping, status pending  → information only         (7b)
```

**Availability part (7a).**
- **Read:** one, `availability.by_memberId.unique()`. No document → `hasAvailability: false`, no warnings.
- **The zone loop (M2).** The document has one `timezone`, so there is one loop:
  1. **Dates to look at.** The local dates from `localDateString(startsAt, tz) − 1` (an overnight range from the day before can reach in) to `localDateString(endsAt, tz)`. A 4-day maximum shift touches ≤ 7 dates.
  2. **Ranges per date.** For each date `d`, take `v = versionFor(d)`.
     - If there is none, `d` is before availability existed, so the whole local day counts as free.
     - Otherwise each range on `localWeekday(d)` becomes `[resolveWallTime(d, start), resolveWallTime(d or d+1, end))`. **A range belongs to the date it starts on, like a shift.** Its version is that date's version, even when it runs past a version switch.
  3. **Drop empty intervals (M3).** After resolving, drop any interval with `end ≤ start`. A range lying wholly inside a spring-forward gap resolves its start forward past its end.
     - Test vector: Sun 2:30–3:15 AM on 2026-03-08, America/Detroit. The start resolves to 3:30 AM EDT = 1772955000000 and the end to 3:15 AM EDT = 1772954100000, so the interval is dropped.
  4. **Compare.** Merge, then subtract from `[startsAt, endsAt)`.
- **Cost:** pure CPU, ≤ 7 dates × 3 ranges × 2 resolutions.

**DST policy for availability:** always `resolveWallTime` "compatible", **never `VALIDATION`**. A weekly rule isn't one date, so "Sun 2:30 AM" must save.
- An overnight Sat 10 PM → Sun 6 AM range is 7 h on the spring-forward night and 9 h on the fall-back night (research §3.6 vectors).
- An edge inside the repeated fall-back hour takes the first occurrence.

**Time-off part (7b, S2).** One look-back range per status `s` ∈ {approved, pending} on `by_memberId_and_status_and_startsAt`:
- the query: `.eq(memberId).eq(status, s).gt("startsAt", startsAt − TIME_OFF_LOOKBACK_MS).lt("startsAt", endsAt)`, `.take(50)`, filtered to `endsAt > startsAt`;
- that is 2 index ranges.

The scan stays small for these reasons:
- Pending rows are all live, and there are ≤ 20 of them (expired ones move out, M1).
- Approved rows in a ~2-month window are admin-approved and never overlap each other (invariant 4), so in practice that's a handful. A full take of 50 counts as a conflict ("check incomplete"), which fails safe.
- Expired, denied and cancelled rows are never in these ranges.

**Where it runs:**

| Caller | Part | Use |
|---|---|---|
| `scheduleWarnings.assignmentCheck` (shift dialog, live) | 7a + 7b | the whole result |
| `shifts.publishWeekPreview` | 7a + 7b | `warningCount` from the week-scoped org-wide reads (§2.6, S7), not per-member calls |
| `shiftRequests.claim` | 7b | `approvedTimeOff` non-empty → `CONFLICT` "You're off then" |
| `shiftRequests.approve` (claim) | 7b | the same re-check → `CONFLICT` |
| `requests.inbox` (claim items) | 7a | `outsideHours` non-empty → info tag only |
| `shifts.copyWeek` | 7b | approved part only, cached per distinct member |
| `shifts.create` / `update` | — | **not called**: they never block on these |

### 2.6 Org-wide, week-scoped reads (week grid, person picker, publish preview)

These cover every member at once:
- **Availability:** `availability.by_orgId` `.take(MAX_ROSTER = 500)`, one range.
- **Time off (7b):** `timeOff.by_orgId_and_status_and_startsAt`, approved and pending: `.gt("startsAt", from − TIME_OFF_LOOKBACK_MS).lt("startsAt", to)` `.take(500)`, filtered to `endsAt > from`. Requests from different members do overlap, so the look-back bound is required here.
- That is ≤ 3 index ranges, and `truncated` is set if any take is full.
- For the publish preview, `[from, to)` is the home-week's `weekBounds` widened by `SHIFT_LOOKBACK_MS`, so drafts that run past the week end are covered.

---

## 3. Schema changes

The PLAN §6 placeholder rows for `availability` and `timeOff` are superseded by these. PLAN gets updated after the build plan is confirmed.

### 3.1 `availability` (new, 7a)

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | tenancy |
| memberId | Id<members> | one doc per member (enforced in `set`) |
| timezone | string | **one zone for the whole doc (M2)**: `memberZone` at the last save |
| versions | array (1–2) of `{ effectiveFrom: "YYYY-MM-DD", ranges: Range[] }` | sorted by `effectiveFrom` |
| updatedBy | Id<members> | the member themselves, or an admin |
| updatedAt | number | |

**Range** = `{ weekday: 0–6, startMin, endMin, kind: "free" }`, stored as `normalizeRanges` output (sorted). Each version holds ≤ 21.
- `kind` is a one-literal union, so `"preferred"` can be added later without a migration.
- A weekday with no ranges is "Not free".
- All seven days `ALL_DAY` has the same effect as having no document.

**Every save re-stamps `timezone` to `memberZone` for both versions (M2).** The wall minutes stay as entered, and the form says so when the zone changes (§8.8). That way a document never mixes zones, and the free check needs one zone loop.

Indexes: `by_memberId` (checks and the form), `by_orgId` (org-wide reads).

**Representation: one document per member holding the versions.** Not one row per version, and not one row per range.
1. **"At most one current and one upcoming" becomes the shape itself** (an array of ≤ 2). There is no cross-row invariant to police. Two concurrent saves write the same document, so OCC serialises them.
2. **Every check is one `.unique()` read.** Saving is one atomic `replace`.
3. **History lives in the audit log** (full before/after snapshots). Warnings are about the future, so scheduling never needs superseded patterns.
4. **Size:** ≤ 42 small objects.

Rejected:
- **Row per version:** needs a cap across rows, plus pruning.
- **Row per range** (PLAN's placeholder): saving a week means diffing up to 42 rows.

**How "takes over automatically" works with no cron:**
- `versionFor(date)` picks the latest `effectiveFrom ≤ date`. On Jan 5 the upcoming version starts answering, and shifts after Jan 5 are already checked against it today.
- **Every save normalises the versions:** keep the latest one with `effectiveFrom ≤ today` plus at most one later one. Anything older is dropped, and the audit row keeps it.
- "Today" is the local date in `memberZone`.

### 3.2 `timeOff` (new, 7b)

| Field | Type | Notes |
|---|---|---|
| orgId, memberId | ids | the person who is off |
| status | "pending" \| "approved" \| "denied" \| "cancelled" \| "expired" | **"expired" is stored (M1):** `internal.timeOff.expire` sets it at `endsAt` if the request is still pending |
| allDay | boolean | |
| startDate, endDate | string | local dates in `timezone`. All-day: the inclusive range picked. Specific hours: the local dates of `startsAt` and `endsAt` (display only) |
| timezone | string | `memberZone` at request time |
| startsAt, endsAt | number | UTC ms, half-open; **every overlap check uses these** |
| note? | string | ≤ 200, admins only; never in notifications, emails or audit rows (Baba, Dec 22) |
| decidedBy?, decidedAt? | | set when it leaves "pending" and when approved time off is cancelled. Not set for expiry |
| closedBecause? | "memberDeactivated" | a side-effect close |

What approval did (the opened, kept and cancelled-claim counts) lives in the audit row and the `timeOffDecided` notice, **not on the row (S8)**.

Indexes:
- `by_memberId_and_status_and_startsAt`: the free check, overlap refusal, the size cap, "My time off", deactivation.
- `by_memberId`: recent requests, newest first.
- `by_orgId_and_status_and_startsAt`: the inbox and the org-wide reads; also serves `by_orgId` lookups.

**Why a separate table, not a `kind: "timeOff"` row in `shiftRequests`.** The 6c table is built around one shift:
- `shiftId` and `homeId` are required;
- its instants copy the shift, and any change to the shift closes the request;
- `closedBecause` values are all shift events;
- every helper in `lib/shiftRequests.ts` walks requests by `shiftId`.

Time off has none of that:
- no shift and no home;
- dates, all-day and a zone of its own;
- an approved state that can still be cancelled;
- an approval that cascades into many shifts.

Folding it in would make the ids optional, turn the doc into a union, and add a `kind` branch to every 6c helper. Merging two bounded reads in one query costs almost nothing. So: separate tables, **one inbox**.

### 3.3 `notifications` (new variants, 7b)

The existing variants require `homeId`, and time off has no home:

```
{ orgId, memberId, kind: "timeOffRequested" | "timeOffCancelled", timeOffId, readAt? }      // to admins
{ orgId, memberId, kind: "timeOffDecided", timeOffId,
  outcome: "approved" | "denied" | "cancelled" | "expired",
  openedShiftCount?: number,        // approved: shifts taken off their schedule
  keptShiftCount?: number,          // approved with "Keep assigned" (M5)
  cancelledClaimCount?: number,     // approved: their pending claims it cancelled (M4)
  readAt? }                                                                                   // to the requester
```

- `timeOffId` is safe to hold: time-off rows are never deleted, and their dates and zone never change after insert.
- Text is rendered at read or send time; the note is never included.
- **`noticeLink(notice, slug)` (S4)** is a pure function in `lib/notificationText.ts`, used by both `notifications.list` and the email builder:
  - shift kinds → `/<slug>/my-shifts?week=…`;
  - `timeOffDecided` → `/<slug>/my-shifts/time-off`;
  - admin kinds → `/<slug>/dash`.
- `list` and `sendEmails` gain **explicit no-home branches**, each tested. `list`'s `weekDate` becomes `href`.

### 3.4 `shiftRequests` (one validator value, 7b)

`closedBecause` gains `"timeOffApproved"`. The requester's pending claim on a shift overlapping time off that was just approved is cancelled, and "My requests" shows why.

### 3.5 Nothing on `shifts`

Opened shifts are plain open shifts. The link to the time off lives in the audit row (`timeOffId`).

---

## 4. State machines

### 4.1 Availability (no approval)

```
(no doc) ──set──→ { current }                          // effectiveFrom = today
{ current } ──set (now)──→ { current' }                // replaces current; an upcoming one is kept
{ current } ──set (Starts on D > today)──→ { current, upcoming(D) }
{ current, upcoming } ──set (Starts on D')──→ { current, upcoming(D') }   // replaces the upcoming
{ current, upcoming } ──removeUpcoming──→ { current }
(time passes D)  upcoming answers for dates ≥ D at once; the next save drops the old current
every save: ranges normalised, timezone re-stamped to memberZone, one audit row
```

There is no "clear" action. "Free any time" is every day set to All day. `removeUpcoming` drops a scheduled change; if that was the only version, the document is deleted and the member is back to "never saved = free at all times" (audited with `removed: true`).

### 4.2 Time-off request

```
(request) → pending ──approve (admin)──→ approved ──cancel──→ cancelled
               │                                   (requester: before startsAt; admin: any time)
               ├──deny (admin)──→ denied
               ├──cancel (requester, before endsAt)──→ cancelled
               ├──member deactivated──→ cancelled (closedBecause memberDeactivated)
               └──internal.timeOff.expire at endsAt──→ expired (requester told in-app)
```

- **Expiry (M1).** `request` schedules `ctx.scheduler.runAt(endsAt, internal.timeOff.expire, { timeOffId })`.
  - The job does nothing unless the row is still pending. Otherwise it sets `expired`, writes an audit row (actor = the requester's member id, `via: "timeOff.expire"`; `auditLog.actorId` must be a member), and inserts `timeOffDecided` outcome `expired` **in-app only**.
  - Queries still treat a pending row with `endsAt ≤ now` as not decidable, to cover the seconds before the job runs.
- **No editing:** cancel and send a new one.
- **Approve** unassigns the member's not-started assigned shifts that overlap, unless "Keep assigned" is chosen (§5.4).
- **Cancelling approved time off** never reassigns the shifts that were opened.
- **A request can be for today** ("sick today"). The rule is `startDate ≥ today` (member zone) **and** `endsAt > now`.

---

## 5. Function specs (summary)

### 5.1 7a: `convex/availability.ts` and availability warnings

- `mine` (orgQuery `{}`) → `{ timezone, versions: [{ effectiveFrom, ranges }] }`.
  - The client labels the versions "current" and "From Mon, Jan 5" against its own today in `timezone`. No `now` argument is needed (nit).
- `ofMember` (adminQuery `{ memberId }`): the same shape plus `name`, for Team → "Availability".
- `set` (orgMutation `{ memberId?, ranges, startsOn? }`)
  - Staff: their own only. Another member's id → `NOT_FOUND`.
  - Admin: any active member of the org.
  - Validation:
    - `normalizeRanges` error → `VALIDATION` (field `ranges`);
    - `startsOn` must be a valid date, ≥ today, ≤ today + 365 (field `startsOn`);
    - a deactivated target → `CONFLICT`;
    - no active home → `CONFLICT` "Add a home first".
  - Writes:
    - `startsOn` missing or today → replaces the current version (`effectiveFrom = today`);
    - a later date → sets or replaces the upcoming version.
  - Then: re-stamps `timezone`, normalises the versions, writes one `replace`, and one audit row `availability.set` (before/after doc, `startsOn`).
- `removeUpcoming` (orgMutation `{ memberId? }`): same access; `CONFLICT` when there is none; audited.
- `scheduleWarnings.assignmentCheck` (adminQuery `{ memberId, startsAt, endsAt }`) → `checkMember` plus display strings:
  - "Outside Jane's free hours. Thursdays: 7:00 AM – 3:00 PM" (7a);
  - "Jane is off Thu, Dec 24 (approved time off)" (7b);
  - "Jane asked for time off then (pending)" (7b).
  - It is reactive.
- `scheduleWarnings.pickerTags` (adminQuery `{ startsAt, endsAt }`) → per active member `{ outsideHours: boolean, timeOff: "approved" | "pending" | null }` (`timeOff` from 7b). Within 6a's groups: free first, then "Not free then", then "Off (approved)".
- `scheduleWarnings.weekMarkers` (adminQuery `{ homeId, date }`) → `{ timezone, members: [{ memberId, free: Interval[] | null, timeOff: [...] }], truncated }`. It is separate from `listWeek`, so staff grids never load it.
- `shifts.publishWeekPreview` adds `warningCount`: in 7a, assigned drafts outside hours; 7b adds approved time off. It uses the §2.6 reads.
- **`shifts.create` / `update`: unchanged.** They never throw for unavailability or time off.

### 5.2 7b: `convex/timeOff.ts` and the inbox

- `request` (orgMutation `{ allDay: true, startDate, endDate } | { allDay: false, startDate, startTime, endDate, endTime }`, `note?`): any active member, for themselves (admins included). **Admins can't enter time off for others in v1** (Baba, Dec 22).
  - Steps:
    1. `resolveTimeOff` in `memberZone`;
    2. `startDate ≥ today`, `endsAt > now`, start ≤ today + 365;
    3. no overlap with the caller's own pending/approved time off (`CONFLICT` "You've already asked for time off then", naming it);
    4. ≤ `MAX_LIVE_TIME_OFF_PER_MEMBER` (20) not-ended pending plus approved (`CONFLICT`, M6). Counted as: all pending (`take(21)`), plus approved starting after `now` (`take(21)`), plus the latest approved starting before `now` if it hasn't ended (`first()`). Non-overlap means only that one can still be running.
  - Then it inserts the row, writes the audit row, schedules the expiry, and sends `timeOffRequested` to active admins except the caller (`by_orgId_and_role_and_status`, `.take(50)`), with email on.
- `cancel` (orgMutation `{ timeOffId }`):
  - **Requester:** pending (before it ends), or approved while `startsAt > now`; otherwise `CONFLICT` ("It has already started. Ask an admin.").
    - Cancelling **approved** time off notifies active admins with `timeOffCancelled`, emailed when it starts within 7 days.
  - **Admin**, on someone else's request: approved only, any time. The requester gets `timeOffDecided` (cancelled), emailed while it hasn't ended.
  - Staff asking about another member's request → `NOT_FOUND`.
- `mine` (orgQuery `{}`) → `{ upcoming: pending + approved not yet ended, recent: 20 newest closed }`. "Not yet ended" for approved is decided client-side from `endsAt`, so no `now` is needed.
- `approvePreview` (adminQuery `{ timeOffId, now }`) → `{ request, shifts: [{ _id, homeId, homeName, when, status }], coverageGaps: [{ homeName, when }], truncated }`.
- `approve` (adminMutation `{ timeOffId, expectedShiftIds: Id<"shifts">[] (≤ 200), keepShifts?: boolean }`) → `{ openedShifts }`. §5.4.
- `deny` (adminMutation `{ timeOffId }`): pending and not ended, else `CONFLICT`. Audited. The requester gets `timeOffDecided` (denied, emailed).
- `internal.timeOff.expire` (internalMutation `{ timeOffId }`), §4.2.

**`requests.inbox`** (adminQuery `{ now }`, `convex/requests.ts`): **the only public queue query (S3).** 6c's `shiftRequests.pending` becomes an internal helper (`lib/shiftRequests.ts` `pendingQueue(ctx, now)`).
- **Shift requests:** pending with `startsAt > now`, `.take(100)`.
- **Time off:** `by_orgId_and_status_and_startsAt` pending, `.take(100)`. With stored expiry (M1) every pending row is live, so there is no look-back; it is filtered to `endsAt > now` only for the job's lag.
- Each time-off item carries `affectedShiftCount`: the member's shift range with `.take(21)`, shown as "20+ shifts" when full (M6).
- Claim items carry `outsideHours: boolean`.
- Returns `{ items: ({ type: "shift", … } | { type: "timeOff", … })[], truncated }`, merged by `startsAt`.

**Time-off warnings elsewhere (7b):**
- **`shifts.copyWeek`:** an assigned copy overlapping **approved** time off becomes an open draft (`openedBecause: "timeOff"`, summary `openedDueToTimeOff`).
- **`shiftRequests.claim`:** the caller's approved time off overlapping the shift → `CONFLICT` "You're off then (approved time off Dec 24–26)." Pending time off and unavailability don't refuse (rec.: claiming says "I can work this"; the admin sees the "Outside their usual hours" tag).
- **`shiftRequests.approve` (claim):** re-checks approved time off → `CONFLICT`.
- **`members.deactivate`:** cancels all the member's pending time off (with stored expiry these are all live), `closedBecause: "memberDeactivated"`, audited, no notices. Approved time off stays as history.

### 5.3 (merged into 5.1 and 5.2 by the 7a/7b split)

### 5.4 Approving time off (the one cascading write)

**Re-checked at decision time:**
- the request is pending and `endsAt > now`;
- the requester is active.

**The shift set:**
- the requester's assigned shifts (drafts and published) overlapping `[startsAt, endsAt)` that **haven't started**;
- read from `shifts.by_memberId_and_startsAt` `.gt(startsAt − SHIFT_LOOKBACK_MS).lt(endsAt)`, filtered to `endsAt > timeOff.startsAt`, `.take(201)`;
- more than 200 → `VALIDATION` ("Too many shifts in this range. Approve a shorter request.");
- **S1:** the set's ids must equal `expectedShiftIds` (compared as sets), else `CONFLICT` "The schedule changed since you opened this. Review it again." This catches a swap that a count would miss.
- Started shifts are left alone, and partly overlapping shifts open whole.

**Unless `keepShifts`, each shift goes through 6c's single unassign helper (M4)**, for example:

```
unassignShift(ctx, shift, { via: "timeOff.approve", auditExtra: { timeOffId }, notify: false })
```

That writes:
- one `shifts.update` audit row with `{ timeOffId, via: "timeOff.approve" }` (R 400.639(3) records the change);
- the assignee's pending drop on the shift → approved (an assigned shift can hold no other pending request).

It suppresses both `shiftRemoved` and the drop's `requestDecided`; the decision notice speaks for them.

**The exact helper name and signature must be confirmed against backend-demon's 6c code once it's committed.** Today's code has `resolveRequestsAfterShiftChange` plus an inline patch and audit; 6c is expected to wrap them into one helper.

**Always:**
- The requester's pending **claims** on shifts overlapping the time off → cancelled (`closedBecause: "timeOffApproved"`, ≤ 20). They get **no** `requestDecided`. The `timeOffDecided` text adds one sentence, and "My requests" shows the reason.
- The status becomes `approved`. Audit row `timeOff.approve` with `{ openedShiftCount, keptShiftCount, cancelledClaimCount }`.
- `timeOffDecided` (approved, emailed):
  - opened: "Your time off Dec 24–26 is approved. 2 shifts were taken off your schedule."
  - kept (M5): "Approved. You're still scheduled for 2 shifts then; talk to your admin."
  - plus, when claims were cancelled: "Your request for 1 open shift then was withdrawn."

**Write bound:** ≤ 200 × (patch + audit + drop patch + audit) + 20 × 2 + 2 ≈ 850 writes, far under 16,000.

**Coverage warning (in `approvePreview`; never blocks).**

A **coverage gap** is a stretch of time:
- inside a shift this approval would open,
- at that shift's home,
- during which **no other shift at that home has anyone assigned**.

Shifts of any status count as cover; the shifts being opened don't.

How it is computed:
1. Per home, **one** range read: `shifts.by_homeId_and_startsAt` `.gt(minStart − SHIFT_LOOKBACK_MS).lt(maxEnd)` `.take(2000)`. A full take sets `truncated` ("Couldn't check every shift").
2. `coverageGaps` subtracts the union of the other assigned shifts from each opened shift. **It then merges touching or overlapping gaps per home (S5)**, so back-to-back opened shifts (3–11 PM and 11 PM–7 AM) show as one gap.
3. The copy shows each gap in that home's zone.

**Blind spots (documented, accepted):**
- It looks only **inside the shifts being opened**. It doesn't report hours with no shift at all, gaps that already exist, or gaps from other pending approvals.
- It doesn't know whether residents are home (R 400.633(4)), staff qualifications, or needs above one person.
- A draft counts as cover even though that person hasn't been told yet.
- Per-home minimums come later.

With "Keep assigned", nothing opens and there are no gaps.

### 5.5 Races (each one made OCC-safe by a read inside the mutation)

| Race | What serialises it |
|---|---|
| Two admins approve/deny the same time off | both read and write the `timeOff` row; the retry sees `status !== "pending"` → `CONFLICT` |
| Approve vs the requester cancelling | the same row |
| Approve vs expiry firing | the same row; `expire` does nothing unless pending |
| Approve vs an admin assigning, moving or creating a shift for the member | approve's `shifts.by_memberId_and_startsAt` range read; the retry recomputes the set → `expectedShiftIds` mismatch → `CONFLICT` |
| Approve vs a shift edit at a home that changes coverage | coverage is preview-only, so nothing to serialise; the dialog is reactive and re-renders |
| Two overlapping requests by one member | `request`'s overlap ranges on `by_memberId_and_status_and_startsAt` (both statuses) |
| A request vs the size cap | the same index ranges (the pending range plus the approved ranges) |
| A claim vs the claimer's time off being approved | `claim` reads the approved range; approve writes the time-off row inside it and patches the claim row; one retries |
| Claim approval vs time-off approval | approve-claim reads the approved range, and time-off approval patches the claim row |
| Two availability saves for one member | the same `availability` doc (`.unique()` read + `replace`) |
| An availability save vs a primary-home change | `set` reads the member and the home inside the mutation (`memberZone`) |
| Deactivation vs a time-off request | `request` reads the member row (the access wrapper); deactivation patches it, so one retries |
| Copy week vs approval | copyWeek reads the member's approved range; approval writes the time-off row in it |

---

## 6. Access rules

| | Admin | Staff |
|---|---|---|
| See / set **own** availability (incl. "Starts on") | ✓ | ✓ |
| See / set **anyone's** availability in the org | ✓ | ✗ (`NOT_FOUND`) |
| Request time off for themselves, cancel own (rules in §5.2) | ✓ | ✓ |
| Enter time off for someone else | ✗ in v1 | ✗ |
| See own time off | ✓ | ✓ |
| See anyone's time off, notes, the Requests inbox | ✓ | ✗ |
| Approve / deny; cancel someone's approved time off | ✓ (their own too: an org may have one admin; audited) | ✗ |
| Week-grid markers, picker tags, assignment warnings | ✓ | ✗ (coworkers' time off and hours stay private) |

- Cross-org ids → `NOT_FOUND` (ADR 0001).
- Another member's time off or availability, asked for by a staff member → `NOT_FOUND`.

---

## 7. Invariants

1. Availability is stored as wall-clock minutes plus **one zone per document**, never as UTC.
2. A member has at most one availability document, with 1–2 versions sorted by `effectiveFrom`. After a save, at most one starts after the member's today, and the ranges are stored normalised (sorted, validated).
3. Ranges: ≤ 3 per weekday, ≤ 24 h each, non-overlapping within their weekday (they may overlap across weekdays), on 15-minute steps. Resolved intervals with `end ≤ start` are dropped.
4. **A member's pending and approved time off never overlap each other.**
5. A member holds ≤ 20 not-ended pending plus approved requests.
6. Time off is at most 60 local days. `startsAt < endsAt`. The instants are what every check compares.
7. A pending request is decidable only while `endsAt > now`. The expiry job moves the rest to `expired`.
8. No availability saved = free at all times. Nothing warns for days a member simply isn't scheduled.
9. Availability and time off **never block** a schedule write (create, update, copy, publish). The two refusals are:
   - a staff member's own claim during their approved time off;
   - approving such a claim.
10. Approving time off changes only shifts that haven't started, through 6c's unassign helper. It writes one audit row per shift (with `timeOffId`) and never reassigns anyone.
11. Notes never appear in notifications, emails or audit rows (`hasNote` only).
12. Every read is bounded:
    - the member check is 1 doc + 2 ranges;
    - the org-wide reads are 3 ranges with take 500;
    - the inbox count uses take 21;
    - approval handles ≤ 200 shifts, with one coverage range per home.

---

## 8. Edge cases

1. **Overnight availability across DST:** "Sat 10 PM – Sun 6 AM" is 7 h on Mar 7–8 and 9 h on Oct 31–Nov 1, 2026 (research §3.6).
2. **Availability inside a gap:**
   - "Sun 2:30 AM" saves and resolves forward on the one Sunday it doesn't exist;
   - a range wholly inside the gap (2:30–3:15 AM, Mar 8, 2026) resolves to nothing and is dropped (M3);
   - time off for specific hours on a gap time → `VALIDATION`.
3. **All-day time off on DST days:** Nov 1 is 25 h; Mar 8–9 is 47 h. The 60-day limit is in dates.
4. **Overnight shift against an all-day day off:** Fri 11 PM → Sat 7 AM against "Sat off" overlaps by 7 h. That is a conflict, and the shift opens on approval. The sheet's hint: "Overnight shift? Include the day it starts, or use specific hours."
5. **A shift spanning a version switch:** each range uses its start date's version.
6. **The upcoming date passes with no save:** `versionFor` already answers with it. The next save drops the old version.
7. **Multi-home in another zone:** a member's pattern stays in their zone and is checked by instants.
   - Another zone's grid shows it converted to that home's days and times, so "7a–3p" Central reads "Free 8a–4p" on a Detroit grid.
   - All-day time off shows by instants there.
   - Precious AFC is all `America/Detroit`.
8. **Primary home moves to another zone:** the doc keeps its old zone until the next save. The form shows the stored times with the note "Your hours are in Central time. Saving will use Eastern time (Merritt)." Saving re-stamps the zone for both versions, keeping the wall times as shown (M2).
9. **No primary home:** the oldest active home's zone. No active home at all → `CONFLICT` "Add a home first" (S6).
10. **Approved while the shift dialog is open:** `assignmentCheck` is reactive. If the admin saves anyway, the shift is assigned.
11. **Concurrency:** see §5.5.
12. **A claim is pending when the claimer's time off is approved:** the claim is cancelled with no `requestDecided`. One sentence in `timeOffDecided` says so, and "My requests" shows the reason.
13. **Staff cancels approved time off after approval opened their shifts:** the shifts stay open, admins are told, and the person can claim them back.
14. **"Keep assigned":** the person is told they're still on N shifts (M5). The grid shows warning icons on those chips.
15. **An admin requests their own time off:** other admins are notified. If they are the only admin, they approve it themselves (audited).
16. **Undecided until it ends:** `expire` sets `expired`, and the requester sees "Your time off request for Dec 24–26 expired without an answer." (in-app only).
17. **Time off overlapping a shift that has already started:** that shift isn't opened or listed.
18. **Member deactivated:** pending time off is cancelled, approved stays, and availability is ignored. A scheduled `expire` for a cancelled row does nothing.
19. **Home archived:** time off belongs to no home.
20. **Coverage with overlapping shifts:** the union decides. Back-to-back opened shifts show as one merged gap (S5).

---

## 9. Resolved answers

From Baba, Dec 22 (PLAN §11 rows):
1. Availability is hourly free ranges per weekday; overnight allowed; "Add hours" up to 3 a day; "All day" one tap; outside the ranges = not free; no approval; audited; admins can edit; only the "free" kind, with room for "preferred".
2. Future-dated changes: yes, with "Starts on" behind More options. At most one current and one upcoming version. Wall minutes in the member's primary home zone.
3. Not being scheduled ≠ time off. Time off is a basic request: whole days by default, hours behind More options, max 60 days. Staff cancel before it starts (admins told); admins cancel any time. No types, paid/unpaid, blackouts or caps.
4. Approving opens the overlapping shifts, listed in the dialog; "Keep assigned" behind More options.
5. Warn, never block; "Assign anyway". Pending time off is info only. Copy week clashes only on approved time off. A claim during your own approved time off is refused.
6. Admins are emailed on new requests (short, no note).
7. One Requests inbox. A coverage warning in the approve dialog.

Accepted at review (senior-architect, Dec 22):
- **R1** One availability doc per member with ≤ 2 versions and **one timezone** (M2).
- **R2** Time off in its own table. `requests.inbox` is the only public queue query (S3).
- **R3** Unavailability doesn't refuse a claim; the inbox card shows an info tag.
- **R4** No editing of pending time off. Requests for today are allowed.
- **R5** Markers and warnings are admin-only.
- **R6** Decisions and admin cancellations email the requester. Staff cancellations email admins only within 7 days. Expiry is in-app only (M1).
- **R7** No notice when availability changes.
- **R8** Coverage counts drafts as cover, looks inside the opened shifts only, and merges touching gaps (S5).
- **R9** Stored `expired` status via a scheduled internal job (M1).

### 9b. Open questions: resolved (Baba, Dec 22)

1. **Admin-entered time off:** not in v1.
2. **Optional note on a time-off request:** kept. Behind More options, admins only, never emailed, notified or audited, with the hint "Don't include medical details".
3. **Availability time steps:** the pickers offer half hours; the server accepts 15-minute steps.

No open questions remain for Phase 0.

---

## 9a. Simple-first design (PLAN §11 Dec 21 rule)

**My availability** (7a; staff, 375 px first). Reached from My shifts → "My availability", from the account menu, and for admins from Team → a person → "Availability".
- Seven rows in week-start order. Each row reads like a sentence, e.g. "Mon: **All day**" (the default for a first-time pattern).
- Tap a row:
  - **All day** · **Set hours** (one From–To pair shown, half-hour pickers; an end earlier than the start reads "ends Tue 7:00 AM") · **Not free**.
  - "**Add hours**" adds a second pair, then a third.
- One **Save**. The toast reads "Saved. Applies from today".
- **More options:** "**Starts on** [date]". When an upcoming change exists, a card reads "From Mon, Jan 5: … [Edit] [Remove]".

**Request time off** (7b). A primary button on My shifts → a sheet:
- Dates (today preselected; tap a second date for a range), with **All day** on.
- **Send**. The sheet reads "Sent to your admin".
- **More options:** "Specific hours" (From date+time → To date+time, overnight allowed), and a short note with the hint "Don't include medical details".
- **My time off:** Upcoming (Pending, Approved) and Past (including Expired).
  - Pending → **Cancel**.
  - Approved, not started → **Cancel**, with a confirm: "Your admin will be told".

**Requests inbox** (7b, the Dash card): one list, soonest first.
- A time-off card reads "Jane Doe · Dec 24–26 (all day) · 2 shifts affected" ("20+ shifts" when capped), with **Approve** and **Deny**.
- With no shifts affected, Approve is one click.
- Otherwise a dialog opens:
  - "These 2 shifts will become open shifts: …";
  - the amber coverage box when there is a gap;
  - **Approve**.
  - **More options:** "Keep Jane on these shifts".

**Shift dialog** (7a; time-off tags 7b):
- Picker tags: "Not free then", "Off (approved)", "Asked for time off".
- An amber note in words after a pick.
- **Save becomes "Assign anyway"** for not-free or approved time off. Pending is a grey info line.

**Week grid** (7a/7b; the same tags in the 375 px day list):
- "**Off**" / "**Off until 2p**" / "**Off from 6p**" badges for approved time off;
- a dashed "**Off? (asked)**" for pending;
- a muted "**Not free**" line in empty cells (no hatch — Baba default, Dec 22); "Free 7a–3p" likewise only in empty cells;
- muted "**Free 7a–3p**";
- conflicting chips get a warning icon, with the reason in the accessible name.
- Never colour alone; nothing hover-only.

**Copy week / Publish:**
- the summary adds "1 opened because of time off";
- the publish confirm adds "3 shifts have warnings [View]".

---

## 10. Notifications, audit and tests

### 10.1 Notifications

| Event | Who | In-app | Email |
|---|---|---|---|
| Time off requested | active admins except the requester (≤ 50) | `timeOffRequested` "Jane Doe asked for Dec 24–26 off." | yes, while it hasn't ended |
| Approved (shifts opened) | requester | `timeOffDecided` "…is approved. 2 shifts were taken off your schedule." | yes |
| Approved, "Keep assigned" | requester | `timeOffDecided` "Approved. You're still scheduled for 2 shifts then; talk to your admin." | yes (M5) |
| Approved, claims cancelled | requester | one added sentence, "Your request for 1 open shift then was withdrawn." (no separate `requestDecided`) | as above |
| Denied | requester | `timeOffDecided` "…wasn't approved." | yes |
| Approved time off cancelled by an admin | requester | `timeOffDecided` (cancelled) | yes, while it hasn't ended |
| Approved time off cancelled by staff | active admins | `timeOffCancelled` "Jane Doe cancelled their time off for Dec 24–26." | if it starts within 7 days |
| Expired undecided | requester | `timeOffDecided` (expired) | **no** (M1) |
| Pending cancelled by staff / by deactivation; availability changed | nobody | | |

The existing email rules apply:
- verified addresses only;
- the member still active and the org approved at send time;
- `shiftEmailMember` 20/h and `shiftEmailOrg` 300/h;
- idempotency key `notification:<id>`;
- never a note;
- links from `noticeLink`.

### 10.2 Audit (new `AuditAction`s)

- `availability.set`, `availability.removeUpcoming`: the full before/after doc.
- `timeOff.request`, `timeOff.cancel`, `timeOff.approve`, `timeOff.deny`, `timeOff.expire`.
  - Snapshots are `{ memberId, status, allDay, startDate, endDate, startsAt, endsAt, hasNote }`.
  - Approve adds `openedShiftCount`, `keptShiftCount` and `cancelledClaimCount`.
  - Side-effect closes add `closedBecause`/`via`.
  - Expire uses the requester as actor.
- Each opened shift: `shifts.update` with `{ timeOffId, via: "timeOff.approve" }` (from the unassign helper).
- A claim cancelled by approval: `shiftRequests.cancel` with `closedBecause: "timeOffApproved"`.
- Deactivation: `timeOff.cancel` with `closedBecause: "memberDeactivated", via: "members.deactivate"`.

### 10.3 Tests to write

**Pure** (Vitest):
- `availabilityRules.test.ts`:
  - `normalizeRanges`:
    - sorting, overlap within a weekday refused, overlap across weekdays allowed;
    - cap of 3, 24 h max, end ≤ 2880, 15-minute steps.
  - `versionFor` at its boundaries, including dates before the first version.
  - `outsideHours`:
    - inside, partly outside;
    - an overnight spill from the day before;
    - merging adjacent ranges;
    - a 4-day shift across a version switch;
    - doc zone ≠ home zone.
  - DST vectors: overnight ranges of 7 h and 9 h; **Sun 2:30–3:15 AM on 2026-03-08 (Detroit) resolves to an empty interval and is dropped** (M3).
- `timeOffRules.test.ts`:
  - all-day instants (25 h; 47 h);
  - specific hours on a gap → `VALIDATION`;
  - 60 days accepted and 61 refused (all-day and specific hours across DST);
  - overnight hours;
  - `formatTimeOff`.
- `coverage.test.ts`:
  - full cover, partial cover, overlapping covers;
  - a draft counts, an open shift doesn't;
  - shifts being opened are excluded;
  - another home doesn't count;
  - touching edges;
  - **touching gaps from back-to-back opened shifts merge into one** (S5).
- `notificationText.test.ts`:
  - the three new kinds and all four outcomes (no note text);
  - the opened, kept and cancelled-claim sentences only when > 0;
  - **`noticeLink`** for every kind, shift and no-home (S4).
- `memberZone`: primary home → its zone; archived primary → the oldest active home; no active home → `CONFLICT` (S6).

**Convex** (convex-test):
- `availability.test.ts`:
  - access: staff sets own; staff on another's → `NOT_FOUND`; admin sets staff's; deactivated target → `CONFLICT`;
  - versions: "Starts on" creates an upcoming version, and a second replaces it; a past date is refused; normalisation drops the superseded version; `removeUpcoming`;
  - **saving after a primary-home zone change re-stamps the doc timezone for both versions** (M2);
  - **ranges are stored sorted**;
  - audit rows; cross-org `NOT_FOUND`.
- `timeOff.test.ts`:
  - **request:** admins get in-app plus email, the requesting admin doesn't, no note in rows; overlap refused; **the 21st live request refused, and a request after one expires allowed** (M6); yesterday refused, today allowed; the expiry is scheduled.
  - **expire:** pending → `expired`, audit row, notice in-app with **no email scheduled**; an already decided or cancelled row is a no-op; deny after the request's end → `CONFLICT` (M1).
  - **cancel:** requester rules, admin rules, who is notified.
  - **approve:**
    - unassigns not-started overlapping drafts and published shifts via the helper: **one audit row per shift**, with `timeOffId`;
    - approves the assignee's pending drop **with no `requestDecided` and no `shiftRemoved`**;
    - cancels overlapping pending claims **with no `requestDecided`**, and the sentence appears in `timeOffDecided`;
    - leaves started shifts alone;
    - **`keepShifts` → a notice with `keptShiftCount`, emailed, and no shift changes** (M5);
    - **`expectedShiftIds` with the same count but a swapped id → `CONFLICT`** (S1);
    - double approve → `CONFLICT`; ended or deactivated → `CONFLICT`; the 200-shift cap.
  - **deny.**
  - **deactivation** cancels all pending, and a later `expire` does nothing.
  - **staff** calling approve/deny/preview → `FORBIDDEN`.
- `requests.test.ts`:
  - merges and sorts both types;
  - **`shiftRequests.pending` is not in the public API** (S3);
  - bounded, `truncated`;
  - **`affectedShiftCount` caps at 21 → "20+"** (M6).
- `scheduleWarnings.test.ts`:
  - `assignmentCheck`: no availability → none; outside hours; approved vs pending;
  - `create`/`update` never throw on either;
  - claims: refused during approved time off, allowed during pending time off and outside hours; the claim-approve re-check;
  - copyWeek opens only approved-time-off clashes;
  - **the publish preview's `warningCount` uses week-scoped reads**, counts drafts that run past the week end, and its read count doesn't grow per member (S7);
  - `weekMarkers`/`pickerTags` admin-only and bounded;
  - **the time-off check sees a request that started before the window** (the look-back, S2).
- `notifications.test.ts`: `list` and `sendEmails` no-home branches; `href`; expired never emailed.

**UI pure libs:** availability form state (the Add hours cap, half-hour options), week-cell labels, the save-label rule ("Assign anyway").

---

## 11. Glossary changes

Added: **Availability**, **Free Hours**, **Not Free**, **Upcoming Availability**, **Time Off**, **Time-Off Request** (now with a stored Expired outcome), **Requests Inbox**, **Coverage Gap**. "Pending" stays qualified. "Day off" is avoided for days someone simply isn't scheduled.

## 12. Files to create or modify

**7a:**
- `convex/lib/localTime.ts` (+ tests);
- `convex/lib/availabilityRules.ts` (+ test);
- `convex/lib/memberZone.ts` (+ test);
- `convex/availability.ts` (+ test);
- `convex/lib/scheduleWarnings.ts` and `convex/scheduleWarnings.ts` (availability part, + test);
- `convex/shifts.ts` (`publishWeekPreview` `warningCount`);
- `convex/shiftRequests.ts` / `requests` (the claim item's `outsideHours` tag, if the inbox exists yet; otherwise 7b);
- `convex/schema.ts`, `convex/lib/audit.ts`;
- `src/features/availability/**`;
- `src/app/[orgSlug]/my-shifts/availability/page.tsx`;
- the Team row action;
- `src/features/shifts/components/shift-dialog.tsx`, `week-grid.tsx`, `week-day-list.tsx`, `publish-week-dialog.tsx`;
- `src/features/shifts/lib/week-layout.ts`.

**7b:**
- `convex/lib/timeOffRules.ts`, `convex/lib/coverage.ts`, `convex/lib/timeOff.ts` (+ tests);
- `convex/timeOff.ts`, `convex/requests.ts` (+ tests);
- `convex/lib/scheduleWarnings.ts` (time-off part);
- `convex/lib/validators.ts`, `convex/schema.ts`;
- `convex/lib/notificationText.ts` (`noticeLink`), `convex/notifications.ts`, `convex/lib/email.ts`;
- `convex/lib/shiftRequests.ts` (`pendingQueue` internal helper, `timeOffApproved`, the unassign helper's options);
- `convex/shiftRequests.ts` (claim, approve; `pending` no longer public);
- `convex/shifts.ts` (copyWeek);
- `convex/members.ts`;
- `src/features/time-off/**`;
- `src/app/[orgSlug]/my-shifts/time-off/page.tsx`;
- the Dash Requests card;
- the grid and picker time-off badges.
