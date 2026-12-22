# Step 7 — Phase 0 Research
## Availability and time off: product patterns, time-zone/data model on Convex, Michigan AFC rules, UI, decisions

**Written:** 2026-12-22
**Purpose:** Primary-source findings that backend-demon and frontend-god can build Step 7 from. Step 7 has three parts:
- staff set weekly availability;
- staff request time off, and an admin approves or denies it;
- the schedule builder warns when someone unavailable or on approved time off is assigned.

**How sources are marked:**
- Sources are first-party help centers, LARA's own Technical Assistance Manual (rule text plus guidance), official Convex docs, and project code.
- **⚠** means a search-engine excerpt of an official page. The direct fetch was blocked: Homebase returned 401, 7shifts and Deputy returned 403.
- **⚠ unverified** means I couldn't confirm the claim.
- The DST vectors in §3.6 were **computed by running code** (Node 22) with the same Intl approach as `convex/lib/localTime.ts`.

---

## 0. Project context this builds on

- **PLAN §3 Step 7:** staff set weekly availability and request time off. The admin approves or denies. The schedule builder **warns** when assigning someone who is unavailable or on approved time off.
- **PLAN §6 data model** (a placeholder from before Phase 0):
  - `availability` (orgId, memberId, weekday, startMin, endMin, kind) · `by_memberId`;
  - `timeOff` (orgId, memberId, startsAt, endsAt, reason?, status, decidedBy?) · `by_orgId_and_status`, `by_memberId_and_startsAt`.
- **Time rules (PLAN §6, Step 6 model §2):**
  - instants are UTC ms;
  - each home's IANA zone decides "what day is it here";
  - zone math goes through `convex/lib/localTime.ts`: `resolveWallTime`, `zonedWallToUtc`, `startOfLocalDay`, `addLocalDays`, `weekBounds`;
  - a gap (spring-forward) time → `VALIDATION`; a fold (fall-back) time → its first occurrence;
  - never add `n × 24h`.
- **Shifts (Step 6):**
  - the 4-day maximum shift and the 5-day overlap look-back are measured on `by_memberId_and_startsAt` (PLAN §11, Dec 21);
  - when a member is deactivated, their future shifts become open (Dec 21);
  - copy-week clashes become open drafts (Dec 21);
  - open-shift claims need admin approval (Dec 21);
  - 6c (claim/drop requests plus an admin queue on Dash) was in progress while this was written: `convex/shiftRequests.ts` (untracked) has `claim`, `drop`, `cancel`, `mine`, `pending` (adminQuery), `approve` and `deny`, with a `kind: "claim" | "drop"` field.
- **Notifications (6b, as built):**
  - the `notifications` table stores ids, dates and instants only. Text is rendered at read time;
  - email goes to verified addresses only, with no PHI;
  - rate limits: 20/h per person and 300/h per org (PLAN §11, Dec 22).
- **Product rule (PLAN §11, Dec 21):** "easy and convincing by default: fewest fields/decisions, sensible defaults, with the complex case still possible behind progressive disclosure ('More options'); never remove the advanced path."
- **Payroll** is hours only, and wages aren't stored (PLAN §11; Step 9).
- **Precious AFC:** all three homes are in Michigan, so in practice they are all `America/Detroit` (PLAN §4; default zone, §11 Nov 14).

---

## 1. How the products model **availability**

| | Recurring vs date-specific | All-day / times | Kinds | Approval | Effective-from | In the schedule builder |
|---|---|---|---|---|---|---|
| **When I Work** | One preference per start date. "Repeats" toggle: every Day, Week or 2 Weeks, "Ends On" a date. "Availability preferences can repeat for up to one year." Edits apply to "this day only" or all repeats. | "All Day" toggle, or a start/end Time | **Preferred** ("you prefer to work") and **Unavailable** | None described. "Your availability is a preference that your employer can take into account." The employer can require "days notice" to change Unavailable. Past and current-day preferences can't be edited. | The start date is the date the preference begins | Day view: green bar = preferred, grey bar = unavailable. Conflicting shift templates are greyed. A **red flag** marks a conflicting shift. Users "can still be scheduled for a shift during times set as unavailable." |
| **Homebase** ⚠ | Weekly; "Availability will repeat every week" | Time range or whole day | **Preferred** / **Unavailable** | Optional setting "Require manager approval for employee availability requests". Status Pending → Approved/Rejected. | ⚠ not found | ⚠ (marketing page) "you get a warning before publishing, though you can proceed" |
| **Sling** | Named "sets" with a required start date. Repeat "each week to every 4 weeks, or never" (Never = a one-off). | Grid blocks, "All day" links, minimum 1 h, 15-minute steps | **Unavailability only**. No "preferred" described. | Optional "unavailability approval" setting (Premium/Business plans). Changes to an approved set are resubmitted. Managers are notified of changes. | **Yes:** "Choose when the unavailability set begins". Earlier days in the first week are not affected. | Unavailability "creates blocks of time on the schedule". Auto-assign respects it ⚠. The page doesn't say whether assigning over it warns or blocks. |
| **7shifts** ⚠ | **One recurring weekly profile** per user, plus **temporary availability** for a date range that overrides it. The schedule "automatically reverts to the recurring availability profile" afterwards. | Full day or a time range per weekday. A reason is required for limited days. | Available / not available | Optional "Availability approvals". Declining an updated recurring request marks the whole profile Declined, which can leave the employee shown as fully available. | Future dates only. A week that has started can't be changed. | The employee selector sorts available people first and unavailable people last. A shift outside availability shows a **warning, but can be saved**. Schedules "can be published even if warnings remain." |
| **Deputy** ⚠ | Recurring: doesn't repeat / weekly / 2-weekly / 4-weekly / monthly, with an optional end date | Times or all day | Available and unavailable | **No approval** for unavailability. The manager can still add a shift and "gets a warning". Unavailability **can't be added on a date that already has a scheduled shift** (draft included). | ⚠ not found | Warning, not a block |

**Takeaways.**
1. **Nobody blocks.** Availability is advisory everywhere, and the builder shows a warning or flag (When I Work, 7shifts, Deputy, Homebase ⚠). This matches PLAN Step 7's "warns".
2. **Approval is optional and usually off by default.** When I Work and Deputy have none. Homebase, Sling and 7shifts gate it behind a setting, and Sling only on paid plans. The 7shifts "declined profile wipes the old rules" behaviour shows how approval makes the model harder (two versions of a profile).
3. **"Recurring weekly + rare one-off override"** is the common core. Overrides are a 7shifts "temporary availability" range, or a Sling/When I Work one-off. Every product also tells people to use **time off** for one-off dates: Sling says "use unavailability for long-term, ongoing needs" and use time off "for events such as vacation, appointments". Homebase ⚠ says the same.
4. **Effective-from** is explicit only in Sling (a set start date) and When I Work (start date). 7shifts applies the change from the next week that hasn't started.
5. **Preferred** times feed auto-scheduling and template scoring (When I Work's "Highly Preferred" templates). We have neither feature, so "preferred" would be data with no effect in v1.

---

## 2. How the products model **time off**

| | Shape | Types | Approval / statuses | Edit & cancel | Limits / blackout | Existing shifts on approval | Notifications |
|---|---|---|---|---|---|---|---|
| **When I Work** | All day = "12:00 a.m. to 11:59 p.m.". The page warns: "If your shift crosses that boundary, submit the request accordingly". Partial = untick All Day and set times. | Holiday / Personal / Sick (+ custom), each paid or unpaid. Settings: "Max Paid Hours Per Day", accruals (need Payroll). | Pending Approval → Approved / Denied / Canceled / **Expired** ("the specific day … has passed; no one approved or denied it in time"). "Require Approval For Employees" can auto-approve. | Edit only while Pending. Approved: "cancel and resubmit". The requester or a manager can cancel. | "Days Notice Required" (not for sick time, not for managers). "Don't Allow Time Off" annotation = blackout. No per-day headcount cap found. | Not documented. Approved time off is a **conflict** (red flag, "Scheduling Concerns" banner, listed again in the publish confirmation). Copy-week "Avoid Conflicts" moves shifts that clash with pending or approved time off into OpenShifts. A user on approved time off can't pick up OpenShifts. | The user is "automatically notified" on approve/deny. Approvers get email/mobile alerts per their preferences. |
| **Homebase** ⚠ | Whole day, or switch it off and enter start/end times | PTO and sick policies (paid plans) | Manager approves or declines; "not approved until a manager specifically approves" | ⚠ not found | Plus/All-in-One: maximum employees off per day, minimum advance notice. Blackout via Schedule → Tools → Add (a maximum per day, which can be 0). | Approved time off "appear[s] in the schedule", with the type and the times if it isn't a whole day. Conflict handling not documented. | The employee is notified per their preferences |
| **Sling** | Full or partial days, multi-day. **Partial overnight = From date+time → To date+time** (e.g. 9 PM Fri → 6 AM Sat). | Sick/vacation/personal/holiday/"Other". Categories can't be customised. PTO caps. | Manager approves or denies. Pending is marked on the time-off block. | The employee can **delete** a request. Editing isn't described. | ⚠ not found | Not documented | Manager notified of the request. Employee notified of the decision. |
| **7shifts** ⚠ | Full or partial day | PTO policies | "Can approve/decline" permission. The approve modal shows conflicts with already-approved time off. | — | **Blocked Days** per location or role. A request touching one blocked day is refused. Sick PTO is exempt. Pending requests that overlap a new block must be decided by hand. | Approved blocks appear on the schedule "so you know not to schedule that employee". Assigning over them gives a warning. | — |
| **Deputy** ⚠ | All-day or partial (untick "All day" when approving) | Leave types (payroll-linked) | Approve / decline | — | Managers can block dates for leave **and** unavailability | **Web: the manager chooses for each overlapping shift: make it open, remove the employee (empty), or keep them on it (a warning icon).** Mobile: overlapping shifts become empty automatically. | — |

**Takeaways.**
1. **Shape.** One request is a range: an all-day date range (multi-day), or a partial From→To that **may cross midnight** (Sling's overnight example). When I Work's "all day = 12:00 a.m.–11:59 p.m." plus its warning that overnight staff must submit differently is exactly the trap for an AFC overnight crew.
2. **States.** Pending → Approved / Denied / Cancelled, with **Expired** derived once the day has passed (When I Work). Pending can be edited. Approved is cancel-only (When I Work). This mirrors our 6c `shiftRequests` design (derived expiry).
3. **Types and paid/unpaid** exist only to feed PTO balances, accruals and payroll. Our payroll is hours-only and wages aren't stored, so **v1 doesn't need types**.
4. **Blackouts and headcount caps** are paid-tier or settings features (Homebase Plus, 7shifts, When I Work annotations, Deputy). The admin approval step already controls this for a three-home operator.
5. **Already-scheduled shifts:** Deputy is the only one that documents it, and it hands the manager a per-shift choice. The others just flag the conflict. For AFC coverage, a silent conflict is the worst outcome.
6. **Notifications:** the decision always notifies the requester, and new requests notify approvers.

---

## 3. Time-zone, DST and data model on Convex

### 3.1 Weekly availability: wall times, not UTC

- A recurring "Mon 18:00–23:00" is a **wall-clock rule**. Its UTC instant moves by an hour twice a year. Storing UTC would make availability drift across DST. Every product presents availability in local wall time (§1).
- Store `weekday` (0–6), `startMin`, `endMin` as **minutes after local midnight**. To compare with a shift `[startsAt, endsAt)`:
  1. For each local date the shift touches (≤ 5 dates, given the 4-day maximum), build each window's instants with `resolveWallTime(date, HH:mm, tz)`.
  2. Test the overlap `s1 < e2 && s2 < e1`.
- **Gap/fold policy for availability:** use `resolveWallTime`'s "compatible" result (a gap moves forward, a fold takes the first occurrence), **never `VALIDATION`**. A rule isn't a single date, so refusing to save "Sun 02:30" because one Sunday a year skips it would be wrong. `zonedWallToUtc` is for one concrete date the admin typed.
- **Overnight windows** ("can't work Fri 22:00 → Sat 06:00"): allow `endMin` up to 2 × 1440, meaning the window ends on the next day. The alternative is splitting it into two rows. Keeping one row matches how staff think and how Sling's overnight time off works. DST vectors are in §3.6.

**Which zone?** A member can be scheduled at any home in the org (PLAN §4). Homes can have different zones; Precious AFC's don't.
- **Option A (recommended):** each availability profile stores the `timezone` it was entered in. Default it to the member's primary home zone, else the first active home's zone. All evaluation uses that zone. "I can't work after 6 pm" is a fact about the person's day, not about the home's clock.
- **Option B:** evaluate in the zone of the home where the shift is. This is wrong for a person whose life is in one zone while they cover a home in another, though that's very rare.
- In AFC practice every home is in `America/Detroit`, so A and B agree. A costs one field.

### 3.2 Time off: instants plus the local dates the person typed

- **All-day requests:** the person thinks in **dates** ("Dec 24–26"). Store:
  - `allDay: true`;
  - `startDate` and `endDate` (inclusive `"YYYY-MM-DD"`);
  - `timezone` (same rule as §3.1);
  - the derived instants `startsAt = startOfLocalDay(startDate, tz)` and `endsAt = startOfLocalDay(addLocalDays(endDate, 1), tz)`. These are half-open, and a DST day is 23 or 25 h (§3.6).
- **Partial requests:** From date+time → To date+time, stored as instants (`startsAt`, `endsAt`) resolved with `zonedWallToUtc`. A gap time → `VALIDATION`, as for shifts. Allowing the range to cross midnight covers the overnight case.
- **Overlap checks always use the instants.** An overnight shift Fri 23:00 → Sat 07:00 overlaps an all-day Saturday off by 7 h, so it warns. That is the right call: the person is off on Saturday. When I Work's "12 a.m.–11:59 p.m." plus "submit accordingly" pushes this onto staff (§2). We avoid it.
- Keeping the dates means the display never re-derives them, and changing a home's zone doesn't shift someone's "Dec 25 off". This is the same reasoning as the 6b decision to keep times on notification rows.

### 3.3 Efficient checks

**Bounded look-back, the same trick as shifts (Step 6 research §2.3).**
- With `MAX_TIME_OFF` (e.g. 60 local days; owner decision), any request overlapping `[s, e)` has `startsAt ∈ (s − MAX_TIME_OFF_MS − slack, e)`.
- So one bounded index range per member answers "is this member off during [s, e)?":

```
timeOff.by_memberId_and_startsAt
  .eq("memberId", m).gt("startsAt", s − LOOKBACK).lt("startsAt", e)
  .take(50)                          // filter: status ∈ {pending, approved} && endsAt > s
availability.by_memberId  → one profile doc (or ≤ ~20 window rows)
```

**Alternative without a length cap:** `by_memberId_and_endsAt` `.gt("endsAt", s)` and filter `startsAt < e`. This scans the member's **future** requests only, which stay small. Either works. The cap version reuses the shift pattern and keeps the PLAN §6 index name.

**Where the checks run:**

| Caller | Reads | Notes |
|---|---|---|
| **Shift dialog** (live, as the admin picks a person and times) | `shifts.assignmentWarnings` query `{ memberId, startsAt, endsAt }` → 1 time-off range + 1 availability read | Reactive. It updates if the request is approved while the dialog is open. |
| **Person picker** (sort and label every member) | One query for the candidate list: ≤ N members × (1 range + 1 read). For 30 members that is ~60 index ranges, far below the **4,096** limit. | 7shifts-style ordering |
| **`shifts.create` / `update`** | Same reads inside the mutation | Never throws for availability or time off (a warning, not a block). Returns `warnings[]` so the UI can toast. OCC puts the read set in the transaction, so an approval that lands concurrently re-runs the mutation ([How Convex Works](https://stack.convex.dev/how-convex-works)). |
| **Week grid** (`listWeek`) | Time off: one range per row member (`by_memberId_and_startsAt`), **or** one org range `by_orgId_and_startsAt` `.gt(weekStart − LOOKBACK).lt(weekEnd)` filtered by `endsAt > weekStart`. Availability: one read per row member. Precompute window instants for the 7 days once (8 boundaries already exist). | Org scope is right: time off is per person, not per home. A request belongs to no home. |
| **6c claim approve / staff claim** | Same check for the receiving member | When I Work hides OpenShifts from people on approved time off (§2). Recommend: a staff claim that overlaps their **own approved** time off → `CONFLICT` ("You're off then"). The admin approve dialog shows the warning. |
| **Copy week** | Per copied shift + member: 1 range | When I Work's "Avoid Conflicts" treats pending and approved time off as clashes. Recommend: **approved** time off → the copy becomes an open draft (the existing clash path). Availability alone doesn't. |
| **Publish preview** | Count assigned drafts with warnings | When I Work lists "Scheduling Concerns" in the publish confirmation. 7shifts lets you publish with warnings. Show "3 shifts have warnings". |
| **Approve time off** | Overlapping shifts for the member: `shifts.by_memberId_and_startsAt` `.gt(startsAt − 5 days).lt(endsAt)` (the existing 5-day look-back) | With a 60-day cap that is at most ~60–120 shifts. Opening them is ~240 writes plus audit rows, under 2% of limits. |

**Limits** (per query/mutation; [docs.convex.dev/production/state/limits](https://docs.convex.dev/production/state/limits), as tabled in Step 6 research §2.4):
- 4,096 index ranges;
- 32,000 documents scanned;
- 16,000 documents written;
- 16 MiB read or written;
- 1 s of user code.

**Clock rule:** "Do not read the wall clock in a query. Pass current time as an argument" (`convex/_generated/ai/guidelines.md:90`). Derived "Expired" status and "upcoming" lists take `now` from the client, as `publishWeekPreview` already does.

### 3.4 Suggested shape (refines PLAN §6; the final call belongs to backend-demon and senior-architect)

```
availability: orgId, memberId, timezone,
              windows: [{ weekday 0–6, startMin 0–1439, endMin ≤ 2880, kind: "unavailable" }],
              updatedAt, updatedBy
  index: by_memberId            (one doc per member — save = replace atomically, ≤ ~28 windows)
  (later: effectiveFrom?, or a dated-override table — §6 decision)

timeOff: orgId, memberId, status: "pending" | "approved" | "denied" | "cancelled",
         allDay: boolean, startDate?, endDate?, timezone, startsAt, endsAt,
         note? (≤ 200, never emailed), requestedBy, decidedBy?, decidedAt?, decisionNote?,
         openedShiftCount?   (what approval did, for the audit trail and UI)
  indexes: by_memberId_and_startsAt  (checks, "my time off")
           by_orgId_and_status       (admin queue, bounded take)
           by_orgId_and_startsAt     (week grid org-wide; Dash "who's off today")
```

- **One profile document instead of one row per window.** Saving the weekly grid becomes one atomic `replace`, which avoids diffing rows. Reads are a single `.unique()` on `by_memberId`. The array is far under the 8,192-element limit (guidelines:16).
- Keep `kind` in the schema even if v1 writes only `"unavailable"` (§6 Q2), so "preferred" can be added without a migration.
- **Expired** is derived (`status === "pending" && startsAt ≤ now`), the same as 6c shift requests. No cron is needed.
- Audit every write (PLAN §6): `availability.set`, `timeOff.request/cancel/approve/deny`, plus a per-shift row for any shift opened by an approval.

### 3.5 Concurrency

- **Approval races.**
  - Two admins approve the same request: the second sees `status !== "pending"` → `CONFLICT`.
  - An approval runs while the member is being assigned a shift: OCC serializes the two. Whichever runs second sees the other's write ([OCC docs](https://docs.convex.dev/database/advanced/occ)).
- **Approve re-checks at decision time:**
  - the request is still pending;
  - the member is still active;
  - the overlapping shifts are recomputed now, not taken from the preview.
  - The approve call carries the confirmed overlapping-shift count from the preview dialog. A stale count → `CONFLICT`, the same pattern as copy-week and publish (PLAN §11, Dec 21–22).
- **Deactivation:** the member's pending requests become `cancelled`. Their approved future time off can stay as history.

### 3.6 DST vectors (computed: Node 22, America/Detroit, the `resolveWallTime` "compatible" policy)

| Case | startsAt | endsAt | Real length |
|---|---|---|---|
| Unavailable Sat 22:00 → Sun 06:00, **2026-03-07/08** (spring forward) | 1772938800000 | 1772964000000 | **7 h** |
| Unavailable Sat 22:00 → Sun 06:00, **2026-10-31/11-01** (fall back) | 1793498400000 | 1793530800000 | **9 h** |
| All-day off **2026-11-01** | 1793505600000 | 1793595600000 | **25 h** |
| All-day off **2026-03-08 → 03-09** (inclusive) | 1772946000000 | 1773115200000 | **47 h** |

These go straight into the `availability`/`timeOff` tests, alongside the Step 6 §1.5 vectors that `localTime.test.ts` already carries.

---

## 4. Michigan AFC constraints

**Which rules apply.** LARA's **AFC Technical Assistance Manual, revised October 7, 2026** quotes the consolidated rule set *Licensing Adult Foster Care Facilities*:
- R 400.601–R 400.745, applicable to family, small group and large group homes and congregate facilities (Rule 603);
- it replaces the older small group home rules R 400.14101 ff. (proposed as MOAHR 2023-71 LR, JCAR transmittal Aug 26, 2025).
- ⚠ unverified: the exact effective date. The manual quotes the new rules as current, but I didn't find the filing date.
- The superseded R 400.14206 (small group homes: "not less than 1 direct care staff to 12 residents"; 1994 AACS) is in [LII](https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14206) and LARA's Aug 4, 2025 group-home TA manual.

**What matters for availability and time off:**

1. **Staffing ratio: R 400.633(1)** (TA Manual 10/2026, p. 39).
   - "A licensee shall always have sufficient direct care staff on duty for the supervision, personal care, and protection of residents and to provide the services specified in a resident's assessment plan, health care appraisal, and resident care agreement."
   - Minimum "1 direct care staff to … (a) 15 residents during waking hours or 20 residents during sleeping hours for large group homes and congregate facilities. (b) 12 residents for small group and family homes."
   - **Implication:** every home needs **at least one qualified direct care staff on duty at all times** while any resident is present (R 400.633(4) allows none only when "all the residents of the facility are out-of-home").
   - When time off is approved and a shift becomes open, that is a real **coverage hole at a licensed home**, not just a convenience problem.
2. **"Sufficient" is the licensee's call, not a number.**
   - The TA guidance says consultants "should not attempt to determine how many additional staff persons are necessary … how they meet that responsibility is up to the facility".
   - Sufficiency depends on resident needs (Hoyer lifts, elopement, hospice, etc.; p. 40–41).
   - So the app **can't encode a required headcount** beyond "≥ 1 on duty". Any coverage rule above that must be a per-home admin setting (later).
3. **Overnight: sleeping staff are allowed, with a condition.** "In facilities where staff sleep overnight, this requirement may be met when the staff member remains responsible for resident supervision and is able to respond". If residents need frequent night care, "additional awake staff may be necessary" (p. 39–40). This answers PLAN §10's open question: **no blanket awake-overnight rule** in the licensing rules. It depends on residents' needs.
4. **Floating staff can't count for two homes at once.**
   - "'Floating' or 'roaming' staff … cannot be counted as the required minimum staff for multiple facilities simultaneously" (p. 40).
   - Our org-wide overlap check (Step 6) already prevents one member being on two overlapping shifts at different homes.
   - Time off doesn't change that. It's worth citing in the Step 6/7 docs as the legal reason the overlap check spans homes.
5. **Schedule records: R 400.639(3).**
   - "A licensee shall maintain for 90 days a daily work schedule and assignments that includes … (a) Names of staff on duty. (b) Job titles. (c) Hours or shifts worked. (d) Date of schedule. (e) Scheduling changes when made."
   - The older R 400.14208(3) said the same, as "a daily schedule of advance work assignments, which shall be kept for 90 days".
   - Consultants review "current/past employee work schedules" when judging sufficiency (p. 40).
   - **Implication:** when approved time off reassigns or opens a shift, that is a "scheduling change". The audit log (6-year retention, PLAN §11) already exceeds 90 days. Every time-off-driven shift change must therefore write an audit row: "opened because time off approved", with the request id.
   - Job titles aren't modelled yet (Later backlog).
6. **No rule on staff time off, leave approval, blackout dates or availability** was found in the TA manual (searched "time off", "vacation", "leave of absence"; the one hit is about residents) or in the staffing and records rules above. Leave entitlements are employment law, outside licensing, and out of scope here (→ lawyer, PLAN §9).

**Recommendation from the rules.** When approving time off would leave a home's shift unassigned, the approve dialog should say so plainly: "Merritt will have no one on Sat 11 PM–7 AM". The default is to **open** the shift, so it shows in the Open shifts row and staff can claim it (6c). Never drop it silently.

---

## 5. UI patterns

### 5.1 Staff on 375 px (simple-first)

**Set availability once.**
- Entry point: Account menu, or My shifts → "My availability".
- One screen with seven weekday rows. Each row has a single toggle that defaults to **"Available all day"**. Tapping a day gives three choices: "Available all day" / "Can't work" / "Can't work between… [from]–[to]". These are the When I Work All Day/times and Homebase/Sling patterns, collapsed to a single kind.
- One Save button.
- No approval, so it is effective immediately. An admin can edit on the person's behalf, as all five products allow.
- **More options:**
  - a second window on the same day;
  - "starting from [date]" (the Sling-style effective date), deferred unless the owner wants it in v1 (§6 Q4).

**Request time off in 2–3 taps.**
1. Tap **"Request time off"**. It is a primary button on My shifts. Sling puts the request button at the top right of the schedule.
2. The date range picker opens **on today** with "All day" on. Pick a single day, or two dates for a range.
3. **Send**. The sheet shows "Sent to your admin" and the request appears on My shifts as "Pending" (Sling marks pending on the time-off block).

**More options:**
- untick "All day" to get From date+time → To date+time, overnight allowed (Sling's partial-day pattern);
- a short optional note with the hint "Don't include medical details".

**My time off list:** Pending / Approved / Past.
- Pending: **Edit** and **Cancel** (When I Work: edit only while pending).
- Approved and not started: **Cancel** only, with a confirm ("Your admin will be told").
- After it starts: read-only.

### 5.2 Admin approval queue: share with the 6c shift-request queue?

**Recommendation: yes, one "Requests" inbox.** The 6c `shiftRequests.pending` query already carries a `kind`. Step 7 adds a `"timeOff"` item kind to the **queue's return shape and UI** (merged from the `timeOff` table) instead of building a second screen.
- When I Work groups user requests under one "Processing User Requests" area (time off, shift requests, OpenShift requests), and its approver bell shows a count badge (§2).
- 7shifts' approval modal surfaces conflicts at decision time. Deputy's web approve flow handles overlapping shifts inline (§2).
- One queue means one Dash card ("4 requests waiting"), one badge, and one place admins check.
- **Data stays in separate tables.** The queue query merges two bounded reads: `shiftRequests.by_orgId_and_status` + `timeOff.by_orgId_and_status`, each `.take(100)`, sorted by `_creationTime`.
- A time-off card reads like "Jane Doe · Sat Dec 26 (all day) · **2 shifts affected**". The buttons are **Approve** and **Deny**.
- Approve opens a dialog when shifts overlap:
  - it lists each shift ("Merritt · Sat 11 PM–7 AM");
  - default: "These shifts will become open shifts" (Deputy's "make open" choice, made the default);
  - **More options:** "Keep Jane on these shifts" (Deputy's "keep with warning").
  - Deny takes an optional reason.
- If 6c ships first without it, the cost is a refactor of one Dash card. So decide before 6c's UI.

### 5.3 Warnings in the shift dialog and the week grid

**Shift dialog:**
- **Person picker:** available people first, then "Unavailable then", then "Off (approved)" at the bottom, each with a small text tag. This is the 7shifts employee-selector ordering and When I Work's greyed conflicting templates. Pending time off shows a tag "Time off requested".
- **Inline warning** under the picker after selection: an amber box with an icon **and** text, e.g. "Jane is off Sat Dec 26 (approved)" or "Jane can't work after 6 PM on Saturdays".
- **Save still works.** When I Work: "can still be scheduled". 7shifts: "will let you save". Deputy: "gets a warning".
- For approved time off, the button text changes to **"Assign anyway"**. It is one click, but the label makes the override deliberate. This is an owner decision (§6 Q7).

**Week grid:**
- An approved time-off day shows in the member's row as a **hatched or grey cell with the text "Off"** ("Off until 2p" for partial).
- Pending shows a dashed outline with "Off? (pending)". When I Work hatches pending time off.
- Unavailability shows as small muted text in the cell ("Can't work after 6p"). When I Work uses grey bars or flags.
- A shift chip that conflicts gets a **warning icon**, like When I Work's red flag. The chip's accessible name includes the warning ("…, warning: approved time off").
- PLAN §7 "Color is earned" and Step 6 research §6.2 apply: never colour alone, and no hover-only details. The tag text is visible and the details open on tap.
- Mobile day list: the same tags inline.

**Publish preview:** "Publish 21 shifts? 8 people will be notified. **3 shifts have warnings** [View]". The pattern is When I Work's publish confirmation plus 7shifts' "can be published even if warnings remain".

### 5.4 Notifications (reuses 6b plumbing; new `kind`s)

| Event | Who | In-app | Email |
|---|---|---|---|
| Time off requested | Active admins of the org | ✓ (+ queue badge) | Owner decision (§6 Q9). Recommend **yes**, one short email with no note text. |
| Approved / denied | Requester | ✓ | ✓ (they're waiting; dates only, no note) |
| Shift opened by an approval | The requester (and nobody else; the open shift appears in the Open shifts row) | ✓ (existing `shiftRemoved` wording) | Covered by the decision email |
| Approved time off cancelled by staff | Admins | ✓ | ✓ if it starts within 7 days (mirrors the 6b 7-day email rule) |
| Availability changed | Admins | Owner decision. Recommend **no** in v1. Sling notifies; When I Work doesn't. | No |

Existing rules carry over:
- verified addresses only;
- the member is active and the org approved at send time;
- 20/h per person, 300/h per org;
- **no note or reason text in email**, ever. A staff note may hold the employee's own health details, and while that isn't resident PHI it is sensitive, so the same no-free-text rule as shift notes applies (⚠ judgment, not legal advice).

---

## 6. Decisions for the owner (each with a simple-first default)

1. **Availability approval?** *Default: **no approval**.* It takes effect immediately, is audited, and admins can edit it for staff. This is how When I Work and Deputy work. An approval setting can come later (Homebase, Sling and 7shifts make it optional).
2. **Availability kinds?** *Default: **"Can't work" only** in v1.* The schema keeps `kind`, so "Preferred" can come later. "Preferred" has no effect without auto-scheduling (§1, takeaway 5).
3. **Availability windows:** *Default: one window per day ("all day" or "between X and Y"), overnight allowed.* A second window per day goes behind More options.
4. **Effective-from date / temporary overrides?** *Default: **none in v1**.* Changes apply from now, and one-off dates go through time off. Add a Sling-style "starting [date]" behind More options if staff ask. (7shifts' temporary availability is the advanced model.)
5. **Availability zone for multi-zone orgs:** *Default: store the zone on the profile, taken from the member's primary home.* This doesn't matter for Precious AFC (all Detroit).
6. **Time-off shape:** *Default: an all-day date range with "All day" on.* More options gives a partial From→To that may cross midnight.
7. **Assigning someone on approved time off:** *Default: **warn, never block**.* The save button reads "Assign anyway". Availability conflicts are a plain warning. All five products warn rather than block.
8. **Shifts already assigned when time off is approved:** *Default: they **become open shifts**.* Admins see them listed in the approve dialog; "Keep assigned" sits behind More options (Deputy's choices). Audited per shift.
9. **Email admins on new time-off requests?** *Default: **yes**.* Short, no note text, rate-limited. In-app is always on.
10. **Time-off types / paid vs unpaid?** *Default: **none in v1**.* Payroll is hours only and no balances are tracked. Add types with PTO later, if ever.
11. **Blackout dates / max people off per day / notice period?** *Default: **none in v1**.* Admin approval is the control. Later backlog: Homebase's per-day cap plus blackout and When I Work's "Days Notice Required" are the models.
12. **Maximum time-off length:** *Default: **60 days** per request.* This keeps checks bounded. Longer absences use several requests or deactivation.
13. **Who can cancel approved time off?** *Default: staff can cancel before it starts, and admins are notified. Admins can cancel any time.* Shifts that were opened stay open, never auto-reassigned. Pending requests: staff can edit or cancel.
14. **Pending time off in the builder:** *Default: show it ("Time off requested" tag, dashed cell) as information only.* It doesn't count as a conflict in the shift dialog. Copy-week treats only **approved** time off as a clash.
15. **Staff claiming an open shift during their own approved time off:** *Default: refused (`CONFLICT` "You're off then").* When I Work hides such OpenShifts.
16. **One Requests inbox for 6c and Step 7?** *Default: **yes**.* Build the 6c queue with a `kind` field now (§5.2).
17. **Coverage warning when an approval leaves a home uncovered?** *Default: show it in the approve dialog ("Merritt will have no one on Sat 11 PM–7 AM").* This rests on the "≥ 1 direct care staff on duty" reading of R 400.633. Configurable minimum headcounts per home → Later.

---

## 7. Risks

- **Midnight-bounded all-day time off** (When I Work's model) misses or mangles overnight shifts. Use instants for every check and the From→To partial form (§3.2).
- **UTC-stored availability** drifts an hour at DST. Store wall minutes plus a zone (§3.1).
- **A silent coverage gap:** approving time off without surfacing the person's shifts leaves a licensed home uncovered (R 400.633). Always list the shifts and default to opening them (§4).
- **Stale approve dialog:** shifts added after the dialog opened get missed. Carry the confirmed count and refuse a mismatch (§3.5).
- **Sensitive free text:** staff time-off notes may hold the employee's own medical details. Keep the note optional, short, never emailed, and visible to admins only.
- **Help-center drift and blocked sources:** Homebase, 7shifts and Deputy details come from search excerpts (⚠). Recheck in a browser before copying exact UX.
- **Rule status:** the consolidated AFC rules' effective date wasn't confirmed (§4). The staffing substance (≥ 1 qualified staff on duty; 1:12 small homes) is the same in the old and new texts.

---

## Sources

**Project files:**
- PLAN.md §3 Step 7, §4, §5, §6, §7, §9, §10, §11 (Dec 21–22 rows)
- `docs/step-6-phase0-research.md` (§1.5, §2.3, §2.4, §6.2)
- `docs/step-6-phase0-domain-model.md`
- `convex/lib/localTime.ts` (`resolveWallTime`, `zonedWallToUtc`, `startOfLocalDay`, `addLocalDays`, `weekBounds`)
- `convex/schema.ts`
- `convex/_generated/ai/guidelines.md` (lines 16, 29, 90)

**Verification:** `vec7.mjs` (session scratchpad, not committed), run on Node v22.15.0.

**Convex:**
- https://docs.convex.dev/production/state/limits
- https://docs.convex.dev/database/advanced/occ
- https://stack.convex.dev/how-convex-works
- https://docs.convex.dev/database/reading-data/indexes/

**When I Work** (fetched):
- https://help.wheniwork.com/articles/setting-your-availablity/ (updated Aug 29, 2025)
- https://help.wheniwork.com/articles/interpreting-availability-on-the-schedule-computer/
- https://help.wheniwork.com/articles/requesting-time-off/ (Feb 20, 2026)
- https://help.wheniwork.com/articles/processing-time-off-requests-computer/ (Mar 17, 2026)
- https://help.wheniwork.com/articles/time-off-settings-computer/ (Aug 19, 2026)
- https://help.wheniwork.com/articles/identifying-scheduling-conflicts/ (Sep 20, 2023)
- https://help.wheniwork.com/articles/scheduling-rules-reference/ (Mar 25, 2025)
- https://help.wheniwork.com/articles/copying-shifts-and-schedules-computer
- ⚠ via search: "Don't Allow Time Off" annotation, https://help.wheniwork.com/articles/using-annotations-computer/

**Sling** (fetched):
- https://support.getsling.com/en/articles/12821981-employee-unavailability (Feb 19, 2026)
- https://support.getsling.com/en/articles/1246075-unavailability-versus-time-off
- https://support.getsling.com/en/articles/12821847-employee-time-off (Dec 3, 2025)
- https://support.getsling.com/en/articles/5125404-partial-day-off (Jun 26, 2024)
- https://support.getsling.com/en/articles/1821074-conflicts (Jun 3, 2024)
- https://support.getsling.com/en/articles/511129-creating-a-shift (Mar 18, 2026)
- ⚠ via search:
  - https://support.getsling.com/en/articles/3720821-how-can-i-require-a-manager-s-approval-for-changes-to-unavailability
  - https://support.getsling.com/en/articles/5203721-auto-assign-shifts

**Homebase** (⚠ via search excerpts; the help center returned 401 to the fetch tool):
- https://support.joinhomebase.com/hc/en-us/articles/115002980527-Add-employee-availability
- https://support.joinhomebase.com/hc/en-us/articles/115000199711-Submit-your-availability
- https://support.joinhomebase.com/hc/en-us/articles/115002596491-Manage-time-off-requests
- https://support.joinhomebase.com/hc/en-us/articles/360022472511-Request-time-off
- https://support.joinhomebase.com/hc/en-us/articles/360031983092-Advanced-time-off-
- https://www.joinhomebase.com/employee-scheduling/employee-availability-tracker (marketing)

**7shifts** (⚠ via search excerpts; 403):
- https://kb.7shifts.com/hc/en-us/articles/4417513664659-7shifts-101-Availability
- https://kb.7shifts.com/hc/en-us/articles/33770703246099-Availability-Company-Settings
- https://kb.7shifts.com/hc/en-us/articles/4417519498643-Blocked-Days
- https://kb.7shifts.com/hc/en-us/articles/4417513783827-Approving-Declining-Time-Off-Requests
- https://kb.7shifts.com/hc/en-us/articles/33383119814163-Manage-availability-and-time-off-requests-Getting-Started-for-Managers

**Deputy** (⚠ via search excerpts; 403):
- https://help.deputy.com/hc/en-au/articles/4658282900111-Add-update-or-delete-your-team-member-s-availability-and-unavailability
- https://help.deputy.com/hc/en-au/articles/4658302902159-Partial-day-leave
- https://help.deputy.com/hc/en-au/articles/11087009582351-How-to-approve-and-decline-leave-requests-US-only
- https://help.deputy.com/hc/en-au/articles/4753122199439-Approving-leave-requests-on-the-Deputy-mobile-app
- https://help.deputy.com/hc/en-au/articles/4658316373135-Block-future-time-off-requests

**Michigan LARA** (downloaded and text-extracted):
- *Adult Foster Care Technical Assistance Manual*, revised Oct 7, 2026, https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf. Cited: R 400.603, R 400.633 (pp. 39–41), R 400.639(3).
- *AFC Group Homes Technical Assistance Manual*, effective Aug 4, 2025, https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-Technical-Assistance-Manual.pdf (copy fetched via leadingagemi.org). Cited: R 400.14206/15206, R 400.14208(3).
- https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14206
- Rule-set status (⚠ via search): JCAR 2023-071 LR, https://www.legislature.mi.gov/Publications/JCAR/JCAR%20Files/Rule%20Documents%20by%20Department%20and%20Rule%20Number/Department%20of%20Licensing%20and%20Regulatory%20Affairs/2023-071%20LR/JCARReportForm_2023-71_LR.pdf
