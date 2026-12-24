# Step 9: Phase 0 Domain Model
## Timesheets: pay periods, overtime, review and approval, payroll export

**Inputs:** PLAN.md §3 Step 9, §5, §6, §11 (every Dec 22 row, including the per-org pay period and export presets), §12, `docs/step-9-phase0-research.md` (decisions 1–17), `docs/step-8-phase0-domain-model.md` (punches, `reviewNeeded`, `punchCorrections`, the 8a/8b split), `docs/step-7-phase0-domain-model.md` (format), GLOSSARY.md, `convex/_generated/ai/guidelines.md`, and the current code: `convex/schema.ts` (`orgs.weekStartDay`, `members`, `shifts.hasPunches`, `punches`), `orgs.ts` (`setWeekStartDay`), `lib/localTime.ts` (`startOfLocalDay`, `addLocalDays`, `weekStartDate`, `weekBounds`, `localDateString`), `lib/access.ts`, `lib/audit.ts`, `members.ts`, `punches.ts`, `lib/punches.ts`, `lib/punchRules.ts`, `lib/shiftRules.ts` (`SHIFT_LOOKBACK_MS`).
**Status:** revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 22, 2026: M1, M2, S1–S11 and nits applied; M3 is a PLAN.md change the coordinator makes). **Every research default (decisions 1–17) is assumed**; Baba is answering in parallel and changes will be folded in. The draft's three open questions are resolved (§12). Nothing here is built. Items marked **(rec.)** are recommendations the review accepted.

---

## 0. Order of work inside Step 9

**Both parts start after 8b is committed.** 9a uses 8b's `punchCorrections` (pending fixes block approval), `punches.add` ("Add punch" from the no-clock-in list) and the 8b edit paths (which gain the lock).

1. **9a Pay periods, hours, approval, the generic CSV and the print summary.** Works end to end on its own: an admin picks the pay period, sees each person's regular and overtime hours for a period, clears the blockers, approves, downloads a CSV their payroll provider (or Gusto / QuickBooks Online) can take, and prints a summary.
   - backend:
     - `lib/payPeriods.ts` (pure, with tests): period math, workweeks, transitions, the computation window;
     - `lib/timesheetMath.ts` (pure, with tests): midnight splitting, the 40-hour engine, rounding, the checksum;
     - `lib/payrollExport.ts` (pure, with tests): the generic CSV, escaping, filenames;
     - the `payrollSettings`, `timesheets`, `noClockInReviews` and `timesheetExports` tables;
     - `payroll.settings`, `payroll.setPayPeriod`; `orgs.setWeekStartDay` gains the workweek version;
     - `timesheets.period`, `person`, `approve`, `reopen`, `markDidntWork`, `undoDidntWork`, `exportCsv` (generic, approved, per period), `printSummary` (per-person totals);
     - **the lock** (`lib/timesheetLock.ts`, by time range) wired into every Step 8 punch-changing path (§6); `punches.list` / `get` return `locked`.
     - Relies on `punches.by_orgId_and_status_and_clockInAt`, which backend-demon adds in 8a (§7.4).
   - UI:
     - Time → **Timesheets** (admin): period header and status line, blockers card, no-clock-in sheet, person rows, person detail, Approve / Approve all, Reopen, Download CSV, Print summary;
     - Settings → **Payroll**: pay period, workweek start (with the overtime warning);
     - the Step 8 punch list and edit dialog respect `locked`.
2. **9b Payroll ID, layouts, the staff line, and one preset once known.**
   - backend:
     - `members.payrollId` + `members.setPayrollId`; `members.list` returns it to admins;
     - `lib/payrollExport.ts`: "One row per home", "One row per day"; "Download a draft";
     - **one** preset (ADP RUN or Paychex Flex SPI, both specced in §8.2) with `payroll.setExport`, **built only once Precious AFC's provider and a sample file are known**; otherwise 9b ships without a preset;
     - `timesheets.printSummary` per-day detail;
     - `timesheets.mine` (staff period total and "Approved"); the `timesheetUpdated` notice on a re-approval that changed totals.
   - UI:
     - Team member dialog: "Payroll ID" (More options, or shown when the provider needs it, with a missing count);
     - Timesheets More options: layout, draft, per-day print; with a preset, the format choice and its "3 people need a payroll ID" reason; Settings → Payroll "Payroll provider" with company code and codes;
     - Staff My hours: the period line ("Jan 1–15 · 86.50 h · Overtime 6.50 h · Approved").

Each part ends green, reviewed and click-tested.

**Why this split.** 9a is the whole payroll loop with the file that every provider can take or that someone can key in from the print summary: Precious AFC can run payroll from 9a alone. 9b is provider integration, and its exact columns depend on an answer we don't have yet (which provider, research §9 Q1–Q4). Building one preset blind is the riskiest work in the step, so it waits behind the part that can ship. 9b is pure addition: no 9a table changes shape.

---

## 1. The model in one picture

```
Org ──1 PayrollSettings  (one doc per org; versioned rules, never rewritten in the past)
         ├── timezone                          (the payroll zone: days, workweeks, periods)
         ├── periods[1..24]:   { effectiveFrom, kind, anchorDate? }
         ├── workweeks[1..24]: { effectiveFrom, startDay }
         └── export: { format, companyCode?, regularCode?, overtimeCode? }   (9b)

Pay Period  = pure f(periods versions, date)       (never stored as a row)
Workweek    = pure f(workweeks versions, date)     (overtime is counted per workweek)

Member ──< Punch (Step 8) ──split at payroll-zone midnight──→ day segments
                                    └── chronological per workweek → regular | overtime
Member ──< Timesheet  (per member per pay period; versions 1, 2, …)
              status approved | reopened, frozen snapshot, never deleted
Shift (published, assigned, ended, no punch) ──< NoClockInReview  ("Didn't work")
Org ──< TimesheetExport  (who downloaded which period, when, in which format)
```

- **A timesheet exists only once approved.** Before that, a person's period is computed live from punches every time it is shown. The only per-period *state* is approval, so periods themselves are never stored (research §6.1): no cron, no backfill, no "is this row still right?".
- **Hours are real elapsed time:** the sum of `clockOutAt − clockInAt` over non-voided punches, in exact milliseconds, rounded only when a figure is shown or exported (2 decimals).
- **Overtime is the time after the 40th hour of each 7-day workweek**, counted in order from the week's start, across every home and across pay-period boundaries. No 8-and-80, no daily overtime (decision 3).
- **Approval freezes** a copy of the figures (the snapshot) and **locks** the punches behind them. Changing them needs a **Reopen** with a note, then re-approval, which writes a new version and keeps the old one.
- **Wages and rates are never stored** (PLAN §11). Exports carry hours, payroll IDs and codes only.

---

## 2. Helpers

### 2.1 `lib/payPeriods.ts` (new, pure, shared with the UI)

All dates are `"YYYY-MM-DD"` local dates **in the payroll zone**; date arithmetic uses `addLocalDays` (calendar days, no instants). Instants come only from `periodBounds` / `dayBounds`, via `startOfLocalDay`.

| Export | Meaning |
|---|---|
| `EPOCH_DATE = "2000-01-01"` | `effectiveFrom` of an org's first version: the rules apply to all of the past |
| `MAX_RULE_VERSIONS = 24` | per array in `payrollSettings`; a 25th change → `CONFLICT` "Too many changes to the pay rules. Contact support." A size bound, years away |
| `type PeriodKind = "weekly" \| "biweekly" \| "semimonthly" \| "monthly"` | |
| `type PeriodRule = { effectiveFrom, kind, anchorDate? }` | `anchorDate` is required for weekly and biweekly (a date on the workweek start day at save time), absent otherwise |
| `type Period = { start, end, kind, transition: boolean }` | `end` inclusive. `transition` = the first period of a new rule, clipped at its `effectiveFrom` (§2.1.1) |
| `rulePeriodContaining(rule, date)` | the rule's own period, ignoring versions: weekly `anchor + 7k`; biweekly `anchor + 14k` (floor division, so dates before the anchor work); semimonthly 1–15 / 16–last; monthly 1–last |
| `periodContaining(rules, date)` | the version in force on `date` (greatest `effectiveFrom ≤ date`); its `rulePeriodContaining`; `start` clipped up to the version's `effectiveFrom` (→ `transition: true`) and `end` clipped down to the day before the next version's `effectiveFrom`. **For navigation and building a period only**: the lock never maps punches to periods (it compares stored instants, §6) |
| `previousPeriod(rules, p)`, `nextPeriod(rules, p)` | `periodContaining(start − 1)` / `periodContaining(end + 1)` |
| `periodBounds(p, tz)` | `[startOfLocalDay(start), startOfLocalDay(end + 1))`: 359 h, 360 h or 361 h for the research §2.6 vectors |
| `type WorkweekRule = { effectiveFrom, startDay }` | |
| `workweekContaining(weeks, date)` | `{ start, endExclusive, short }`: `weekStartDate(date, v.startDay)` clipped up to `v.effectiveFrom`, end clipped down to the next version's `effectiveFrom`. `short` when it is under 7 days (only around a workweek change, §2.1.2) |
| `computationWindow(weeks, p)` | `[workweekContaining(p.start).start, p.end]`: every date whose punches can change this period's overtime split (up to 6 days before the period). `windowBounds(weeks, p, tz)` gives the instants `[windowStartAt, periodEndAt)` stored on an approval (§3.2) |
| `planPeriodChange(rules, today, next: { kind, anchorDate? }, hasApprovals)` | §2.1.1. Returns the new `rules` and `{ effectiveFrom, transition: Period \| null }` for the confirm text. `today` is computed on the server (§5.1) |
| `planWorkweekChange(weeks, today, startDay, hasApprovals)` | §2.1.2 |
| `defaultAnchor(rules, weeks, today, kind)` | the first date on the workweek start day ≥ the change's `effectiveFrom`, so the transition is as short as possible |
| `describePeriodRule(rule)` | "Twice a month (1st–15th, 16th–end)" / "Every 2 weeks, from Sun, Jan 17" / "Weekly (Sun–Sat)" / "Monthly" |
| `formatPeriod(p)` | "Jan 1 – 15, 2027" / "Dec 27, 2026 – Jan 9, 2027" |

#### 2.1.1 Changing the pay period (decision 2)

- **No timesheet approved yet in the org** (`hasApprovals` false): the new rule **replaces the whole history** with one version at `EPOCH_DATE`. This is the setup case: an org picks its pay period before its first payroll, and every period, past and present, follows it at once.
- **Otherwise, forward only:**
  1. `effectiveFrom` = the day after the period containing `today` under the rules in force today (the current period always finishes as it started).
  2. An upcoming version (one with `effectiveFrom > today`) is **replaced**, not stacked: at most one upcoming version, like Step 7's availability.
  3. The new version's first period is its own `rulePeriodContaining(effectiveFrom)` **clipped at `effectiveFrom`**. When the rule's period starts exactly there, there is no transition; otherwise that clipped period is the **transition period** (7shifts' term), between 1 and (period length − 1) days.
  4. Approved periods can never be touched: they all end before `today`, and `effectiveFrom` is after the current period. The writer also **asserts that `startOfLocalDay(effectiveFrom)` is later than the org's latest approved `periodEndAt`** (S11; one read, §5.1), so a wrong client clock or a race can never move an approved period.
- **Example.** Twice a month → every 2 weeks, saved Wed, Jan 6, 2027 (current period Jan 1–15). `effectiveFrom` = Sat, Jan 16. `defaultAnchor` = Sun, Jan 17. The confirm reads: "Starts after this period. **Jan 16 will be a 1-day transition period**, then every 2 weeks from Sun, Jan 17." Picking another anchor (More options) changes the transition.
- **Twice a month and monthly need no anchor.** Weekly stores the anchor too (derived from the workweek start, never asked), so a later workweek change never moves weekly pay periods.

**Why clip rather than invent a gap period.** "Clip the new rule's period at the switch" gives the same result as 7shifts' gap-filling transition, but it is one rule inside `periodContaining`, so periods always tile time with no gaps or overlaps and every past period computes the same forever.

#### 2.1.2 Changing the workweek start (decision 4)

`orgs.weekStartDay` stays the one setting admins see ("Workweek starts: Sunday"), and the schedule grid keeps reading it (a cheap field on the org doc every wrapper already loads). Overtime reads the versioned `payrollSettings.workweeks` instead, because a past workweek must never move (778.105: the start "remains fixed" and changes must be "intended to be permanent").

- **No approvals yet:** the history is replaced (one version at `EPOCH_DATE`), and the grid and overtime change together, as today.
- **Otherwise:** the grid changes at once; the overtime workweek changes on `effectiveFrom` = the first date on the new start day **on or after the start of the next workweek** (the current workweek always finishes). The days between the old week's start and `effectiveFrom` form one **short workweek** (1–6 days).
  - Approved periods can't be affected: their windows end before today, and nothing before the next week boundary moves. As for pay periods, the writer asserts `effectiveFrom` starts after the latest approved `periodEndAt` (S11).
  - 778.302 asks the employer to pay the greater of two computations for the overlap. **The app doesn't compute that** (rec.): the short week is marked on the timesheet and in the print summary ("Workweek changed: check overtime for Jan 10–11 with your payroll provider").
- The settings page warns before saving: "Changing the workweek changes how overtime is counted. Check with your payroll provider first." and, after approvals exist, "Overtime switches to Monday weeks from Mon, Jan 11."

#### 2.1.3 The payroll time zone (and multi-home orgs)

**One zone per org for pay, not each home's zone (rec.).** `payrollSettings.timezone` decides where days, workweeks and pay periods begin. Display of punch times stays in each home's zone.

- **Why not per home:** a workweek is one fixed block of 168 hours per employee (778.105), and staff float between homes (PLAN §11). If homes in Eastern and Central time each started the week at their own midnight, one person's week would start at two instants: the hour between would belong to two weeks or none, and a pay period could double-count or drop an hour. 516.2(a)(5) also expects one workweek start for everyone ("a single notation").
- **Why not UTC or a fixed offset:** a day must be a local day (R 408.702(1)(e) daily totals; PLAN §6 "never compute day boundaries in UTC").
- **Default:** the zone of the org's oldest active home when the settings doc is first created (the `memberZone` fallback rule). For Precious AFC, and any org whose homes share a zone, this *is* every home's zone, so PLAN §6's "each home decides" holds in practice. PLAN §6's row gets a note that pay periods use the org's payroll zone.
- **Changing it: deferred** (S10). No `payroll.setTimezone` in Step 9; the field and the oldest-home default stay, so a later "change it before the first approval" setting (More options, only when homes' zones differ) is pure addition. Shifting every boundary by an hour or more mid-history would reopen the overlap problem above, and no customer needs it.
- **Consequence:** at a Central-time home in a Detroit-zone org, a 11:30 PM CT clock-in is a 12:30 AM ET hour for pay, so it lands on the next payroll day. The person detail says "Days follow Eastern time (payroll)". Precious AFC never sees this.

### 2.2 `lib/timesheetMath.ts` (new, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `OVERTIME_AFTER_MS = 40 h` | the FLSA / MCL 408.934a threshold. Exactly 40:00:00 is regular; overtime starts after it |
| `RULES_TAG = "weekly40-v1"` | stamped on every snapshot; a future rule (8-and-80) gets a new tag |
| `type HourPunch = { _id, homeId, shiftId?, clockInAt, clockOutAt \| null, status }` | voided punches are dropped before the engine |
| `dayBoundaries(fromDate, toDate, tz)` | the window's local-midnight instants, **computed once per window** (≤ ~45 `startOfLocalDay` calls), sorted (S5) |
| `splitIntoDays(punches, boundaries, from, to)` | each closed punch's `[clockInAt, clockOutAt)` clipped to `[from, to)` and **cut at every payroll-zone midnight**, finding the cuts by **binary search** in `boundaries` (S5). Segments `{ punchId, homeId, date, startAt, endAt }`, sorted by `startAt`. A member's punches never overlap (Step 8 invariant 2), so ordering is total. **The midnight split stays** (S6): R 408.702(1)(e) wants daily totals, and after S5 it costs a few comparisons per punch |
| `computeHours({ punches, period, weeks, tz })` | the engine (§2.3), over closed punches only. Returns `{ totals: { regularMs, overtimeMs, totalMs }, weeks[], homes[], days[], punches[] }`. Independent of `now` (S3) |
| `scheduledMs(shifts, periodBounds)` | the published, assigned shifts' time inside the period, by instants |
| `toHundredths(ms)` | `Math.round(ms / 36_000)`: an **integer** count of hundredths of an hour (half-up on positive values) |
| `roundedFigures(regularMs, overtimeMs)` | integer hundredths `{ regular, overtime, total: regular + overtime }`, so every row adds up (decision 16) |
| `formatHundredths(n)` | `"86.50"`, built from the integer (`Math.floor(n / 100)` + `"."` + two digits), never from a float (nit) |
| `splitRounded(parts, total)` | largest-remainder rounding of parts, in hundredths (per-home rows), so they sum exactly to the person's rounded figure (9b) |
| `checksum(result)` | a **53-bit cyrb53** hash (nit) over the per-day and per-week figures, the punch ids and edit counts, the settled no-clock-in shift ids, `RULES_TAG`, the payroll zone and the workweek version in force; the approve mutation's stale guard (§5.4) |
| `formatHours(ms)` | "86.50 h" |

### 2.3 The overtime engine

For one member and one period `p`:

1. **Window.** `computationWindow(weeks, p)` → instants `[windowFrom, periodEndAt)`. Punches from the part of the first workweek that lies in the previous period count **toward the 40**, but not toward this period's hours.
2. **Split** every non-voided punch into day segments at payroll-zone midnight (§2.2). A Sat 23:00 → Sun 07:00 punch in a Sunday-week org gives 1 h to the old week and 8 h to the new one (9 h on Oct 31 → Nov 1, 2026: research §2.6).
3. **Per workweek**, walk the segments in time order with a running total. The part of a segment past `OVERTIME_AFTER_MS` is overtime, the rest regular; one segment can be cut at the 40-hour instant.
4. **Keep only segments inside `p`** for this period's figures: by day (`date`, `homeId`), by home, by week (with `carriedInMs`, the hours from before the period), and totals.
5. **Open punches are left out of the engine** (S3). Queries return each open punch's `clockInAt`, and the client adds the running time to the displayed total ("86.50 h + still clocked in since 6:58 AM"). An open punch always blocks approval (§4.2), so an approved snapshot never contains one, and figures for any period are independent of `now`.

**Why chronological works without deferring.** Under a 40-hour rule an hour is overtime exactly when it is worked after the week's 40th hour, and later hours can't turn it back into regular time. So a period's split is final when the period ends, even when its last workweek runs into the next period: Sun–Thu Jan 10–14, 2027 (40 h) and Sat Jan 16 (8 h) → the Jan 1–15 timesheet shows 40.00 regular; the Jan 16–31 one shows 8.00 overtime (research §1.3; 778.106 pays that overtime on the payday for the period in which the week ends).

**Why approved periods lock, and why the window is enough (M1, M2).** The split of period *n + 1* depends on the hours of period *n* in their shared workweek, and approved figures must never change silently. So approving locks **every punch whose time touches the period's computation window** `[windowStartAt, periodEndAt)` (its own dates plus the earlier part of its first workweek), not just its own dates (§6). That one rule covers both directions:
- approving *n + 1* locks the shared-week punches in *n*, so its carried-in hours can't move afterwards, whether or not *n* is approved yet;
- reopening *n* while *n + 1* is approved frees *n*'s punches **except** those in the shared week, which *n + 1*'s window still locks ("These hours count toward overtime on the approved Jan 16–31 timesheet. Reopen it first.");
- every blocker is checked over the window (§4.2), so *n + 1* is never approved on top of an unreviewed or open punch in the shared week.
So **periods can be approved and reopened in any order**: no "approve in order" or "reopen the later one first" rule, and no extra reads. Deputy only warns ("may need recalculating"); at this scale strict is cheap.

### 2.4 `lib/payrollExport.ts` (new, pure; server-side only)

| Export | Meaning |
|---|---|
| `EXPORT_MAX_ROWS = 10_000` | any layout; more → `VALIDATION` "Too many rows. Download one home at a time." (unreachable at Precious-AFC scale: 60 people × 16 days × 3 homes ≈ 2,900) |
| `csvCell(cell)` | cells are typed `{ text } \| { value }`: `text` is anything a person typed (names, home names, codes, payroll IDs), `value` is what the app generates (hours, dates, times). RFC 4180 quoting (comma, quote, CR/LF) for all; **CSV-injection escaping only on text cells** (nit): a text cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading `'`. Value cells are never prefixed |
| `toCsv(rows, { bom })` | CRLF line endings; a UTF-8 BOM for the generic format (Excel opens it correctly), none for presets (ADP and Paychex importers expect plain ASCII). **Before 9a ships, check that Gusto Smart Import and QuickBooks Online accept the BOM** (nit); if either chokes, drop it and accept Excel's mis-rendering of accented names |
| `genericRows(input, layout)` | §8.1 |
| `adpRunRows(input, settings)`, `paychexRows(input, settings)` | §8.2 (9b) |
| `exportFilename(format, period, draft)` | `timesheets-2027-01-01-to-2027-01-15.csv`; ADP's convention `Semimonthly-01012027-01152027.csv`; a draft starts `DRAFT-` |
| `missingForPreset(format, people, settings)` | `{ missingIds: memberId[], tooLongIds: memberId[], missingCompanyCode }` → the disabled-preset reason |

---

## 3. Schema changes

The PLAN §6 placeholder row for `timesheets` (orgId, memberId, periodStart, periodEnd, status, approvedBy?) is refined by §3.2. `orgs.weekStartDay`'s comment ("Step 9 pay periods reuse it") changes to "the schedule grid's week; overtime reads payrollSettings.workweeks".

### 3.1 `payrollSettings` (new, 9a; export fields 9b)

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | **one doc per org** (enforced in the writers: `by_orgId` `.unique()`, then insert or patch) |
| timezone | string | the payroll zone (§2.1.3) |
| periods | array (1–24) of `{ effectiveFrom, kind, anchorDate? }` | sorted; the first is `EPOCH_DATE`; at most one has `effectiveFrom > today` |
| workweeks | array (1–24) of `{ effectiveFrom, startDay: 0..6 }` | sorted; the last one's `startDay` equals `orgs.weekStartDay` |
| exportFormat? | `"generic" \| "adpRun" \| "paychex"` | 9b; missing = generic |
| companyCode? | string | 9b; ≤ 20, letters and digits (ADP IID / Paychex Company ID) |
| regularCode?, overtimeCode? | string | 9b; ≤ 20; defaults per format: ADP `REG` / `OT`, Paychex `Hourly` / `Overtime` (confirm with the provider) |
| updatedBy | Id<members> | |
| updatedAt | number | |

Index: `by_orgId`.

**A missing doc means the defaults:** twice a month from `EPOCH_DATE`, the workweek from `orgs.weekStartDay ?? 0`, the oldest active home's zone, generic export. The doc is **created on the first settings save or the first approval** (approval materialises the defaults it used, so the zone and rules behind every snapshot are stored, not re-derived from homes that may later be archived).

**Why its own table, not fields on `orgs`.** Every org function reads the org doc through the access wrapper. Patching it for payroll settings would invalidate every subscribed query in the org and put the settings writer in OCC contention with every org mutation. A separate doc is read only by payroll code. It also keeps arrays of rule history off the hottest doc in the app.

**Why versions in arrays (Step 7's availability shape).** History must be kept for periods to compute the same forever (research §1.4), but it is tiny and rarely changes. One doc gives one read per computation and atomic, OCC-safe changes.

### 3.2 `timesheets` (new, 9a): one approval of one member's pay period

| Field | Type | Notes |
|---|---|---|
| orgId, memberId | ids | |
| periodStart, periodEnd | string | local dates in the snapshot's zone; `periodEnd` inclusive |
| version | number | 1, 2, … per (member, period); ≤ `MAX_TIMESHEET_VERSIONS = 20` |
| status | `"approved" \| "reopened"` | at most one `approved` row per (member, period); see §4.1 |
| windowStartAt | number | the computation window's first instant (`windowBounds`, §2.1): **what the lock compares** (M1) |
| periodEndAt | number | the period's end instant (exclusive); the lock's upper bound and index key |
| snapshot | object, below | **written once at insert, never patched** |
| approvedBy, approvedAt | Id<members>, number | |
| reopenedBy?, reopenedAt? | | set by `reopen` |
| reopenNote? | string | ≤ 200, required on reopen; **admins only, never in audit rows, notifications, emails or staff queries** (`hasNote`) |

**`snapshot`** (a frozen copy that stands alone as the payroll record, MCL 408.479 / R 408.702 / 516.2):

```
{ rules: "weekly40-v1",
  timezone, periodKind, transition: boolean,
  periodStartAt, periodEndAt,                       // instants
  memberName,                                       // as at approval (the record); exports use the current name
  totals: { regularMs, overtimeMs, totalMs, scheduledMs },
  weeks:  [{ start, endExclusive, short, carriedInMs, regularMs, overtimeMs }],   // ≤ 6
  homes:  [{ homeId, homeName, regularMs, overtimeMs }],                          // ≤ 20
  days:   [{ date, homeId, regularMs, overtimeMs }],                              // ≤ 400
  punches:[{ punchId, homeId, clockInAt, clockOutAt, countedFrom, countedTo,
             editCount }],                                                        // ≤ 300
  noClockIn: [{ shiftId, homeId, startsAt, endsAt }],                             // ≤ 200, settled "Didn't work"; never shifts.note (S7)
  checksum }
```

- `punches[]` gives each day's start and end times (R 408.702(1)(e)); `countedFrom/To` show the part inside the period ("continues" / "continued" at a boundary).
- Size: ≤ ~70 KB at the caps, far under the 1 MiB document and 8,192-element limits (guidelines). Approval refuses a member with more than 300 punches in a period ("Too many punches for one timesheet. Contact support.").

Indexes:

| Index | Serves |
|---|---|
| `by_orgId_and_periodStart_and_status` | the period page: `eq(org).eq(period).eq("approved")` (≤ ~60) and `eq("reopened")`; "has this org approved anything?" (`eq(org).first()`); also serves `by_orgId` lookups |
| `by_memberId_and_status_and_periodEndAt` | **the lock** (M1): `eq(member).eq("approved").gt("periodEndAt", from)` ascending, stopping at the first row with `windowStartAt ≥ to` (§6.1) |
| `by_memberId_and_periodStart_and_status` | "already approved?" in `approve` (`eq(member).eq(period).eq("approved").first()`); a member's versions for a period (`eq(member).eq(period)`, ≤ 20, **sorted by `version` in code**, S8); staff "Approved" (9b) |

**One row per approval, not one mutable row.** Reopening patches the row's status (and the reopen fields); re-approving inserts `version + 1`. The `approved` rows are exactly the current approvals, so every "is this approved?" check is one equality read, and the full history is the member's rows for that period, ordered by `version`.

**Why the lock reads instants, not periods (M1).** Mapping a punch to "the periods it might affect" depends on the current pay rules, and a rules history plus the shared-week reach made that mapping the most error-prone function in the draft. An approval instead stores the exact time range it depends on, so the lock is one range read that is right regardless of later rule changes.

### 3.3 `noClockInReviews` (new, 9a): "Didn't work"

| Field | Type | Notes |
|---|---|---|
| orgId, memberId | ids | the shift's assignee at the time |
| shiftId | Id<shifts> | at most one row per shift (`by_shiftId` `.first()` in `markDidntWork`) |
| shiftStartsAt | number | copied, for the period range read |
| decidedBy | Id<members> | |

Indexes: `by_orgId_and_shiftStartsAt` (the period's reviews, by the period's instants, so a pay-rule change never strands them), `by_shiftId`.

- It changes nothing on the shift (research §3.5) and is **working state until approval**: `undoDidntWork` deletes it (audited, the row in `before`) while the member's period is unapproved. The approved snapshot's `noClockIn[]` is the record.
- **Counts only while it still matches the shift** (S7): ignored if the shift later gets a punch (`hasPunches`), is unpublished or deleted, or its `startsAt` or `memberId` no longer equal the review's `shiftStartsAt` / `memberId` (moved or reassigned: the new situation needs a new look).
- Never copies `shifts.note` (S7).

**Why a table, not a shift field.** A shift field would make a payroll acknowledgement part of the Step 6 shift doc, touching `shiftSnapshot`, notices and every shift write. Kept apart, it is a two-field fact read once per period.

### 3.4 `timesheetExports` (new, 9a): who downloaded what

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | |
| periodStart, periodEnd | string | |
| format | `"generic" \| "adpRun" \| "paychex"` | |
| layout | `"period" \| "home" \| "day"` | |
| draft | boolean | |
| memberCount | number | people in the file |
| exportedBy | Id<members> | `_creationTime` is when |

Index: `by_orgId_and_periodStart` (latest first → "Downloaded Jan 2"; the reopen warning).

Append-only, never deleted. **Why not read the audit log:** `auditLog` is indexed only by org and table, so "the last export of this period" would be an unbounded scan. Each export also writes its audit row.

### 3.5 `members` (one optional field, 9b)

`payrollId?: string`: the ID the payroll provider knows the person by (ADP Employee ID or Time Clock ID, Paychex Worker ID).
- 1–15 characters after trimming, letters, digits and hyphens, not starting with a hyphen (ADP RUN allows 15; Paychex 10, checked by the Paychex preset). **Uppercased on save** (S9), so `ab12` and `AB12` are the same ID.
- **Unique among the org's members** (rec.), case-insensitively (via the uppercasing): two people with one ID would have their hours merged by the provider. New index `by_orgId_and_payrollId`; `setPayrollId` reads `eq(org).eq(id).first()` and refuses another member's → `CONFLICT` "Jane Doe already has payroll ID 1042."
- **Admins only:** returned by admin queries (`members.list`, the export, the Timesheets page); never by any staff query.

### 3.6 `notifications` (one variant, 9b)

```
{ orgId, memberId, kind: "timesheetUpdated", periodStart, periodEnd, readAt? }   // to the person, in-app only
```
Sent when a re-approval changes the person's rounded totals. No `homeId` (the 7b no-home branch). Link: `/<slug>/time?date=<periodStart>` (My hours). Text: "Your hours for Jan 1–15 were updated."

### 3.7 Audit (`AuditAction` additions)

`payroll.setPayPeriod`, `payroll.setExport` (9b, with the preset), `timesheets.approve`, `timesheets.reopen`, `timesheets.markDidntWork`, `timesheets.undoDidntWork`, `timesheets.export`, `members.setPayrollId` (9b). `orgs.setWeekStartDay` keeps its action and adds the workweek `effectiveFrom` to `after`.
- Approve: `after` = `{ memberId, periodStart, version, totals, rules }` (no punch list: the row holds it).
- Reopen: `{ memberId, periodStart, version, hasNote: true, exportedBefore: boolean }` (`exportedBefore` counts only non-draft exports, nit); never the note.
- Export: `{ periodStart, format, layout, draft, memberCount }`.

---

## 4. State machines

### 4.1 A member's pay period

```
(not approved) ──approve (admin; blockers clear; period ended)──→ approved v1
approved vN ──reopen (admin, note)──→ reopened vN   (punches still inside another approval's window stay locked)
reopened vN ──approve──→ approved vN+1      (vN stays "reopened": history)
```

- **Not approved** is not stored: the period is computed live. A reopened period also computes live (and shows "Reopened by Ann K. · Jan 3").
- **Never deleted.** No transition removes a row.
- A period's status line for the whole org is derived: "In progress" (not ended), "N things to fix first", "Ready to approve", "10 of 12 approved", "Approved", plus "Downloaded Jan 2" from `timesheetExports`.

### 4.2 Blockers (what approval needs)

Per member, for period `p` (each checked again inside `approve`):

| Blocker | Source | Action offered |
|---|---|---|
| **Period not over** | `now < periodEndAt` | none ("In progress · ends Fri"); decision 11 |
| **Still clocked in**: an open punch with `clockInAt < periodEndAt` (it reaches into the window whatever its age) | `punches.by_orgId_and_status_and_clockInAt` `eq("open").lt(periodEndAt)` (S2) | **Set clock-out** (Step 8a) |
| **Clock-out to check**: a `reviewNeeded` punch touching the window | the window's closed punches (no separate review-index read, S2) | **Check** (Step 8a) |
| **Hours fix waiting**: a pending `punchCorrections` row on a punch touching the window | `by_orgId_and_status` pending | opens the Requests inbox group (8b) |
| **No clock-in**: a published shift assigned to them, starting in the window, ended, no `hasPunches`, no matching "Didn't work" review | the window's shifts + reviews | **Add punch** (8b "Use scheduled times") / **Didn't work** |
| **Shift still running** (code `shiftRunning`, 9a review M1): a published shift assigned to them, starting in the window, started but not ended, no `hasPunches` (an overnight or live-in stay across the period end) | the window's shifts | none until it ends ("Jane Doe has a shift still running with no clock-in."); then it becomes a no-clock-in item. Without this it could be approved past and never asked about again |
| **Couldn't check everything**: a bounded read came back full | `truncated` | none ("Too many punches to check at once. Contact support.") |

**Every blocker is scoped to the computation window** `[windowStartAt, periodEndAt)` (M2), not only the period's own dates: an unreviewed punch or an unsettled shift in the earlier part of the first workweek would change this period's overtime. A shift in that earlier part therefore blocks both periods until settled, and approving the later period first is fine (§2.3).

### 4.3 No clock-in (decision 7)

```
(published, assigned, ended, no punch) ──Add punch (8b punches.add)──→ has punches: gone from the list
                                       ──Didn't work──→ settled (review row)
settled ──Undo (before approval)──→ back in the list
approval: settled shifts are copied into the snapshot's noClockIn[]
```

When the person has an **unscheduled punch overlapping the shift** (they clocked in without the link), the item says so ("Jane clocked in at Merritt without this shift: 6:58 AM – 3:04 PM") and offers **Link it** (the 8b edit, "tie to shift") before the other two.

---

## 5. Function specs (summary)

**Clock (S3).** Queries take no per-minute `now`. Where a query needs the time ("which period has ended", "has this shift ended"), it takes `now15`: the client's clock **rounded down to 15 minutes**, so subscriptions re-run at most four times an hour; the server derives `today` from it in the payroll zone. Figures for any period never depend on it (open punches are returned as `clockInAt` and counted live on the client, §2.3). Mutations use `Date.now()` and derive `today` themselves (guidelines: no wall clock in queries). All functions use the access wrappers; cross-org ids → `NOT_FOUND`. Everything here is **admin only** except `timesheets.mine` (9b).

### 5.1 Settings (`convex/payroll.ts`, 9a; export fields 9b)

- `payroll.settings` (adminQuery `{ now15 }`) → `{ timezone, today, periods, workweeks, current: { period: PeriodRule, weekStartDay }, upcoming: { period?: PeriodRule, workweek?: WorkweekRule }, hasApprovals, export: {...} }`. Effective defaults when the doc is missing. The client runs `planPeriodChange` / `planWorkweekChange` for the confirm text, so no preview query is needed.
- `payroll.setPayPeriod` (adminMutation `{ kind, anchorDate? }`) → `{ effectiveFrom, transition: { start, end } | null }`.
  - **`today` is computed on the server** (`Date.now()` in the payroll zone, S11), never sent by the client.
  - `anchorDate` required for biweekly (default from `defaultAnchor` in the UI), ignored for semimonthly/monthly, derived for weekly; it must fall on the current workweek start day (field `anchorDate`, `VALIDATION` "Pick a Sunday (your workweek starts on Sunday)").
  - `hasApprovals` = `timesheets.by_orgId_and_periodStart_and_status` `eq(org).first() !== null`.
  - `planPeriodChange`; **assert `startOfLocalDay(effectiveFrom)` is later than the org's latest approved `periodEndAt`** (S11; one read: `by_orgId_and_periodStart_and_status` `eq(org).order("desc").first()`, the latest timesheet row of any status, which is conservative) → else `CONFLICT` "That would change approved hours."; no change → `VALIDATION` "Nothing changed."; the version cap; insert or patch the doc; audit.
- `orgs.setWeekStartDay` (existing): additionally reads `hasApprovals` and the settings doc, computes `today` on the server, appends (or replaces) the workweek version via `planWorkweekChange` with the same S11 assertion, and returns `{ overtimeFrom: string | null }` (null when it applied at once).
- **No `payroll.setTimezone` in Step 9** (S10, §2.1.3).
- `payroll.setExport` (adminMutation `{ format, companyCode?, regularCode?, overtimeCode? }`, 9b, only with the preset): trimmed and length-checked; ADP and Paychex need a company code (field `companyCode`); audit.

### 5.2 The period page: `timesheets.period`

`timesheets.period` (adminQuery `{ periodStart: string | null, now15 }`; `today` derived from `now15` in the payroll zone, S3).
- `periodStart: null` opens **the most recent period that has ended** (rec.): predictable, and it's the one payroll needs. When that period is fully approved, the header adds "See this period so far (Jan 16–31) →". `periodStart` given must be a period start under the rules, else `VALIDATION`.
- Returns:

```
{ period: { start, end, kind, transition, startAt, endAt, ended, label },
  timezone, rulesLabel,                       // "Twice a month"
  status: "inProgress" | "blocked" | "ready" | "partlyApproved" | "approved",
  lastExport: { at, byName, draft, format } | null,
  blockers: { stillClockedIn, toCheck, fixes, noClockIn },
  noClockIn: [{ shiftId, memberId, name, homeName, timezone, startsAt, endsAt,
                unscheduledPunch: { punchId, clockInAt, clockOutAt } | null, settled: boolean }],
  rows: [{ memberId, name, active,
           regularMs, overtimeMs, totalMs, scheduledMs,       // closed punches only; the snapshot's when approved
           openSince: number | null,                            // an open punch's clockInAt: the client adds the running time (S3)
           labels: { late, unscheduled, edited, missed },       // counts, derived (Step 8 rules)
           approval: { status: "none" | "approved" | "reopened", version, at, byName } ,
           blockers: BlockerCode[], checksum: string | null }],   // checksum null while blocked
  shortWeeks: [{ start, endExclusive }],        // workweek change inside the window
  firstPunchAt: number | null,                  // the org's first punch (by_orgId_and_clockInAt .first()), for the go-live note (§10.17)
  truncated }
```

- **Rows:** everyone with a non-voided punch touching the window, a published assigned shift starting in it, or an approved/reopened row for it; sorted by name; deactivated members included ("No access"). People with nothing don't appear.
- **Approved rows read their snapshot**; the rest are computed live with `computeHours`.
- Reads: §7.4. When the org-wide punch read is truncated (§7.4), the page says "Too many punches to show everyone at once. Open each person to review and approve.": the person view and `approve` read per member (S1), so payroll still works.

### 5.3 Person detail: `timesheets.person`

`timesheets.person` (adminQuery `{ memberId, periodStart, now15 }`) → the person's period:
- days (payroll-zone dates) with each punch segment: home, clock in/out in **the home's zone** (`formatPunchClock`), regular/OT split, Step 8 labels, "continues" / "continued" across midnight or the period boundary, `locked`;
- scheduled vs actual per shift ("Sched 7:00–3:00 · Actual 6:58–3:04"), and their no-clock-in items;
- weeks: carried-in, regular, overtime, short-week marker;
- blockers with their actions;
- **approval history** (every version, sorted by `version` in code (S8): totals, who approved, when; reopen with who, when and the **note**, admins only);
- "Changed since approval" can't happen (the lock), so it isn't modelled.
- Reads (`memberWindowReads`, shared with `approve`): `punches.by_memberId_and_clockInAt` over the window with `PUNCH_LOOKBACK_MS` (`.take(400)`, voided dropped), the member's open punch (`by_memberId_and_status` `.first()`), their shifts (`shifts.by_memberId_and_startsAt` over the window with `SHIFT_LOOKBACK_MS`, `.take(200)`), pending fixes (`punchCorrections.by_memberId_and_status` pending, ≤ 20), reviews (`noClockInReviews.by_shiftId` per unpunched shift), their timesheet rows for the period (≤ 20).

### 5.4 Approve: `timesheets.approve`

`timesheets.approve` (adminMutation `{ periodStart, expected: [{ memberId, checksum }] (1–200, matching the page's 200-row cap, S1) }`) → `{ approved: number }`. One person's **Approve** and **Approve all** are the same call.

1. `periodStart` is a period start; `Date.now() ≥ periodEndAt` else `CONFLICT` "This period hasn't ended yet."
2. Materialise `payrollSettings` from the defaults if missing (the zone and rules this snapshot uses become stored).
3. **Per expected member** (S1), run `memberWindowReads` (the person view's reads: punches over the window, the open punch, pending fixes, shifts, reviews) and `computeHours`. A member not in the org → `CONFLICT` "Someone in this list isn't on your team." (nit); a full take → `CONFLICT`. At 200 people × ~100 docs that is ~20,000 documents, under the 32,000 limit; Approve all at Precious AFC's size is ~6,000.
4. For each expected member: no `approved` row for (member, period) (`CONFLICT` "Jane Doe's hours are already approved."); no blockers (`CONFLICT` naming the first: "Jane Doe is still clocked in."); the recomputed `checksum` equals `expected` (else `CONFLICT` "Hours changed since you looked. Review them again."); version ≤ 20; ≤ 300 punches.
5. **All or nothing** (rec.): any failure refuses the whole call, so "Approve 12 people?" never half-happens. The page re-renders reactively with the reason.
6. Insert one `timesheets` row per member (`version` = the highest existing `version` + 1, `status: "approved"`, `windowStartAt`, `periodEndAt`, snapshot from the computation, including settled `noClockIn` shifts and `memberName`); one audit row each.
7. 9b: for a re-approval whose rounded totals differ from the previous version, `timesheetUpdated` to the person (if active, and not the approving admin).

**Why the checksum, not a count.** Publish and copy-week guard with a count because they act on a set the admin saw. Here the admin approves *figures*: an edit that moves 2 hours from one home to another keeps the count and the total but changes the payroll file. The checksum covers every per-day and per-week figure, the punch ids and edit counts, the settled shifts, and the rules tag, zone and workweek version (§2.2).

### 5.5 Reopen: `timesheets.reopen`

`timesheets.reopen` (adminMutation `{ memberId, periodStart, note }`):
- the member's `approved` row for that period exists (else `CONFLICT` "This timesheet isn't approved.");
- **no order rule** (M2): the next period may stay approved; the punches its window covers stay locked by it (§6), and the person detail says which ("Hours on Jan 10–15 also count toward the approved Jan 16–31 timesheet");
- `cleanNote` (1–200, the Step 8 rule and hint "Why? Don't include resident information.");
- patches `status: "reopened"`, `reopenedBy`, `reopenedAt`, `reopenNote`; audit with `hasNote` and `exportedBefore` (a **non-draft** `timesheetExports` row for the period after `approvedAt`, nit).
- No notice to the person (the hours aren't final yet; 9b tells them on re-approval if anything changed).
- The dialog warns when the period was downloaded: "You downloaded this period for payroll on Jan 2. Tell your payroll provider about any change." (the latest non-draft export).

### 5.6 No clock-in: `markDidntWork` / `undoDidntWork`

- `timesheets.markDidntWork` (adminMutation `{ shiftId }`): the shift is in the org, published, assigned, ended (`Date.now()`), has no `hasPunches`, has no review row (`by_shiftId`), and **`assertHoursUnlocked(member, [shift.startsAt, shift.endsAt))`** passes (M1: the same time-range lock as punches, §6.1). Inserts the review (`shiftStartsAt`, `memberId` copied; never the note); audit.
- `timesheets.undoDidntWork` (adminMutation `{ shiftId }`): the review exists and the same lock check on the review's shift range passes; deletes it; audit (`before` = the row).

### 5.7 Export: `timesheets.exportCsv`

`timesheets.exportCsv` (adminMutation `{ periodStart, format, layout, draft }`) → `{ filename, csv, memberCount, skipped: { notApproved: number } }`.

**Why a mutation that returns the text (research §6.4).**
- A query can't write the export record and audit row that power "Downloaded Jan 2" and the reopen warning.
- An action plus file storage would leave payroll files in `_storage` (a cleanup job, signed URLs that can leak) and add an action → query hop, which the guidelines warn races.
- The data is small and already bounded: the server builds the CSV text with the pure `lib/payrollExport.ts` (so every format is unit-tested once, server-side), and the browser turns it into a Blob download. No file is ever stored.

Rules:
- **9a review (S1):** the mutation doesn't re-read the org's punches to count unapproved people: the page (`timesheets.period`) already shows "2 people aren't approved yet" before the download. It returns `skipped: { reopened }`, the people whose approval was reopened and not re-approved. Rows are sorted by last name, then first name.
- **Approved only by default** (decision 14): reads `approved` rows for the period (`.take(201)`) and builds from their **snapshots only**. A re-export of an approved period always matches what was approved; only the current name and payroll ID are read fresh (an ID added after approval must be usable). People not approved are left out and counted in `skipped` ("2 people aren't approved yet and aren't in this file.").
- **Draft** (`draft: true`, 9b, More options): computed live like the page; **generic format only** (rec.), so a draft can never be imported by a preset by mistake; filename `DRAFT-…`, and the first column of every row is `DRAFT`.
- **Layouts** (decision 15): `period` (default, 9a); `home` and `day` (9b, More options).
- **Presets** (9b): refused with the reason when `missingForPreset` finds a gap (`VALIDATION` "3 people need a payroll ID for ADP. Add them on the Team page."); the UI disables the choice first with the same words.
- Bounds: ≤ 200 people, ≤ `EXPORT_MAX_ROWS` rows (~1 MB at most), then one `timesheetExports` insert and one audit row.
- Never in the file: notes, punch edit history, resident data, rates.

### 5.8 Print summary: `timesheets.printSummary`

`timesheets.printSummary` (adminQuery `{ periodStart, detail: boolean }`; `detail` is 9b) → the page `/<slug>/time/timesheets/print?period=…`, styled for paper; the browser's "Save as PDF" makes the PDF (no server PDF library).
- Org name, period, rules ("Twice a month · Workweek starts Sunday · Eastern time"), then each person: regular, overtime, total, scheduled vs actual, the home breakdown, and "Approved by Ann K. on Jan 2" or **"NOT APPROVED"** in words on every unapproved person.
- The page renders **without the app shell**: the rail, header and tab bar carry `print:hidden`, so the browser prints only the summary (nit). No separate layout.
- `detail: true` (**9b**, More options) adds a per-day page per person (date, home, clock in, clock out, hours): R 408.702(1)(e), for an inspector.
- A short-week or go-live note when relevant.
- No write (a print is not an export; it isn't recorded).

### 5.9 Staff (9b): `timesheets.mine`

`timesheets.mine` (orgQuery `{ date }`) → the caller's period containing `date`: `{ period, regularMs, overtimeMs, totalMs, approved: boolean }` (the snapshot when approved). Never names, notes, other people, or approval history. My hours shows "Jan 1–15 · 86.50 h · Overtime 6.50 h · Approved".

### 5.10 Payroll ID (9b): `members.setPayrollId`

`members.setPayrollId` (adminMutation `{ memberId, payrollId: string | null }`): a member of the org, active or deactivated (people leaving still need their last pay); trimmed and validated (§3.5); unique; unchanged → no write; audit (`before` / `after` the ID: it isn't a secret).

---

## 6. Locking and Step 8 edits

### 6.1 The rule (M1: by time range)

**A punch can't be changed while any approved timesheet of its member covers it.** "Covers" means the punch's interval overlaps that approval's stored range `[windowStartAt, periodEndAt)`: the period's own dates plus the earlier part of its first workweek (§2.3). Nothing maps punches to periods, so the check is the same whatever the pay rules are or become.

`lib/timesheetLock.ts`:
- `approvedRangesOf(ctx, memberId, from)`: `timesheets.by_memberId_and_status_and_periodEndAt` `eq(member).eq("approved").gt("periodEndAt", from)`, ascending, read by async iteration and **stopping at the first row whose `windowStartAt ≥ to`** (windows start later as `periodEndAt` grows, so no later row can overlap). In practice 1–3 rows; capped at 10.
- `assertHoursUnlocked(ctx, memberId, intervals: { from, to }[])`: for each interval, any row with `windowStartAt < to` (and, by the range, `periodEndAt > from`) → `CONFLICT`:
  - the interval overlaps the row's own period (`[snapshot.periodStartAt, periodEndAt)`): "These hours are approved (Jan 1–15). Reopen the timesheet first.";
  - only the earlier part of its window: "These hours count toward overtime on the approved Jan 16–31 timesheet. Reopen it first."
- `lockedFlags(ctx, rows)`: for lists; one `approvedRangesOf` per distinct member (from the list's earliest instant), then an in-memory overlap test per row.
- An open punch is checked as `[clockInAt, ∞)`.

### 6.2 Where it runs

| Path | Intervals checked |
|---|---|
| `punches.setClockOut` (8a) | the new `[clockInAt, clockOutAt)`. (An open punch can't be in an approved window, so this only matters for "Change clock-out" on a closed punch) |
| `punches.confirm` (8a) | the punch (a `reviewNeeded` punch blocks approval, so this never fires in practice; checked for uniformity) |
| `punches.edit` (8b) | **old and new** intervals: moving hours out of, or into, an approved window are both changes to it |
| `punches.add` (8b) | the new interval |
| `punches.void` (8b) | the punch |
| `punchCorrections.approve` (8b) | old and new (it goes through `edit`) |
| `punchCorrections.request` (8b) | **not locked** (rec.): staff may still say "this is wrong" after approval. The inbox card reads "Approved hours: reopen the timesheet to apply" and Approve is refused until then |
| `timesheets.markDidntWork` / `undoDidntWork` | the shift's `[startsAt, endsAt)` (the same range check) |
| `clockIn`, `clockOut`, `reportLeftAt`, `checkMissedClockOut`, the deactivation flag | **unchanged**: clock-in creates a punch now (in a period that can't be approved yet); the others act on open punches, which no approved window can contain (an open punch blocks approval of every period after its start). Times never change in the flag paths |
| Shift writes (create, update, remove, publish) | **unchanged**: scheduled hours and the no-clock-in list are frozen in the snapshot; the schedule stays editable |
| Settings changes | forward only (§2.1) |

- `punches.list` and `punches.get` return `locked: boolean` (`lockedFlags`: one range read per member in the list), and the UI shows "Approved · Reopen the timesheet to change" instead of the edit actions.
- **OCC:** every lock check reads the member's `approved` range on `by_memberId_and_status_and_periodEndAt`, which `approve` inserts into, and `approve` reads the punch range every edit writes into, so an edit and an approval racing for the same hours serialise: one retries and is refused (§7.3).

---

## 7. Access, invariants, races, bounds

### 7.1 Access rules

| | Admin | Staff |
|---|---|---|
| Pay period, workweek, provider settings | ✓ | ✗ |
| See the Timesheets page, any person's period, approval history and reopen notes | ✓ | ✗ |
| Approve, reopen, "Didn't work", export, print | ✓ (their own timesheet too: an org may have one admin; audited) | ✗ |
| Set payroll IDs; see payroll IDs | ✓ | ✗ (never returned to staff) |
| See their own period total, overtime and "Approved" (9b) | ✓ | ✓ |

- Staff calling an admin function → `FORBIDDEN`; another org's ids → `NOT_FOUND`.
- An inactive org (`ORG_INACTIVE`) can't use any of it; the records stay.

### 7.2 Invariants

1. **Periods tile time:** for any rules history, every date belongs to exactly one period; `previousPeriod(nextPeriod(p)) = p`. Workweeks likewise.
2. **Once any timesheet is approved, rule changes take effect only from future boundaries** (the day after the current period; the start of a workweek after the current one), always after the latest approved `periodEndAt` (S11). The payroll zone never changes in Step 9.
3. **At most one `approved` row per (member, period).**
4. **A snapshot is written once and never patched**; only `status` and the reopen fields change on a row.
5. **Timesheets, exports records and settings history are never deleted** (kept ≥ 3 years: MCL 408.479(3), R 408.702(4), 29 CFR 516.5; the audit log's six years covers every change).
6. **No punch whose time overlaps an approved `[windowStartAt, periodEndAt)` changes** (§6). With 7, no approved figure can go stale, whatever order periods are approved or reopened in.
7. **Approval needs**, all over the computation window: the period ended; no open punch from before its end; no `reviewNeeded` punch or pending fix; every no-clock-in shift settled; complete reads; matching checksums.
8. **Overtime = time after the 40th hour of a workweek**, chronological, across every home and period boundary; `regularMs + overtimeMs = totalMs` exactly, and rounded rows always add up (`total = regular + overtime`).
9. **An approved period's export reads only its snapshots.**
10. **Notes never appear in audit rows, notifications, emails, exports or staff queries.** Payroll IDs never appear in staff queries.
11. `payrollId` is unique among an org's members (case-insensitive: stored uppercase).
12. A "Didn't work" review counts only while its shift's `startsAt` and `memberId` still match it.
13. Every read is bounded (§7.4).

### 7.3 Races (each made OCC-safe by a read inside the mutation)

| Race | What serialises it |
|---|---|
| Two admins approve the same person | both read `by_memberId_and_periodStart_and_status` `approved`; the retry sees the row → `CONFLICT` "already approved" |
| Approve vs a punch edit / add / void in the window | approve reads the member's window punch range; the edit writes into it and reads the member's `approved` range that approve inserts into. Edit first → approve's retry recomputes → checksum mismatch → `CONFLICT`. Approve first → the edit's retry sees the lock → `CONFLICT` |
| Approve vs someone clocking in (open punch) | the clock-in inserts into the member's punch range and open range approve read → retry → blocker |
| Approve vs a fix request or the missed-clock-out flag | the fix row inserts into the pending range approve reads; the flag patches a punch in the window range → retry → blocker |
| Approve vs "Didn't work" / undo | approve reads each unpunched shift's review (`by_shiftId`), which these write; the review writers read the member's `approved` range (the lock) → retry → checksum (settled shifts are in it), blocker, or lock |
| Approve vs a pay period / workweek change | the first approval materialises (writes) the settings doc and inserts into the org's timesheet range; the setting writers read both (`hasApprovals`, the latest row for S11, the doc) → one retries with the new state |
| Reopen vs another admin re-approving | the row; reopen requires `approved`, approve requires none `approved` |
| Two settings saves | the one settings doc |
| Export vs reopen | export reads the `approved` rows; reopen patches one → the export retries without that person (and says so in `skipped`) |
| `setPayrollId` for two members with one ID | both read `by_orgId_and_payrollId` `eq(id)`; the second retries and sees the first → `CONFLICT` |

### 7.4 Bounded reads (~50 staff, ~1,500 punches per twice-a-month period)

**`timesheets.period`** (and the draft export):

| Read | Range | Take |
|---|---|---|
| settings | `payrollSettings.by_orgId` `.unique()` (or the org + oldest home for defaults) | 1–2 |
| closed window punches | **`punches.by_orgId_and_status_and_clockInAt`** (S2; added by backend-demon in 8a) `eq("closed").gte(windowStartAt − PUNCH_LOOKBACK_MS).lt(periodEndAt)`; voided punches are never read | **3,001** (S4) |
| open punches | the same index `eq("open").lt(periodEndAt)`: every open punch reaching the window, however old (no separate review-index read: `reviewNeeded` closed punches are in the row above, S2) | 201 |
| pending fixes | `punchCorrections.by_orgId_and_status` `eq("pending")` | 101 |
| shifts | `shifts.by_orgId_and_startsAt` `.gte(windowStartAt − SHIFT_LOOKBACK_MS).lt(periodEndAt)`, published and assigned kept | 2,001 |
| reviews | `noClockInReviews.by_orgId_and_shiftStartsAt` over the window | 501 |
| approvals | `timesheets` `approved` + `reopened` for the period | 201 each |
| last export | `timesheetExports.by_orgId_and_periodStart` desc, first non-draft | ≤ 5 |
| go-live | `punches.by_orgId_and_clockInAt` `.first()` (`firstPunchAt`) | 1 |
| names | members and users per distinct person (≤ 200 each), homes (few) | |

**The budget, honestly (S4):**
- At the stated load (~1,500 punches per 16-day period ≈ 94 a day), a twice-a-month window (≤ 16 + 6 days, plus the 5-day look-back ≈ 27 days) reads **~2,550 punches**: under the 3,000 cap with ~15% headroom. Weekly and biweekly windows are smaller (≤ 19 days ≈ 1,800).
- **Monthly periods at that load (~42 days ≈ 4,000) exceed the cap.** The page then shows `truncated` ("Too many punches to show everyone at once. Open each person to review and approve.") and the header totals are withheld. **Payroll still works**: the person view and `approve` read per member (S1), and the approved-only export reads snapshots. Precious AFC (twice a month, far fewer punches) is nowhere near it.
- **Bytes:** a typical punch is ~1 KB (`edits[]` usually 0–1 entries), so ~3 MB at the cap. **The error boundary:** a punch at the Step 8 edit cap (21 entries with 200-character notes) is ~6 KB; if *every* punch in a window were like that, 3,000 of them would pass the 16 MiB read limit and the query would throw instead of truncating. That needs thousands of maximally edited punches in one window: accepted as unreachable, and noted here so nobody raises the cap without measuring.
- Documents: ≈ 6,500 at the caps, under the 32,000-document and 4,096-range limits.

**`timesheets.person` / `approve`** (S1): per member, the punches over the window (`.take(400)`), the open punch, ≤ 20 pending fixes, ≤ 200 shifts, their reviews and ≤ 20 timesheet rows: ~100 documents per person. Approve all for 200 people ≈ 20,000 documents (under 32,000); at Precious AFC's size ≈ 6,000. Writes: ≤ 200 inserts + ≤ 200 audit rows + 1 settings doc, far under 16,000.

**Reactivity:** the page re-runs on any punch write in the window and at most every 15 minutes (`now15`, S3). Fine at this size; if not, the list moves to stored per-member totals and the drill-down keeps its own query (research §6.3).

**Approved-only export and print:** ≤ 201 timesheet rows + ≤ 200 members/users.

---

## 8. Export formats

### 8.1 Generic CSV (default, 9a; works for Gusto Smart Import and QuickBooks Online as-is)

- **Per period (default):** one row per person: `Payroll ID, First name, Last name, Period start, Period end, Regular hours, Overtime hours, Total hours`. Dates `YYYY-MM-DD`; hours 2 decimals (`86.50`), written from integer hundredths (`formatHundredths`), never from floats; `Payroll ID` blank until set (9b).
- **One row per home** (9b, More options): `Home` after the names; one row per person per home they worked at. Each home's regular/OT share comes from the chronological engine (whichever home the 41st hour was worked at carries the overtime), and `splitRounded` makes the person's rows sum exactly to their per-period figures.
- **One row per day** (9b, More options): a detail file: `Payroll ID, First name, Last name, Date, Home, Clock in, Clock out, Regular hours, Overtime hours, Total hours`, one row per day segment, times in the home's zone ("11:00 PM", "7:00 AM"), with "(continues)" / "(continued)" at midnight. Rows rounded independently; it is a record, not an import.
- Names come from `users.firstName` / `lastName` (falling back to `name` split at the last space).

### 8.2 Presets (9b): one only, once the provider and a sample file are known

Both are specced so whichever applies is ready; **9b builds exactly one, and only once Precious AFC's provider is confirmed and a sample or template file is in hand**. Without that, 9b ships the payroll ID and the layouts and no preset (the generic file still works).

| | ADP RUN (Time Sheet Import) | Paychex Flex (SPI) |
|---|---|---|
| Source | ADP's own guide (research §4.3) | ⚠ search excerpts + 7shifts' export; **get a sample file from Paychex before building** |
| Rows 1–2 | `##GENERIC## V1.0`, then the column titles | optional header row (we include it unless the sample says otherwise) |
| Columns | `Company Code, Pay Frequency, Pay Period Start, Pay Period End, Employee ID, Earnings Code, Pay Hours, Dollars, Separate Check, Worked In Dept, Rate Code` | `Company ID, Worker ID, Org, Job Number, Pay Component, Rate, Rate Number, Hours, Units, Line Date, Amount, Check Seq Number` (fixed order; the remaining tax-override columns left off unless the sample needs them) |
| Rows | one per person per earnings code: `REG` always, `OT` when > 0 | one per person per pay component: regular always, overtime when > 0 |
| Values | company code; frequency `W`/`B`/`S`/`M` from the period kind; dates `MM/DD/YYYY`; payroll ID; `REG`/`OT` (settings); hours `86.50`; Dollars blank; Separate Check `0`; Worked In Dept blank; Rate Code `BASE` | company ID; payroll ID (≤ 10); `Hourly`/`Overtime` (settings); hours; Rate, Org, Job, Line Date blank |
| Needs | company code + every person's payroll ID | company ID + every person's payroll ID, each ≤ 10 |
| Filename | `Semimonthly-01012027-01152027.csv` | `timesheets-2027-01-01-to-2027-01-15-paychex.csv` |

- **A preset is disabled while anything it needs is missing**, with the reason in words and a link: "3 people need a payroll ID for ADP. Add them on the Team page."
- **Transition period:** ADP wants one pay frequency per file; the export uses the new rule's letter, and the dialog says "This is a transition period. Check with your payroll provider how to run it."
- Per-home with presets (ADP "Worked In Dept", Paychex "Org") needs a department code per home: **Later**, only if the provider says Precious AFC pays different rates at different homes (research §9 Q7).
- ADP Workforce Now, Gusto workweek columns and Paylocity: **Later** (research §4.4: the generic file covers Gusto and QuickBooks Online).

---

## 9. Retention: no deletion paths

- No mutation, internal function or cron deletes `timesheets`, `timesheetExports` or `payrollSettings`; the table comments say so. `noClockInReviews` is deleted only by `undoDidntWork` before approval (audited).
- The Vitest source scan from Step 8 extends to `timesheets` and `timesheetExports` (both `ctx.db.delete("timesheets", …)` and one-argument deletes in `timesheets.ts` / `lib/timesheet*.ts`).
- Snapshots reference ids only plus the names needed for the record, so they survive member deactivation and home archiving.

---

## 10. Edge cases

1. **DST weeks:** a workweek holding fall-back is 169 h, spring-forward 167 h; the 40-hour threshold is unchanged. Twice-a-month periods of 359 h (Mar 1–15, 2027) and 361 h (Nov 1–15, 2026) (research §2.6 vectors).
2. **Overnight across the workweek boundary:** Sat Oct 31 23:00 → Sun Nov 1 07:00, 2026: 1 h in the old week, 8 h in the new one, 9 h total.
3. **Overnight across the period boundary:** Fri Jan 15 23:00 → Sat Jan 16 07:00, 2027: 1 h in Jan 1–15, 7 h in Jan 16–31; the punch shows in both, marked "continues" / "continued"; approving either period locks it (it overlaps both ranges).
4. **A 4-day live-in stay over a period boundary and a week boundary:** split per day; overtime from the hour after 40 within each week; locked by either period's approval.
5. **The 40-hour edge:** exactly 40:00:00 → 40.00 regular, 0.00 overtime; one more second is overtime (0.00 rounded, but counted in ms).
6. **Rounding:** 39 h 59 m 50 s regular → 40.00; total = regular + overtime, never independently rounded.
7. **Two homes in one week:** hours combine (778.103); the home where the 41st hour was worked carries the overtime in the per-home split.
8. **Twice a month, Sunday weeks:** Jan 1–15, 2027 runs Fri → Fri; the week of Jan 10–16 splits; its overtime lands in Jan 16–31 if earned on the 16th (§2.3 example).
9. **Approving Jan 16–31 before Jan 1–15:** allowed once Jan 16–31's window (from Sun Jan 10) is clear; Jan 10–15's punches are then locked by it, so Jan 1–15's later approval sees the same hours.
10. **Reopening Jan 1–15 after Jan 16–31 was approved:** allowed; punches on Jan 1–9 can be fixed, those on Jan 10–15 stay locked by Jan 16–31 ("These hours count toward overtime on the approved Jan 16–31 timesheet. Reopen it first.").
11. **Reopening after the period was downloaded:** allowed, with the "Tell your payroll provider" warning; the re-approval writes version 2; the next export reads version 2.
12. **Open punch from last week** (forgot to clock out 8 days ago, older than the look-back): found by the open-punch read (`eq("open").lt(periodEndAt)`); blocks every period from its start.
13. **Shift with no clock-in but an unscheduled punch at the same time:** listed with "Link it".
14. **"Didn't work" then the admin adds a punch for it:** the review is ignored (`hasPunches`), the hours count. **Then the shift is moved or reassigned:** the review no longer matches (`shiftStartsAt` / `memberId`) and the shift is asked about again (S7).
15. **A deactivated member:** included while they have hours or shifts; approvable; exportable with their payroll ID (people leaving get paid).
16. **Archived home:** its hours still count, shown "Maple House (archived)"; the snapshot keeps the name.
17. **Go-live period:** hours worked before the org's first punch aren't in the app, so the first workweek's overtime can be understated. When the window starts before `firstPunchAt` (one `.first()` read), the page and print say "Hours before Dec 28 aren't in Home. Check overtime for the week of Dec 27 with your payroll provider." **Guidance at setup:** the Settings → Payroll page and the go-live checklist say "Start using the time clock on the first day of a workweek (Sunday)", so the first week is whole and the note never appears.
18. **Pay period changed with approvals:** applies after the current period; a transition period fills the gap (§2.1.1 example: Jan 16 alone).
19. **Pay period changed before any approval:** applies to everything at once (setup).
20. **Workweek start changed with approvals:** the grid changes now; overtime changes at the next week boundary on the new day; the 1–6-day short week is marked.
21. **Biweekly anchor in the future:** periods before it compute backwards from the anchor.
22. **Leap year:** Feb 16–29, 2028 is a 14-day second half.
23. **A home in another zone:** days follow the payroll zone; times show in the home's zone (§2.1.3).
24. **Admin approves their own timesheet:** allowed (one-admin orgs), audited.
25. **Org suspended:** nothing is reachable; records kept.
26. **Too many punches** (> 3,000 in the org window: the page shows `truncated` and points to the person view, §7.4; > 400 in one person's window or > 300 in one period: approval refused with "Contact support"); never a silent partial total.

---

## 11. Resolved answers (assumed: every research default, pending Baba)

1. Weekly, every 2 weeks (anchor on the workweek start), twice a month (1st–15th / 16th–end), monthly. Precious AFC: twice a month. Custom split days → Later.
2. Changes apply from the next period, with a transition period; no approved period changes.
3. Overtime: hours over 40 in each 7-day workweek, always, counted chronologically across periods. No 8-and-80.
4. Workweek start: the existing org setting (Sunday); changes apply after the current week, with an overtime warning.
5. Overnight hours split at midnight; the punch shows in both periods, marked.
6. No wages or rates; hours only, regular and OT per person; per-home behind More options.
7. Published shifts with no clock-in are listed and must be settled ("Add punch" / "Didn't work"); open punches, clock-outs to check and pending fixes block approval.
8. Approve per person and "Approve all".
9. Approval locks that person's punches (by time range, including the earlier part of the first workweek); Reopen (admin, note, audited), in any order.
10. No staff sign-off in v1.
11. Approve only after the period ends.
12. Generic CSV + print summary (9a); one provider preset in 9b only once the provider and a sample file are known.
13. Optional per-member Payroll ID (admins only); an org company code and REG/OT codes.
14. Approved hours only; a draft behind More options.
15. Per period; per home and per day behind More options.
16. No rounding until output; 2 decimals; total = regular + OT.
17. Approved timesheets kept forever as frozen snapshots.

Accepted at review (senior-architect, Dec 22):
- **R1** The lock is a time-range read over stored `[windowStartAt, periodEndAt)` (M1); `periodContaining` is for navigation only.
- **R2** No approve-in-order or reopen-in-order rule; every blocker scoped to the computation window (M2).
- **R3** `approve` reads per member; batch ≤ 200 (S1). Punches read through `by_orgId_and_status_and_clockInAt` (S2).
- **R4** No per-minute `now`; `now15`, open punches counted on the client (S3). Punch take 3,000 with the budget stated (S4).
- **R5** Day boundaries precomputed and binary-searched; the midnight split kept (S5, S6).
- **R6** One payroll zone (the oldest active home's), not changeable in Step 9 (S10); settings writers compute `today` and assert after the latest approval (S11).
- **R7** Reviews count only while they match the shift; no shift notes copied (S7). Versions sorted by `version` (S8). Payroll IDs uppercased and unique (S9).
- **R8** The checksum stale guard (cyrb53 incl. rules, zone, workweek); approval all-or-nothing; the page opens on the last ended period; drafts generic-only; fix requests still allowed on approved hours.

---

## 11a. Simple-first design (PLAN §11 Dec 21 rule)

**Time → Timesheets** (admin; `/<slug>/time/timesheets`; the Time page gains two tabs for admins, "Punches" | "Timesheets").
- **Header:** "‹ Jan 1 – 15, 2027 ›" and "Twice a month". A **status line in words**: "In progress · ends Fri" / "3 things to fix first" / "Ready to approve" / "10 of 12 approved" / "Approved · Downloaded Jan 2 by Ann K.".
- **Blockers card** (amber, only when there are any), one line each with its action:
  - "2 people are still clocked in → **Set clock-out**";
  - "1 clock-out to check → **Check**";
  - "1 hours fix waiting → **Review**" (the Requests inbox group);
  - "4 shifts with no clock-in → **Review**" (a sheet: each "Jane Doe · Merritt · Tue, Jan 5, 7:00 AM – 3:00 PM" with **Add punch** · **Didn't work**, and **Link it** when there is an unscheduled punch then).
- **Person rows** (by name, all homes): "Jane Doe · **86.50 h** · 6.50 OT · Sched 80.00 · +6.50", text labels (Late ×2, Unscheduled ×1, Edited ×1), and the state in words ("Approved", "Needs attention", "No access"). Each clean row has **Approve**; tap → the person's period (days, punches, scheduled vs actual, weeks, history; Step 8 edit actions while unlocked).
- **Primary button:** **"Approve all"**: disabled with "Fix 3 things first" above it while anything blocks; otherwise a confirm "Approve 12 people's hours for Jan 1–15?" → done → the primary becomes **"Download for payroll"** (the format from settings; generic by default).
- **Secondary:** "Print summary" (opens the print page; the app shell is hidden when printing).
- **More options:** download format for this file (9b, only with a preset), "One row per home" / "One row per day" (9b), "Download a draft (not approved)" (9b), "Print with daily detail" (9b), "Show voided punches"; per person: **Reopen** (note required, chips, the exported warning).
- Empty period: "No hours in Jan 1–15."
- Every amber or green state carries words; nothing hover-only; 375 px first (rows stack: name and hours on one line, labels below).

**Settings → Payroll** (`/<slug>/settings/payroll`):
- "Pay period: **Twice a month (1st–15th, 16th–end)** · Change" → the four choices; with approvals, the confirm shows when it starts and any transition period.
- "Workweek starts: **Sunday** · Change" with the overtime warning.
- 9b, with a preset: "Payroll provider: **Basic spreadsheet (CSV)**"; choosing the preset reveals Company code and the regular/overtime codes, prefilled.
- More options: the every-2-weeks anchor ("First period starts").
- A hint under the pay period before the first approval: "Start using the time clock on the first day of a workweek (Sunday) so overtime for the first week is complete."

**Team member dialog (9b):** "Payroll ID" behind More options, or shown up front when the chosen provider needs it; the Team page shows "3 people need a payroll ID" then.

**Staff (9b):** My hours gains the period line; no approve or sign-off buttons.

---

## 12. Open questions: resolved (coordinator, Dec 22)

1. **Provider and presets:** 9a ships the generic CSV and the print summary. 9b builds **one** preset only once Precious AFC's provider and a sample file are known; otherwise 9b ships the payroll ID and layouts without a preset.
2. **Approve in order:** no. The window lock makes order irrelevant (§2.3, M2).
3. **Go-live week:** a first-period note (`firstPunchAt` via `.first()`) plus guidance to start the time clock on a workweek start day (§10.17, §11a).

Baba's answers to decisions 1–17 may still change defaults; nothing else is open.

---

## 13. Tests to write

**Pure** (Vitest):
- `payPeriods.test.ts`:
  - `rulePeriodContaining`: each kind; biweekly before and after the anchor; semimonthly in Feb (28, 29) and 31-day months; monthly.
  - `periodContaining` with versions: clipping at `effectiveFrom` (transition), clipping at the next version, `previousPeriod`/`nextPeriod` round trips across a transition; **tiling** (a 2-year sweep: every date in exactly one period, no gaps).
  - `periodBounds` with the research §2.6 vectors (Dec 16–31, 2026; Jan 1–15, Feb 16–28, Mar 1–15 (359 h), 2027; Nov 1–15, 2026 (361 h)).
  - `workweekContaining`: Sunday weeks (169 h / 167 h vectors), a workweek change → short week of the right length.
  - `computationWindow` / `windowBounds`: twice a month (starts up to 6 days early); aligned biweekly (equals the period); a short week after a workweek change.
  - `planPeriodChange` (with `today` given, as the server computes it): no approvals → replaces history; with approvals → effective the day after the current period; the §2.1.1 example (Jan 16 alone); replacing an upcoming change; no change.
  - `planWorkweekChange`: no approvals; with approvals → next new-start-day after the current week.
- `timesheetMath.test.ts`:
  - `dayBoundaries` + `splitIntoDays`: binary-searched cuts equal a naive per-day loop over a random sweep; midnight cuts in Detroit; the Oct 31 → Nov 1 overnight (1 h + 8 h); the spring-forward overnight (7 h); clipping to the window; a 5-day punch; a non-Detroit payroll zone.
  - `computeHours`: under 40; exactly 40; 40 h + 1 s; a segment cut at the 40-hour instant; carried-in hours from the previous period (the Jan 10–16 example: 40 regular in Jan 1–15, 8 OT in Jan 16–31); two homes in one week (OT on the home of the 41st hour); voided ignored; a short week.
  - `roundedFigures` (total = regular + overtime, integer hundredths), `formatHundredths` (`8650` → `"86.50"`, `5` → `"0.05"`, no float artefacts), `splitRounded` (sums exactly), `toHundredths` half-up, `checksum` (cyrb53) changes when a home, a day, the rules tag, the zone or the workweek version changes with the same total.
- `payrollExport.test.ts`: generic per period, per home (sums), per day (continues markers); CSV quoting; **injection escaping on text cells only** (a name `=SUM(…)` and `-Ann` prefixed; hours and dates never); BOM only for generic; filenames; draft marker; ADP RUN rows (`##GENERIC## V1.0`, REG + OT rows, OT omitted when 0, `MM/DD/YYYY`, frequency letter); Paychex rows; `missingForPreset` (missing ID, an 11-character ID for Paychex, missing company code).
- `notificationText.test.ts` (9b): `timesheetUpdated` text and link.

**Convex** (convex-test), `payroll.test.ts`, `timesheets.test.ts`:
- **settings:** defaults with no doc; `setPayPeriod` before any approval replaces history; after an approval applies from the next period and returns the transition; biweekly anchor not on the week start → `VALIDATION`; upcoming change replaced; the version cap; `setWeekStartDay` with approvals → overtime from the next week boundary, grid at once; **S11:** `today` from the server clock (a test with `vi.setSystemTime`), and an `effectiveFrom` not after the latest approved `periodEndAt` → `CONFLICT`; no `setTimezone` in the API; staff → `FORBIDDEN`; audit rows.
- **period:** opens on the last ended period; live figures equal `computeHours`; approved rows show the snapshot; each blocker appears with the right count (an open punch older than the look-back, `reviewNeeded`, pending fix, no clock-in), **including ones in the earlier part of the first workweek** (M2); open punches excluded from figures and returned as `openSince` (S3); the result is identical for two `now15` values after the period ended; no-clock-in excludes drafts, open shifts, punched shifts and not-yet-ended shifts, and shows the overlapping unscheduled punch; `truncated` past the 3,000 cap with the per-person hint; staff → `FORBIDDEN`.
- **approve:** inserts snapshot rows with the expected figures and `noClockIn`; materialises settings; refused before the period ends; refused per blocker; **checksum mismatch after a home change with the same total → `CONFLICT`**; double approve → `CONFLICT`; all-or-nothing (one blocked person in a batch of three → nothing written); **an unknown or other-org `memberId` → `CONFLICT`**; works per member when the org-wide page read is truncated (S1); the batch cap of 200; **approving Jan 16–31 before Jan 1–15 is allowed** and then locks Jan 10–15 (M2); stores `windowStartAt` / `periodEndAt`; `version` is max + 1 even when rows come back out of order (S8); version and punch caps; deactivated member approvable.
- **reopen:** note required (blank, 201 chars); **allowed while the next period is approved, and the shared-week punches stay locked** (M2); `exportedBefore` true only for a non-draft export after approval, never the note; re-approval writes version 2 and keeps version 1 `reopened`; 9b: `timesheetUpdated` only when rounded totals changed, not to the approving admin.
- **lock (§6, M1):** `setClockOut` change, `edit` (old interval locked; new interval locked; moving into another approval's earlier-week part), `add`, `void`, `punchCorrections.approve` → `CONFLICT` with the right message (own period vs "count toward overtime"); the range read stops after the first non-overlapping row; **a pay-period change after approval doesn't change what is locked**; `punchCorrections.request` still allowed; clock-in/out unaffected; after reopen the edit succeeds; `punches.list` `locked`.
- **didn't work:** settles the item; refused for a punched, unpublished, unassigned or not-ended shift; refused when the shift's range is locked; undo deletes and audits (and is refused when locked); a later punch makes the review irrelevant; **moving or reassigning the shift un-settles it** (S7); no shift note in the review, the snapshot or the CSV.
- **export:** approved-only reads snapshots (after reopen, edit and re-approval, the export shows version 2's figures; a reopened person is left out until re-approved); `skipped` counts unapproved people; writes `timesheetExports` + audit; draft generic-only (9b); preset refused with missing IDs (9b); current payroll ID used; no note text anywhere in the CSV.
- **print:** approved names and "NOT APPROVED" words; detail pages (9b); staff → `FORBIDDEN`.
- **payrollId (9b):** validation; stored uppercase; uniqueness is case-insensitive (`ab12` vs `AB12` → `CONFLICT` naming the holder); deactivated member editable; never in staff queries (`timesheets.mine`, `members` staff paths).
- **mine (9b):** own period only; approved snapshot vs live; no names or notes.
- **Retention:** the source scan over `timesheets` / `timesheetExports`.
- **Privacy:** after a full flow, no audit, notification or CSV contains a reopen note.

**UI pure libs:** the status line from period state; blocker lines and their actions; person-row labels; the settings confirm copy from `planPeriodChange` / `planWorkweekChange`; the download button label (approved count, preset reason); the CSV Blob download (filename, type).

---

## 14. Glossary changes

Added under a new "Timesheets" section: **Pay Period** (with the transition period), **Workweek**, **Overtime**, **Timesheet**, **Approved Timesheet**, **Reopen**, **Payroll ID**, **Export Preset**. "Timesheet" now names a Member's hours for one Pay Period; Punch keeps its "_Avoid_: timesheet" note.

## 15. Files to create or modify

**9a:**
- `convex/lib/payPeriods.ts`, `convex/lib/timesheetMath.ts`, `convex/lib/payrollExport.ts` (generic), `convex/lib/timesheetLock.ts` (+ tests);
- `convex/payroll.ts`, `convex/timesheets.ts` (+ tests);
- `convex/schema.ts` (`payrollSettings`, `timesheets`, `noClockInReviews`, `timesheetExports`; the `orgs.weekStartDay` comment), `convex/lib/validators.ts`, `convex/lib/audit.ts`;
- `convex/orgs.ts` (`setWeekStartDay` workweek version);
- `convex/punches.ts` (`setClockOut`, `confirm`, `edit`, `add`, `void` lock; `list` / `get` `locked`), `convex/punchCorrections.ts` (`approve` lock; the inbox card's approved flag), `convex/requests.ts` (the fix item's `locked`);
- `src/features/timesheets/**` (page, blockers, no-clock-in sheet, rows, person detail, approve/reopen dialogs, download, print view);
- `src/app/[orgSlug]/time/timesheets/page.tsx`, `src/app/[orgSlug]/time/timesheets/print/page.tsx`, `src/app/[orgSlug]/time/page.tsx` (admin tabs);
- `src/features/settings/**` + `src/app/[orgSlug]/settings/payroll/page.tsx`;
- `src/features/time-clock/**` (`locked` in the punch list and edit dialog);
- `src/lib/errors.ts` if needed.

**9b:**
- `convex/lib/payrollExport.ts` (per home, per day, draft; the one preset once the provider and sample are known; + tests);
- `convex/members.ts` (`setPayrollId`, `list` returns it), `convex/schema.ts` (`members.payrollId` + `by_orgId_and_payrollId`, the `timesheetUpdated` variant), `convex/payroll.ts` (`setExport`), `convex/timesheets.ts` (`mine`, layouts, draft, per-day print detail, the re-approval notice);
- `convex/lib/notificationText.ts`, `convex/notifications.ts`;
- `src/features/team/**` (Payroll ID field, missing count), `src/features/settings/**` (provider), `src/features/timesheets/**` (More options), `src/features/time-clock/components/my-hours.tsx` (period line).

---

## Addendum (Dec 22): fields the 9a UI groundwork expects

The UI groundwork in `src/features/timesheets/` (built ahead of the backend) expects these beyond the shapes above; the 9a builder should return them or the UI adapts:

- `period.windowStart` / `windowStartAt` (for the go-live note)
- person view: `timezoneLabel`, `lockedByLabel`, `lastExport`
- print summary: `rulesLine`, `timezone`
- `anchorDate` must be added to `AppErrorField` (convex/lib/errors.ts + src/lib/errors.ts) so the pay-period start-date error lands under its field
- 9b-only download options (other layouts, draft) are sent by the UI; if the 9a backend refuses them, the UI hides those options until 9b
