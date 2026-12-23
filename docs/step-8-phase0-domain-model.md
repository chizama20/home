# Step 8: Phase 0 Domain Model
## Time clock: punches, clock in and out, who's on now, missed clock-outs, admin edits, correction requests

**Inputs:** PLAN.md §3 Steps 8–9, §5, §6, §7, §11 (all rows, especially the Dec 22 Step 8 rows), `docs/step-8-phase0-research.md`, `docs/step-7-phase0-domain-model.md` and `docs/step-6-phase0-domain-model.md` (format), GLOSSARY.md, `convex/_generated/ai/guidelines.md` (scheduling, `Date.now()`), and the current code: `convex/shifts.ts`, `lib/shifts.ts` (`unassignShift`, `openUpcomingShiftsOf`, `assertNoUpcomingShifts`), `shiftRequests.ts` + `lib/shiftRequests.ts`, `timeOff.ts` + `lib/timeOff.ts` (`affectedShiftsOf`), `requests.ts` (inbox), `notifications.ts` + `lib/notifications.ts` / `notificationRules.ts` / `notificationText.ts`, `lib/email.ts`, `lib/localTime.ts`, `members.ts`, `homes.ts`, `schema.ts`, `lib/access.ts`, `lib/audit.ts`, `crons.ts`.
**Status:** revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 22, 2026: M1–M4, S1–S10 and nits applied). Baba accepted every research default on Dec 22 (PLAN §11); the two follow-up questions use the recommended defaults (§12), which Baba may still change. Nothing here is built. Items marked **(rec.)** are recommendations the review accepted.

---

## 0. Order of work inside Step 8

**Both parts start after 7b is committed.** 8a adds a group to 7b's Requests inbox and changes 7b's time-off approval path.

1. **8a Clock in and out, who's on now, missed clock-outs and their review.** Works end to end on its own: staff clock in and out; admins see who's on; a forgotten clock-out is flagged; the person says when they left; an admin checks it (or sets the clock-out) with a note.
   - backend:
     - `lib/punchRules.ts` (pure, with tests): constants, `pickClockInShift`, `missedClockOutDue`, `isPastDue`, `lateClockIn`, `validatePunchTimes`, snapshots;
     - `localTime` addition: `wallTimeOccurrences` (fold/gap detection for time fields);
     - the `punches` table; `shifts.hasPunches`;
     - `punches.myClock`, `clockIn`, `clockOut`, `reportLeftAt`, `whoIsOn`, `needsReview`, `openOf`, `mine`, `list`, `setClockOut`, `confirm`;
     - `internal.punches.checkMissedClockOut` (per punch, scheduled at clock-in): notices and history only;
     - **every interaction guard in §6** (they must ship with the first punch);
     - `requests.inbox` / `pendingCount`: the "Clock-outs to check" group;
     - notification kinds `missedClockOut` (emailed) and `missedClockOutAlert`; the email builder.
   - UI:
     - the staff clock card on Dash (before window, in window, clocked in, missed: "When did you leave?"), the unscheduled link;
     - the admin "On now" card per home; the "Clock-outs to check" list (Dash and Requests page) with **Set clock-out** / **Check**;
     - Time page: staff "My hours" (this week, read-only); admin punch list per home and week (read-only apart from the two review actions);
     - the shift dialog and week grid respect `hasPunches`; the deactivate dialog warns when the person is clocked in.
2. **8b Edits and fix requests.**
   - backend:
     - `punches.get` (detail with history), `edit`, `add`, `void`;
     - the `punchCorrections` table (kind `fix` only); `punchCorrections.request`, `cancel`, `approve`, `deny`, `mine`;
     - `requests.inbox` / `pendingCount`: the "Hours fixes" group;
     - notification kinds `punchEdited`, `correctionRequested`, `correctionDecided`; `setClockOut` and `confirm` start sending `punchEdited`.
   - UI:
     - the edit punch dialog (EDT/EST choice on fold hours, history below), "Add a punch" and "Void" behind More options;
     - "Ask for a fix" behind More options on a My hours row;
     - the fix card in the Requests inbox.

Each part ends green, reviewed and click-tested.

**Why this split.** 8a creates the one new problem (open and reported punches) and ships everything needed to resolve it: the guards, the person's own "When did you leave?", and the two smallest admin review actions (Set clock-out on an open punch, Check on a closed one), which use the same `edits[]` entry and note rule that 8b generalises. 8b is pure addition: the full editor, add, void, and staff fix requests.

---

## 1. The model in one picture

```
Org ──< Home ──< Shift >── Member?           (Step 6; gains hasPunches?: true)
                   ┆ shiftId? (published, same member and home, at link time)
Member ──< Punch >── Home                     (open → closed | voided; ≤ 1 open per member)
             │  clockInAt, clockOutAt?   (server instants; a reported clock-out is the person's)
             │  missedClockOutAt?, reviewNeeded?  (flag history; an admin must check)
             │  edits[≤21]: { at, by, action, before, note }   (admins only)
             └──< CorrectionRequest  kind fix  (pending → approved | denied | cancelled | closed)   (8b)

Requests inbox (admin) = merged [shiftRequests(pending) ∪ timeOff(pending)]
                         + group "Clock-outs to check" (punches reviewNeeded, 8a)
                         + group "Hours fixes" (punchCorrections pending, 8b)
```

- **A punch is one stretch of work at one home:** a clock-in and, once it ends, a clock-out. Clock-in and Clock out instants come from the server clock; the only person-supplied instant is a reported leaving time ("When did you leave?"), which always waits for an admin's check.
- **The punch keeps its own `homeId`**, even when tied to a shift. Who's on now and timesheets never chase shifts.
- **Duration is `clockOutAt − clockInAt`**, never computed from wall times (an 11 PM – 7 AM punch is 9 h on fall-back night, research §4.7).
- **The punch's day** (for "My hours" and Step 9) is the local date of `clockInAt` in **the punch's home's zone**. Step 9 splits punches across workweeks and days by instants.
- **No breaks, no rounding, no sleep deduction, no location** (Baba, Dec 22).
- **Derived, not stored:** Late (§2.1 `lateClockIn`), Unscheduled (`shiftId` unset), past due (`isPastDue` from `now`). Stored: `missedClockOutAt` (the flag happened) and `reviewNeeded` (an admin must still check).

---

## 2. Helpers

### 2.1 `lib/punchRules.ts` (new, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `EARLY_WINDOW_MS = 15 min` | clock-in opens this long before a shift's start (Baba, Dec 22). An org setting (0/5/15/30) can come later behind More options |
| `LATE_AFTER_MS = 5 min` | the Late grace (recommended default, §12): a shift's first clock-in at or after `startsAt + 5 min` reads Late |
| `MISSED_GRACE_MS = 30 min` | a scheduled punch still open at `shift.endsAt + 30 min` is past due |
| `UNSCHEDULED_LIMIT_MS = 12 h` | an unscheduled punch still open 12 h after clock-in is past due |
| `MAX_PUNCH_MS = 5 days` | the longest a punch may be (a 4-day shift plus the early window and a hold-over, with room). A **size bound** that makes the overlap look-back exact, not a pay rule |
| `PUNCH_LOOKBACK_MS = MAX_PUNCH_MS` | bounds every "punch starting before X that may still reach past X" read |
| `MAX_PUNCH_EDITS = 20` | non-void entries in `edits[]`; a void adds one more, so ≤ 21 entries |
| `PUNCH_NOTE_MAX = 200` | admin notes and fix reasons |
| `MAX_PENDING_FIXES_PER_MEMBER = 20` | a size bound, like 6c's 20 pending requests |
| `NOTE_CHIPS` | quick picks for the admin note: "Forgot to clock out", "Left at shift end", "Relief arrived late", "Confirmed with staff", "Clocked in by mistake". Tapping one fills the field; **the field starts empty** (no prefilled note) |
| `pickClockInShift(candidates, now)` | §5.1. Of the ≤ 2 candidate shifts, the one whose `startsAt` is **nearest to `now`** (ties: the earlier). null when none |
| `missedClockOutDue(punch, shift?)` | `shift ? shift.endsAt + MISSED_GRACE_MS : punch.clockInAt + UNSCHEDULED_LIMIT_MS`, from the shift's **current** `endsAt` |
| `isPastDue(punch, shift?, now)` | `punch.status === "open" && now ≥ missedClockOutDue(punch, shift)`. Every screen derives "missed clock-out now" from this, not from the job (S1) |
| `lateClockIn(shift, punchesOnShift)` | the earliest non-voided punch on the shift; it is Late when its `clockInAt ≥ shift.startsAt + LATE_AFTER_MS`. Later punches on the same shift (came back after a break) are never Late |
| `validatePunchTimes({ clockInAt, clockOutAt? }, now)` | `clockInAt ≤ now`; when closed, `clockInAt < clockOutAt ≤ now` and `clockOutAt − clockInAt ≤ MAX_PUNCH_MS`. A field error or null |
| `cleanNote(note)` | trimmed, 1–200, else a `VALIDATION` message (field `note`) |
| `punchSnapshot(punch)` | what the audit log records: `{ memberId, homeId, shiftId, status, clockInAt, clockOutAt, clockOutSource, missedClockOutAt, reviewNeeded, editCount }`. **Never a note.** Admin actions add `hasNote: true` |
| `formatPunchClock(ms, tz)` | "6:58 AM", or "1:30 AM EST" when `ms` falls in a repeated (fold) hour, so two different instants never read the same (research §4.7) |

### 2.2 `localTime.ts` (one addition)

`wallTimeOccurrences(date, time, tz) → { kind: "one", ms } | { kind: "fold", first, second } | { kind: "gap", gapEndsAt }`.

- Every punch time field (Set clock-out, "When did you leave?", edit, add, fix) calls it. On `"fold"` the field shows a required choice: "1:30 AM EDT (first)" / "1:30 AM EST (second)". On `"gap"` it shows the existing spring-forward message ("2:30 AM doesn't exist on Sun, Mar 8. Pick 3:00 AM or later.").
- Built on `resolveWallTime`: the fold's second occurrence is `first + (offsetBefore − offsetAfter)`, checked by mapping it back to the same wall time.
- **The shift and availability policy (a fold resolves to the first occurrence) is unchanged.** Punches are where the choice matters for pay: a 1:30 AM EST clock-out saved as EDT pays an hour short.

### 2.3 Time arguments are instants (rec.)

Every punch time argument is **UTC ms**, computed in the browser from the punch's home zone with the shared `localTime` helpers (never the device's zone). Shifts send wall times because the server enforces a wall-time rule (4 local days); punches have none, and an instant is unambiguous, so the fold choice lives in the form. The server validates every instant (`validatePunchTimes`, overlap, shift link).

---

## 3. Schema changes

The PLAN §6 placeholder row for `punches` (`editedBy?`, `editNote?`) is superseded: a second edit would overwrite the first one's note (research §4.2).

### 3.1 `punches` (new, 8a)

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | tenancy |
| memberId | Id<members> | whose work it is |
| homeId | Id<homes> | where; the shift's home when tied to one, otherwise the home picked |
| shiftId? | Id<shifts> | the published shift it is tied to. **Unset = Unscheduled** |
| status | "open" \| "closed" \| "voided" | **open ⇔ `clockOutAt` unset and not voided.** A voided punch keeps whatever times it had |
| clockInAt | number | server `Date.now()` at clock-in, or an admin's corrected instant |
| clockOutAt? | number | set when closed |
| source | "clock" \| "admin" | how it was created: the person clocked in, or an admin added it (8b) |
| clockOutSource? | "clock" \| "reported" \| "admin" | how the end was set: Clock out; the person's "When did you leave?"; an admin |
| missedClockOutAt? | number | when the check found it past due (or deactivation flagged it). **History: never cleared.** "Missed clock-out" in lists = this is set |
| reviewNeeded? | true | **an admin must check this punch** (M1). Set by the missed-clock-out flag, the deactivation flag, and a reported leaving time. **Cleared only by an admin action:** `setClockOut`, `confirm`, `edit`, `void` (and approving a fix, which goes through `edit`) |
| edits | array of `{ at, by: Id<members>, action: "setClockOut" \| "confirm" \| "edit" \| "add" \| "void" \| "approveFix", before: PunchTimes \| null, note: string, correctionId?: Id<punchCorrections> }` | **admins only.** ≤ 20 non-void entries plus at most one `void` (≤ 21). `PunchTimes = { homeId, shiftId?, clockInAt, clockOutAt? }`. `before` is the punch as it was (null for `add`), so **the original times are `edits[0].before`** (or the punch itself when unedited) |
| voidedAt?, voidedBy? | | set by `void` (8b) |

Indexes:

| Index | Serves |
|---|---|
| `by_memberId_and_status` | **the one open punch**: `eq(memberId).eq("open").first()` (clock in/out, the staff card, deactivation, `openOf`) |
| `by_memberId_and_clockInAt` | overlap checks (Set clock-out, edits), "My hours", Step 9 per member |
| `by_homeId_and_status` | **who's on now**: `eq(homeId).eq("open")`; home archive refusal |
| `by_orgId_and_status` | the org's open punches, for open punches past due but not yet flagged (the seconds before the job runs); also serves `by_orgId` lookups |
| `by_orgId_and_reviewNeeded_and_clockInAt` | **"Clock-outs to check"**: `eq(orgId).eq("reviewNeeded", true)`, oldest clock-in first (M1; `clockInAt` added so the group sorts by the index) |
| `by_orgId_and_clockInAt` | the admin punch list and Step 9's pay-period range |
| `by_shiftId_and_status` | scheduled vs actual and Late (`lateClockIn`); recomputing `shifts.hasPunches`; the time-edit overlap check (S3) |

**Why `status`.** Voiding an open punch ("clocked in by mistake") must take it out of who's on now and free the member to clock in. With `status`, every "open" read is one equality on an index, with no reliance on "the latest punch is the only one that can be open".

**Why nothing is stored for Late, Unscheduled or past due (M3, S1).** Each depends on things that change after the punch (the shift's times, a relink, the clock). Deriving them keeps one truth: Late from the shift's earliest punch, Unscheduled from `shiftId`, past due from `now`. Only what *happened* is stored: the flag fired (`missedClockOutAt`) and an admin still has to look (`reviewNeeded`).

**Edits on the punch, not in a table** (research §4.3): one read shows the history; atomic with the edit; far under the 8,192-element and 1 MiB limits. The 21st non-void edit is refused: "This punch has been changed too many times. Void it and add a new one." List queries never return `edits`; only `punches.get` (admin) does.

### 3.2 `shifts` (one optional field and a comment, 8a)

`hasPunches?: true`. Set when a non-voided punch is tied to the shift (clock-in, or an 8b edit/add that links it). Cleared only by a void or unlink that leaves none (`by_shiftId_and_status`, two `.first()` reads). Not part of `shiftSnapshot`; `updatedAt` is not bumped.

**Why denormalise.** Every guard in §6 becomes a field check on a shift already in hand. Time-off approval and the inbox's `affectedShiftCount` look at up to 200 shifts per request; one read each would exceed the 4,096-index-range limit for an inbox of 100 time-off items. It also serialises clock-in against every schedule write: clock-in patches the shift, and `update`, `remove`, `unassignShift` and time-off approval read it (§7.3).

No backfill: no punches exist before 8a.

**`convex/schema.ts:146` comment** (the shifts invariants) changes from "archived homes and deactivated members have no shifts that haven't started (homes.archive is refused; members.deactivate opens them)" to:

> archived homes have no shifts that haven't ended (homes.archive is refused); a deactivated member keeps no shift that hasn't started except ones they clocked in to (hasPunches), which members.deactivate skips; a shift with hasPunches is never deleted, reassigned, opened or moved to another home, and its times always overlap one of its punches.

### 3.3 `punchCorrections` (new, 8b): staff fix requests only

| Field | Type | Notes |
|---|---|---|
| orgId, memberId | ids | the person whose punch it is (always the requester) |
| punchId | Id<punches> | **required**: a fix is always about an existing punch (§12 Q2) |
| homeId | Id<homes> | the punch's home at request time (display) |
| kind | "fix" | one literal, so another kind can be added later without a migration |
| status | "pending" \| "approved" \| "denied" \| "cancelled" \| "closed" | `closed`: the punch was edited or voided by an admin meanwhile |
| punchBefore | `{ clockInAt, clockOutAt }` | the punch's times when asked |
| requested | `{ clockInAt, clockOutAt }` | what the person says is right |
| applied? | `{ clockInAt, clockOutAt }` | set on approval when the admin changed the times ("approved with changes") |
| reason? | string | ≤ 200, optional, admins only; **never in notifications, emails or audit rows** |
| decidedBy?, decidedAt? | | when it leaves pending |
| closedBecause? | "punchEdited" \| "punchVoided" | |

Indexes: `by_orgId_and_status` (the "Hours fixes" group, oldest first; serves `by_orgId`), `by_punchId_and_status` (at most one pending per punch), `by_memberId_and_status` (the cap; "Waiting for admin" in My hours), `by_memberId` (recent, newest first).

**No expiry (rec.).** It is about hours already worked, so it never stops mattering. It waits until answered; Step 9 refuses to approve a period with pending fixes.

**The missed clock-out path is not a correction (M1).** "When did you leave?" is `punches.reportLeftAt`: it closes the punch at the reported time and leaves `reviewNeeded` set, so it shows up in "Clock-outs to check". One flag, one review list, no second record to keep in step.

### 3.4 `notifications` (new variants)

Every punch has a home, so **all punch kinds carry `homeId`** and use the home branch of `list` and `sendEmails`; no no-home variant is needed. Rows keep the punch's instants (like the shift kinds): punches change after the notice, and an old notice must keep saying what it said.

```
{ orgId, memberId, homeId, kind: "missedClockOut", punchId, clockInAt, readAt? }                        // to the person (8a, emailed)
{ orgId, memberId, homeId, kind: "missedClockOutAlert", punchId, subjectId, clockInAt, readAt? }       // to admins (8a, in-app)
{ orgId, memberId, homeId, kind: "punchEdited", punchId, action: "edited" | "added" | "voided" | "checked",
  clockInAt, clockOutAt?, readAt? }                                                                    // to the person (8b, in-app)
{ orgId, memberId, homeId, kind: "correctionRequested", correctionId, subjectId, clockInAt, readAt? }  // to admins (8b, in-app)
{ orgId, memberId, homeId, kind: "correctionDecided", correctionId,
  outcome: "approved" | "changed" | "denied" | "closed", clockInAt, clockOutAt?, readAt? }             // to the person (8b, in-app)
```

`subjectId` is the member the notice is about (name read at read time, like `dropRequested.requesterId`). Text is rendered at read or send time; never a note or reason.

**`notifications.list` for the new kinds (S8):** `weekDate` = the local date of `clockInAt` in the home's zone. **Clients navigate by `href` only** for these kinds; the return validator's `opens` becomes optional and is omitted for them (PLAN §12 already plans dropping `opens` once the bell uses `href`).

`noticeLink` (`lib/notificationText.ts`):
- `missedClockOut` → `/<slug>/dash` (the clock card asks "When did you leave?");
- `missedClockOutAlert` → `/<slug>/dash/requests` (the "Clock-outs to check" group);
- `punchEdited`, `correctionDecided` → `/<slug>/time?week=<weekDate>` (My hours);
- `correctionRequested` → `/<slug>/dash/requests`.

### 3.5 Audit (`AuditAction` additions)

`punches.clockIn`, `punches.clockOut`, `punches.reportLeftAt`, `punches.flagMissedClockOut`, `punches.setClockOut`, `punches.confirm`, `punches.edit`, `punches.add`, `punches.void`, `punchCorrections.request`, `punchCorrections.cancel`, `punchCorrections.approve`, `punchCorrections.deny`, `punchCorrections.close`.
- Before/after are `punchSnapshot`s; admin actions add `hasNote: true`; fixes add `hasReason`.
- The flag (scheduled job, or deactivation) uses **the punch's member as actor** with `via: "punches.checkMissedClockOut"` / `"members.deactivate"` (`auditLog.actorId` must be a member; the 6c/7b expiry precedent).
- `shifts.hasPunches` changes write no `shifts.*` row: the punch's own audit row records the link. A clock-in that cancels the member's own pending drop writes the usual `shiftRequests.cancel` row with `via: "punches.clockIn"`.

---

## 4. State machines

### 4.1 Punch

```
(clockIn | add) → open ──clockOut (staff)──────────────→ closed  (clock)
                   │ ──reportLeftAt (staff)─────────────→ closed  (reported; reviewNeeded)
                   │ ──setClockOut / edit (admin, note)─→ closed  (admin; reviewNeeded cleared)
                   │ ──void (admin, 8b)─────────────────→ voided  (reviewNeeded cleared)
                   └─ check job at due ──→ still open; missedClockOutAt + reviewNeeded set; notices
closed ──confirm (admin, note): times as they are, reviewNeeded cleared──→ closed
closed ──edit / approveFix (admin, 8b; note)──→ closed (reviewNeeded cleared)
closed ──void (admin, 8b)──→ voided
voided: final. Nothing reopens a punch: a clock-out by mistake → clock in again (a second punch).
add (8b) creates a closed punch directly, never flagged.
```

- **Flagged, never auto-closed** (Baba, Dec 22). The flag changes no times.
- **"Past due" is derived** (`isPastDue`); the job only records history and sends notices (S1).
- **A flagged punch the person then closes** (Clock out, or a reported time) **stays `reviewNeeded`**: "Clocked out at 7:02 AM Wed · Check" / "Says they left at 3:10 PM Tue · Check".
- **A reported time before the flag fired** ("Forgot to clock out? Set when you left") also sets `reviewNeeded` (rec.: every person-supplied instant is checked by an admin before payroll; it is the M1 rule's intent).
- **Never deleted** (§9).

### 4.2 The missed clock-out check (8a): notices and history only

`clockIn` schedules `ctx.scheduler.runAt(missedClockOutDue(punch, shift), internal.punches.checkMissedClockOut, { punchId })`, the pattern of `shiftRequests.expire` and `timeOff.expire`. The job:
1. reads the punch; not `open`, or `missedClockOutAt` already set → does nothing;
2. reads the shift (if tied) and recomputes `due` from its **current** `endsAt`;
3. `due > now` (the shift was extended) → re-schedules itself at `due` and stops;
4. otherwise: sets `missedClockOutAt = now` and `reviewNeeded = true`, writes `punches.flagMissedClockOut` (actor = the member), and notifies (§8, M4).

Screens never wait for it: who's on now, the staff card and the review list compute past due from `now` themselves, so a late or missing job only delays the notices. **No cron sweep** (S1): the screens already show every past-due punch, and the job is guaranteed exactly-once by Convex.

Any write that moves an open punch's due time **earlier** schedules another check at the new due: `shifts.update` changing a shift with an open punch, and 8b edits that link, unlink or relink. Checks are idempotent (step 1). The job id isn't stored.

**Who gets notified (M4).** The job runs with the member as audit actor, so `isNotifiable` (which excludes the caller) would skip the very person it is about. So:
- **the person:** notified when their member row is in the org and `status === "active"` (checked directly, not via `isNotifiable`), `email: true`;
- **admins:** active admins of the org (`by_orgId_and_role_and_status`, `.take(50)`), **excluding the person** (an admin who forgot to clock out gets only their own `missedClockOut`), in-app only.
- Tested: the person gets the notice **and** the email is scheduled; an admin-who-forgot gets one notice, not two.

### 4.3 Fix request (8b)

```
(request: closed punch, no pending fix, not reviewNeeded) → pending ──approve (admin, note)──→ approved
                                                               │        (requested times, or changed → "changed")
                                                               ├──deny (admin)──→ denied
                                                               ├──cancel (requester)──→ cancelled
                                                               └──admin edits / voids the punch──→ closed
```

- At most one pending fix per punch. A punch awaiting review (`reviewNeeded`) can't get a fix request ("Your admin is already checking this one."): the review covers it.
- Deactivating the member **leaves pending fixes pending** (rec.): they concern hours already worked; approving doesn't require the member to be active.

---

## 5. Function specs (summary)

`now` in a query is the client's clock rounded to the minute; mutations use `Date.now()`. All functions use the access wrappers; cross-org ids → `NOT_FOUND`.

### 5.1 Clock in (8a)

`punches.clockIn` (orgMutation `{ unscheduledHomeId?: Id<"homes"> }`) → `{ punchId, clockInAt, homeName, timezone, shiftId: Id | null, late: boolean }`. Any active member, for themselves (admins too).

1. **One open punch.** `by_memberId_and_status` `eq(me).eq("open").first()` non-null → `CONFLICT` "You're already clocked in at Merritt since 6:58 AM."
2. **Candidates (S9)**, two reads on `shifts.by_memberId_and_startsAt`:
   - the latest shift with `startsAt ≤ now` (`.lte(now)` `.order("desc").first()`), kept if `endsAt > now`;
   - the first shift with `now < startsAt ≤ now + EARLY_WINDOW_MS` (`.gt(now).lte(now + EARLY_WINDOW_MS)` `.first()`).
   - Each kept only if published and in this org. A member's shifts never overlap, so these are the only possible candidates.
3. **Resolve.**
   - No `unscheduledHomeId`: `pickClockInShift`. None → `VALIDATION` "Clock-in opens at 2:45 PM, 15 minutes before your shift." when a published shift starts within 24 h (one more `first()`), else "You're not on the schedule now. Use \"Not on the schedule? Clock in anyway\"."
   - With `unscheduledHomeId`: an active home of the org (`NOT_FOUND` / `CONFLICT` "That home is archived"). A candidate at the same home → the punch ties to it. Otherwise unscheduled at that home, even if the member has a shift elsewhere.
4. **Write.** Insert the punch (`status: "open"`, `source: "clock"`); patch `shift.hasPunches = true` if unset; **cancel the member's own pending drop on that shift** (they're working it after all; `closeRequest` "cancelled", `via: "punches.clockIn"`, no notice); audit `punches.clockIn`; schedule the check. `late` is `lateClockIn` with this punch as the shift's first (false when the shift already had a punch).

**Why "nearest start wins".** At 2:50 PM with 7a–3p and 3p–11p shifts, the person almost certainly means the 3 PM shift (had they worked the first, they'd still be clocked in). At 10 AM only the first is a candidate; a second clock-in after a mistaken clock-out ties to it again. The card runs the same pure function on `myClock`'s data, so the button says exactly what will happen.

**DST, overnight, multiple homes.** The window and every comparison are instants; an overnight shift is one interval. Candidates span every home; the punch takes the shift's home. The home switcher affects only the unscheduled picker's default.

### 5.2 Clock out and "When did you leave?" (8a)

- `punches.clockOut` (orgMutation `{ punchId }`) → `{ clockOutAt }`. The caller's own punch (another's → `NOT_FOUND`).
  - Not `open` → `CONFLICT` "You're already clocked out."
  - `now − clockInAt > MAX_PUNCH_MS` → `CONFLICT` "This clock-in is too old to close here. Tell us when you left." (the card switches to "When did you leave?").
  - Patches `status: "closed"`, `clockOutAt: now`, `clockOutSource: "clock"`; audit. `reviewNeeded` stays if set. An early clock-out is allowed and not tagged; Step 9 shows scheduled vs actual.
- `punches.reportLeftAt` (orgMutation `{ punchId, leftAt }`). The caller's own **open** punch.
  - `clockInAt < leftAt ≤ now`, `leftAt − clockInAt ≤ MAX_PUNCH_MS` (`VALIDATION`, field `leftAt`).
  - Patches `status: "closed"`, `clockOutAt: leftAt`, `clockOutSource: "reported"`, `reviewNeeded: true`; audit `punches.reportLeftAt`. No new notice (admins already have the alert if it was flagged; the review group shows it either way).
  - Offered up front once past due, and any time behind More options on the clocked-in card ("Forgot to clock out? Set when you left").

### 5.3 Queries (8a)

- `punches.myClock` (orgQuery `{ now }`) → the staff card:
  ```
  { me: { name },
    open: { punchId, homeName, timezone, clockInAt, shift: {startsAt, endsAt} | null, due } | null,
    candidates: [{ shiftId, homeId, homeName, timezone, startsAt, endsAt }],   // ≤ 2, for pickClockInShift
    next: { shiftId, homeName, timezone, startsAt, endsAt } | null }            // next published shift within 24 h
  ```
  The client shows the missed state when `now ≥ due` (S1), picks the target with `pickClockInShift`, and runs the elapsed timer from `clockInAt`. Reads: 1 + 2 (§5.1) + 1.
- `punches.whoIsOn` (adminQuery `{ homeId, now }`) → `{ timezone, rows, shiftRunningNobodyIn, truncated }`. Rows `{ memberId, name, active, state, clockInAt?, shift? }`, **states (M2)**, checked in this order:
  - `missedClockOut` (amber): an open punch **past due** (`isPastDue`), with or without a shift; deactivated members' punches read "No access";
  - `clockedIn` (green): an open punch, not past due, with a shift;
  - `unscheduled`: an open punch, not past due, with no shift;
  - `notClockedIn` (amber): a published, assigned shift running now (`startsAt ≤ now`) whose member has no open punch at **this** home. If they are clocked in elsewhere, the row carries `elsewhereHomeName` ("Not clocked in · clocked in at Dixie") — 8a review S3, matching §10.13.
  - **`shiftRunningNobodyIn`**: a shift at this home is running and no row is `clockedIn` or `unscheduled` (past-due punches don't count as cover) → red "Merritt has a shift now but nobody is clocked in" (R 400.633, research §3.6).
  - Reads: `punches.by_homeId_and_status` `eq(home).eq("open")` `.take(100)` plus each punch's shift (cached); **shifts (S2):** `by_homeId_and_endsAt` `.gt(now).lte(now + MAX_SHIFT_DAYS × 24 h + 1 h)` `.take(200)`, filtered to `startsAt ≤ now`, published, assigned; then one `by_memberId_and_status` open read per shift member not already matched (a handful).
- `punches.needsReview` (adminQuery `{ now }`) → "Clock-outs to check", oldest first, `.take(100)` + `truncated`:
  - every punch with `reviewNeeded` (`by_orgId_and_reviewNeeded_and_clockInAt`), open or closed;
  - **plus** open punches past due but not yet flagged (`by_orgId_and_status` `eq("open")` `.take(200)`, filtered by `isPastDue`), so the list never waits for the job.
  - Each `{ punchId, name, active, homeName, timezone, clockInAt, clockOutAt?, clockOutSource?, shift?, state: "open" | "reported" | "clockedOutLate" }` → "since Tue 7:00 AM · **Set clock-out**" / "says they left at 3:10 PM Tue · **Check**" / "clocked out at 7:02 AM Wed · **Check**".
- `punches.openOf` (adminQuery `{ memberId }`) → `{ homeName, timezone, clockInAt } | null`: the deactivate dialog's warning (S5). Not added to `members.list`.
- `punches.mine` (orgQuery `{ date }`) → the caller's non-voided punches whose `clockInAt` falls in the org week (`weekStartDay`) containing `date`, **each placed in its own home's zone**, plus one that started earlier and runs into it. Rows `{ _id, homeName, timezone, clockInAt, clockOutAt?, status, late, unscheduled, missed, edited, reviewNeeded, shift?: { startsAt, endsAt }, pendingFix: boolean }`; `totalMs` over closed ones. `late` needs the shift's earliest punch (`by_shiftId_and_status`, ≤ 2 reads per distinct shift). Never `edits` or notes. Pay periods arrive in Step 9.
- `punches.list` (adminQuery `{ homeId, date }`) → the home's punches in that week (`by_orgId_and_clockInAt` range filtered to the home, `.take(1000)`, `truncated`), with names, scheduled times, and the derived labels; voided ones marked (behind "Show removed").

### 5.4 Admin review actions (8a)

- `punches.setClockOut` (adminMutation `{ punchId, clockOutAt, note }`) on an **open** punch (any member, including deactivated):
  - not open → `CONFLICT` "This punch changed. Review it again." (the person clocked out meanwhile);
  - `validatePunchTimes`; `cleanNote`; the non-void edit cap;
  - **overlap (S10):** the member's punches with `clockInAt > punch.clockInAt` (`by_memberId_and_clockInAt` `.gt(clockInAt)` `.take(10)`), voided skipped: the first must start at or after `clockOutAt`;
  - closes it (`clockOutSource: "admin"`), clears `reviewNeeded`, pushes `edits` `{ action: "setClockOut", before, note }`; audit with `hasNote: true`.
- `punches.confirm` (adminMutation `{ punchId, expected: { clockInAt, clockOutAt }, note }`) on a **closed, `reviewNeeded`** punch: "these times are right".
  - `expected` must equal the current times, else `CONFLICT` "This punch changed. Review it again.";
  - clears `reviewNeeded`, pushes `edits` `{ action: "confirm", before, note }` so the history shows who checked; audit.
  - Changing the times instead: 8a's Check dialog offers "Change clock-out" (More options), which is `setClockOut`-style on a closed punch: same overlap and note rules, `action: "edit"`. In 8b the full editor takes over.
- 8b adds to both: tell the member in-app (`punchEdited` "checked" / "edited", unless the admin is the member) and close a pending fix on the punch.

### 5.5 Edits, add, void (8b)

- `punches.get` (adminQuery `{ punchId }`) → the punch, its shift, home, and `edits` with editor names and notes, newest first.
- `punches.edit` (adminMutation `{ punchId, expected: { clockInAt, clockOutAt: number | null }, clockInAt, clockOutAt?, homeId, shiftId: Id | null, note }`):
  - `expected` must equal the current times, else `CONFLICT`;
  - not voided; a closed punch can't be reopened;
  - `validatePunchTimes`, `cleanNote`, the non-void edit cap;
  - `homeId`: a home of the org (archived allowed for a closed punch; an open punch needs an active home);
  - `shiftId` (null = "Not tied to a shift"): the member's **published** shift at `homeId`, overlapping `[clockInAt − EARLY_WINDOW_MS, clockOutAt ?? now)` → else `VALIDATION` (field `shiftId`);
  - **overlap:** `findOverlappingPunch(memberId, clockInAt, clockOutAt ?? ∞, except)`: the `findOverlappingShift` two-range trick on `by_memberId_and_clockInAt` with `PUNCH_LOOKBACK_MS`, voided skipped, `.take(10)` per range → `CONFLICT` "Jane was clocked in at Dixie then (6:58 AM – 3:04 PM).";
  - writes: times, home, shift, `clockOutSource: "admin"` when the end changed, `reviewNeeded` cleared, `edits` push; `hasPunches` set on the new shift and recomputed on the old; **invariant 5 from the punch side:** if the edit leaves the shift (old or same) with punches, at least one of them must still overlap it, else `VALIDATION` (field `clockInAt`) "This shift would no longer match any clock-in. Unlink it instead."; a pending fix → `closed` (`punchEdited`, requester told); a new check if open and due moved earlier; audit; `punchEdited` (edited).
  - No change → `VALIDATION` "Nothing changed."
- `punches.add` (adminMutation `{ memberId, homeId, shiftId: Id | null, clockInAt, clockOutAt, note }`): a **closed** punch only (forgot to clock in at all). Same checks. `source: "admin"`, `edits` `[{ action: "add", before: null, note }]`, never `reviewNeeded`. The member may be deactivated. "Use scheduled times" prefill. Tells the member (`added`).
- `punches.void` (adminMutation `{ punchId, expected, note }`): not voided; allowed past the edit cap (the one extra entry). `status: "voided"`, `voidedAt`, `voidedBy`, `reviewNeeded` cleared, `edits` push `{ action: "void" }`; `hasPunches` recomputed; a pending fix → `closed` (`punchVoided`); audit; tells the member (`voided`). An open punch may be voided; the member can then clock in. **Void also unlinks the shift** (Dec 22, review): `shiftId` is cleared on the punch and the void's `edits` entry keeps it in `before`, so `shiftId` never dangles (§9); `hasPunches` is then recomputed (patch first, then read). The mutation is named `punches.voidPunch` (`void` is a reserved word in JavaScript).

### 5.6 Fix requests (8b)

- `punchCorrections.request` (orgMutation `{ punchId, clockInAt, clockOutAt, reason? }`): the caller's **closed**, non-voided, not-`reviewNeeded` punch with no pending fix; the times differ from the current ones and pass `validatePunchTimes`; ≤ 20 pending per member (`CONFLICT`). Nothing about the punch changes. `correctionRequested` to active admins except the caller (≤ 50, in-app). The form changes times only (rec.); anything else goes in the reason.
- `punchCorrections.cancel` (orgMutation `{ correctionId }`): the requester's own pending fix.
- `punchCorrections.approve` (adminMutation `{ correctionId, clockInAt?, clockOutAt?, note }`):
  - pending; the punch not voided and its current times equal `punchBefore` → else `CONFLICT` "This punch changed since. Review it again.";
  - applies the admin's override ("Change times", More options) or `requested`, through the same path as `edit` (`action: "approveFix"`, `correctionId`, the note);
  - status `approved`, `applied` set when the admin's times differ; audit; `correctionDecided` (`approved` / `changed`).
- `punchCorrections.deny` (adminMutation `{ correctionId }`): pending; audit; `correctionDecided` (`denied`).
- `punchCorrections.mine` (orgQuery `{}`) → pending fixes and the 20 most recent closed ones ("Your requests"; no note, no admin names).

### 5.7 The Requests inbox (8a group, 8b group) (S7)

The punch items **don't join the merged, cut list**: they are past (they'd always sort first) and they sort by a different key. `requests.inbox` returns them as **their own groups, each with its own read and `truncated`**, rendered above the merged list:

```
{ items, truncated,                                    // unchanged: shift + time-off, merged by startsAt
  clockOutsToCheck: { items: NeedsReviewItem[], truncated },   // 8a: punches.needsReview's read and shape
  hoursFixes: { items: FixItem[], truncated } }                // 8b: punchCorrections by_orgId_and_status pending, oldest first, take(100)
```

`FixItem`: `{ _id, requesterName, homeName, timezone, punch: { clockInAt, clockOutAt }, requested, scheduled?, reason?, createdAt }`. `pendingCount` adds both reads (`take(101)` each) to its count. The Dash "Clock-outs to check" card and the Requests page group render the same data.

### 5.8 Internal (8a)

`internal.punches.checkMissedClockOut` (internalMutation `{ punchId }`), §4.2. **No cron is added.**

---

## 6. Interactions with Steps 5–7 (the fixes)

| Path | Today | Step 8 rule |
|---|---|---|
| `shifts.remove` | hard delete | `shift.hasPunches` → `CONFLICT` "Someone clocked in to this shift. Change its times instead, or unlink the clock-in first." Unlinking is an 8b edit ("Not tied to a shift"); until then a punched shift can only have its times changed |
| `shifts.update` changing `memberId` (reassign or open) or `homeId` | allowed | `hasPunches` → `CONFLICT` (field `memberId` / `homeId`) "Jane clocked in to this shift, so it can't move to someone else or another home." |
| `shifts.update` changing times | allowed | allowed **while the new times still overlap at least one non-voided punch on the shift** (`by_shiftId_and_status`, open and closed, `.take(10)` each; a punch covers `[clockInAt − EARLY_WINDOW_MS, clockOutAt ?? now)`) → else `CONFLICT` (field `startTime`) "Jane's clock-in is 6:58 AM – 3:04 PM, so the shift must still overlap it. Unlink the clock-in first to move it." (S3). An open punch on it → schedule a new check when the due moves earlier |
| `unassignShift` (lib/shifts.ts) | opens any shift passed in | **throws** `CONFLICT` if `hasPunches`: a last line of defence. Every caller filters first |
| `openUpcomingShiftsOf` (deactivation) | opens every shift starting after `since`; pages by opened shifts leaving the range | **skips** `hasPunches` shifts (an early clock-in on a shift starting within 15 min). Skipped shifts stay in the range, so paging becomes a **cursor**: the helper returns `nextAfter` = the last examined `startsAt` (a member's shifts never overlap, so starts strictly increase) and reads `.gt("startsAt", after ?? since)`. **`openShiftsOfDeactivated` args stay backward compatible (S4):** `since` kept, `after?: number` added; a job queued by the old code (no `after`) still runs correctly. Skipped shifts stay with the deactivated member: they worked them |
| `affectedShiftsOf` (time-off approve, preview, inbox count) | not-started overlapping shifts | **reports `hasPunches` shifts separately as kept** (treated as started, never opened). They **count in `keptShiftCount`** and the requester's notice says "You're still scheduled for 1 shift then", the same words as "Keep assigned". The approve dialog lists them: "Jane is clocked in to 1 shift then; it stays theirs." The `expectedShiftIds` check (S1) still covers only the shifts to open, so a clock-in between preview and approve changes that set → `CONFLICT` |
| `shiftRequests.drop` | the caller's published, not-started shift | `hasPunches` → `CONFLICT` "You've clocked in to this shift. Talk to your admin." |
| `shiftRequests.approve` (drop) | unassigns | `hasPunches` → `CONFLICT` "Jane already clocked in to this shift." Clock-in also cancels a pending drop (§5.1), so this is the race backstop. Claims can't hit it: an open shift never has punches |
| `homes.archive` | refused while a shift hasn't ended | also refused while the home has an open punch (`punches.by_homeId_and_status` `eq(home).eq("open").first()`) → `CONFLICT` "Someone is still clocked in at this home. Set their clock-out first, then archive it." Scheduled punches are already covered by the not-ended-shift rule; this catches unscheduled ones |
| `members.deactivate` with an open punch | — | **succeeds; the punch stays open and is flagged at once** (§6.1) |
| `members.setRole`, `homes.update` (timezone) | — | nothing: punches are instants; a zone change moves wall labels only |

### 6.1 Deactivating someone who is clocked in: keep it open and flag it (rec.)

1. **Refuse** ("Set their clock-out first"): simplest, but ending access would wait on a payroll record, against PLAN §11 Dec 21 ("deactivation never fails on schedule size: access ends immediately").
2. **Auto-close at the deactivation instant:** invents an end time, which Baba ruled out (Dec 22).
3. **Keep it open and flag it (chosen).** `deactivate` ends access as today, then, if `by_memberId_and_status` finds an open punch: sets `missedClockOutAt` (if unset) and `reviewNeeded`, audits `punches.flagMissedClockOut` with `via: "members.deactivate"`, and sends **no** notices (the admin is acting; the person has no access). It appears in "Clock-outs to check" as "Jane Doe · No access · clocked in at Merritt since 6:58 AM · **Set clock-out**".

Access ends immediately, no time is invented, and it reuses the one review path. The deactivate dialog reads `punches.openOf` and warns first: "Jane is clocked in at Merritt since 6:58 AM. You'll need to set when they left." The tied shift is skipped by `openUpcomingShiftsOf`. Reactivating changes nothing about the punch.

---

## 7. Access, invariants, races

### 7.1 Access rules

| | Admin | Staff |
|---|---|---|
| Clock in / out, report when they left (their own) | ✓ | ✓ |
| Clock in or out **for someone else** | ✗ (Set clock-out, Check, edit, with a note) | ✗ |
| See own punches ("My hours") and labels | ✓ | ✓ |
| See **notes**, editor names, history | ✓ | ✗ (never returned to staff) |
| Who's on now, clock-outs to check, the org's punch list, `openOf` | ✓ | ✗ |
| Set clock-out, confirm, edit, add, void | ✓ (their own punches too; audited) | ✗ (staff never edit directly) |
| Ask for a fix; cancel own | ✓ | ✓ |
| Approve / deny fixes | ✓ (their own too, audited) | ✗ |

- Another member's punch or fix, asked for by staff → `NOT_FOUND`.
- Deactivated members can't call anything (`FORBIDDEN`); admins still act on their punches.
- An inactive org (`ORG_INACTIVE`) can't clock in or out; the internal check still flags, and its email is skipped (org not approved).

### 7.2 Invariants

1. **At most one open punch per member** in the org (R 400.633: nobody counts at two homes at once). Enforced by the `by_memberId_and_status` read in `clockIn`; `add` creates closed punches; nothing reopens one. OCC makes it race-free.
2. **A member's non-voided punches never overlap.** An open punch counts as `[clockInAt, ∞)`.
3. `clockInAt ≤ now`; when closed, `clockInAt < clockOutAt ≤ now`, ≤ `MAX_PUNCH_MS`. Clock in and Clock out use the server clock; the person's only own instant is a reported leaving time, which always sets `reviewNeeded`.
4. `status === "open"` ⇔ `clockOutAt` unset and not voided.
5. `shiftId`, when set, names a **published** shift of the same org, member and home, overlapping the punch (with the early window) at link time; **the shift's times always keep overlapping at least one of its punches** (S3).
6. **`shift.hasPunches === true` ⇔ a non-voided punch has that `shiftId`.**
7. **A shift with punches is never deleted, reassigned, opened or moved to another home**, by any path (§6).
8. **`reviewNeeded` is cleared only by an admin action** (setClockOut, confirm, edit, void, approving a fix), and every such action carries a note of 1–200 characters. Step 9 refuses to approve a pay period containing an open punch, a `reviewNeeded` punch, or a pending fix.
9. **Missed clock-outs are flagged, never closed by the system.** No code path sets `clockOutAt` without a person: the member (clock out, reported time) or an admin (with a note). `missedClockOutAt` is never cleared.
10. **Punches and fixes are never deleted.** "Remove" is void. Kept ≥ 3 years (FLSA 29 CFR 516.5/516.6, MCL 408.479(3), R 408.702(4)); the 6-year audit log covers every change.
11. **The original times survive every edit** (`edits[0].before`).
12. **Notes and reasons never appear in audit rows, notifications or emails**, nor in any staff-facing query (`hasNote` / `hasReason` only).
13. At most one pending fix per punch; ≤ 20 pending per member; none on a `reviewNeeded` punch.
14. Every read is bounded: clock-in 3 reads + 1; who's on now ≤ 100 punches + 200 shifts + a few; review list 100 + 200; lists ≤ 1,000; inbox groups ≤ 100 each.

### 7.3 Races (each made OCC-safe by a read inside the mutation)

| Race | What serialises it |
|---|---|
| Two clock-ins by one member (double tap, two devices) | both read the `by_memberId_and_status` open range; the second retries, sees the open punch → `CONFLICT` |
| Clock-in vs an admin reassigning, opening, moving, re-timing or deleting the shift | clock-in patches `shift.hasPunches`; `update`/`remove` read and write the shift doc. Clock-in first → the edit is refused (or checked for overlap). Edit first → clock-in re-resolves |
| Clock-in vs time-off approval | approval reads the member's shifts and patches them; clock-in patches the shift → `expectedShiftIds` mismatch → `CONFLICT` "The schedule changed…" |
| Clock-in vs drop approval | clock-in cancels the pending drop (writes the request row) and patches the shift; approval reads both → one retries; approval then sees `hasPunches` or a non-pending request → `CONFLICT` |
| Clock-in vs deactivation | clock-in reads the member row (wrapper); deactivation patches it. Clock-in first → deactivation flags the open punch and skips the shift |
| Unscheduled clock-in vs home archive | archive reads the `by_homeId_and_status` open range; clock-in inserts into it |
| Clock-out / reported time vs the check job | both read and write the punch; the job no-ops on a closed punch |
| Clock-out / reported time vs Set clock-out | both write the punch; `setClockOut` refuses a non-open punch → `CONFLICT` "This punch changed…" |
| Confirm / edit vs another admin, or the person's report | the `expected` times guard |
| Set clock-out or edit (overlap) vs the member clocking in | both read the member's `by_memberId_and_clockInAt` range; clock-in inserts into it |
| Approve fix vs requester cancelling | the fix row |
| Approve fix vs a direct edit or void | approve compares the punch's current times; the edit patches the fix row (closed) |
| Shift time edit vs the check job | the job reads the shift; the edit writes it and schedules a fresh check when needed |
| Void vs clock-out | the punch row |
| Reported time vs deactivation | the member row (wrapper) |

---

## 8. Notifications and email

| Event | Who | In-app | Email |
|---|---|---|---|
| Missed clock-out flagged (job) | the person, if an active member (checked directly, M4) | `missedClockOut` "You're still clocked in at Merritt since Tue 7:00 AM. Clock out, or tell us when you left." | **yes** (skipped at send time if the punch is no longer open) |
| Missed clock-out flagged (job) | active admins except the person (≤ 50) | `missedClockOutAlert` "Jane Doe is still clocked in at Merritt since Tue 7:00 AM (shift ended 3:00 PM)." + the Dash group | no |
| Flagged at deactivation | nobody | (the review group only) | |
| Reported a leaving time | nobody new (the review group shows it) | | |
| Admin set clock-out / checked / edited / added / voided (8b) | the person, if active and not the admin | `punchEdited` "An admin changed your hours for Tue, Dec 1 at Merritt: 6:58 AM – 3:40 PM." / "…checked your hours…: 6:58 AM – 3:10 PM." / "…added hours…" / "An admin removed your clock-in for Tue, Dec 1 at Merritt." | **no** (Baba, Dec 22) |
| Asked for a fix (8b) | active admins except the person (≤ 50) | `correctionRequested` "Jane Doe asked to fix their hours for Tue, Dec 1 at Merritt." | no |
| Fix approved / changed / denied / closed (8b) | the requester, if active | `correctionDecided` "Your hours for Tue, Dec 1 at Merritt were approved: 6:58 AM – 3:10 PM." / "…were set to 6:58 AM – 3:25 PM by an admin." / "Your fix for Tue, Dec 1 at Merritt wasn't approved." / "…was closed because an admin changed that punch." | no |
| Clock in, clock out, Late, Unscheduled | nobody (visible on Dash and in lists) | | |

Email rules (unchanged): verified address; member active and org approved at send time; `shiftEmailMember` 20/h and `shiftEmailOrg` 300/h; idempotency key `notification:<id>`; link from `noticeLink`; **never a note, reason or resident detail**. The email: subject "You're still clocked in at Merritt"; body the in-app line, then "Open Home to clock out or say when you left:" and the Dash link.

---

## 9. Retention: no deletion paths

- No mutation, internal function or cron deletes `punches` or `punchCorrections`. The table comments say so.
- A Vitest source scan fails on any file under `convex/` that deletes from either table, matching **both forms**: `ctx.db.delete("punches", …)` / `ctx.db.delete("punchCorrections", …)` and the one-argument `ctx.db.delete(<id>)` where the id is a punch or correction id (the scan flags any one-argument `ctx.db.delete(` in `punches.ts`, `punchCorrections.ts` and `lib/punch*.ts`, and any whose argument names `punch` or `correction` elsewhere).
- Deactivation, home archive and shift edits keep every punch. A shift with punches can't be deleted, so `shiftId` never dangles.
- The future notifications cleanup (PLAN §12) may delete punch notices; punches and audit rows are the record.
- No org or member deletion exists. If one is ever added, it must keep punches for 3 years.

---

## 10. Edge cases

1. **Overnight on DST nights:** 11 PM – 7 AM is 9 h on Oct 31 – Nov 1, 2026 and 7 h on Mar 7–8, 2026 (research §4.7: 1793502000000 → 1793534400000; 1772942400000 → 1772967600000).
2. **The fall-back hour in lists:** 1:30 AM EDT (1793511000000) and 1:30 AM EST (1793514600000) both read "1:30 AM"; `formatPunchClock` adds the abbreviation inside the repeated hour only.
3. **Entering a time in the fall-back hour** (Set clock-out, "When did you leave?", edits): a required EDT/EST choice. A spring-forward gap time can't be entered.
4. **Early clock-in at 6:47 for a 7:00 shift:** allowed; not Late; the shift now has punches, so deactivation, time off and drop approval leave it alone, and the admin can't reassign it. A pending drop by that person is cancelled.
5. **Clock-in at 7:04:** not Late (5-minute grace). **At 7:05:** Late. **Late by 2 hours:** allowed; the shift reads "Not clocked in" (amber) until then.
6. **Back-to-back shifts (7a–3p, 3p–11p), one clock-in at 6:58 AM, no clock-out at 3:** the punch is tied to the first shift and is past due at 3:30 PM, though the person is still working. The notice is right ("you didn't clock out"); they clock out and back in, or tell their admin. (rec.: doubles are better as two punches for scheduled vs actual.)
7. **Clocked out by mistake mid-shift:** clock in again; a second punch on the same shift (never Late).
8. **Clocked in by mistake (no shift):** clock out at once; an admin may void it.
9. **Forgot to clock in, still at work:** clock in now (Late), then "Ask for a fix" on the clock-in time (8b). **Shift already over:** the admin adds the punch ("Use scheduled times"); Step 9 lists published shifts with no punch as "No clock-in" so none slip through (§12 Q2).
10. **Forgot to clock out, came back next day:** the card shows "You didn't clock out of Tue 7:00 AM – 3:00 PM at Merritt. **When did you leave?**" (defaulting to the shift end). Clock-in is refused while that punch is open; answering closes it and the admin checks it later, so the person can clock in straight away.
11. **Forgot to clock out, noticed at 3:20 before the flag:** "Forgot to clock out? Set when you left" (More options) → closed at 3:00, `reviewNeeded`.
12. **Unscheduled clock-in where the member has a shift at that home in the window:** tied to the shift.
13. **Unscheduled clock-in at Dixie while scheduled at Merritt:** allowed; Merritt shows "Not clocked in" (amber).
14. **Shift extended after clock-in (3 → 7 PM):** the job re-schedules itself; screens use the new due at once. **Shortened (3 → 1 PM):** allowed if it still overlaps the punch; `shifts.update` schedules a check at 1:30.
15. **An admin tries to move a punched shift to next week:** refused (no overlap with the punch). Unlink the clock-in first (8b), then move it.
16. **Deactivated while clocked in:** access ends; the punch is flagged with no notices; the admin sets the clock-out (§6.1).
17. **Org suspended while someone is clocked in:** nobody can act; the job still flags; the email is skipped.
18. **Home timezone changed while a punch is open:** instants unchanged; labels move.
19. **Offline tap replayed later:** the server records the arrival time; the card shows "Clocked in at 7:12 AM" from the result, so the person can ask for a fix.
20. **Shared tablet:** the card always reads "Clocking in as **Jane D.** · Not you? Sign out".
21. **A 4-day live-in stay:** one punch of up to ~4 days; past due at end + 30 min; `MAX_PUNCH_MS` (5 days) leaves room.
22. **Clock-out more than 5 days after clock-in:** refused for staff; they report when they left.
23. **The 21st non-void edit:** refused; void (always allowed once) and add a new punch.
24. **A fix pending when the admin edits the punch directly:** the fix closes and the requester is told.
25. **Admin clocks themselves in:** same as staff; the admin Dash shows their own clock card above "On now" when they have a candidate or next shift, or an open punch. If they forget to clock out, they get one `missedClockOut`, not an alert as well.

---

## 11. Resolved answers

From Baba, Dec 22 (PLAN §11), all research defaults:
1. 15-minute early window; late allowed and tagged; actual times, no rounding (2 decimals in Step 9).
2. Unscheduled clock-in behind "Not on the schedule? Clock in anyway", picking a home, tagged Unscheduled.
3. No breaks; all punched time is paid.
4. Missed clock-out flagged, never auto-closed: shift end + 30 min (12 h with no shift); the person in-app + email, admins in-app + amber on Dash; "When did you leave?" reviewed through the Requests inbox; Step 9 blocks approval while punches are open or need review.
5. No GPS, IP or photo; no kiosk/PIN.
6. Admin changes need a note (≤ 200, no resident info), admins only, never in audit or email; staff told in-app only; staff "Ask for a fix" (More options) through the Requests inbox; staff never edit.
7. Void, never delete; keep ≥ 3 years. A shift with punches can't be deleted, reassigned or moved home; time edits allowed.
8. No sleep-time deduction.

Accepted at review (senior-architect, Dec 22):
- **R1** `status` (open/closed/voided), `missedClockOutAt` (history) and `reviewNeeded` (admin must check, M1); Late, Unscheduled and past due derived (M3, S1); edits as a capped array.
- **R2** `shifts.hasPunches` denormalised; a punched shift's times must keep overlapping a punch (S3).
- **R3** Clock-in picks the candidate whose start is nearest to now, from two bounded reads (S9).
- **R4** One scheduled check per punch for notices and history; no cron (S1); the person's notice bypasses `isNotifiable` (M4).
- **R5** Deactivating someone clocked in succeeds and flags the punch (§6.1); the dialog warns via `punches.openOf` (S5).
- **R6** "When did you leave?" closes the punch and leaves it for review; corrections are staff fix requests only, with no expiry.
- **R7** Punch notices carry `homeId` and instants; clients use `href` (S8).
- **R8** Time arguments are instants; the fold choice lives in the form.
- **R9** Deactivation leaves pending fixes pending; its continuation job stays backward compatible (S4).
- **R10** Punch items are their own inbox groups, outside the merged list's cut (S7).
- **R11** Shifts kept because someone is clocked in count in `keptShiftCount`.

---

## 11a. Simple-first design (PLAN §11 Dec 21 rule)

**Staff Dash: one clock card** at the top (375 px first; "Clock in is the biggest button during a shift", PLAN §7).
1. **Before the window:** "Next shift · **Maple House** · Tue 3:00 PM – 11:00 PM". Button disabled: "Clock in opens at 2:45 PM". No shift within 24 h: "No shifts coming up".
2. **In the window or during the shift:** a full-width primary button, ≥ 48 px: **"Clock in · Maple House 7:00 AM – 3:00 PM"**. Past the start: "Started 6 min ago". **One tap, no confirm.** The server's answer turns the card green: "**Clocked in** · 6:58 AM · Maple House".
3. **Clocked in:** green status line, the running time ("4 h 12 m"), and a full-width **"Clock out"** that confirms ("Clock out at 3:04 PM?"). More options: "Forgot to clock out? Set when you left".
4. **Past due:** replaces the card until answered: amber "You didn't clock out of Tue 7:00 AM – 3:00 PM at Maple House." → "**When did you leave?**" (date+time, defaulting to the shift end; EDT/EST when needed) → "Send to admin". Secondary: "I'm still here · Clock out now".
- Always under the button: "Clocking in as **Jane D.** · Not you? Sign out".
- Small, below everything: "Not on the schedule? Clock in anyway" → a sheet with the home (defaulting to the home switcher's) and **Clock in**.
- Errors through the shared mapper: "You're already clocked in at Dixie", "Clock-in opens at 2:45 PM".

**Admin Dash:**
- **"On now · Maple House"** (home from the switcher), above the Requests inbox. Rows: green "Clocked in 6:58 AM"; "Clocked in · not scheduled"; amber "Not clocked in · shift started 7:00 AM"; amber "Missed clock-out · since 7:00 AM". Empty: "Nobody is clocked in at Maple House"; **red** when a shift is running: "Maple House has a shift now but nobody is clocked in". Every state has words, never colour alone.
- **"Clock-outs to check"** (amber, only when there are any, all homes; also a group on the Requests page):
  - "Jane Doe · Maple House · since Tue 7:00 AM · **Set clock-out**" → date+time and the note;
  - "Jane Doe · says they left at 3:10 PM Tue · **Check**" / "clocked out at 7:02 AM Wed · **Check**" → shows scheduled vs actual, the note, **Confirm**; More options: "Change clock-out".
  - **The note field starts empty**, with quick-pick chips above it ("Forgot to clock out", "Left at shift end", "Relief arrived late", "Confirmed with staff") and the hint "Why? Don't include resident information." One chip tap + Confirm is the common case.

**Time page** (`/<slug>/time`, replacing the placeholder):
- **Staff · My hours:** this week (org week start), prev/next. Rows: "Tue, Dec 1 · Maple House · 6:58 AM – 3:04 PM · 8 h 6 m" with labels (Late, Unscheduled, Missed clock-out, Edited by admin, Waiting for admin). A week total. 8b: a row's More options → **"Ask for a fix"** (times prefilled, optional reason with the no-resident hint) → "Sent to your admin".
- **Admin · Punches:** one home, one week. Rows show scheduled vs actual ("Sched 7:00–3:00 · Actual 6:58–3:04") and labels. 8a: read-only plus the two review actions. 8b: tap a row → **Edit punch** (clock-in, clock-out, home, shift or "Not tied to a shift", required note with chips, Save; history below: "Ann K. · Dec 3, 9:14 AM · clock-out 3:00 PM → 3:40 PM · 'Relief arrived late'"). More options: "Add a punch" ("Use scheduled times"), "Void this punch".

**Requests inbox (8b group):** "Jane Doe · Maple House · Tue, Dec 1 · asked to change 7:12 AM – 3:04 PM → 6:58 AM – 3:04 PM" with **Approve** (note with chips, "Approved staff request" among them) and **Deny**. More options: "Change times".

**Shift dialog and week grid:** a punched shift shows a green "Clocked in" marker; Delete and the person and home pickers are disabled with the reason in words ("Jane clocked in to this shift"). Times stay editable within the overlap rule.

**Deactivate dialog:** when `punches.openOf` returns a punch: "Jane is clocked in at Merritt since 6:58 AM. You'll need to set when they left."

---

## 12. Open questions for Baba (recommended defaults in use)

1. **Late grace:** **5 minutes** (`LATE_AFTER_MS`): the shift's first clock-in at 7:05 or later reads Late. Easy to change (one constant).
2. **"I forgot to clock in at all":** the **admin adds the punch** ("Use scheduled times"); Step 9's timesheet lists published shifts with no punch as "No clock-in" so they get noticed. No staff request for a shift with no punch in v1 (`punchCorrections.punchId` stays required).

Baba may change either; nothing else is open.

---

## 13. Tests to write

**Pure** (Vitest):
- `punchRules.test.ts`:
  - `pickClockInShift`: none; one; back-to-back at 2:50 PM picks the 3 PM shift; at 10 AM the running one; window edge exactly at `startsAt − 15 min` (in) and 1 ms before (out); `now = endsAt` (out); overnight; spring-forward and fall-back nights (instants only).
  - `missedClockOutDue` / `isPastDue`: scheduled (current end + 30 min), unscheduled (+12 h), closed never past due.
  - `lateClockIn`: start + 4 min 59 s not late; + 5 min late; only the earliest non-voided punch counts; a voided first punch is skipped; unscheduled never late.
  - `validatePunchTimes`: future, reversed, equal, > 5 days, open.
  - `formatPunchClock`: abbreviation only inside the fold hour (§10.2 vectors).
- `localTime.test.ts`: `wallTimeOccurrences` → one / fold (1793511000000, 1793514600000 for 1:30 AM Nov 1, 2026) / gap (2:30 AM Mar 8, 2026) / a non-Detroit zone.
- `notificationText.test.ts`: the five new kinds (no note text); `noticeLink` for each.

**Convex** (convex-test), `punches.test.ts` (8a):
- **clockIn:** scheduled (ties, `hasPunches` set, audit, check scheduled at end + 30 min); early inside the window; before the window → `VALIDATION` naming the time; late after 5 min; back-to-back resolution; draft shifts ignored; another member's shift ignored; **cancels the caller's own pending drop on that shift, with no notice**; second clock-in → `CONFLICT` naming the home; unscheduled (check at +12 h); unscheduled at a candidate's home ties to it; archived home refused; deactivated → `FORBIDDEN`; inactive org → `ORG_INACTIVE`.
- **clockOut:** own only (`NOT_FOUND` for another's); double → `CONFLICT`; > 5 days → `CONFLICT`; `reviewNeeded` kept when flagged.
- **reportLeftAt:** closes at the reported time (`reported`), sets `reviewNeeded`; before clock-in or future → `VALIDATION`; closed punch → `CONFLICT`; another's → `NOT_FOUND`.
- **checkMissedClockOut (M4):** at due sets `missedClockOutAt` and `reviewNeeded`, audit with the member as actor; **the person gets `missedClockOut` and an email is scheduled**; admins get `missedClockOutAlert` in-app with no email; **an admin who forgot gets exactly one notice (their own)**; a deactivated person → admins only; closed punch → no-op; already flagged → no-op; shift extended → re-scheduled, no flag; shift shortened → `shifts.update` schedules an earlier check; email skipped when the punch closed before send.
- **Derived past due (S1):** `whoIsOn`, `myClock` and `needsReview` show a past-due punch before any job has run.
- **Guards (§6):** `remove` with punches → `CONFLICT`; `update` changing member or home → `CONFLICT`; **time edit keeping overlap allowed, losing overlap → `CONFLICT`** (S3); `unassignShift` throws; **deactivation skips an early-clocked-in shift, pages past it with the cursor (`after`), a job queued without `after` still completes (S4), and flags the open punch with no notices**; **time-off approval keeps a punched shift, counts it in `keptShiftCount`, and a clock-in between preview and approve → `CONFLICT`**; `affectedShiftCount` excludes it; drop request and drop approval refused; `homes.archive` refused with an open unscheduled punch.
- **whoIsOn (M2):** each state; past due wins over clockedIn/unscheduled; a member clocked in at another home isn't "not clocked in"; `shiftRunningNobodyIn` true when the only open punch is past due; the bounded shift read finds a 4-day shift; staff → `FORBIDDEN`.
- **needsReview / inbox group:** open flagged, reported and clocked-out-late punches; unflagged past-due open punches; oldest first; `truncated`; `pendingCount` includes it.
- **setClockOut / confirm:** note required (blank, 201 chars); edits entry with `before`; `reviewNeeded` cleared; audit has `hasNote` and no note text; `setClockOut` refused on a closed punch; overlap with a later punch → `CONFLICT`, a voided later punch ignored; `confirm` with stale `expected` → `CONFLICT`; works for a deactivated member.
- **openOf:** admin only; null when not clocked in.
- **Retention:** the source scan (§9), both delete forms.
- **Privacy:** no staff query returns `edits` or notes; after a full flow, no audit or notification row contains a note or reason.

`punches.test.ts` + `punchCorrections.test.ts` (8b):
- **edit:** `expected` mismatch → `CONFLICT`; overlap (an open punch as `[clockInAt, ∞)`) → `CONFLICT`; voided punches don't count; relink sets/clears `hasPunches`; can't reopen; the 21st non-void edit refused but void still allowed; no change → `VALIDATION`; `reviewNeeded` cleared; member told in-app, **no email**; pending fix closed and requester told.
- **add:** closed only; overlap; never `reviewNeeded`; "added" notice; deactivated member allowed.
- **void:** an open punch voided frees clock-in and leaves who's on; `hasPunches` recomputed; pending fix closed.
- **request / cancel:** closed punch only; refused on a `reviewNeeded` punch; one pending per punch; the 21st pending refused; unchanged times refused.
- **approve:** applies requested times with the note and `approveFix` entry; "Change times" → `changed`; punch changed since → `CONFLICT`; requester deactivated still approvable; double approve → `CONFLICT`.
- **deny.**
- `requests.test.ts`: the "Hours fixes" group, oldest first, `truncated`; the merged list unchanged; staff → `FORBIDDEN`.
- `notifications.test.ts`: `list` and `sendEmails` for the new kinds (`weekDate`, `href`, no `opens`); only `missedClockOut` ever emails.

**UI pure libs:** the clock card state (before window / in window / running / clocked in / past due), elapsed-time formatting, the time field's fold/gap handling, who's-on row ordering and labels, note chips filling an empty field.

---

## 14. Glossary changes

Added under "Time clock": **Punch**, **Clock In**, **Clock-In Window**, **Clock Out**, **Open Punch**, **Late**, **Unscheduled Punch**, **Missed Clock-out**, **Who's On Now**, **Punch Edit**, **Correction Request**, **Void**. **Requests Inbox** now includes clock-outs to check and Correction Requests. "Timesheet" stays reserved for Step 9.

## 15. Files to create or modify

**8a:**
- `convex/lib/punchRules.ts` (+ test); `convex/lib/localTime.ts` (`wallTimeOccurrences`, + tests);
- `convex/punches.ts` (+ test);
- `convex/schema.ts` (`punches`, `shifts.hasPunches` and the shifts comment, notification variants), `convex/lib/validators.ts`, `convex/lib/audit.ts`;
- `convex/lib/shifts.ts` (`unassignShift` guard, `openUpcomingShiftsOf` cursor + skip), `convex/members.ts` (deactivate flag; `openShiftsOfDeactivated` `after?`), `convex/shifts.ts` (`update`/`remove` guards, overlap rule, check re-schedule, `listWeek` returns `hasPunches` to admins), `convex/shiftRequests.ts` (drop, approve), `convex/lib/shiftRequests.ts` (cancel helper reused by clock-in), `convex/lib/timeOff.ts` (`affectedShiftsOf` kept set) and `convex/timeOff.ts` (kept count, preview), `convex/homes.ts` (archive);
- `convex/requests.ts` (`clockOutsToCheck` group, `pendingCount`);
- `convex/lib/notificationText.ts`, `convex/notifications.ts` (`opens` optional), `convex/lib/email.ts`;
- `src/features/time-clock/**` (clock card, on-now card, clock-outs to check, set clock-out / check dialogs with note chips, My hours, admin punch list);
- `src/features/dash/components/dash-screen.tsx`; `src/app/[orgSlug]/time/page.tsx`;
- `src/features/requests/**` (the group on the Requests page; time-off dialog's kept-because-clocked-in line);
- `src/features/shifts/components/shift-dialog.tsx`, `week-grid.tsx`, `week-day-list.tsx` (`hasPunches`);
- `src/features/team/components/member-list.tsx` (deactivate warning via `punches.openOf`);
- `src/features/notifications/**` (navigate by `href` for the new kinds); `src/lib/errors.ts` if needed.

**8b:**
- `convex/punches.ts` (`get`, `edit`, `add`, `void`; notices from `setClockOut`/`confirm`); `convex/punchCorrections.ts` (+ test);
- `convex/requests.ts` (`hoursFixes` group, + test);
- `convex/schema.ts` (`punchCorrections`, notification variants), `convex/lib/validators.ts`, `convex/lib/audit.ts`;
- `convex/lib/notificationText.ts`, `convex/notifications.ts`;
- `src/features/time-clock/**` (edit dialog, history, add, void, "Ask for a fix");
- `src/features/requests/**` (the fix card).
