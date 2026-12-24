# Step 9 — Phase 0 Research
## Timesheets: pay periods, overtime, review and approval, payroll export, record retention, Convex data model, UI, decisions

**Written:** 2026-12-22
**Purpose:** Primary-source findings that backend-demon and frontend-god can build Step 9 from. Step 9 has three parts (PLAN §3):
- turn punches into hours per pay period;
- an admin reviews, fixes and approves them;
- a CSV export for payroll ("confirm hours-only is what Precious AFC's payroll wants").

**Baba's input (Dec 22, via the coordinator), folded in throughout:**
- **The pay period is a per-org setting**, not hardcoded. The options are weekly, every 2 weeks (with an anchor date), twice a month (1st–15th and 16th–last day; **Precious AFC uses this**), and maybe monthly.
- Changing the setting takes effect from the next period, with a short transition period if needed.
- **Overtime always uses the 7-day workweek**, whatever the pay period is. The workweek has its own start-day setting, and twice-a-month periods split workweeks.
- 8-and-80 needs a 14-day period, so it doesn't fit twice-a-month pay.
- **Export:** a generic CSV by default, plus presets for the common providers (Gusto, ADP, Paychex, QuickBooks) and a printable summary.
  - Document each preset's exact required columns, with citations.
  - Say which presets work without per-person rates or provider employee IDs (probably a per-member "payroll ID" field).

**How sources are marked:**
- Sources are:
  - federal regulations (Cornell LII's eCFR mirror; the GovInfo 2024 annual edition for Part 778);
  - the DOL Wage and Hour Field Operations Handbook and fact sheets;
  - the Michigan Legislature's own MCL pages;
  - Michigan Admin Code via LII;
  - LARA's AFC Technical Assistance Manual (as cited in the Step 7/8 docs);
  - first-party vendor help centers (fetched directly, or through each vendor's public Zendesk Help Center API);
  - payroll-provider import specs;
  - project code.
- **⚠** means a search-engine excerpt only, or a third-party description of a provider's format, not the provider's own page.
- **⚠ unverified** means I couldn't confirm the claim.
- **Judgment**, marked as such, is my reading, not legal advice (PLAN §9: legal questions go to a lawyer).
- The DST and pay-period vectors in §2.6 were **computed by running code** (Node 22, `Intl.DateTimeFormat`, America/Detroit, the same approach as `convex/lib/localTime.ts`).

---

## 0. Project context this builds on

- **PLAN §3 Step 9:** "Punches → hours per pay period; admin reviews, fixes, approves · CSV export for payroll (confirm hours-only is what Precious AFC's payroll wants)."
- **PLAN §6:**
  - time is stored as UTC ms;
  - "Each home's IANA `timezone` decides display **and** 'what day is it here' (weeks, overnight shifts, **pay periods**)";
  - every write is audited, with six-year retention;
  - every list is bounded.
  - The placeholder row is `timesheets` (orgId, memberId, periodStart, periodEnd, status, approvedBy?) · `by_orgId_and_periodStart`.
- **PLAN §11 rows that bind Step 9:**
  - "Wages not stored in the base system" (undated).
  - "Week start day is an org setting, default Sunday (match Precious AFC's pay period)" (Dec 21). `orgs.weekStartDay` exists, and its schema comment says "Step 9 pay periods reuse it" (`convex/schema.ts:52-54`). **Baba's input now separates the two:** the workweek start day stays, and the pay period becomes its own setting (§1.4).
  - Clock-in: "pay uses actual punch times, no rounding (**hours exported to 2 decimals**)" (Dec 22).
  - "No breaks in v1 — all punched time is paid" (Dec 22).
  - "Missed clock-out is flagged, never auto-closed … **Step 9 won't approve a period with open punches**" (Dec 22).
  - "A missed clock-out stays in an admin's review list until an admin acts on it … **Step 9 won't approve a period with unreviewed punches**" (Dec 22).
  - "Punches are voided, never deleted, and kept ≥3 years (MI R 408.702 / MCL 408.479; FLSA 29 CFR 516)" (Dec 22).
  - "**Sleep time is not deducted in the app** — ask Precious AFC's payroll provider about 24h+ shifts under a sleep agreement; also ask about pay period and the '8 and 80' overtime option (Step 9)" (Dec 22).
  - "'I forgot to clock in': the admin adds the punch ('Use scheduled times'); **Step 9 timesheet review lists published shifts with no clock-in**" (Dec 22).
  - "An admin can cancel approved time off once it has started but not after it has ended … keeps history timesheets will rely on" (Dec 22).
  - **Simple-first rule** (Dec 21): "easy and convincing by default … with the complex case still possible behind progressive disclosure ('More options'); never remove the advanced path."
- **Step 8 model** (`docs/step-8-phase0-domain-model.md`, reviewed but not yet built):
  - a `punches` row is `{ orgId, memberId, homeId, shiftId?, status: open|closed|voided, clockInAt, clockOutAt?, source, clockOutSource?, missedClockOutAt?, reviewNeeded?, edits[≤21], voidedAt? }`;
  - indexes include `by_orgId_and_clockInAt` ("the admin punch list and **Step 9's pay-period range**"), `by_memberId_and_clockInAt`, `by_orgId_and_reviewNeeded_and_clockInAt` and `by_orgId_and_status`;
  - `MAX_PUNCH_MS = 5 days`, so `PUNCH_LOOKBACK_MS` bounds "starts before X but may reach past X";
  - `punchCorrections` (8b) has `by_orgId_and_status`. "**Step 9 refuses to approve a period with pending fixes**" (§3.3);
  - duration = `clockOutAt − clockInAt`. "Step 9 splits punches across workweeks and days by instants" (§1);
  - `shifts.hasPunches?: true` is denormalised.
- **Step 8 research** §3.1 already quotes 778.103/778.104 (each workweek stands alone) and the 778.601 8-and-80 text. §3.2 quotes the 516 recordkeeping items. §3.4 quotes MCL 408.479 and R 408.702. §3.5 covers sleep time. This doc doesn't repeat them except where Step 9 needs more.
- **Precious AFC:** three homes, all in Michigan (`America/Detroit`), paid twice a month (Baba).

---

## 1. Pay periods

### 1.1 What Michigan allows

MCL 408.472 (Payment of Wages and Fringe Benefits Act, Sec. 2):
- **Default:** wages for the 1st–15th are due "on or before the first day of each calendar month", and wages for the 16th–last day by the 15th. This is the twice-a-month structure.
- **Weekly or biweekly:** this complies if the regular payday "occurs on or before the fourteenth day following the end of the work period" (subsection 3).
- **Monthly:** this complies if wages are paid "within 15 days after the end of a monthly pay period" (subsection 4).

So all four frequencies are lawful in Michigan. The app only needs to know the period boundaries, not the payday.

### 1.2 How the products model it

| | Options | Anchor / start | Changing it | Source |
|---|---|---|---|---|
| **When I Work** | Weekly, Every two weeks, "1st and 16th of the month", Monthly, Custom | No start-date field; "Pay period hours are calculated every week based on the pay period end date." Custom periods have their end date set on the Timesheets page | Changed in Attendance Settings, with a confirm. Changing the length "can change when overtime calculations start". You can edit one period's dates (More → Edit Period Dates). Edits can't create "overlaps, duplicates, or gaps"; after a closed period the next must start the following day. Periods are at most 2 months | setting-pay-period-length (Feb 3, 2023); editing-pay-periods (Mar 11, 2026) |
| **7shifts** | Weekly, biweekly, semi-monthly, monthly. Monthly is fixed to the 1st–last: "a custom start date like the 27th is not supported" | Edit pay schedule → "set the new frequency and start date". Overtime week = the separate "Start Week On" company setting | "Updates apply only to new pay periods moving forward and are not retroactive." "A **Transition pay period** may be automatically created to cover any gap." It "will not overwrite previous punches." Admins only. Editing one period's dates "will only affect the current pay period" | articles 21915122348947 (Nov 26, 2026), 44787551334931, 21914651350035 |
| **Deputy** | Weekly, fortnightly, every 3 weeks, every 4 weeks, monthly, "bimonthly (twice a month)" | The start date sets the cycle: a Wednesday start runs Wed–Tue. The overtime period has its own "First day of the overtime period" anchor, set in a past period | Editable, but "once applied to employees, they cannot be deleted" | Enterprise – Pay Periods 4755132463631 (Jul 16, 2026); Period overtime 10064303243279 |
| **Connecteam** | "1 Week", "2 Weeks", "4 Weeks", "Twice a month", "1 Month", or "No predefined cycle" | "Select the day the week starts", then "a recent closing date for payroll". The cycle counts from that date. Custom twice-a-month split days are allowed (e.g. 12th–28th / 29th–11th) | "Save changes to ensure the new payroll cycle settings are applied." The effect on past periods isn't documented | 4979194 (Nov 3, 2026) |
| **Sling** | ⚠ not documented in the Timesheets article; there is a "Payroll period" date-range filter only | — | — | Sling by Toast: Timesheets (Sep 11, 2026) |
| **Homebase** ⚠ | Settings → Payroll → Pay Schedule: choose the period and "the start date of the first period" (search excerpt of a Homebase getting-started guide, now 404). Homebase's own blog: "biweekly aligns with workweeks, unlike semi-monthly" | — | — | ⚠ search excerpts; joinhomebase.com blog |

**Takeaways.**
1. **Everyone offers the same four frequencies.** Twice-a-month is the 1st–15th / 16th–end everywhere (When I Work names it "1st and 16th"). Only Connecteam allows custom split days. **Recommend: fixed 1–15 / 16–end** (Precious AFC's case). Custom days → Later.
2. **Weekly and every-2-weeks need an anchor date.** Weekly can use the workweek start day. Every-2-weeks needs "which week is week 1", i.e. a start date on the workweek start day (Deputy, Connecteam, 7shifts).
3. **The overtime week is a separate setting from the pay period** in 7shifts ("Start Week On") and Deputy ("First day of the overtime period"). 7shifts has a whole troubleshooting article on why overtime "looks wrong" when the two don't line up (§2.3). This confirms Baba's split.
4. **Changes apply forward only, with a transition period** (7shifts, explicitly). When I Work refuses gaps and overlaps. Nobody rewrites closed periods.

### 1.3 Workweek vs pay period

- **The FLSA workweek** is "a fixed and regularly recurring period of 168 hours—seven consecutive 24-hour periods. It need not coincide with the calendar week but may begin on any day and at any hour of the day." "Once the beginning time of an employee's workweek is established, it remains fixed … The beginning of the workweek may be changed if the change is intended to be permanent and is not designed to evade the overtime requirements" (29 CFR 778.105).
- **Each workweek stands alone:** "does not permit averaging of hours over 2 or more weeks" (778.104).
- **Michigan records must show both:** "(f) Total hours worked in each pay period. (g) Total hours worked in each work period when the work period does not coincide with the pay period" (R 408.702(1)). The FLSA requires "(5) Time of day and day of week on which the employee's workweek begins" (516.2(a)(5), quoted in Step 8 research §3.2).
- **Twice-a-month periods split workweeks.** Jan 1–15, 2027 runs Fri → Fri. The Sun-start week Jan 10–16 ends a day after the period does. **When is that week's overtime paid?** "the overtime compensation earned in a particular workweek must be paid on the regular pay day for the period in which such workweek ends". When the amount can't be known by then, it is paid "as soon after the regular pay period as is practicable", but no later than the next payday after it can be computed (778.106).
- **Judgment: a 40-hour count is monotonic, so the app never has to defer.** Under the 40-hour rule, an hour is overtime exactly when it is worked after the 40th hour of its workweek. Later hours can't turn an earlier hour back into regular time. So for each period:
  - count each workweek's hours **chronologically from the week's start**, including the part of the week that lies in the previous period;
  - hours in this period worked after the week's 40th hour are OT, and the rest are regular.
  - The figures are final when the period closes. Example: worked Sun–Thu Jan 10–14 (40 h) and Sat Jan 16 (8 h). The Jan 1–15 export shows 40 regular. The Jan 16–31 export shows 8 OT.
  - **Consequence:** the period query must read punches from the start of the first workweek that touches the period (up to 6 days before it). An edit to an already-approved earlier period can change this period's split, which is one more reason approved periods lock (§3.3).
- **Biweekly periods line up with workweeks** when the anchor is on the workweek start day. Recommend requiring that (Homebase's blog makes the same point ⚠).

### 1.4 Recommended model

- **Workweek start** stays `orgs.weekStartDay` (default Sunday). Week boundaries are local midnight in the payroll zone (§2.5).
- **Pay period:** a new org setting with `kind: "weekly" | "biweekly" | "semimonthly" | "monthly"`. Only `biweekly` needs `anchorDate` (a `YYYY-MM-DD` that falls on the week start day). Weekly periods are the workweeks. Semimonthly is 1–15 / 16–end. Monthly is 1–end, as 7shifts allows only.
- **Changing it:**
  - **Changes apply forward only.** The new schedule starts at the first new-schedule boundary on or after the end of the current period.
  - **Fill any gap** between the old schedule's last period and the new schedule's first with one **transition period** (7shifts' term).
  - **Keep a short history** of `{ kind, anchorDate?, effectiveFrom }` versions, like Step 7's availability versions. Past periods then compute the same forever.
  - **Refuse** any change whose effective date falls inside a period that already has an approval.
- **Changing the workweek start day** has legal weight (778.105: "intended to be permanent", not to evade overtime). When old and new weeks overlap, 778.302 has the employer pay the greater of two computations.
  - **Recommend (judgment):** the change applies from the next week boundary that falls after every approved period.
  - The settings page warns: "Changing the workweek affects overtime. Check with your payroll provider first."
  - The app doesn't implement the 778.302 overlap computation. It notes the overlap week on the timesheet for payroll.

---

## 2. Overtime

### 2.1 FLSA 40-hour workweek

- The standard is 1½ × the regular rate for hours over 40 in a workweek (FLSA 7(a), applied in 29 CFR 778.107).
- "the employer must total all the hours worked by the employee for him in that workweek (even though two or more unrelated job assignments may have been performed)" (778.103).

### 2.2 The 8-and-80 option (29 CFR 778.601) and AFC homes

**What it is:**
- Section 7(j) lets "a hospital or residential care establishment" use "a work period of 14 consecutive days … in lieu of the workweek of 7 consecutive days".
- Conditions: (1) "an agreement or understanding … before performance of the work", and (2) 1½ × for "hours in excess of eight in any workday and … in excess of 80 hours in such 14-day period" (778.601(a)–(b)).
- The agreement may be unwritten, but then a special record is needed (516.23).
- The period "may begin at any hour of any day". The election must be for permanent use or a substantial period. "Changes from such period to the workweek and back again" to cut overtime aren't allowed (778.601(c), LII).
- **Both tests apply.** Daily-overtime premiums can be credited toward overtime owed for hours over 80 (778.601(d)).

**Does an AFC home qualify?**
- FOH 25i00(a): since May 1, 1974, employment in an "institution primarily engaged in the care of the sick, the aged, or the mentally ill or defective" who reside on the premises "may be subject to the special overtime provisions of section 7(j) … in the same manner as hospital employment".
- FOH 12g02 defines such an institution (other than a hospital) as one primarily engaged in "providing domiciliary care to individuals who reside on the premises", where "more than 50 percent of the income is attributable to" that care. It is "not limited to nursing homes, whether licensed or not licensed".
- DOL Fact Sheet #33 (*Residential Care Facilities (Group Homes)*, rev. July 2008) applies 7(j) to group homes: facilities "may … adopt agreements with employees to pay time-and-one-half overtime rates for all hours worked over 8 in any workday or over 80 in a 14-day work period".
- **Judgment:** a licensed Michigan AFC home very likely fits the federal definition.

**Three blockers for Precious AFC (each → lawyer and payroll provider):**
1. **Floating staff lose 7(j).** FOH 25h00(c): "section 7(j) will not apply to any employee who during a 14-day work period is employed in more than one hospital even though all such hospitals may be operating under section 7(j)". 25i00 applies the hospital rules to residential care.
   - Precious AFC staff are "schedulable anywhere in the org" (PLAN §11) and do cover other homes (Step 6 picker: "covering from another home is normal").
   - If each licensed home is a separate establishment (judgment: likely), anyone who works at two homes inside a 14-day period falls back to the 40-hour week for that period.
2. **Michigan law may not allow it for a private employer.**
   - Michigan's overtime rule is 1½ × "in excess of 40 hours" in a workweek (MCL 408.934a(1), Improved Workforce Opportunity Wage Act, revived as enacted effective Feb 21, 2025 per *Mothering Justice v Attorney General*).
   - Its 14-day / 8-and-80 exception, subsection (3), is written for "**This state or a political subdivision, agency, or instrumentality of this state** engaged in the operation of a hospital or an establishment that is an institution primarily engaged in the care of the sick, the aged, or the mentally ill or developmentally disabled who reside on the premises". That is public employers only.
   - The Michigan act does reach FLSA-covered employers when the federal minimum wage "would result in a lower minimum hourly wage than provided under this act" (MCL 408.940(1)). Michigan's minimum is above $7.25, so it does.
   - **Judgment, not legal advice:** a private AFC operator using federal 8-and-80 may still owe Michigan overtime after 40 hours a week. It would then have to pay the greater of the two. The older **MCL 408.414a** (Workforce Opportunity Wage Act, 2014 PA 138) is still shown on the Legislature site, with the same 40-hour rule and exceptions. Which act governs, and whether 8-and-80 is usable at all, is a lawyer question.
3. **The 14-day period doesn't fit twice-a-month pay.**
   - The law doesn't force the 14-day work period to match the pay period: R 408.702(1)(g) expects work periods that don't coincide. But every 14-day period straddles pay periods, and the "greater of daily vs 80" crediting can't be settled until the 14 days end.
   - In practice 8-and-80 belongs with biweekly pay (Baba's point), and Precious AFC is twice a month.

**Recommendation:** **no 8-and-80 in v1.** Overtime is hours over 40 per 7-day workweek, always.
- Keep daily totals in the snapshot (§5.3). Daily totals are required anyway (R 408.702(1)(e)), and they would let 8-and-80 be added later as a per-org rule, if a lawyer and the payroll provider say it applies.
- Ask the payroll provider (§9).

### 2.3 Workweek and pay period in the products

- 7shifts: "Your employee may show weekly overtime hours in 7shifts even when they haven't exceeded your overtime threshold". Overtime uses the "Start Week On" week, not the pay period. Its fixes are to align the two, or to adjust manually / run an off-cycle payroll (article 56040593940883, Oct 5, 2026).
- When I Work: changing the pay period length "can change when overtime calculations start" (§1.2), so the overtime week there is tied to the period. That is exactly the coupling Baba wants to avoid.
- Deputy keeps a separate overtime-period anchor (§1.2).

### 2.4 Overnight shifts across the workweek boundary

- The workweek is a fixed 168-hour block (778.105). The hours of a Sat 23:00 → Sun 07:00 punch in a Sunday-start org belong to two workweeks.
- **Recommend: split every punch at local midnight** into day segments. Days roll up into workweeks, pay periods and homes. This serves R 408.702(1)(e) ("Total daily hours worked, showing the starting and ending times each day"), the 40-hour count, and a future 8-and-80. Connecteam offers the opposite (assign overnight hours to the start day, a Payroll-tab option); that is simpler, but it misstates which workweek an hour fell in.
- **Judgment:** the split is exact and costs nothing at Precious AFC's scale (§6.3).
- **Pay period boundary:** the same split. Fri Jan 15 23:00 → Sat Jan 16 07:00 gives 1 h in Jan 1–15 and 7 h in Jan 16–31.
  - The export can then show each period's true hours (MCL 408.479(1): "total hours worked in each pay period").
  - The punch row still appears in both periods' detail, marked "continues" / "continued".

### 2.5 DST weeks and the payroll time zone

- **Hours worked are real elapsed hours.** DOL's eLaws Hours Worked Advisor ⚠ (403 to the fetch; search excerpt): "Those employees working the graveyard shift when Daylight Savings Time ends work an extra hour because the clocks are set back one hour at 2:00 a.m." A 2011 DOL opinion letter ⚠ (search excerpt): paying 8 hours for the 7-hour spring-forward shift need not be counted in the regular rate. That is the employer's choice, not the app's.
- **The app records actual elapsed time** (Step 8: duration = `clockOutAt − clockInAt`). A fall-back week is 169 h long and a spring-forward week 167 h. The 40-hour threshold is unchanged.
- **The payroll zone:** one workweek must be one fixed block for everyone in the org (516.2(a)(5) allows "a single notation" when it is the same for all).
  - **Recommend:** store a `payrollTimezone` on the pay settings, defaulting to the org's first home's zone (all Detroit for Precious AFC).
  - Split days, weeks and periods in that zone, not per home. Display stays in each home's zone.
  - **Judgment:** this is the one place PLAN §6's "each home decides" doesn't fit, because a workweek can't start at two different instants for one employee who works at homes in two zones.

### 2.6 Vectors (computed: Node 22, America/Detroit)

| Case | Start (ms) | End (ms) | Length |
|---|---|---|---|
| Workweek Sun 2026-11-01 → Sun 11-08 (fall back) | 1793505600000 | 1794114000000 | **169 h** |
| Workweek Sun 2026-03-08 → Sun 03-15 (spring forward) | 1772946000000 | 1773547200000 | **167 h** |
| Workweek Sun 2027-03-14 → 03-21 | 1805000400000 | 1805601600000 | 167 h |
| Workweek Sun 2027-11-07 → 11-14 | 1825560000000 | 1826168400000 | 169 h |
| Punch Sat 2026-10-31 23:00 → Sun 11-01 07:00 | 1793502000000 | 1793534400000 | **9 h**: 1 h in the week ending Sat, 8 h in the week from Sun 1793505600000 |
| Semimonthly 2026-12-16 → 12-31 (starts Wed) | 1797397200000 | 1798779600000 | 384 h (16 days) |
| Semimonthly 2027-01-01 → 01-15 (starts Fri) | 1798779600000 | 1800075600000 | 360 h |
| Semimonthly 2027-02-16 → 02-28 (starts Tue) | 1802754000000 | 1803877200000 | 312 h (13 days) |
| Semimonthly 2027-03-01 → 03-15 (holds spring forward) | 1803877200000 | 1805169600000 | **359 h** |
| Semimonthly 2026-11-01 → 11-15 (holds fall back) | 1793505600000 | 1794805200000 | **361 h** |

These belong in `payPeriods.test.ts` alongside the Step 6–8 vectors.

### 2.7 Multiple homes and different rates

- **Hours at all homes combine.** 778.103 says to total "all the hours worked … for him in that workweek (even though two or more unrelated job assignments may have been performed)". All of Precious AFC's homes are one org, so the app always counts a member's punches at every home.
  - If the homes are separate legal entities (LLCs), joint employment rules (29 CFR 791) likely still combine them ⚠ (not researched further; lawyer question).
- **Different rates at different homes:** "Where an employee in a single workweek works at two or more different types of work for which different nonovertime rates of pay … have been established, his regular rate for that week is the weighted average of such rates" (778.115). Total earnings are divided by total hours.
  - The alternative is a prior agreement to pay overtime at the rate for the work done during the overtime hours (7(g)(2), 778.419).
  - Either way, **the payroll provider computes the money**. It needs **hours per home per workweek** to do so.
- **Do we need rates in v1? No (recommend).**
  - PLAN §11 says wages aren't stored.
  - ADP RUN's import requires "rate codes only, not rate values" (§4.3).
  - ADP WFN and Paychex fall back to the employee's default rate when no rate is sent (§4.3).
  - Gusto's Smart Import takes a "workweeks" column "to allocate pay to the correct workweek for Regular Rate of Pay (RRP) calculations" (§4.3).
  - **What the app must supply** is regular vs OT hours per workweek. Behind More options it can split those by home (ADP "Worked In Dept", WFN "Temp Dept", Paychex "Org"), so payroll can apply per-home rates.
  - **Ask the provider** whether Precious AFC pays different rates at different homes (§9). If it doesn't, the per-home split is never needed.

---

## 3. Review and approval in the products

### 3.1 Per-person vs whole-period approval

| | Approve what | Bulk | Period "close" | Source |
|---|---|---|---|---|
| **When I Work** | "Timesheet approval helps keep track of which user's timesheets have been checked for accuracy" (per user). Single entries are approved from Details | "Approve missing entries" | **Close Period** (Attendance → Timesheets): "no further changes can be made unless the pay period is re-opened". Entries with missing data are highlighted red at close | close-and-export-payroll (Apr 13, 2026) |
| **7shifts** | Each punch, one by one or in bulk. "Approve All" covers only the page in view | Yes | **Close timesheet** (per location; "all punches must be approved before closing"), then **close pay period** (locks every location). A snapshot is saved at each close | 31656457784083, 31656345253011 (Dec 16, 2026), 35159783919635 |
| **Deputy** | Each timesheet (one shift). Optional auto-approval within tolerances of the schedule ("start time, end time, total hours") | "More" bulk actions | Approving outside the current pay period needs a permission; the default grace is 12 h after the period ends | 17528765586319, 4973093941007 (Nov 17, 2026), 17663269015695 |
| **Connecteam** | **Per employee per pay period** ("Approve timesheet"), with an Approval Progress Bar | Select employees → Actions → approve | Approval "automatically lock[s] all the days with the payroll cycle". Closing the period "locks every timesheet inside that period at once". You can't approve before the end ("Pay period isn't over yet") | 5439640 (Nov 3, 2026); 9545686 ⚠ |
| **Sling** | Each timesheet, from the 3-dot menu. You need "both clock-in and clock-out data before you can approve" | "Approve selected" | — | Sling by Toast: Timesheets (Sep 11, 2026) |
| **Homebase** ⚠ | Managers "review, approve, and lock timesheets before you run payroll"; alerts for "missing punches, overtime risks, or scheduling inconsistencies" | — | — | joinhomebase.com blog (marketing) |

### 3.2 Blockers before approval

- **Sling** refuses approval without a clock-out.
- **7shifts** refuses to close a timesheet with unapproved punches.
- **When I Work** highlights missing entries at close.
- **Connecteam** refuses approval before the period ends.
- **Ours (PLAN §11):**
  - open punches;
  - punches with `reviewNeeded`;
  - pending fixes (`punchCorrections` pending);
  - published shifts with no clock-in, which must at least be looked at.

### 3.3 Locking, unlocking and edits after approval

- **When I Work:** a closed period → "no further changes … unless the pay period is re-opened" (More → Reopen Period; admins or permitted managers).
- **7shifts:** a closed timesheet locks "punches from manual edits". Admins or permitted managers can reopen it. Employees can dispute "until the pay period closes".
- **Deputy:** "Unapprove the relevant component, edit, then reapprove". Supervisors may unapprove time only. "Later approved timesheets for the same team member may need recalculating".
- **Sling:** "Managers cannot edit a timesheet once it has been approved". An admin must set it back to pending.
- **Connecteam:** "only an admin who has 'reopen permission' can make changes". Single days can be unlocked "without affecting the overall approval status".

**Takeaway:** approval locks the data. Changing it means an explicit, permissioned **reopen**, then an edit, then re-approval. Deputy's note about later timesheets needing recalculation is exactly our cross-period overtime effect (§1.3).

**Recommend:**
- Approving a member's period **locks their punches in that period**. Step 8 `punches.setClockOut/confirm/edit/add/void` and fix approval refuse with `CONFLICT` "These hours are approved. Reopen the timesheet first."
- Clock in/out are unaffected (they create new punches now).
- A member's open punch can't fall inside an approved period, because approval requires none.
- **Reopen:** admin only, needs a note (same ≤200 rule, never in audit or email), audited. If that period was already exported, the dialog warns: "You downloaded this period for payroll on Jan 2. Tell your payroll provider about any change."
- Re-approval makes a **new snapshot version**. The old one is kept (§5.3).

### 3.4 Staff acknowledging their timesheet

- **Deputy** "timesheet attestation (Beta)", Pro plan:
  - the team member is notified when a timesheet is submitted or changed for them, and taps **Confirm** or **Dispute** (with a comment);
  - "Employee review isn't required for payroll, and 'Needs review' timesheets are still exported" (13711824323471, Sep 21, 2026).
- **7shifts:** employees approve or dispute punches, and a dispute resets the punch to unapproved (16350712999187).
- **Homebase** ⚠: employees "verify their hours worked, fix any errors".
- **Connecteam:** optional "require users to submit their timesheets".
- **Law:** no signature requirement found. "No particular order or form of records is prescribed" (516.1(a)). MCL 408.479(2) requires a statement of hours "at the time of payment", which the payroll provider's pay stub provides.
- **Recommend: no sign-off in v1.** Staff already see My hours (Step 8) and can "Ask for a fix" (8b), and pending fixes block approval. A "Confirm my hours" step is Later.

### 3.5 Scheduled vs actual, and the missing clock-in list

- **When I Work:**
  - a variance column, "The difference between the number of hours the user was scheduled to work and the number of hours the user actually worked";
  - an alert icon for "a late/early clock in/out or a clock in without a scheduled shift";
  - a **red calendar icon** "when a shift time has passed without an entry" (reviewing-users-time-sheets, Mar 25, 2026).
- **Sling:** scheduled start/end/duration, actual in/out, duration and a "Difference" column. Admins can add a timesheet for a shift worked but not scheduled.
- **Deputy:** "Unworked scheduled shifts also appear" on Approve Timesheets.
- **Homebase** ⚠: "keeps a running list of missed shifts, missed clock-outs, and missed breaks".

**Recommend:**
- Each person row shows **Scheduled · Actual · Difference** (hours).
- A **"No clock-in"** list: published shifts in the period, assigned to someone, with `hasPunches` unset and an end before now. Each item has two actions:
  - **Add punch** (8b "Use scheduled times");
  - **Didn't work**: an acknowledgment recorded in the approval snapshot as `noClockInShiftIds`, so the shift isn't asked about again. Nothing changes on the shift.
- Approval needs every such shift settled one way or the other. The PLAN says Step 9 "lists" them, and turning that into a soft gate is a decision (§8 Q7).

---

## 4. Payroll export formats

### 4.1 What every format needs from us

1. An **employee identifier** the provider can match.
2. **Regular and OT hours** per period, or per earning code, with **2 decimals**.
3. The **period dates**.
4. Sometimes a **company code**.

None of the formats below *require* a pay-rate value from us.

### 4.2 Hours precision

- Michigan's minimum is "computed to the nearest tenth of an hour, or other finer measure" (R 408.702(1)(e)).
- ADP RUN's Pay Hours field is `[11.2]` with the example "80.00". "If a number includes a decimal, you must enter the decimal."
- Paychex SPI Hours is "-999.99 to 999.99" ⚠.
- **Recommend:**
  - sum exact milliseconds;
  - convert to hours once per output figure;
  - round **regular** and **OT** each to 2 decimals (half up);
  - set **total = regular + OT**, so every row adds up.
- Never round per punch or per day before summing; the drift adds up. Two decimals is 36-second precision, finer than Michigan's tenth.

### 4.3 Provider by provider

**Generic CSV (default; works for Gusto and QuickBooks Online as-is).**
- One row per person per period: `Payroll ID, First name, Last name, Period start, Period end, Regular hours, Overtime hours, Total hours`.
- Dates are `YYYY-MM-DD` and hours have 2 decimals.
- **More options:**
  - "One row per home" adds a `Home` column, so a person who worked at two homes gets two rows. Each home's regular/OT share comes from the chronological count (§1.3).
  - "One row per day" gives a detail file: `Date, Home, Clock in, Clock out, Hours`, plus labels.

**Gusto**
- Smart Import accepts ".csv, .xls, .xlsx, and .numbers". "There's no need to reformat your spreadsheet—we'll automatically match all your columns and rows to the payroll". You then "match team members" (Run payroll with Smart Import).
- For employees who earn overtime you can add "a 'workweeks' column … with each week's date range" "to allocate pay to the correct workweek for Regular Rate of Pay (RRP) calculations". Without it the file is "one pay-period total" (Upload employees hours and earnings).
- **Limitation:** "Smart Import cannot import hours yet for an employee who has more than one work location in the pay period". Those employees are entered by hand. ⚠ Whether Precious AFC's homes are separate Gusto work locations is unknown → ask (§9).
- **Exact template headers: ⚠ unverified.** The template is downloadable only inside Gusto ("Download the CSV template"). A third-party guide (Caresmartz ⚠) maps to `Regular_hours`, `Overtime_hours`, `Double_overtime_hours`.
- **Preset:** the generic CSV plus an optional `Workweek` column (one row per person per workweek part) behind More options.
- **ID needed:** no. Matching is by name, confirmed in Gusto.

**QuickBooks Online Payroll**
- "Intuit Intelligence" imports a CSV or Excel file of "hours and pay for employees on one pay schedule", as "totals for the pay period or by day".
- It matches employees and may ask you to confirm a name match. It "skips data for employees whose profiles aren't finished". It handles regular and overtime hours.
- US only, **QuickBooks Workforce Premium or Elite**, rolling out gradually (Intuit article L4V0J4kCn, updated Oct 23, 2026).
- **No fixed columns** are documented.
- **Preset:** the generic CSV.
- **ID needed:** no.
- ⚠ unverified: QuickBooks Desktop Payroll and lower QBO tiers. Other routes (QuickBooks Time, IIF) weren't researched.

**ADP RUN (Time Sheet Import)** — ADP's own guide, *Time Sheet Import and RUN Powered by ADP* (© 2012–2018; downloaded and text-extracted):
- Must be enabled: "Time Sheet Import must be selected on the Company > … page". A .csv, comma delimited, "data for only one pay frequency", active employees only.
- **"The file must include rate codes only, not rate values."**
- **Row 1** is the file identifier `##GENERIC## V1.0`. **Row 2** is the column titles. **Row 3+** are data.
- Columns, in order: `Company Code` (IID, or Branch Code+ADP Code) · `Pay Frequency` (W, B, S, M, Q) · `Pay Period Start` · `Pay Period End` (e.g. 02/14/2012) · `Employee ID` · `Earnings Code` (e.g. REG; codes from the company's Earnings Codes report) · `Pay Hours` (e.g. 80.00) · `Dollars` · `Separate Check` (0) · `Worked In Dept` (optional) · `Rate Code` (BASE, RATE_2…).
- Company code, frequency and period dates "must be the same on every row".
- **One row per employee per earnings code**, so REG and OT are separate rows.
- The employee identifier is either the RUN-assigned **Employee ID** or a **Time Clock ID** you assign in RUN (Employees → Enter EE Time Clock IDs). There is a separate template for each.
- The guide recommends a filename such as `Biweekly-08172013-08302013.csv`.
- **Preset:** needs an org **company code** + **payroll ID per member** + the org's **REG/OT earnings codes** (default "REG"/"OT"; confirm with ADP). Rate Code is `BASE`. Dollars and Worked In Dept are blank (or the home's department code behind More options).
- **ID needed:** yes.

**ADP Workforce Now (paydata batch, "EPI" file)** — ⚠ third-party descriptions only. ADP's API guides are login-gated.
- 7shifts' export (article 4417520074387, Oct 14, 2026) lists: `Co Code, Batch ID, File #, Employee Name, Temp Dept, Temp Rate, Reg Hours, O/T Hours, Hours 3 Code/Amount, Hours 4 Code/Amount, Earnings 5 Code/Amount`.
- Its filename is `PRcccEPI.csv` (ccc = company code), and employees are matched on the **ADP File Number**.
- With no department or rate, "employees are paid ADP default rates".
- An ADP Marketplace listing ⚠ says Co Code, Batch ID and File # are required in positions 1–3, and "header-based (.csv)" files are accepted.
- **Preset:** company code + batch ID (any short text, e.g. `HOME01`) + **File # per member** + Reg Hours + O/T Hours, one row per employee.
- **ID needed:** yes.
- Confirm the header spelling with ADP before building.

**Paychex Flex (Standard Payroll Import, SPI)** — ⚠ Paychex's own SPI pages (myapps.paychex.com) were found by search but returned 404 when fetched.
- Search excerpts of the SPI spec: "a fixed-order file, so all columns must be present and in the correct order"; "a header row containing the names of the columns is not necessary"; Worker ID is column B, "alphanumeric with a maximum length of 10"; Hours is column H, "-999.99 to 999.99".
- 7shifts' Paychex export (4417505170963, Oct 14, 2026) starts `Company ID, Worker ID, Org, Job Number, Pay Component, Rate, Rate Number, Hours, Units, Line Date, Amount, Check Seq Number, …` (followed by many tax-override columns). It notes "Employee Paychex File Numbers must be entered".
- Several vendors say SPI must be switched on by Paychex first (ClockShark ⚠).
- **Preset:** Company ID + **Worker ID per member** + Pay Component (the client's own names for regular and overtime, e.g. "Hourly"/"Overtime", confirmed with Paychex) + Hours. Rate is blank. Line Date gives per-day rows if wanted.
- **ID needed:** yes.
- ⚠ unverified: whether a blank Rate uses the worker's default rate.

**Paylocity** — ⚠ third-party only.
- ClickTime's Paylocity WebPay export uses `Id, Det, detCode, Hours`, with `Det` always `E` (earnings) and "do not rename the column headers or change their order".
- CData's driver documents `EmployeeId, Det, DetCode, Hours, Amount, BeginDate, EndDate`, with the example `'E', 'REG', 40.00`.
- **ID needed:** yes. Not a v1 preset unless Precious AFC uses it.

### 4.4 Which presets work without IDs or rates

| Format | Provider employee ID | Company code | Rates | Rows |
|---|---|---|---|---|
| Generic CSV | optional (`Payroll ID` column blank if unset) | — | no | person × period (More options: × home, × day) |
| Gusto (Smart Import) | **no** (name match) | — | no | person × period, or × workweek |
| QuickBooks Online (Intuit Intelligence) | **no** (name match) | — | no | person × period, or × day |
| ADP RUN | **yes** (Employee ID or Clock ID) | **yes** | no (rate code `BASE`) | person × earnings code |
| ADP WFN | **yes** (File #) | **yes** (+ Batch ID) | no | person |
| Paychex SPI | **yes** (Worker ID) | **yes** (Company ID) | no ⚠ | person × pay component (or × day) |
| Paylocity | **yes** (Id) | — | no | person × earnings code |

**Recommend:**
- `members.payrollId?` (string, ≤15, trimmed; ADP RUN Employee ID allows 15, Paychex Worker ID 10). It is set on the Team page by admins and **never shown to staff in v1**.
- An org-level `payrollSettings` holding `{ provider?, companyCode?, regularCode?, overtimeCode? }`.
- A preset that needs an ID **is disabled while any person in the export lacks one**, with the reason shown: "3 people need a payroll ID for ADP. Add them on the Team page."
- **Build order (judgment):** the generic CSV plus the one preset Precious AFC's provider needs. The others follow when someone needs them. Gusto and QuickBooks Online need nothing beyond the generic file.

### 4.5 Per day vs per period

- Every provider imports **per-period totals**. QuickBooks Online and Paychex (Line Date) can also take per-day rows, and Gusto can take per-workweek rows.
- Default to **per period**. Per-day goes behind More options as a detail file, which also serves R 408.702(1)(e) audits and inspections.

### 4.6 The printable summary

- Licensing and wage inspectors want prompt access to records:
  - "Electronic records are acceptable as long as the consultant is given prompt access" (LARA AFC TA Manual, R 400.639, quoted in Step 8 research §3.6);
  - payroll records are "open to inspection by the director … at any reasonable time" (MCL 408.479(3)).
- **Recommend:** a print view of one period (`/<slug>/time/timesheets/print?period=…`) styled for paper, which the browser's "Save as PDF" turns into a PDF. No server-side PDF library.
  - It shows the org and period, then each person's regular, OT and total hours, scheduled vs actual, the home breakdown, and "Approved by Ann K. on Jan 2".
  - More options adds a per-day page per person.
- No resident data appears anywhere in it.

---

## 5. Record retention and LARA

### 5.1 What the law requires (detail in Step 8 research §3.2–3.6)

- **FLSA:**
  - payroll records "preserve for at least 3 years" (516.5(a));
  - time cards with daily start/stop times, "at least 2 years" (516.6(a)(1));
  - required items include "Hours worked each workday and total hours worked each workweek" (516.2(a)(7)).
  - Fact Sheet #33 restates this for group homes: "Employers are required to maintain accurate payroll and daily and weekly time records", time records 2 years, payroll 3 years.
- **8-and-80 users (if ever):** also the "Time of day and day of week on which the employee's 14-day work period begins", "Hours worked each workday and total hours worked each 14-day work period", the overtime paid, and a copy or memo of the agreement (516.23).
- **Michigan:**
  - "total hours worked in each pay period", kept "not less than 3 years" (MCL 408.479(1), (3));
  - daily start/end and daily totals, pay period totals, work period totals when they differ, kept 3 years (R 408.702(1)(e)–(g), (4)).
- **LARA AFC:** "maintain for 90 days a daily work schedule and assignments that includes … (c) Hours or shifts worked … (e) Scheduling changes when made" (R 400.639(3), TA Manual 10/2026). The published shifts plus punches already cover this. Step 9 adds nothing LARA-specific.

### 5.2 What this means for Step 9

- Approved timesheets are payroll records: **keep them at least 3 years and never delete them.** Retention beyond that is the audit log's six-year window, so the simplest rule is "never deleted", like punches.
- They must survive member deactivation and home archiving, since they only reference ids.

### 5.3 Snapshot vs recompute

**Recompute-only is fragile.** An approved period's figures could silently change later if any of these change:
- a punch edit (blocked by the lock, but a bug or a reopen elsewhere could slip through);
- the pay period or workweek settings (§1.4);
- `payrollTimezone`;
- the rounding or overtime code itself.

7shifts saves "a snapshot … each time a pay period closes" (Timesheet History, 35159783919635).

**Recommend: an immutable snapshot per member per period at approval.** It holds:
- the period dates and zone, the workweek start, and a `rules` tag (`"weekly40-v1"`);
- totals in **milliseconds** (exact), with the 2-decimal figures derived at export:
  - `{ regularMs, overtimeMs, totalMs, scheduledMs }`;
  - `byWeek[{ weekStart, regularMs, overtimeMs }]`;
  - `byHome[{ homeId, regularMs, overtimeMs }]`;
  - `byDay[{ date, homeId, ms }]`;
- the punch ids it counted, each with its edit count, so a later mismatch can be detected and shown ("Changed since approval");
- `noClockInShiftIds` (§3.5), `approvedBy` and `approvedAt`.

**Unapproved periods are computed live.** Exports of an approved period read the snapshot, so a re-export always matches what was approved.

---

## 6. Data model on Convex

### 6.1 A `payPeriods` table vs computing on the fly

- **Compute on the fly (recommend).** Periods are a pure function of the settings history (§1.4) and a date. A pure `lib/payPeriods.ts` exposes `periodContaining(date, settings)`, `previousPeriod`, `nextPeriod` and `workweeksTouching(period)`, all tested with the §2.6 vectors and shared with the UI.
- **Why not a table:**
  - a table would need a cron to create rows, and a backfill when settings change;
  - it would need an "is this row still right?" check against those settings;
  - the only per-period *state* is approval, and that lives on the per-member snapshot.
- Whole-period status ("3 of 12 approved", "Exported Jan 2") is derived from the snapshots plus an export audit row.

### 6.2 The approval snapshot table (refines PLAN §6 `timesheets`)

```
timesheets: orgId, memberId, periodStart ("YYYY-MM-DD"), periodEnd, version (1, 2, …),
            status: "approved" | "reopened",
            snapshot: { … §5.3 … },
            approvedBy, approvedAt, reopenedBy?, reopenedAt?
  indexes: by_orgId_and_periodStart          (the period page: every member's row, ≤ ~60)
           by_memberId_and_periodStart       (the punch-edit lock check; "My hours" shows "Approved")
```

- **One live row per member per period** (status `approved`). Reopening patches the row to `reopened`, and re-approving inserts `version + 1`. History is kept and never deleted.
- **The lock check (Step 8 edit paths):** take the punch's local date in the payroll zone, find `periodContaining(date)`, then read `by_memberId_and_periodStart.eq(memberId).eq(periodStart)` and look for an `approved` row. That is one read per edit. If an edit moves a punch's times, check both the old and the new period.
- Size: `byDay` is ≤ 31 × homes entries, and punch ids are ≤ a few hundred. Both are far under the 8,192-element and 1 MiB document limits (guidelines line 16).

### 6.3 Bounded reads at ~50 staff and ~1,500 punches a period

- **The period page query:**
  1. `punches.by_orgId_and_clockInAt` from `firstWorkweekStart − PUNCH_LOOKBACK_MS` (5 days, so cross-boundary punches are caught) to `periodEnd`. A twice-a-month period plus up to 6 days of the earlier week plus the look-back is ~27 days, roughly 2,600 punches at Precious-scale-×-10.
  2. `shifts.by_orgId_and_startsAt` (published, for scheduled hours and the no-clock-in list) over the same range, ~1,500.
  3. The snapshots (≤ 60), the open/review/fix counts from the Step 8 indexes, and the members.
  - That is well under the per-function limits of 32,000 documents scanned, 16 MiB read and 4,096 index ranges (docs.convex.dev/production/state/limits).
  - Punches carry `edits[]` (≤ 21 entries). Even at ~1 KB each, 2,600 punches is ~2.6 MB.
- **Bound it anyway:** `.take(5000)` with a `truncated` flag that disables approval ("Too many punches to check at once. Contact support"), the same pattern as `punches.list`.
- **Reactivity:** the page re-runs on any punch write in the org during that range. That is fine at this size. If it isn't, a per-member detail query serves the drill-down and the list uses per-member totals.
- **Approve all** is one mutation that recomputes each member from the same reads and writes ≤ 60 snapshots + ≤ 60 audit rows, far under the 16,000-write limit. It carries the confirmed count from the preview ("Approve 12 people?"), and a stale count → `CONFLICT`, the publish/copy-week pattern (PLAN §11 Dec 21–22).
- **Clock rule:** "Do not read the wall clock in a query" (guidelines line 90). The page takes `now` from the client, both for "period has ended" and for "shift has ended" in the no-clock-in list. Approve re-checks with `Date.now()` in the mutation.

### 6.4 CSV: action + storage, or query + client?

- **Recommend: a mutation that returns the rows, with the client building the file.**
  - `timesheets.exportRows` (adminMutation `{ periodStart, format }`) reads the **approved snapshots**, writes one audit row (`timesheets.export`, format, member count; this is what powers "You downloaded this on Jan 2"), and returns plain rows.
  - The browser builds the CSV text and downloads it as a Blob.
  - A query couldn't write the audit row.
- **Why not an action + file storage:**
  - the file would sit in `_storage`, which means a retention and cleanup job and a signed URL that could leak;
  - the data is already bounded and in memory;
  - an action adds a `runQuery`/`runMutation` hop and the race guidelines line 27 warns about.
- **Export only approved periods by default.** More options offers "Download a draft (not approved)" for checking. It is labelled DRAFT in the filename and the first column.
- **CSV injection:** names come from users. Prefix any cell starting with `=`, `+`, `-` or `@` with `'` (judgment; OWASP CSV-injection guidance, not fetched).

### 6.5 Reopening an approved period

- `timesheets.reopen` (adminMutation `{ memberId, periodStart, note }`). It refuses if the row isn't `approved`. It patches the row to `reopened` and audits it with `hasNote` (the note itself goes only on the row, admins only, like punch notes).
- **Cross-period effect:** an edit in a reopened period can change the *next* period's overtime split (§1.3).
  - **Recommend:** reopening is refused while the member's **next** period is approved ("Reopen Jan 16–31 first"), so later snapshots never go stale.
  - Deputy only warns ("may need recalculating"). We can afford to be strict at this scale.
- Reopen notices: none to staff (the hours aren't final). When it is re-approved, the staff member gets an in-app "Your hours for Jan 1–15 were updated" if the totals changed.

---

## 7. Simple-first UX

**One page: Time → Timesheets** (admins; `/<slug>/time/timesheets`), opening on **the most recent period that has ended and isn't fully approved**, else the current one. Prev/next arrows step through periods.

- **Header:** "Jan 1 – 15, 2027 · Twice a month". A status line, always in words:
  - "Ready to approve";
  - "3 things to fix first";
  - "Approved · Downloaded Jan 2";
  - "In progress · ends Fri".
- **Blockers card** (only when there are any), each line with its action:
  - "2 people are still clocked in → Set clock-out";
  - "1 clock-out to check";
  - "1 hours fix waiting" (these open the Requests inbox groups from Step 8);
  - "4 shifts with no clock-in → Review" (a sheet: each shift with **Add punch** / **Didn't work**).
- **Person rows** (sorted by name, all homes):
  - "Jane Doe · 86.50 h · **6.50 OT** · Sched 80.00 · +6.50";
  - labels as text: Late ×2, Unscheduled ×1, Edited ×1, Not approved / Approved;
  - an amber "Needs attention" tag when the person has a blocker;
  - tapping a row opens the person's period: days, punches, scheduled vs actual, and Step 8 edit actions while unlocked.
  - Each clean row has its own **Approve**.
- **Primary button: "Approve all"**:
  - **disabled with the reasons listed above it** while anything blocks ("Fix 3 things first");
  - enabled → preview "Approve 12 people's hours for Jan 1–15?" → done → the button becomes **"Download for payroll"**.
- **"Download CSV":** one button, using the format chosen in settings (default generic). The first time, the button reads "Download CSV". If a preset needs IDs that are missing, it says so.
- **Print:** a secondary "Print summary".
- **More options (on the page):**
  - choose another format for this download (Generic, ADP RUN, ADP Workforce Now, Paychex, Gusto workweeks);
  - "One row per home"; "One row per day";
  - "Download a draft (not approved)";
  - per person: **Reopen** (with note);
  - "Show voided punches".
- **Settings → Payroll** (admins):
  - "Pay period: Twice a month (1st–15th, 16th–end)";
  - "Workweek starts: Sunday" (with the overtime warning);
  - "Payroll provider: Generic CSV" (choosing ADP or Paychex reveals Company code and the REG/OT codes).
  - More options: the every-2-weeks anchor date, and the payroll time zone (only when homes have different zones).
- **Team page:** a "Payroll ID" field in the member dialog, behind More options unless the chosen provider needs IDs (then shown, with a count of who's missing one).
- **Staff (My hours, Step 8):** the period total and "Approved" once approved; "Overtime 6.50 h" when there is any. No approve or sign-off buttons in v1.
- **Words, not colour alone** (PLAN §7): every amber or green state carries text.

---

## 8. Decisions for Baba (each with a recommended default)

1. **Pay period options?** *Default: weekly, every 2 weeks, twice a month (1st–15th / 16th–end), monthly.* Precious AFC is set to twice a month. Custom split days → Later.
2. **Changing the pay period?** *Default: it applies from the next period. A short transition period fills any gap, and it can't change an approved period.*
3. **Overtime rule?** *Default: hours over 40 in each 7-day workweek, always, counted chronologically across pay periods.* No 8-and-80 in v1: the floating-staff rule, Michigan's public-employer-only wording and twice-a-month pay all stand in the way. Ask a lawyer and the payroll provider.
4. **Workweek start day?** *Default: keep the existing org setting (Sunday).* Changes apply only after every approved period, with an overtime warning.
5. **Overnight shifts?** *Default: split hours at midnight, so each hour lands in the day, week and pay period it was worked.* The punch shows in both periods, marked "continues".
6. **Wages or rates in the app?** *Default: no. Hours only, as regular and OT per person.* A per-home split sits behind More options, for payroll to apply different rates.
7. **Shifts with no clock-in?** *Default: listed, and each must be settled ("Add punch" or "Didn't work") before approving.* Open punches, clock-outs to check and pending fixes also block approval (already decided).
8. **Approve per person or the whole period?** *Default: both.* Each clean person can be approved alone, and "Approve all" is enabled once nothing blocks.
9. **What approval locks?** *Default: that person's punches in that period.* Changes need **Reopen** (admin, with a note, audited). You can't reopen a period while the next one is approved.
10. **Staff sign-off?** *Default: none in v1.* Staff see their hours and can ask for a fix. "Confirm my hours" → Later.
11. **Approve before the period ends?** *Default: no, only after it ends.* (Connecteam does the same.)
12. **Export formats?** *Default: a generic CSV, which Gusto and QuickBooks Online import as-is. Add the ADP RUN, ADP Workforce Now or Paychex preset that Precious AFC's provider needs first, and the others later.* Plus "Print summary".
13. **Payroll ID?** *Default: an optional per-member "Payroll ID" (admins only), required only by the ADP and Paychex presets.* Plus an org company code and REG/OT codes.
14. **Export only approved hours?** *Default: yes.* A "draft" download sits behind More options, clearly marked.
15. **Rows per person per period, or per day?** *Default: per period.* Per-home and per-day files sit behind More options.
16. **Rounding?** *Default: none until output. Exact time is summed, and regular and OT are each rounded to 2 decimals, with total = regular + OT.*
17. **Keep approved timesheets how long?** *Default: forever (never deleted), as a frozen snapshot.* The law requires 3 years.

---

## 9. Questions for Precious AFC's payroll provider

1. **Who is the provider, and which product?** (ADP RUN or Workforce Now, Paychex Flex, Gusto, QuickBooks Online plan, Paylocity, an accountant?)
2. **How do you want hours sent?** An upload file, or entered by hand from a report? If a file: is Time Sheet Import (ADP) or Standard Payroll Import (Paychex) switched on for the account? Can you send a sample or template file?
3. **How do you identify each employee in the file?** (ADP Employee ID, Clock ID or File #; Paychex Worker ID; name?) What is the company code?
4. **What are your earnings codes** for regular and overtime hours (e.g. REG / OT)?
5. **Do you compute overtime from total hours, or do you want regular and OT already split?** By which workweek: what day and time does Precious AFC's workweek start?
6. **Does Precious AFC use the 8-and-80 (14-day) overtime system** for anyone, with a written agreement? (Our default is overtime after 40 per workweek.)
7. **Are staff paid different rates at different homes,** or for different shifts (e.g. overnight)? If so, do you need hours split by home (department or work location)?
8. **Are the three homes separate work locations, or separate companies/EINs, in your system?** (Gusto can't import hours for someone who worked at more than one location in a period.)
9. **24-hour-plus shifts and sleep time:** does Precious AFC have a sleep-time agreement for any live-in or 24 h+ shift? The app records all punched hours and deducts nothing.
10. **Pay period confirmation:** twice a month, 1st–15th and 16th–end, with paydays on the 1st and 15th? Any plan to change it?
11. **Hours precision:** are 2 decimals OK (e.g. 86.50)?
12. **Paid time off, holidays, sick time (Michigan ESTA):** tracked by you or expected from us? The app records worked hours only.
13. **Corrections after payroll runs:** if hours change after you've processed a period, how do you want to be told (a corrected full file, or just the difference)?

---

## 10. Risks

- **Legal status of overtime:**
  - The Michigan act's 14-day exception reads as public-employer-only, and the act reaches FLSA-covered employers (§2.2). Which of 408.414a / 408.934a governs today wasn't settled here.
  - Lawyer question; none of this is legal advice (PLAN §9).
- **Cross-period overtime:** an edit to an earlier approved period changes the next period's split. The lock plus "reopen the later period first" contains it (§6.5).
- **Settings drift:** changing the pay period, workweek or zone after approvals. Version the settings and freeze snapshots (§1.4, §5.3).
- **Provider formats:**
  - The ADP WFN, Paychex SPI, Paylocity and Gusto header details are ⚠ third-party or unverified.
  - Get a sample file from the provider before building a preset. Build only the one Precious AFC needs.
- **Gusto multi-location limit:** floating staff may need manual entry in Gusto.
- **Sensitive data in exports:** names and hours only. No resident data. Payroll IDs are admin-only. Cells are escaped against CSV injection.
- **Help-center drift:**
  - Vendor details change often, so dates are given in Sources.
  - Homebase's help center isn't fetchable (⚠).
  - The DOL eLaws DST page returned 403 (⚠).

---

## Sources

**Project files:**
- PLAN.md §0, §3 (Steps 8–9), §6, §7, §10, §11 (Dec 21–22 rows)
- `docs/step-8-phase0-research.md` (§3.1–3.6), `docs/step-8-phase0-domain-model.md` (§1, §2.1, §3.1, §3.3, §5.3, §10–12), `docs/step-7-phase0-research.md` (format)
- `convex/schema.ts` (lines 40–89: `orgs.weekStartDay`, `members`)
- `convex/lib/localTime.ts` (`weekStartDate`, `weekBounds`, `startOfLocalDay`, `addLocalDays`, `wallTimeOccurrences`)
- `convex/_generated/ai/guidelines.md` (lines 16, 27, 90, 91, 94)

**Verification:** `vec9.mjs` (session scratchpad, not committed), Node 22, America/Detroit; ADP RUN guide text extracted with `pdftotext`.

**Federal regulations and DOL:**
- 29 CFR Part 778 (GovInfo annual edition, July 1, 2024): https://www.govinfo.gov/content/pkg/CFR-2024-title29-vol3/xml/CFR-2024-title29-vol3-part778.xml (778.103, 778.104, 778.105, 778.107, 778.115, 778.419, 778.601)
- LII eCFR mirror: https://www.law.cornell.edu/cfr/text/29/778.601 · https://www.law.cornell.edu/cfr/text/29/778.302 · https://www.law.cornell.edu/cfr/text/29/778.106 · https://www.law.cornell.edu/cfr/text/29/516.23
- 29 CFR 516.1, 516.2, 516.5, 516.6 (via Step 8 research)
- DOL WHD Field Operations Handbook Ch. 25 (25h00–25h03, 25i00–25i01): https://www.dol.gov/agencies/whd/field-operations-handbook/Chapter-25
- DOL WHD Field Operations Handbook Ch. 12 (12g02): https://www.dol.gov/agencies/whd/field-operations-handbook/Chapter-12
- DOL Fact Sheet #33, Residential Care Facilities (Group Homes), rev. July 2008: https://www.dol.gov/whd/regs/compliance/whdfs33.htm
- DOL Fact Sheet #54, Health Care Industry and Calculating Overtime Pay (⚠ via search): https://www.dol.gov/whd/regs/compliance/whdfs54.htm
- ⚠ via search (403 to fetch): DOL eLaws Hours Worked Advisor, DST, https://webapps.dol.gov/elaws/whd/flsa/hoursworked/screenEr11.asp; 2011 DST opinion letter as summarized by SHRM, https://www.shrm.org/resourcesandtools/hr-topics/compensation/pages/4-wage-and-hour-problems-as-daylight-saving-time-ends.aspx

**Michigan:**
- MCL 408.472 (pay frequency): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-472
- MCL 408.934a (overtime; subsection (3) public employers; history note on *Mothering Justice*): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-934a
- MCL 408.940 (FLSA-covered employers): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-940
- MCL 408.414a (2014 PA 138): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-414a
- MCL 408.479 (records, 3 years; via Step 8 research)
- Mich Admin Code R 408.702: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-408-702
- LARA AFC Technical Assistance Manual, rev. Oct 7, 2026 (R 400.633, R 400.639; via Step 7/8 research): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf

**When I Work** (fetched):
- https://help.wheniwork.com/articles/setting-pay-period-length-computer/ (Feb 3, 2023)
- https://help.wheniwork.com/articles/editing-pay-periods-computer/ (Mar 11, 2026)
- https://help.wheniwork.com/articles/close-and-export-payroll/ (Apr 13, 2026)
- https://help.wheniwork.com/articles/reviewing-users-time-sheets-computer/ (Mar 25, 2026)

**7shifts** (fetched via the public Help Center API; pages at kb.7shifts.com/hc/en-us/articles/<id>):
- 21915122348947 *How to change your pay schedule frequency* (Nov 26, 2026)
- 44787551334931 *Can I Set a Custom Start Date for Monthly Pay Periods?* (Sep 16, 2025)
- 21914651350035 *Why are my pay period dates incorrect?* (Dec 16, 2025)
- 56040593940883 *Troubleshooting overtime discrepancies when schedule weeks don't align with pay periods* (Oct 5, 2026)
- 31656457784083 *How to approve time punches in Time Clocking* (Nov 24, 2026)
- 31656345253011 *How to close timesheets and pay periods in Time Clocking* (Dec 16, 2026)
- 16350712999187 *Employee approval of time punches* (Aug 17, 2026)
- 35159783919635 *Timesheet History: Historical Labor Data Snapshots* (Apr 25, 2025)
- 4417520074387 *ADP Workforce Now (US) Payroll Export* (Oct 14, 2026)
- 4417505170963 *Paychex Payroll Export* (Oct 14, 2026)
- 4417519669267 *Gusto Payroll Integration* (Aug 3, 2026)

**Deputy** (fetched via the public Help Center API; pages at help.deputy.com/hc/en-au/articles/<id>):
- 4755132463631 *Enterprise – Pay Periods* (Jul 16, 2026)
- 10064303243279 *Pay rule calculation type – Period overtime* (Aug 31, 2026)
- 17528765586319 *Review, edit and approve timesheets* (Sep 25, 2026)
- 17663269015695 *Changing an approved timesheet* (Sep 21, 2026)
- 4973093941007 *Timesheet auto-approval settings* (Nov 17, 2026)
- 13711824323471 *Using timesheet attestation (Beta)* (Sep 21, 2026)

**Connecteam** (fetched):
- https://help.connecteam.com/en/articles/4979194-how-to-set-your-payroll-cycle-and-payroll-reminders (Nov 3, 2026)
- https://help.connecteam.com/en/articles/5439640-approving-employee-timesheets-for-payroll (Nov 3, 2026)
- ⚠ via search: https://help.connecteam.com/en/articles/9545686-troubleshooting-errors-in-timesheet-approval

**Sling** (fetched): https://support.toasttab.com/en/article/Sling-by-Toast-Timesheets (Sep 11, 2026)

**Homebase** (⚠ marketing pages and search excerpts; the help center isn't fetchable):
- https://joinhomebase.com/blog/new-homebase-timesheet-approvals/
- https://www.joinhomebase.com/blog/semi-monthly-pay (via search)

**Payroll providers:**
- ADP, *Time Sheet Import and RUN Powered by ADP* (© 2012–2018; downloaded, text-extracted): https://support.adp.com/adp_payroll/content/hybrid/@runcomplete/doc/pdf/GTS_payroll_guide.pdf
- ⚠ ADP Marketplace, Automated Paydata Integration for ADP Workforce Now: https://apps.adp.com/en-US/apps/372723/automated-paydata-integration-for-adp-workforce-now/features
- Gusto (fetched): https://support.gusto.com/article/999914471000000/Run-payroll-with-Smart-Import · https://support.gusto.com/payroll/payroll-settings/CSV-Upload/999913061/Upload-employees-hours-and-earnings-to-payroll.htm · https://support.gusto.com/article/999914471000000/Run-payroll-with-CSV-upload
- ⚠ Caresmartz Gusto mapping: https://www.intercom.help/caresmartz/en/articles/12961040-payroll-gusto
- QuickBooks (fetched): https://quickbooks.intuit.com/learn-support/en-us/help-article/run-payroll/import-payroll-hours-spreadsheet/L4V0J4kCn_US_en_US (Oct 23, 2026)
- ⚠ Paychex SPI (search excerpts; the pages 404 to fetch): https://myapps.paychex.com/pngHelp_static/helpHtml/SPI_Specification_Sheet.htm · https://myapps.paychex.com/pngHelp_static/helpHtml/Standard_Payroll_Import_Overview.htm · ClockShark https://help.clockshark.com/how-to-use-the-paychex-integration
- ⚠ Paylocity (third-party): https://support.clicktime.com/hc/en-us/articles/41025186225549-Paylocity-Webpay-Payroll-Export · https://cdn.cdata.com/help/KPN/py/pg_table-inputtimeentry.htm

**Convex:**
- https://docs.convex.dev/production/state/limits
- `convex/_generated/ai/guidelines.md`
