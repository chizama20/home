# Step 8 — Phase 0 Research
## Time clock: product patterns, location/identity checks, federal and Michigan rules, Convex data model, UI, decisions

**Written:** 2026-12-22
**Purpose:** Primary-source findings that backend-demon and frontend-god can build Step 8 from. Step 8 has three parts (PLAN §3):
- staff clock in and out from the staff Dash, tied to the current shift;
- a clock-in window around shift start (minutes TBD);
- missed clock-outs get flagged, and admins edit punches with a required note (audited).

Step 9 (timesheets: punches → hours per pay period, CSV export) consumes what Step 8 stores, so this doc also notes Step 9 constraints wherever they affect the Step 8 model.

**How sources are marked:**
- Sources are first-party help centers (fetched directly, or through each vendor's public Zendesk Help Center API, which returns the article body), statute and regulation text, LARA's own Technical Assistance Manual, W3C/MDN, official Convex docs, and project code.
- Federal regulations come from the **GovInfo annual CFR edition (July 1, 2024)**, because eCFR redirected the fetch to a bot check. Parts 516, 778 and 785 are long-stable. ⏱ Recheck eCFR before quoting them in anything legal.
- **⚠** means a search-engine excerpt only, not a fetched page.
- **⚠ unverified** means I couldn't confirm the claim.
- **Judgment**, marked as such, is my reading, not legal advice (PLAN §9: legal questions go to a lawyer).
- The DST vectors in §4.7 were **computed by running code** (Node 22, `Intl.DateTimeFormat`, the same approach as `convex/lib/localTime.ts`).

---

## 0. Project context this builds on

- **PLAN §3 Step 8:** "Clock in/out from the staff Dash, tied to the current shift · Clock-in window around shift start (minutes TBD) · Cron flags missed clock-outs; admin edits punches with a required note (audited)."
- **PLAN §3 Step 9:** "Punches → hours per pay period; admin reviews, fixes, approves · CSV export for payroll (confirm hours-only is what Precious AFC's payroll wants)."
- **PLAN §6 punches row** (a placeholder from before Phase 0): `orgId, homeId, memberId, shiftId?, clockInAt, clockOutAt?, editedBy?, editNote?` · `by_memberId_and_clockInAt`, `by_orgId_and_clockInAt`, `by_shiftId`.
- **PLAN §6 rules:**
  - time is stored as UTC ms;
  - the home's IANA zone decides "what day is it here", including pay periods;
  - soft delete only;
  - every org-data write is audited, append-only, with six-year retention;
  - every list is bounded and uses an index.
- **PLAN §7:** green means "done/clocked in" and amber means "warning/late". Dash for staff is "next shift, clock in"; for admins it is "who's on". Homebase behaviours to copy: "Who's working now is one glance from Dash", "**Clock in is the biggest button during a shift**", "Timesheets show scheduled vs actual, edits tracked".
- **PLAN §10 open questions:** "GPS check on clock-in? *(default: none)*" · "Clock-in window length?" · "Pay periods: weekly, biweekly, semimonthly?"
- **PLAN §11 (Dec 21–22):**
  - **Simple-first rule** (Dec 21): "easy and convincing by default: fewest fields/decisions, sensible defaults, with the complex case still possible behind progressive disclosure ('More options'); never remove the advanced path."
  - **Maximum shift length is 4 days**, measured as "ends no later than the same wall time 4 local days later". The overlap look-back is 5 days (Dec 21).
  - **No resident data or PHI in email, ever** (Dec 20). Shift notes carry a "no resident information" hint and are never emailed (Dec 21). Free text is never copied into audit rows (`hasNote` only; `convex/lib/shifts.ts` `shiftSnapshot`).
  - **Notifications:**
    - rows hold ids, dates and instants only, and text is rendered at read time;
    - email goes to verified addresses only, while the member is active and the org approved;
    - rate limits: 20/h per person, 300/h per org (Dec 22).
  - Admins may edit or delete started and past shifts (audited); staff can't claim or drop once a shift starts (Dec 21).
  - Week start is an org setting, default Sunday, "match Precious AFC's pay period" (Dec 21). `orgs.weekStartDay` already exists, and its schema comment says "Step 9 pay periods reuse it" (`convex/schema.ts:52-54`).
  - Wages are not stored (§11, undated).
  - One admin **Requests inbox** for shift claims/drops and time off (Dec 22; `convex/requests.ts`).
- **PLAN §12 (Step 6):** "Shift `remove` is a hard delete: Step 8 punches must refuse deleting a shift with punches, or switch to soft delete."
- **Code as it stands:**
  - `convex/shifts.ts:462-482`: `remove` calls `ctx.db.delete` and audits `shifts.remove`.
  - `convex/lib/shifts.ts`: `findOverlappingShift` reads ≤ 4 rows using `SHIFT_LOOKBACK_MS`. `unassignShift` and `openUpcomingShiftsOf` turn shifts that haven't started into open shifts (deactivation, drop approval, time-off approval). `assertNoUpcomingShifts` blocks archiving a home.
  - `convex/crons.ts` has one hourly job (Resend cleanup).
  - **Precedent for timed state changes:** `shiftRequests.expire` is scheduled with `ctx.scheduler.runAt(shift.startsAt, …)` (`convex/shiftRequests.ts:163`), and `timeOff.expire` with `runAt(span.endsAt, …)` (`convex/timeOff.ts:228`). Each re-checks state when it runs (`convex/shiftRequests.ts:288-295`).
  - `convex/lib/audit.ts`: `AuditAction` is a closed union, so Step 8 adds its own `punches.*` actions.
  - `notifications` is a union of per-kind objects. The 7b time-off kinds store only `timeOffId` and render from the row, because "time-off rows are never deleted" (`convex/schema.ts:299-325`).
  - Index ordering: the project already relies on unset fields sorting before set ones, e.g. `eq("readAt", undefined)` selects unread notifications, and on `shiftRequests.by_requesterId_and_decidedAt` "pending ones (decidedAt unset) sort before them all" (`convex/schema.ts:231-233, 331`).

---

## 1. How the products model the time clock

### 1.1 Clock-in windows and unscheduled clock-ins

| | Early clock-in | Late clock-in | Clock in with no shift |
|---|---|---|---|
| **When I Work** | Account-wide menu: **0, 5, 15 or 30 minutes before a shift, or "Anytime"**. "By default, users can clock in no more than 15 minutes early for their shifts." Managers and admins can clock anyone in at any time. | Not restricted. Late clock-ins raise attendance notices ("let you know when users clock in late, forget to clock out"). | Only with "Anytime": "You allow people to clock in at any time; they do not need to have scheduled shifts." The clock-in article says "Your employer has the option to prevent you from clocking in when you're not scheduled." Staff then pick a position and maybe a job site. |
| **Sling** | "To allow early clock-in, define a grace period in minutes". If early clock-in is disabled, staff see an error. | Recorded "automatically … in the attendance report" (Business plan, lateness threshold) | "Premium and Business accounts can allow employees to clock in without a scheduled shift." Preventing it is the default. Staff choose a location and position from their profile. |
| **7shifts** | A "grace period" around the scheduled start. Punches inside it can be auto-approved ("With a 5-minute Grace Period … between 9:55 am and 10:05 am will have their punch auto-approved"). ⚠ The setup guide lists "Prevent early punch-in". | "Auto shift flags: Shifts will be automatically flagged as late or no-show", with a "Late Tolerance" in minutes | Allowed in 7punches. "Schedule Enforcement" (POS only, may need an upgrade) blocks unscheduled punches "unless a manager provides an override". Enforced breaks don't apply "if the employee is punched in without a scheduled shift". |
| **Deputy** | Handled by rounding, not blocking: "Round start time of timesheets to scheduled if it is earlier". | Late report and "Late To Clock On > Send Notification" | Allowed. Unscheduled timesheets exist; there is a separate article on capturing consent for unscheduled shifts. |
| **Connecteam** | "Users can clock in up to X minutes before their assigned shift starts" | Not covered | A choice: "users can clock in and out only if they have a scheduled shift" or "users can clock in at any time, even if they do not have a scheduled shift". |
| **Homebase** | "On the Plus plan and above, you can turn on early clock-in prevention". It also covers returning early from a break. | Not stated | Not addressed on the page. It offers "See scheduled vs. actual hours at a glance". |

**Takeaways.**
1. **The window is about early clock-ins only.** Everyone limits how early. Nobody blocks a late clock-in: lateness is *recorded and flagged*, because blocking it would lose real hours worked.
2. **15 minutes is the common default** (When I Work's stated default; Sling/7shifts/Connecteam make it a number the admin sets).
3. **Unscheduled clock-ins:** some products allow them by default (When I Work "Anytime", Connecteam, Toast-side Sling) and some block them (Sling-native, 7shifts with POS enforcement). Where they are allowed, the person **picks a location** and the punch carries no shift.

### 1.2 Breaks

| | Model |
|---|---|
| **When I Work** | A master toggle, then "Let Users Record Unpaid Breaks" (Take Break button), "Automatically Deduct Scheduled Breaks", and clock-out questions about paid rest and unpaid meal breaks. At clock-out staff "may be prompted to confirm you took your breaks and provide a reason if you did not". |
| **Sling** | "Start break / End break" from the Dashboard, multiple times per shift. ⚠ Automated break rules add breaks to shifts, "but … Employees will still need to start and end their breaks using the time clock". |
| **7shifts** | "Allow breaks", with all breaks Paid or Unpaid, or Custom/Enforced (type, length, minimum shift length, enforced). Enforced breaks trigger manager "Break Alerts". |
| **Deputy** | Break rounding exists, but "Deputy recommends against using this feature to round employee break time in the US, as some states do not permit this." Breaks are exempt from geofence. |
| **Homebase** | "On Plus, you can customize break rules, mark breaks as paid or unpaid, get notified about missed breaks, and let employees waive meal breaks where your state allows it." |

**Takeaway:** break tracking is **opt-in everywhere** and exists mainly for state meal/rest-break laws (California is the driver: 7shifts and Deputy ship California-specific rule sets). Michigan has none for adults (§3.2).

### 1.3 Missed clock-outs

| | Behaviour |
|---|---|
| **Sling** | "Auto clock-out **24 hours after the end of the scheduled shift** is enabled by default", configurable, and based on the scheduled end time. (Toast's own clock instead uses a 4:00 am local cut-off.) |
| **Deputy** | "after **23 hours** Deputy will automatically end a scheduled shift and **round the time to the scheduled finish time**". Unscheduled shifts are "revised back to end 1 hour after the clock on time" (⚠ the 1-hour rule is a search excerpt). The person can still clock off later and "if permitted … amend the end time". A "Late to Clock Off" notification reminds them. |
| **7shifts** | No silent fix. A punch with no clock-out **defaults its duration to midnight UTC** ("this may appear as … 7:00 PM Central Time"), which "can result in an overpayment" if payroll runs first. Admins get "punch-out alerts" and are told to review before payroll. ⚠ The setup guide lists "Auto punch-out" for unclosed punches. |
| **Connecteam** | Auto clock-out after N hours from clock-in, or "X minutes after their shift ends". Overnight counts from clock-in. Auto-clocked shifts show "a red exclamation point". The admin then asks the employee or edits. |
| **Homebase** | "Homebase **flags missed punches before payroll** so you can fix them", plus clock-out reminders and auto clock-out at shift end on Plus+. |
| **When I Work** | Attendance notices flag users who "forget to clock out". ⚠ unverified: whether it auto clocks out. |

**Takeaways.**
1. Every product **flags** the punch: a red mark, an alert, or "needs review".
2. Auto clock-out invents an end time: the scheduled end (Sling, Deputy, Homebase) or an arbitrary one (7shifts' midnight UTC). Each invented end is a guess that can under- or over-pay.
3. The safe pattern is **remind → flag → a human sets the real end time**. §3.1 explains why that matters for AFC.

### 1.4 Manager edits, audit trail, employee corrections

| | Who edits | History | Employee side |
|---|---|---|---|
| **When I Work** | Managers/admins (supervisors: same schedule). An optional setting lets employees edit their own timesheets. | "View the history of a particular timesheet entry to see when the entry was created, how it was created, any edits made to the entry, and who made the changes." ⚠ (excerpt) | Self-edit only if the setting is on |
| **7shifts** | Admins and managers with "Can manage time punches". "Any manually adjusted punch will be approved automatically." | **Punch Audit Report**: "the history of modifications made to your employees' punches", including who edited and when, with timestamps "in the timezone of the punch's location". | **Approve or dispute**: "Employees can approve or dispute punches", with a comment; "Disputing a punch resets your manager's approval"; no disputes after the pay period closes. **Employees are notified** whenever a manager edits, adds or deletes a punch. |
| **Deputy** | Supervisor and up; staff may amend their own end time "if permitted" | ⚠ The old "Timesheet history" article is marked "(discontinuing)"; the new timesheet page has a "Where can I find timesheet history?" section | Team members can submit timesheets if allowed |
| **Connecteam** | Admins | Dots show "who made an edit and when". Audit log export. | Employees can edit, delete or add shifts and breaks; "Admins can require approval for these changes". ⚠ A clock-out from outside the geofence prompts an edit request that goes to admins. |
| **Homebase** | "Owners and managers with the right permissions can edit any time card" | Timesheets advertise "edit history" ⚠ (marketing excerpt) | "Employees can't edit their own time cards." |

**Takeaways.**
1. **Who did it and when** is universal. A **required reason** for each edit is not documented by any of the six. PLAN's "required note" goes beyond them, which suits a licensed operator who may have to explain a changed record.
2. **The employee sees edits to their own punches** (7shifts notifies them; Connecteam marks edits visibly).
3. **Correction flows range from none to self-edit.** Homebase has none ("can't edit"). 7shifts has dispute-then-manager-fixes. Connecteam has self-edit with approval. The middle path (the employee asks, the admin decides) fits our existing Requests inbox.

### 1.5 Overnight shifts, DST, rounding, devices

- **Overnight:**
  - Connecteam documents "Overnight Shifts": hours after midnight count toward the start day, and auto clock-out counts from clock-in.
  - 7shifts shows audit timestamps in the location's zone.
  - No product documents DST handling. We handle it by storing instants (§4.7).
- **Rounding** is offered by When I Work ("nearest 5, 6, or 15 minutes"), Sling (5/15 examples), Deputy (including the one-way "round start time … to scheduled if it is earlier") and ⚠ 7shifts. It is optional everywhere and **off unless configured**. §3.3 covers the legal limits.
- **Devices:**
  - Every product offers both **personal device** and **shared terminal/kiosk**: When I Work terminals, 7shifts "stationary tablet" vs "Mobile Punch", the Deputy Kiosk for iPad / Web Time Clock, Connecteam "Kiosk Only", and Homebase "with their PIN on a shared tablet".
  - Kiosks use a per-person **PIN** rather than a full sign-in.
  - Geofence and photo apply differently per device (§2).

---

## 2. Location and identity verification

### 2.1 What the products do

| | GPS geofence | Other |
|---|---|---|
| **When I Work** | Clock-in and clock-out toggles, "default radius is 100 meters. The minimum radius allowed is 100 meters." It doesn't apply to terminals. | IP/address restriction ("specific physical address or IP address"). Photo clock-in only on the iOS terminal. |
| **Sling** | "A GPS radius needs a street address, with a minimum of 100 meters or 330 feet". Location is checked only at clock-in and clock-out. | **IP restriction** to a Wi-Fi network |
| **7shifts** | Account-wide, roughly **25–500 m**. Needs Mobile Punch. "there may be a small margin of error where GSP [sic] signals can be distorted". The terminal is exempt. | "Buddy Punch Prevention": a photo at every punch. The vendor "cannot guarantee full compatibility for device-specific features like the Camera or Location Services". |
| **Deputy** | Per location. It blocks mobile-app and mobile-web clocking. **Not applied** on a desktop browser, kiosk, web time clock, or breaks. "Deputy does not track any user's location outside the clocking on and clocking off action". | "Clocking far away from location": an alert-only alternative to blocking. Kiosk photo verification. |
| **Connecteam** | Geofence; ⚠ an optional auto clock-out when someone leaves the fence | Kiosk-only mode |
| **Homebase** | "alerts when clocking in outside the geofence" (Essentials+); ⚠ radius options 150 ft / one block / five blocks | Photo "on a shared tablet, computer, or POS device"; "Photo capture isn't available when employees clock in from their own phones". |

**Takeaways.**
1. **Location is captured only at the punch** (Deputy and Sling say so explicitly), never tracked in between.
2. **Typical minimum radii (100 m for When I Work and Sling) are larger than a residential lot.** A geofence around a group home admits the street and the neighbours, so it stops "clocked in from home across town", not "clocked in from the driveway".
3. **Alert instead of block** is a recognised middle ground (Deputy "far away" alerts, Homebase alerts).
4. **Photo is a kiosk feature.** Homebase excludes personal phones.

### 2.2 Browser Geolocation API limits (mobile web / PWA)

- **HTTPS only:** "available only in secure contexts (HTTPS)" (MDN).
- **Permission prompt:** "users must grant explicit permission via a prompt … The lifetime of a granted permission depends on the user agent, and may be time based, session based, or even permanent" (MDN). Re-prompts are therefore browser-dependent, and a staff member who taps "Don't allow" once is stuck until they find the browser setting. ⚠ unverified: specific iOS standalone-PWA re-prompt behaviour.
- **Foreground only:** "Position updates are exclusively for fully-active visible documents". A one-shot request on a hidden page waits until it is visible (W3C Geolocation, CR Draft 22 Dec 2026). A web app can't check location in the background, which is fine because we only need it at the tap.
- **Accuracy:** `accuracy` is "the 68% confidence level in meters (1 standard deviation)" (W3C). Indoors it is often Wi-Fi/cell based. The browser "will use the best available functionality on the device … (for example, GPS)" (MDN).
- **Not trustworthy:** "no guarantee is given that the API returns the device's actual location" (W3C). The coordinates are **client-supplied mutation arguments**, so anyone can send any lat/long. Judgment: a web geofence is a deterrent, never proof.
- **Privacy duties (W3C privacy considerations):** request "only … when necessary"; "dispose of location information once that task is completed" unless the user allows retention; "clearly and conspicuously disclose the fact that they are collecting location data."

### 2.3 IP allowlist on Convex

- A Convex mutation's context has `db`, `auth`, `storage`, `scheduler` and nested `runQuery`/`runMutation`. **There is no request object or client IP** (`node_modules/convex/dist/esm-types/server/registration.d.ts`, `GenericMutationCtx`).
- An IP check would need an HTTP action or a Next.js route in front of the mutation, which means a second path for a security-relevant write.
- Group homes are on residential ISPs (dynamic IPs), and staff phones are often on cellular. Judgment: high cost, weak signal. Skip.

### 2.4 What fits v1 in group homes

- **Devices:** staff use their own phones, or a shared house tablet. The home switcher is already per device, keyed by `memberId`, *because* of shared house tablets (PLAN §11, Dec 20).
- **Identity:** the punch is made by the signed-in Convex Auth user. That is as strong as the app's sign-in and better than a kiosk PIN.
  - **The shared-tablet risk** is a previous person still signed in. A clear "Clocking in as **Jane D.** · Not you? Sign out" line on the clock card is the cheap mitigation.
  - **A kiosk mode with PINs** would be a new authentication surface. That is security work in its own right, so it belongs in a later step.
- **Location:** skip it in v1 (PLAN §10 default "none"):
  - it can be spoofed;
  - the permission prompts add friction and failure modes;
  - a 100 m radius doesn't fit a house;
  - it brings privacy obligations (disclosure, retention);
  - the real risk at a three-home operator (staff clocking in from elsewhere) is visible from the schedule anyway: a punch with no shift, or one far from shift start, gets flagged.
- **If location is ever wanted:** the Deputy model, **capture-only at the tap plus an admin alert**, not a block. Store the distance from the home (rounded), not raw coordinates, and drop it after the pay period is approved (W3C disposal guidance). Behind More options in org settings.
- **Photo capture:** no. It needs file storage, consent and retention rules, and it is biometric-adjacent. Homebase itself limits it to shared devices.

---

## 3. Federal and Michigan rules on time records

### 3.1 FLSA: what counts as hours worked

- **Work suffered or permitted counts.** "Work not requested but suffered or permitted is work time … The reason is immaterial." (29 CFR 785.11) "it is the duty of the management to exercise its control and see that the work is not performed if it does not want it to be performed. It cannot sit back and accept the benefits without compensating for them." (785.13)
  - **Implication (judgment):** in an AFC home, staff often can't leave until relief arrives (R 400.633 requires staff on duty, §3.5). An auto clock-out at the scheduled end would record less time than was worked. This is the legal reason to **flag, not auto-close** (§1.3).
- **Early or late punching:**
  - "employees who voluntarily come in before their regular starting time or remain after their closing time, do not have to be paid for such periods provided … that they do not engage in any work. Their early or late clock punching may be disregarded. … major discrepancies should be discouraged since they raise a doubt as to the accuracy of the records" (785.48(a)).
  - Judgment: an early AFC arrival is usually shift handoff, which is work. A short early window plus recording actual times is the honest default.
- **De minimis:** "insubstantial or insignificant periods of time beyond the scheduled working hours, which cannot as a practical administrative matter be precisely recorded … may be disregarded"; this "applies only where there are uncertain and indefinite periods of time involved of a few seconds or minutes" (785.47). A punch clock records exact times, so de minimis rarely helps.
- **Rest breaks** of "5 minutes to about 20 minutes … must be counted as hours worked" (785.18).
- **Meal periods** are unpaid only if bona fide: "The employee must be completely relieved from duty … Ordinarily 30 minutes or more … The employee is not relieved if he is required to perform any duties, whether active or inactive, while eating." (785.19(a))
  - **Implication (judgment):** the only staff member on duty at a home stays responsible for the residents, so they are not "completely relieved". An auto-deducted unpaid meal would be wrong for them. Break deduction is not a v1 feature (§6 Q3).
- **Workweek:**
  - Overtime is computed per workweek: "the employer must total all the hours worked by the employee for him in that workweek" (778.103).
  - "Each workweek stands alone … does not permit averaging" (778.104).
  - A punch from Sat 23:00 to Sun 07:00 at a Sunday-start org splits across two workweeks. **That split is a Step 9 computation over stored instants. Step 8 just stores the instants.**
- **Residential care 14-day period (Step 9 note):** "Section 7(j) … permits a 14-day period to be established for the purpose of computing overtime compensation by an agreement or understanding between an employer engaged in the operation of a hospital or **residential care establishment**", with overtime for hours "in excess of 8 hours in any workday and in excess of 80 hours in such 14-day period" (778.601(a)).
  - ⚠ Whether Precious AFC uses "8 and 80" is a payroll/lawyer question. If it does, Step 9 needs **daily** totals as well as period totals, which a punch model supports.

### 3.2 FLSA recordkeeping (29 CFR 516)

- **Form:** "No particular order or form of records is prescribed … The records may be maintained and preserved on … automatic word or data processing memory provided that adequate projection or viewing equipment is available" (516.1(a)).
- **Required items** (516.2(a)), the ones a time clock feeds:
  - "(5) Time of day and day of week on which the employee's workweek begins". A single notation suffices when everyone's workweek starts at the same time, which is the org's `weekStartDay` plus each home's local midnight.
  - "(7) Hours worked each workday and total hours worked each workweek (… a 'workday' is any fixed period of 24 consecutive hours and a 'workweek' is any fixed and regularly recurring period of 7 consecutive workdays)".
  - Items (6) and (8)–(12) are pay amounts, which we don't store (wages are out of scope; payroll keeps them).
- **Retention:**
  - Payroll records: "preserve for at least 3 years … From the last date of entry" (516.5(a)).
  - "basic time and earning cards or sheets on which are entered the daily starting and stopping time of individual employees": "at least 2 years" (516.6(a)(1)).
- **Access:** keep records "safe and accessible … Where the records are maintained at a central recordkeeping office … made available within 72 hours following notice" (516.7(a)).
- **Implications:**
  - Punches **must never be hard-deleted**. Keep them ≥ 3 years. They are the "daily starting and stopping time" record.
  - The original punch times must survive edits (§4.3).
  - The audit log's six-year retention (PLAN §11, Nov 14) already exceeds this.

### 3.3 Rounding (29 CFR 785.48(b))

- "recording the employees' starting time and stopping time to the nearest 5 minutes, or to the nearest one-tenth or quarter of an hour … will be accepted, provided that it is used in such a manner that it will not result, over a period of time, in failure to compensate the employees properly for all the time they have actually worked."
- **Michigan sets a precision floor:** daily hours must be "computed to the nearest tenth of an hour, or other finer measure" (Mich Admin Code R 408.702(1)(e), §3.4).
- **Judgment:** we store millisecond instants and show minutes, which is a finer measure. Rounding only adds legal exposure. One-way rules such as Deputy's "round start … to scheduled if it is earlier" fail the "will not result … in failure to compensate" test. **Recommend no rounding.** Step 9 exports hours with two decimals, finer than a tenth.

### 3.4 Michigan wage and hour law

- **Payment of Wages and Fringe Benefits Act, MCL 408.479 (Sec. 9):**
  - "(1) An employer shall maintain a record for each employee which indicates the employee's name, address, birth date, occupation or classification …, total basic rate of pay, **total hours worked in each pay period**, total wages paid each pay period …";
  - "(2) … furnish each employee at the time of payment of wages a statement of the hours worked …";
  - "(3) … maintain the records … for not less than 3 years … open to inspection by the director … at any reasonable time".
- **Wage and Hour Division rule, R 408.702** (records under the minimum wage law):
  - "(1) An employer shall keep employment records for each employee showing … (e) **Total daily hours worked, showing the starting and ending times each day, computed to the nearest tenth of an hour, or other finer measure.** (f) Total hours worked in each pay period. (g) Total hours worked in each work period when the work period does not coincide with the pay period."
  - "(4) Records … shall be preserved by the employer for not less than 3 years." (History: 1979 AC; 1981 AACS; 1998-2000 AACS, via LII.)
  - The **Improved Workforce Opportunity Wage Act** (2018 PA 337, as amended 2025 PA 1) sets overtime: "1-1/2 times the regular rate … in excess of 40 hours" (MCL 408.934a(1)). It gives a 3-year claim window (MCL 408.939(1)), and Sec. 6 lets the commissioner promulgate rules (MCL 408.936).
  - ⚠ R 408.702 predates the 2018 act; I didn't confirm whether it has been re-promulgated under it. The substance matches PWFBA Sec. 9.
- **"Starting and ending times each day":** an overnight punch has a start on one day and an end on the next. Step 9 must show both instants in home-local time with dates, and can split daily totals at home-local midnight. That works only because Step 8 stores real instants.
- **Breaks:** "There are no requirements for breaks, meal or rest periods for employees 18 years of age or older. Employees under the age of 18 may not work more than five hours without a documented 30-minute uninterrupted break." (Michigan LEO Wage & Hour FAQ, "Breaks, Meal and Rest Periods", fetched.) The statute for minors is MCL 409.112: "A minor shall not be employed for more than 5 hours continuously without an interval of at least 30 minutes for a meal and rest period."
  - Confirmed: **no adult meal or rest break requirement in Michigan.**
  - Minors on staff would need a documented break. ⚠ AFC direct care staff must generally be 18+ (R 400.639(1)(d) requires "verification of age"; the minimum-age rule itself wasn't checked).
- **Earned Sick Time Act** (MCL 408.963): employees "accrue a minimum of 1 hour of paid earned sick time for every 30 hours worked". Punches will be the hours-worked basis for that accrual if Precious AFC's payroll provider doesn't track it. ⚠ unverified: the ESTA recordkeeping section and its retention period; not needed for Step 8.

### 3.5 Sleep time and 24-hour shifts (29 CFR 785.21–785.23)

- **Under 24 hours, all of it counts:** "An employee who is required to be on duty for less than 24 hours is working even though he is permitted to sleep or engage in other personal activities when not busy … It makes no difference that she is furnished facilities for sleeping." (785.21) DOL FAB 2016-1 (Apr 25, 2016): "No sleep time may be excluded even if the worker sleeps during the shift."
- **24 hours or more, up to 8 hours may be excluded by agreement:**
  - "the employer and the employee may agree to exclude bona fide meal periods and a bona fide regularly scheduled sleeping period of not more than 8 hours from hours worked, provided adequate sleeping facilities are furnished by the employer and the employee can usually enjoy an uninterrupted night's sleep … Where no expressed or implied agreement to the contrary is present, the 8 hours of sleeping time and lunch periods constitute hours worked." (785.22(a))
  - "If the sleeping period is interrupted by a call to duty, the interruption must be counted as hours worked … if the employee cannot get at least 5 hours' sleep during the scheduled period the entire time is working time." (785.22(b))
- **Live-in:** "An employee who resides on his employer's premises on a permanent basis or for extended periods of time is not considered as working all the time he is on the premises … any reasonable agreement of the parties which takes into consideration all of the pertinent facts will be accepted." (785.23)
- **Residential care guidance:** FAB 2016-1 says WHD's position has "long held in the residential care context", citing a June 30, 1988 memo and Opinion Letter FLSA-1120 (June 25, 1990: "private quarters in a homelike environment"). ⚠ The 1988 memo (FLSA-1119, residential care sleep-time conditions) was found only as a search excerpt. Its PDF wouldn't extract.
- **AFC tie-in:** LARA allows sleeping overnight staff "when the staff member remains responsible for resident supervision and is able to respond to resident needs as they arise. Staff must be capable of waking and providing assistance during the night" (AFC TA Manual 10/2026, R 400.633, pp. 39–40).
- **Implications:**
  - A typical overnight (11 PM–7 AM, 8 h) is < 24 h, so **every hour is work time**, asleep or not. No deduction.
  - Only shifts of ≥ 24 h (possible: our max is 4 days) can exclude up to 8 h per 24 h. Even then it requires an agreement, adequate sleeping facilities, a usually uninterrupted night, ≥ 5 h of actual sleep, and interruptions counted as work. Applying that needs per-night interruption records and a legal call.
  - **v1 recommendation (judgment):** record punches only; hours = punch duration; no sleep deduction in the app. If Precious AFC has 24 h+ sleep agreements, Step 9 (or later) adds a per-punch "sleep period + interruptions" record. Until then the export shows full hours and payroll applies any agreement. Lawyer and payroll question (§6 Q8).

### 3.6 Michigan AFC licensing (LARA)

- **Rule set:** the AFC Technical Assistance Manual, **revised 10/7/2026**, quotes the consolidated *Licensing Adult Foster Care Facilities* rules (R 400.6xx). Step 7 research §4 covers its status.
- **R 400.639(3)**, the work schedule: "A licensee shall maintain for 90 days a daily work schedule and assignments that includes all of the following: (a) Names of staff on duty. (b) Job titles. (c) **Hours or shifts worked.** (d) Date of schedule. (e) Scheduling changes when made." (TA Manual p. 52)
  - Note "hours or shifts **worked**". The published schedule plus punches together show what was worked.
  - Punch edits are "scheduling changes" in spirit, so the audit trail matters.
  - Job titles still aren't modelled (Step 7 research §4).
- **R 400.639 Technical Assistance:** "Electronic records are acceptable as long as the consultant is given prompt access to the electronic records." The records "must be made available for review at the facility" (p. 50).
  - **Implication:** an admin must be able to pull up "who worked at Merritt on Dec 3, and when" quickly, at the home, on a phone.
- **R 400.639(2):** staff records (subrule (1): identity, licences, references and so on) are kept "for 2 years after the staff's ending date of employment". Those are personnel files, not time records, but it is another reason **deactivated members' punches stay**.
- **R 400.633**, staffing: "sufficient direct care staff on duty" at all times. "'Floating' or 'roaming' staff … cannot be counted as the required minimum staff for multiple facilities simultaneously" (pp. 39–40).
  - **Implication:** one member must never be clocked in at two homes at once. The one-open-punch-per-member invariant (§4.4) enforces it.
  - A home with **nobody clocked in** while it has a shift running is the real-time coverage signal for the admin's "who's on now" view.
- **No LARA rule on time clocks, punch format or attendance software** was found in the TA manual (searched "time card", "payroll", "attendance", "hours or shifts worked").

---

## 4. Data model on Convex

### 4.1 A punches table vs fields on shifts

| | Fields on `shifts` (`clockInAt?`, `clockOutAt?`) | Separate `punches` table (PLAN §6) |
|---|---|---|
| Unscheduled clock-in | No home for it (it would need a fake shift) | `shiftId` unset |
| Two punches for one shift (left and came back; clock-out by mistake) | Doesn't fit | Natural |
| Shift edited, reassigned or deleted after it was worked | The record of work changes or vanishes with the schedule | The punch survives; scheduled vs actual stays comparable |
| Retention (≥ 3 y, §3.2) vs shift hard delete | Conflicts with `remove` (PLAN §12) | Independent |
| Who's on now / timesheet ranges | Mixed into schedule indexes | Its own indexes |

**Recommendation:** a separate `punches` table, as PLAN §6 already plans. It matches every product's model, where the "timesheet" or "punch" is distinct from the scheduled shift (Deputy: timesheets created "from a scheduled shift" or by clocking; 7shifts: punches vs schedule; Homebase: "scheduled vs. actual").

### 4.2 Suggested shape (refines PLAN §6; the final call belongs to backend-demon and senior-architect)

```
punches: orgId, memberId, homeId,
         shiftId?            — the published shift it was matched to at clock-in; unset = unscheduled
         clockInAt           — server time (Date.now() in the mutation), never the client's
         clockOutAt?         — unset = open (clocked in now)
         clockOutSource?     — "staff" | "staffReported" | "admin"   (how the end time was set; §4.5)
         missedClockOutAt?   — set when the missed-clock-out check flagged it (stays as history)
         edits: [{ at, by: Id<"members">, before: {clockInAt, clockOutAt?, homeId, shiftId?},
                   note (1–200, admin-only, never emailed) }]   — capped, e.g. ≤ 20
         createdBy           — the member themselves, or an admin who added it by hand
         voidedAt?, voidedBy? — "delete" = void, never ctx.db.delete (§3.2)
  indexes:
    by_memberId_and_clockInAt   — clock in/out, one-open check, overlap check, "my hours", per-member timesheet
    by_homeId_and_clockOutAt    — "who's on now": eq(homeId).eq(clockOutAt, undefined)
    by_orgId_and_clockInAt      — org-wide timesheet range for a pay period (Step 9)
    by_shiftId                  — scheduled vs actual; refuse shift delete/reassign (§4.8)
```

- **Server time only.** `Date.now()` is fine in mutations (guidelines:90). A client-sent time would let anyone backdate a punch.
  - Trade-off: a mutation sent offline and replayed later records the **arrival** time. ⚠ unverified: the Convex client's offline replay behaviour.
  - Judgment: show "Clocked in at 6:58 AM" from the server result, so staff see the real time and can ask for a fix.
- **No `editedBy`/`editNote` scalar pair** (PLAN §6 placeholder). A second edit would overwrite the first edit's note, losing the reason a record changed. See §4.3.
- **`homeId` is stored even when `shiftId` is set.** Who's-on-now and timesheets per home must not chase shifts, and the shift may later be edited (§4.8).

### 4.3 Edit history: audit log vs an edits array

- **The audit log already exists** (append-only, six years, `writeAudit`). Every punch write gets an audit row: `punches.clockIn`, `punches.clockOut`, `punches.edit`, `punches.add`, `punches.void`, `punches.flagMissedClockOut`.
- **The project rule is "free text never in audit rows; `hasNote` only"** (shift notes, time-off notes, request reasons). An edit note is free text and may name a resident ("stayed late, resident fell"). So the audit row records `hasNote: true` and the before/after instants, not the text.
- **The note itself still has to live with the record**, because it is the *justification* for changing a payroll record. Options:
  1. **An `edits` array on the punch (recommended).** One read shows the punch's full history (When I Work's "history of a particular timesheet entry"; 7shifts' punch timeline). It is atomic with the edit, and **the original times stay recoverable** from `edits[0].before` (§3.2). Cap it at ~20 entries, well under the 8,192-element limit (guidelines:16). The query returns it only on the punch-detail view, not in lists ("return only what the screen needs", PLAN §5.4).
  2. A `punchEdits` table: unbounded, but an extra table and a join for every detail view. It is warranted only if the history becomes reportable on its own (a 7shifts-style "Punch Audit Report"), which is Step 9 or later.
- **Note hint:** "Why are you changing this? Don't include resident information." That is the same hint pattern as shift notes (§11, Dec 21). The note is visible to admins only; the staff member sees *that* an admin edited it, and when (7shifts notifies employees of edits).

### 4.4 Invariants and how to enforce them cheaply

1. **At most one open punch per member across the org.**
   - Given invariant 2, the member's latest punch by `clockInAt` is the only one that can be open. `clockIn` reads `by_memberId_and_clockInAt` `.order("desc").first()`: one read.
   - If it is open → `CONFLICT` "You're already clocked in at Merritt since 6:58 AM", unless it is a stale punch handled by the missed-clock-out flow (§4.5).
   - OCC makes it race-free: the read range joins the mutation's read set, so two simultaneous clock-ins serialize and the second sees the first (the same reasoning `findOverlappingShift` documents, `convex/lib/shifts.ts:47-49`).
   - This is also the R 400.633 "can't count for two homes at once" rule (§3.6).
2. **One member's punches never overlap.**
   - Clock-in at `now` after a closed latest punch is trivially fine.
   - **Admin edits and hand-added punches** must check overlap with the member's other punches. Reuse the `findOverlappingShift` two-range trick on `by_memberId_and_clockInAt` with a `PUNCH_LOOKBACK_MS`. That needs a maximum punch length.
3. **`clockInAt < clockOutAt ≤ clockInAt + MAX_PUNCH`, and nothing in the future** (`clockOutAt ≤ now`, `clockInAt ≤ now`).
   - Suggest `MAX_PUNCH` = the 4-day shift maximum, plus the 5-day look-back, matching shifts (PLAN §11, Dec 21).
   - An *open* punch has no end, so "open longer than X" is the missed-clock-out flag (§4.5), not a validation error.
4. **`shiftId`, when set, names a shift of the same org, member and home**, published at clock-in time. Drafts are invisible to staff (6b), so a draft is treated as no shift, and the clock-in is unscheduled.
5. **Punches are never deleted.** "Delete" sets `voidedAt` and stays in history (§3.2). Lists filter voided punches out.
6. **Deactivated members:**
   - `members.deactivate` closes an open punch at the deactivation instant, marked `clockOutSource: "admin"` with an automatic edit note ("Closed when access ended"). Otherwise it would sit in who's-on-now forever.
   - Their past punches stay (R 400.639(2), §3.2).

### 4.5 Missed clock-outs: what "flag" means and how to schedule it

**When a punch counts as missed:**
- **Scheduled punch:** still open at `shift.endsAt + GRACE` (suggest 30 min). That matches Deputy's "Late to Clock Off" reminder idea, and a relief arriving 20 minutes late is normal.
- **Unscheduled punch:** still open at `clockInAt + 12 h` (judgment: covers a double).
- Read the shift's **current** `endsAt` at check time, because it may have been edited.

**What happens (recommended):**
1. Set `missedClockOutAt`. The punch **stays open**: no invented end time (§1.3, §3.1).
2. Notify the staff member: in-app, plus email ("You're still clocked in at Merritt since Tue 7:00 AM. Clock out or tell your admin when you left."). No PHI, verified address, existing caps (§11 Dec 22).
3. Give admins an in-app notice, and show the punch on Dash's who's-on list as **amber "Missed clock-out?"** (§7 colour rules).
4. **The staff member can still clock out.** If they're still there, the true time is recorded. If not:
   - **On their next clock-in or open of the app:** "You didn't clock out of Tue 7 AM–3 PM at Merritt. What time did you leave?", defaulting to the shift's end. This sets `clockOutAt` with `clockOutSource: "staffReported"`. Deputy allows the person to "amend the end time … if permitted".
   - The punch then appears in the admin **Requests inbox** as "Check reported time" (§5.3). The admin approves it, or edits it with a note.
5. Step 9 refuses to approve a pay period that has open or unreviewed `staffReported` punches. That is Homebase's "flags missed punches before payroll", made a hard stop.

**Scheduling: per punch (recommended) vs a periodic cron.**

| | Per-punch `runAt` (scheduled at clock-in) | Periodic cron (e.g. every 15 min) |
|---|---|---|
| Precedent in this codebase | Yes: `shiftRequests.expire` and `timeOff.expire` (§0) | One hourly Resend cron only |
| Precision | Fires at the exact due time | Up to one interval late |
| Shift edited after clock-in | The job re-reads the punch and shift; if the due time moved later, it **re-schedules itself** with `runAt(newDue)`; if the punch was closed, it no-ops | Naturally picks up the current `endsAt` |
| Scale | One job per punch; "Outstanding scheduled functions: 1,000,000"; 1,000 scheduled per mutation | Needs a **global** index on open punches (e.g. `by_clockOutAt_and_clockInAt`, `eq(undefined).lt(clockInAt, now − X)`) plus a shift lookup per candidate; bounded `take` with continuation |
| Guarantees | "mutations are guaranteed to be executed exactly once"; scheduling "is atomic with the rest of the mutation" | "At most one run of each cron job can be executing at any moment"; slow runs may be skipped |
| Clock reading | `Date.now()` in the internal mutation (allowed) | Same |

Sources: Convex scheduled-functions docs, cron-jobs docs, limits page.

**Recommendation:** per-punch `runAt`, the same pattern as the two `expire` jobs, so there is one way of doing timed state in the codebase. Storing the scheduled function id on the punch allows `ctx.scheduler.cancel` on clock-out. That is optional, because the job no-ops on a closed punch.

PLAN's "cron flags missed clock-outs" wording should become "a scheduled check flags missed clock-outs". A daily cron is still worth adding as a **safety net**: it lists punches open longer than `MAX_PUNCH` via the global index and flags any the per-punch job missed.

### 4.6 Indexes for the access patterns

| Pattern | Read | Bound |
|---|---|---|
| Staff Dash: "am I clocked in?" + current/next shift | `punches.by_memberId_and_clockInAt` desc `.first()`; shifts `by_memberId_and_startsAt` `.gte(now − window … )` | 1 + ≤ 3 rows |
| Clock in: match the shift | Member's shifts with `startsAt − EARLY ≤ now < endsAt` (published, assigned to them). Reuse the overlap reads: ≤ 4 rows. If two match (back-to-back), pick the one whose window contains `now` and whose start is earliest not-yet-ended. | constant |
| Admin "who's on now" at a home | `punches.by_homeId_and_clockOutAt` `.eq(homeId).eq(clockOutAt, undefined)` + the home's shifts running now (`by_homeId_and_endsAt` `.gt(now)`, filter `startsAt ≤ now`) → "on shift, clocked in" / "on shift, **not clocked in**" (amber) / "clocked in, unscheduled" | open punches at one home are a handful; `take(100)` |
| Missed-clock-out safety net | global `by_clockOutAt_and_clockInAt` `.eq(undefined).lt(clockInAt, now − MAX)` `take(200)` + continuation | bounded |
| Timesheet for a member and period (Step 9) | `by_memberId_and_clockInAt` `.gt(periodStart − PUNCH_LOOKBACK).lt(periodEnd)`, keep those with `clockOutAt > periodStart` or open, so punches **crossing the period start** are included and split | ≤ ~ (period days × 2) rows |
| Org timesheet for a period (Step 9) | `by_orgId_and_clockInAt` same range. A 30-person org × 14 days × ~1.5 ≈ 630 rows. | far under 32,000 scanned |
| Shift delete/reassign guard | `punches.by_shiftId` `.first()` | 1 |

**Transaction limits** (per query/mutation: 32,000 docs scanned, 4,096 index ranges, 16,000 docs written, 16 MiB, 1 s of user code):
- Clock in or out is a handful of reads and two or three writes (punch, audit, scheduled job).
- Deactivation adds one punch read and one write.
- Nothing in Step 8 comes near the limits.
- Step 9's org-period export is the only large read. At three homes it is ~10³ docs; paging can come later.

### 4.7 Overnight and DST (computed: Node 22, America/Detroit)

| Punch (local) | clockInAt | clockOutAt | Duration |
|---|---|---|---|
| Sat Oct 31 2026 11:00 PM **EDT** → Sun Nov 1 7:00 AM **EST** (fall back) | 1793502000000 | 1793534400000 | **9 h** |
| Sat Mar 7 2026 11:00 PM **EST** → Sun Mar 8 7:00 AM **EDT** (spring forward) | 1772942400000 | 1772967600000 | **7 h** |
| Nov 1 2026: 1:30 AM EDT vs 1:30 AM EST (the fold) | 1793511000000 | 1793514600000 | 1 h apart, **same wall label** |

- **Duration is `clockOutAt − clockInAt`**, never computed from wall times (the same rule as shifts, PLAN §3 Step 6). An 11p–7a overnight is 9 h on fall-back night, and the person must be paid for 9.
- **Display on fold nights:** two different instants both read "1:30 AM". The punch detail and the timesheet must show the zone abbreviation (EDT/EST) whenever a punch falls in a repeated hour. `Intl` `timeZoneName: "short"` gives it.
- **Admin edits typed as wall time:**
  - the existing policy is that a fold resolves to the **first** occurrence (PLAN §11, Dec 21), which is wrong for a clock-out at 1:30 AM EST;
  - on a fold date and hour, the edit form should offer the two choices ("1:30 AM EDT (first)" / "1:30 AM EST (second)");
  - a gap time (2:30 AM on spring-forward night) → `VALIDATION`, as for shifts.
- **Which zone:** the punch's home zone (`homes.timezone`). Precious AFC is all `America/Detroit`.

### 4.8 Interaction with shift edits and deletion (PLAN §12)

| Option | For | Against |
|---|---|---|
| **Refuse deleting a shift that has punches** (`by_shiftId` `.first()` → `CONFLICT` "Someone clocked in to this shift. Edit it instead, or unlink the clock-in first.") | One indexed read; no schema change; a deleted shift could never orphan a punch. The admin can unlink the punch (an edit with a note, making it unscheduled) and then delete, so the advanced path stays possible (simple-first rule). | Adds a step in the rare "wrong shift" case |
| **Soft delete shifts** (`deletedAt`) | Keeps the scheduled side for scheduled-vs-actual | Every shift read in Steps 6–7 (week grid, overlap check, open shifts, publish, copy week, requests, availability warnings, coverage) must filter `deletedAt`, and `findOverlappingShift`'s bounded-read argument must skip tombstones. A large, risky change for a rare case. |

**Recommendation: refuse.** Also guard the other shift mutations that would break the punch link:
- **Reassigning** (`memberId` change) or **moving home** a shift that has punches by its current member → `CONFLICT`. Unlink first, or edit the punch.
- **Time edits stay allowed.** Scheduled vs actual just recomputes, and the missed-clock-out job reads the current `endsAt` (§4.5).
- **`unassignShift`/`openUpcomingShiftsOf`** act on shifts that "haven't started" (`startsAt > now`). An **early clock-in** (within the window, before `startsAt`) creates a punch on a not-yet-started shift. Deactivation, time-off approval or a drop approval in that window could open a shift the person is clocked in to.
  - Treat "has an open punch" as started in those paths: skip the shift and report it. This is a grilling item.
- **`homes.archive`** must also refuse while the home has an **open** punch. `assertNoUpcomingShifts` covers scheduled work but not an unscheduled punch.

---

## 5. UI patterns

### 5.1 Staff clock-in on 375 px (simple-first)

**One card at the top of the staff Dash, with three states.** "Clock in is the biggest button during a shift" (PLAN §7).

1. **Before the window opens** (next shift later today or after):
   - "Next shift · **Merritt** · Tue 3:00 PM – 11:00 PM".
   - The button is disabled and reads "Clock in opens at 2:45 PM".
   - No unscheduled path is shown unless the owner allows it (§6 Q2). If so, a quiet "Not on the schedule? Clock in anyway" link sits behind More options.
2. **In the window or during the shift:**
   - a full-width primary **"Clock in"** button, at least 48 px tall;
   - the shift line above it, and a late hint if past start ("Started 6 min ago").
   - One tap, no confirm dialog: a mistaken clock-in is fixed by clocking out or by the admin.
   - The server answers with the recorded time, and the card turns green: "**Clocked in** · 2:58 PM · Merritt".
3. **Clocked in:**
   - a green status line, an elapsed timer ("4 h 12 m"), and a full-width **"Clock out"** button.
   - Clock out *does* confirm ("Clock out at 11:04 PM?"), because a mistaken clock-out mid-shift is the more common accident. The usual pattern is that Sling confirms both, ⚠ judgment on which to confirm.
- **Shared tablet:** under the button, "Clocking in as **Jane D.** · Not you? Sign out" (§2.4).
- **Missed clock-out recovery:** shown in place of the card until answered: "You didn't clock out of Tue 7 AM–3 PM at Merritt. When did you leave?" (time picker defaulting to 3:00 PM) → "Send to admin" (§4.5).
- **Errors** go through the shared mapper (`src/lib/errors.ts`):
  - `CONFLICT` "You're already clocked in at Dixie";
  - `VALIDATION` "Clock-in opens 15 minutes before your shift";
  - `FORBIDDEN` for a deactivated member.
- **No GPS prompt, no photo, no break buttons in v1** (§2.4, §6).
- **"My hours"** (Time tab, staff): this pay period's punches as rows ("Tue Dec 1 · Merritt · 6:58 AM – 3:04 PM · 8 h 6 m"), an "Edited by admin" tag where applicable, and a running total. The pay-period boundaries wait for Step 9, so v1 can show "this week" by `weekStartDay`.

### 5.2 Admin "who's on now" and punch editing

- **Dash card "On now · Merritt"** (home from the switcher). Rows:
  - **green** "Clocked in 6:58 AM", for people on shift and clocked in;
  - **amber** "Not clocked in · shift started 7:00 AM", for people on shift but not clocked in;
  - "Clocked in · not scheduled";
  - **amber** "Missed clock-out?" for flagged punches.
  - Empty state: "Nobody is clocked in at Merritt". If a shift is running at the same time, make it **red** with "Merritt has a shift now but nobody is clocked in". Red is urgent per §7, and this is the R 400.633 coverage signal (§3.6).
- **Time → Punches** (admin):
  - a day or week list per home (later the Step 9 timesheet), with scheduled vs actual side by side ("Sched 7:00–3:00 · Actual 6:58–3:04");
  - tags: Late, Missed clock-out, Unscheduled, Edited, Reported by staff.
- **Edit punch dialog:**
  - clock-in and clock-out date+time fields (home zone, EDT/EST choice on fold hours, §4.7);
  - home and shift ("Not tied to a shift" is allowed);
  - a **required note** (1–200 characters, "Why are you changing this? Don't include resident information.");
  - Save. More options holds "Add a punch" (forgot to clock in at all; Deputy's "Import scheduled details" becomes "Use scheduled times" as a prefill) and "Void this punch".
  - The history ("Edited by Ann K. Dec 3, 9:14 AM: clock-out 3:00 PM → 3:40 PM · 'Relief arrived late'") shows below the form, from `edits[]`.
- **Staff notification on edit:** an in-app notice "Your Tue Dec 1 hours at Merritt were changed by an admin" (7shifts notifies employees). Email is optional (§6 Q7). Never include the note.

### 5.3 Correction requests through the Requests inbox

- `convex/requests.ts` `inbox` already merges two pending lists (`type: "shift"` and `type: "timeOff"`) by `startsAt`. A third item, `type: "punch"`, fits the same shape: requester, home, the punch's times, and the requested change.
- **Two sources:**
  1. **The missed clock-out "When did you leave?"** (§4.5): the punch is already closed at the reported time (`staffReported`). The inbox item is "Jane reported leaving at 3:10 PM (Tue, Merritt) · **Approve** / **Edit**".
  2. **More options on a past punch in My hours:** "Ask for a fix" sends the requested in/out times and an optional reason (≤ 200, admins only, never emailed or audited: the drop-reason rule). This is the 7shifts "dispute" and Connecteam "require approval" pattern. **Approve** applies the edit as the admin, with the note prefilled "Approved Jane's request" (editable). **Deny** sends a notice.
- Storage options:
  - fields on the punch (`pendingFix?: {clockInAt, clockOutAt, reason?, requestedAt}`), with at most one pending per punch;
  - or a `punchFixRequests` table.
  - Fields are simpler: the inbox reads them via an index such as `by_orgId_and_hasPendingFix…`, or reuses `by_orgId_and_clockInAt` with a filter. backend-demon decides; prefer fields plus a small index.
- If the owner prefers it, the general "Ask for a fix" can wait for Step 9 (with timesheet approval). The missed clock-out path should ship in Step 8, because Step 8 creates the problem.

### 5.4 Notifications (new kinds on the 6b plumbing)

| Event | Who | In-app | Email |
|---|---|---|---|
| Missed clock-out flagged | The staff member | ✓ | ✓ (short; no PHI) |
| Missed clock-out flagged | Active admins | ✓ (and Dash amber) | No (Dash shows it) |
| Staff reported a leave time / asked for a fix | Admins | ✓ (inbox badge) | No |
| Admin edited, added or voided your punch | The staff member | ✓ | Owner decision (§6 Q7), default no |
| Fix request approved/denied | The requester | ✓ | No |

Rows store `punchId` only and render from the punch at read time. Punches are never deleted (§4.4), which is the same reasoning as the 7b time-off kinds (`convex/schema.ts:299-303`).

---

## 6. Decisions for the owner (each with a simple-first default)

1. **Clock-in window (early).** *Default: **15 minutes** before shift start; late clock-ins always allowed and tagged "Late".*
   - 15 min is When I Work's default, and Sling/7shifts/Connecteam make it a setting. Nobody blocks late clock-ins (§1.1).
   - Keep it an org setting, with 0/5/15/30 under More options in Settings.
   - Hours are the actual punch times (no snapping to the schedule, §3.1, §3.3).
2. **Clocking in without a shift.** *Default: **allowed, behind a small "Not on the schedule? Clock in anyway" link** (More options).* The person picks the home (default: the home switcher's home). The punch is tagged **Unscheduled** for admin review, and its missed-clock-out check runs at 12 h.
   - AFC call-ins and hold-overs are real, and blocking them loses hours worked (§3.1, 785.11/785.13).
   - Alternative: blocked, as Sling does by default.
3. **Breaks.** *Default: **none in v1**. All punched time is paid time.*
   - Michigan has no adult break rule (§3.4).
   - A lone staff member supervising residents isn't "completely relieved", so unpaid meal deductions would be wrong (785.19, §3.1).
   - Short breaks are paid anyway (785.18).
   - If a home has two or more staff and wants unpaid meals: Start/End break later, never auto-deduct.
4. **Missed clock-out: auto clock-out or flag.** *Default: **flag, never auto clock-out**.*
   - Schedule a check at shift end + 30 min (unscheduled: clock-in + 12 h).
   - Notify the person (in-app + email) and admins (in-app + Dash amber).
   - The person can clock out late or report "when did you leave?", which goes to the Requests inbox.
   - Step 9 won't approve a period with open or unreviewed punches (§1.3, §4.5).
5. **Geofence / location in v1.** *Default: **no** (PLAN §10).* No GPS, IP allowlist or photo (§2.4). Later, if wanted: capture-only distance plus an admin alert (Deputy model), behind More options, with disclosure and disposal.
6. **Rounding.** *Default: **none**.* Store exact instants, show minutes, export hours to 2 decimals. Michigan R 408.702 requires a tenth or finer, and rounding is accepted only if neutral over time (785.48(b)).
7. **Notify staff when an admin edits their punch?** *Default: **in-app yes, email no**.* The note is never shown to staff or emailed.
8. **Sleep time on overnight and 24 h+ shifts.** *Default: **no sleep deduction in the app**; hours = punch duration.*
   - Shifts under 24 h count in full by law (785.21).
   - Excluding ≤ 8 h on 24 h+ shifts needs an agreement, sleeping facilities, ≥ 5 h of real sleep and interruptions counted (785.22). That is payroll's and a lawyer's call.
   - Ask Precious AFC whether any staff work 24 h+ shifts under a sleep agreement. If so, a per-punch sleep and interruptions record comes in Step 9 or later.
9. **Employee correction requests.** *Default: **yes, minimal**.*
   - The missed-clock-out "When did you leave?" path ships in Step 8.
   - "Ask for a fix" on a past punch (More options) goes into the Requests inbox. An admin approves (applying the edit with a note) or denies.
   - Staff never edit punches directly. (Homebase allows none; 7shifts has dispute; Connecteam has edits with approval.)
10. **Shift deletion with punches.** *Default: **refuse** (`CONFLICT`), with "unlink the clock-in first" as the advanced path.* Also refuse reassigning or moving a shift's home while it has punches. Time edits are allowed. No soft delete of shifts (§4.8).
11. **Shared house tablet.** *Default: **no kiosk/PIN mode in v1**.* Each person signs in with their own account. The clock card shows "Clocking in as Jane D. · Not you? Sign out" (§2.4). A PIN kiosk is a later step with its own security review.
12. **Edit note.** *Default: **required, 1–200 characters**, with a "no resident information" hint.* Visible to admins only. Stored on the punch's history, never in audit rows or emails (`hasNote` only).
13. **Punch deletion.** *Default: **void, never delete**.* Punches are kept at least 3 years: FLSA 516.5/516.6, MCL 408.479(3), R 408.702(4). The six-year audit retention covers the changes.
14. **(Step 9 heads-up, no Step 8 change)** *Pay period: weekly, biweekly or semimonthly (PLAN §10), and whether the org uses the FLSA 7(j) "8 and 80" 14-day period for residential care (§3.1).* Both are computed from the same punches. Ask Precious AFC's payroll provider alongside the "hours-only CSV?" question.

---

## 7. Risks

- **Invented end times.** Auto clock-out (Sling, Deputy, Homebase) or a default end (7shifts' midnight UTC) misstates hours. In AFC, where staff hold over for late relief, it under-pays and creates FLSA exposure (785.11/785.13). Mitigation: flag, then a human sets the time (§4.5).
- **Early clock-in vs "not started" logic.** A punch can precede `startsAt`. Deactivation, time-off approval and drop approval open "not started" shifts and must skip ones with open punches (§4.8). This is a grilling item.
- **Fold-hour edits.** Wall-time entry resolves a fold to the first occurrence, so a 1:30 AM EST clock-out would save as EDT and pay an hour short. Offer the EDT/EST choice (§4.7).
- **Note text leaking.** Edit notes and fix reasons may name residents. Keep them off audit rows, emails and staff-visible views, with a hint on the field (PLAN §11 Dec 20/21).
- **Client-supplied time or location.** Never accept a client clock time. Any future geolocation is advisory only (§2.2, §4.2).
- **Shared-device sign-in.** A person clocking in under someone else's still-signed-in account. Mitigation: the "Clocking in as … Not you?" line; a kiosk later (§2.4).
- **Legal status.**
  - CFR text is from the 2024 annual edition (eCFR fetch blocked). Recheck it.
  - R 408.702 predates the 2018 wage act; I didn't confirm it has been re-promulgated.
  - The FLSA-1119 group-home sleep memo was read only as an excerpt.
  - Whether 7(j) applies to an AFC home is a lawyer question.
  - None of this is legal advice (PLAN §9).
- **Help-center drift.** Vendor settings change often, so the dates are given in Sources. Homebase's help center moved (Zendesk → Salesforce site), so Homebase claims come from its own feature page and search excerpts (⚠).

---

## Sources

**Project files:**
- PLAN.md §0, §3 (Steps 6–9), §5, §6, §7, §10, §11 (Dec 20–22 rows), §12 (Step 6)
- `docs/step-6-phase0-research.md`, `docs/step-7-phase0-research.md` (format; §4 LARA rule-set status)
- `convex/schema.ts` (lines 52-54, 138-186, 231-233, 243-332)
- `convex/shifts.ts` (`update` 410-454, `remove` 462-482)
- `convex/lib/shifts.ts` (`findOverlappingShift`, `unassignShift`, `openUpcomingShiftsOf`, `assertNoUpcomingShifts`)
- `convex/lib/audit.ts` (`AuditAction`, `writeAudit`)
- `convex/crons.ts`
- `convex/shiftRequests.ts` (163, 288-320)
- `convex/timeOff.ts` (228)
- `convex/requests.ts` (`inbox`)
- `convex/lib/localTime.ts`
- `convex/_generated/ai/guidelines.md` (lines 16, 90, 94, 110-115)
- `node_modules/convex/dist/esm-types/server/registration.d.ts` (`GenericMutationCtx`)

**Verification:** DST vectors computed with `node -e` (Intl, America/Detroit), v22.15.0, this session.

**Federal regulations** (GovInfo CFR annual edition, Title 29 Vol. 3, July 1, 2024; eCFR returned a bot-check redirect):
- Part 516: https://www.govinfo.gov/content/pkg/CFR-2024-title29-vol3/xml/CFR-2024-title29-vol3-part516.xml (516.1, 516.2(a), 516.5, 516.6, 516.7)
- Part 785: https://www.govinfo.gov/content/pkg/CFR-2024-title29-vol3/xml/CFR-2024-title29-vol3-part785.xml (785.11, 785.13, 785.18, 785.19, 785.21, 785.22, 785.23, 785.47, 785.48)
- Part 778: https://www.govinfo.gov/content/pkg/CFR-2024-title29-vol3/xml/CFR-2024-title29-vol3-part778.xml (778.103, 778.104, 778.601)
- DOL WHD Field Assistance Bulletin 2016-1 (Apr 25, 2016): https://www.dol.gov/agencies/whd/field-assistance-bulletins/2016-1
- DOL WHD sleep time page: https://www.dol.gov/agencies/whd/direct-care/sleep-time
- ⚠ via search: FLSA-1119 (June 30, 1988), residential care sleep time, https://www.dol.gov/sites/dolgov/files/WHD/opinion-letters/legacy/ol_1988-06-30_a.pdf

**Michigan:**
- MCL 408.479 (Payment of Wages and Fringe Benefits Act, Sec. 9): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-479
- MCL 408.934a, 408.936, 408.939 (Improved Workforce Opportunity Wage Act): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-934a (and -936, -939)
- MCL 408.963 (Earned Sick Time Act Sec. 3): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-408-963
- MCL 409.112 (Youth Employment Standards Act, minors' breaks): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-409-112
- Mich Admin Code R 408.702 (records), via LII: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-408-702
- Michigan LEO Wage & Hour FAQ, Breaks, Meal and Rest Periods: https://www.michigan.gov/leo/bureaus-agencies/ber/wage-and-hour/frequently-asked-questions/wage-and-hour/breaks-meal-and-rest-periods
- LARA *Adult Foster Care Technical Assistance Manual*, revised Oct 7, 2026 (downloaded, text-extracted): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf (R 400.633 pp. 39–40; R 400.639 pp. 50–52)

**When I Work** (fetched):
- https://help.wheniwork.com/articles/restricting-when-users-can-clock-in-computer (Feb 3, 2023)
- https://help.wheniwork.com/articles/attendance-settings (May 2, 2025)
- https://help.wheniwork.com/articles/clock-in-and-out (Jul 29, 2025)
- ⚠ via search: https://help.wheniwork.com/articles/viewing-the-timesheet-edit-history/

**Sling** (fetched; Sling by Toast documentation is first-party):
- https://support.toasttab.com/en/article/Sling-by-Toast-Time-Clock-Settings (May 21, 2026)
- https://support.toasttab.com/en/article/Sling-by-Toast-Configure-Time-Clock-and-Time-Entries (Sep 30, 2026)
- https://support.getsling.com/en/articles/1123837-clocking-in-out (Dec 3, 2025)
- ⚠ via search: https://support.getsling.com/en/articles/7276231-breaks

**7shifts** (fetched via the public Help Center API; article pages at kb.7shifts.com/hc/en-us/articles/<id>):
- 4417514077587 *7shifts 101: How to set up and use 7punches* (Dec 22, 2026)
- 54571191031059 *How hours are calculated when a punch is missing a clock-out* (Aug 18, 2026)
- 32122393383059 *Edit Punches* (Oct 27, 2026)
- 16345938471699 *How to review and dispute your time punches (for employees)* (Dec 2, 2026)
- 4417513431571 *Punch Audit Report* (Jul 28, 2026)
- 4417513628307 *Alerts for Missing Punches* (Sep 28, 2026)
- 4417513712531 *Geofencing for 7punches* (Oct 1, 2026)
- 4417513739539 *Buddy Punch Prevention* (Nov 18, 2025)
- 48588510006931 *Schedule Enforcement* (Nov 6, 2026)
- 4417519776275 *Breaks using 7punches* (Dec 9, 2026)
- ⚠ via search: 32163860883347 *7punches: Auto-approve Punches* (grace-period example); "Prevent early punch-in" / "Auto punch-out" wording from the setup guide excerpt

**Deputy** (fetched via the public Help Center API; pages at help.deputy.com/hc/en-au/articles/<id>):
- 4689857967375 *What do I do with the timesheet if a team member forgets to clock on or off?* (Jul 16, 2026)
- 4692578333711 *Clock on / off notifications and extensions* (Jul 16, 2026)
- 4692721789583 *How can I ensure my team members are clocking in for work at the correct location?* (Oct 6, 2026)
- 4657686206095 *Enable Geofence in Deputy* (Sep 3, 2026)
- 17638531661967 *Understanding Timesheets* (Sep 21, 2026)
- 4689509976463 *Rounding timesheets settings in Deputy* (Sep 21, 2026)
- ⚠ via search: unscheduled shifts "end 1 hour after the clock on time"; 4689438849807 *Timesheet history (discontinuing)*

**Connecteam** (fetched):
- https://help.connecteam.com/en/articles/9360668-auto-clock-out (Nov 3, 2026)
- https://help.connecteam.com/en/articles/4331813-time-clock-limitations (Nov 3, 2026)
- https://help.connecteam.com/en/articles/4903952-time-clock-customization-options (Nov 3, 2026)
- https://help.connecteam.com/en/articles/9313978-is-it-possible-to-see-the-edit-history-in-an-employee-s-timesheet (Nov 6, 2025)
- ⚠ via search: geofence clock-out edit requests, https://help.connecteam.com/en/articles/3597710-how-to-create-a-geofence

**Homebase:**
- Feature page (fetched, marketing): https://joinhomebase.com/features/time-clock/
- ⚠ via search: geofence radius options and plan table, https://joinhomebase.com/time-clock/mobile-gps-time-clock
- The help center (support.joinhomebase.com) now redirects to a Salesforce site and wasn't fetchable

**Web platform:**
- MDN Geolocation API (last modified Oct 28, 2026): https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API
- W3C Geolocation, Candidate Recommendation Draft, 22 Dec 2026: https://www.w3.org/TR/geolocation/

**Convex:**
- https://docs.convex.dev/production/state/limits
- https://docs.convex.dev/scheduling/scheduled-functions
- https://docs.convex.dev/scheduling/cron-jobs
