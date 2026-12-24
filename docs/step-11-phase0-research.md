# Step 11 — Phase 0 Research
## Daily logs: the DWIHN Daily Progress Note, the IPOS link, electronic signatures and amendments, shift logging and the time clock, EVV, PDF export, competitor UX, Convex modelling, decisions

**Written:** 2026-12-23
**Purpose:** primary-source findings that Baba, backend-demon and frontend-god can plan Step 11 from. PLAN §3 Step 11 has a draft (four tables, key behaviours, a done-when list). This doc treats that draft as a proposal to test, and **corrects it in five places** (summary in §8.1):
1. The licensed-setting note is for **H2016 (CLS, per diem) and T1020 (Personal Care, per diem)**, not H2015. H2015 is the 15-minute unlicensed/in-home code and the one EVV applies to.
2. **Start and end times belong to a service (CLS or PC) and a shift**, recording the *first* and *last* service of that shift. They are not per objective row.
3. A narrative entry (page 2 of the form) is **separate from the minutes grid** (page 1). Not every objective row needs a narrative.
4. The IPOS changes **whenever it is amended**, not monthly. Plans need an effective *date*, not an effective *month*.
5. "**Editable after submission, no locking**" is only acceptable if every edit is **versioned and attributed and the original is kept**. Silent overwrite is the one thing every source rules out.

**How sources are marked:**
- Sources are:
  - DWIHN's own documents (the fillable form, training decks, Q&A sheets, provider manual, compliance packet), downloaded from dwihn.org and text-extracted with `pdftotext` this session;
  - the **Michigan Medicaid Provider Manual, version dated October 1, 2026** (downloaded whole, 137k lines extracted). Cited as **MPM** with chapter, section and page;
  - the MDHHS behavioral health code chart appendix on H2016/T1020 (revised August 2020, the newest copy found);
  - the MDHHS PIHP contract attachment on Medicaid services verification (FY19 copy via Macomb CMH);
  - MDHHS EVV bulletins (MMP 24-21, MMP 26-10);
  - CMS: the Medicare Program Integrity Manual ch. 3 (Rev. 13971, issued 09-30-26), and three Medicaid Program Integrity Education fact sheets;
  - the Michigan Legislature's MCL pages (Uniform Electronic Transactions Act);
  - LARA's AFC Technical Assistance Manual (rev. 10/7/2026), already used in Step 10;
  - Convex docs, library READMEs and vendor pages;
  - project code.
- **⚠** means a search-engine excerpt or a secondary write-up only, not a fetched first-party page.
- **⚠ unverified** means I couldn't confirm the claim.
- **Judgment**, marked as such, is my reading, not legal advice (PLAN §9: legal questions go to a lawyer).
- Old DWIHN links of the form `dwihn.org/resources/upload/...` now return **404**. DWIHN moved its files to `dwihn.org/sites/default/files/...` and a Document Library (DWIHN Residential Provider Meeting Q&A, Feb 27, 2026, Q1–Q5). The URLs below are the working ones.

---

## 0. Project context this builds on

- **PLAN §3 Step 11 (draft):** tables `residentPlans` (monthly, `effectiveMonth`), `planObjectives` (C1–C11/P1–P7 rows with `shifts[]` and `defaultMinutes`), `dailyLogs` (one per resident per home-local day, lazy, `status` open/submitted/reviewed, `isLoa`, supervisor sign-off) and `logEntries` (one per objective per shift per day with minutes, start/end, task ID, narrative, progress code, author). Totals are derived. Behaviours: lazy creation on open, collaborative AM/PM/MN, shift-scoped view, LOA day, missing-log dashboard, admin sign-off, monthly "update or reuse" prompt, editable after submission, monthly PDF.
- **PLAN §11 rows that bind Step 11:**
  - "MHWIN ID lives on resident profile; SC/CM name on the monthly plan" (Oct 23).
  - "Daily logs moved after residents (Step 11) — they're PHI" (Oct 11).
  - Step 10 defaults (Dec 22): Precious AFC treated as a **HIPAA covered entity**; **no PHI on Vercel** (no resident data in URLs or server-side reads); Convex Professional + BAA before real residents; **PHI never emailed**.
  - Step 10 review outcomes (Dec 22): **no resident ids in URLs, no names in page titles**; the 12 h server session + client idle sign-out, 7-day cap.
  - Security (Dec 22): Residents screens lock after 15 min idle; every resident profile view and document view/download is logged, kept 6 years.
  - Audit log: append-only, every org-data mutation, **six-year retention** (PLAN §6). §3.4 below shows this is shorter than Medicaid's seven years.
  - Simple-first rule (Dec 21), responsive 320→1920 px (memory).
- **Step 10 model** (`docs/step-10-phase0-domain-model.md`, built in 10a/10b):
  - `residents` has `mhwinId?` and `serviceType?` (`"IDD" | "AMI"`), both admin-only (§3.1). Step 11 needs both on the note header, so **staff-facing log screens will reveal two admin-only fields**, or the header shows them only in the admin/PDF view (§7.6).
  - **The view grant** (§6): every resident-scoped query requires a `residentAccessLog` row for (session, resident). It is implemented in `convex/lib/residentAccess.ts` (`logAccess` kinds `list`, `profile`, `document_view`, `document_download`) and `src/features/residents/api/use-resident-grant.ts`. Daily-log reads are resident data, so they need the same grant.
  - `IdleGate` (`src/features/session/components/idle-gate.tsx`) is built to be reused: "Residents in 10a, **Step 11 logs next**" (§9.3).
  - The privacy table (§10): no resident data in URLs, titles, email, notifications, audit `before`/`after`, errors or logs. Narratives are the most PHI-dense text the app will hold.
  - Print record = an in-app print view + `window.print()`, `document.title` unchanged, logged as an `export` access row (§5.6). Step 11's export can follow the same pattern (§5).
- **Step 8 model (built):** `punches` = `{ orgId, memberId, homeId, shiftId?, status, clockInAt, clockOutAt?, source, edits[], voidedAt? }` with `by_memberId_and_clockInAt` ("overlap checks") and `by_homeId_and_clockInAt` (`convex/schema.ts:470-506`). That is enough for the "note inside a punch" check in §4.3.
- **Shifts** have `startsAt`/`endsAt` and no AM/PM/MN label (`convex/schema.ts`). The DWIHN shift columns must be derived or configured (§4.4).
- **`members` has no credentials field** (`convex/schema.ts:102-117`). DWIHN wants credentials beside each signature (§1.6).

---

## 1. The DWIHN Daily Progress Note

### 1.1 Is it mandated? Is there a current form?

- **Yes, for DWIHN-funded CLS/PC, it is DWIHN's documentation requirement**, not just a template:
  - "Utilize the standardized Progress Note for all documentation of CLS and/or PC services rendered to the member. **That is the DWIHN documentation requirement.**" (DWIHN *Standardized Progress Note Training Q&A*, Aug 30, 2024.)
  - "Utilize the specific Progress Note for the Member's setting: Specialized Licensed; or Specialized Unlicensed | In-Home CLS Staffing Services" (DWIHN training deck, RS revision 2/17/2026, "Progress Note Instructions").
  - DWIHN's *Provider Manual* (FY 23/24, p. 99–100) repeats it for other residential types: "All direct services are captured on the Standardized Progress Note."
- **The current licensed form** is *Detroit Wayne Integrated Health Network Daily Progress Note — Specialized Licensed Settings for CPT Codes H2016 & T1020*, footer "DWIHN Revision: 10.2.2023 (SW)". It is a two-page fillable PDF, re-posted in the Document Library in Feb 2026. The training deck was revised **2/17/2026**. The revision that added start/end times took effect **Sept 3, 2024** (DWIHN Residential Services memo, Aug 8, 2024).
- **Licensed vs unlicensed:** "Personal Care (PC) is only reported in licensed settings. Unlicensed settings provide and report Community Living Supports (CLS) only" (Q&A 2024). Precious AFC is a licensed AFC serving DWIHN residents, so it uses the **licensed** form (judgment: confirm it is *certified* as a specialized residential program, which the code chart requires for H2016/T1020, §1.3).
- **Paper is still allowed:** "What if there is no electronic system within the facility can the note be handwritten format? **Yes.**" (Q&A 2024.) That wording assumes electronic systems are the norm.
- **What the state requires underneath DWIHN's form** (so we know which parts are DWIHN policy and which are Medicaid law):
  - MPM *Behavioral Health and IDD Supports and Services* §11.3 (p. 107), Personal Care in Licensed Specialized Residential Settings: the file must hold "An assessment of the beneficiary's need for personal care", "An individual plan of services that includes the specific personal care services and activities, including the amount, scope and duration … reviewed and approved at least once per year", and "**Documentation of the specific days on which personal care services were delivered** consistent with the beneficiary's individual plan of service."
  - MPM *General Information for Providers* §14.7 Clinical Records (p. 51): "The clinical record must be **sufficiently detailed to allow reconstruction** of what transpired for each service billed. All documentation for services provided must be **signed and dated** by the rendering health care professional." And: "For services that are time-specific according to the procedure code billed, providers must indicate in the medical record the **actual begin time and end time** of the particular service." DWIHN cites exactly this sentence as its basis for start/end times (Q&A 2024, "page 60 of the Michigan Medicaid Provider Manual under Clinical Records").
  - Code chart appendix (MDHHS, *Reporting of Community Living Support per diem (H2016) and Personal Care per diem (T1020) in Licensed and Certified Residential Settings*, rev. Aug 2020, p. 8): "The preferred documentation is '**time spent**' in each activity described in plan of service, **rather than a check mark**."
  - **Judgment:** H2016/T1020 are per diem, so whether they are "time-specific" is arguable. A provider asked DWIHN exactly that (Q&A 2024), and DWIHN's answer was the MPM sentence. For our purposes DWIHN is the payer and its form is the rule.

### 1.2 Every field on the form

From the fillable PDF (`DWIHN_LICENSED_Standardized_Progress_Note_(BLANK-Fillable)_10.02.23_.pdf`). Its AcroForm has **190 fields: 163 text, 14 buttons, 12 drop-downs**, and **no signature fields**. Field names, listed from the file this session, are in brackets.

**Page 1: header and minutes grid**

| Field | Form field(s) | Who fills it (source) | Maps to (proposal) |
|---|---|---|---|
| Program: IDD / AMI | `IDD_PG 1`, `AMI_PG 1` (buttons) | home ("Select Program Designation (AMI or IDD)", deck 2026) | plan version `program` (default from `residents.serviceType`) |
| Member | `MEMBER_NAME_1` | home | resident name |
| MHWIN ID# | `MHWIN#_1` | home | `residents.mhwinId` |
| Date | `PN_DATE_1` ("Now auto-populates onto PAGE #2") | home | `dailyLogs.date` (home-local) |
| CRSP SC / CM | `CRSP_SC NAME_1` | home: "Clinically-Responsible Service Provider (CRSP) with Support Coordinator (SC)/Case Manager (CM) Name"; "Indicate the current Supports Coordinator/Case Manager **to the best of your knowledge**" (Q&A 2024) | plan version `crspName` + `scCmName` |
| Facility | `Facility_Name_1` | home | home name |
| Identified IPOS Goals | `Identified_Goal_1`…`_4` (4 lines) | home: "List Identified Goal(s) from Member's Individual Plan of Service (IPOS)" (deck) | plan version `iposGoals` (≤ 4 short lines, see §2.2) |
| CLS Hours / PC Hours | `CLS_Hours`, `PC_Hours` | home: "Enter approved CLS, PC, and/or Respite hours confirmed by Residential Assessment. Located in MHWIN" (deck) | plan version `authorizedClsHours`, `authorizedPcHours` (per day). **Missing from the PLAN draft.** |
| CLS AM/PM/MN START and END | `CLS_AM_START`, `CLS_START_END` (sic: the AM end), `CLS_PM_START`, `CLS_PM_END`, `CLS_MN_START`, `CLS_MN_END` | staff (§1.4) | **derived** per (service, shift) from entries |
| PC AM/PM/MN START and END | `PC_AM_START` … `PC_MN_END` | staff | derived |
| Per objective × shift: minutes and staff initials | `C1_AM_Mins`, `C1_AM_Initials` … `P7_MN_Initials` (18 objectives × 3 shifts × 2) | staff: "Staff indicates their Initials and Number of Minutes spent rendering services for each identified Objective. Shift Columns: AM, PM, or MN (Midnight)" (deck) | **derived**: sum of entry minutes; initials of entry authors |
| Objective labels | `C1_MealPrep_KitchenSkills` … `P7_Complex_Care` (editable text) | fixed labels; the home can write per-resident text ("You can add/change the CLS/PC goals on the top of the progress note", Q&A 2024) | `planObjectives.description` |
| Total CLS Mins / Total PC Mins | `TOTAL_CLS_Mins`, `TOTAL_PC_Mins` | "Residential Provider (or Designee) is responsible to review and **tally total minutes** for rendered services of 24-hour note" (deck) | derived |
| Provider Supervisory Signature, Date | none (wet signature) | provider/designee | `dailyLogs` review (§3.2) |

The fixed objective list (form text):

- **CLS:** C1 Meal Preparation/Kitchen Skills · C2 Laundry · C3 Housekeeping Skills · C4 Behavioral Interventions Needed · C5 Total Shopping · C6 Money Management · C7 Community/Socialization Skills · C8 Attending Medical Appointments · C9 Medication Instruction Skills · C10 Health & Safety/Medical Complexity · C11 Symptoms/Stress Management Skills.
- **PC:** P1 Eating/Feeding · P2 Toileting · P3 Showering/Bathing/Personal Hygiene · P4 Dressing · P5 Mobility/Transferring · P6 Medication Knowledge/Administration · P7 Complex Care.

**Page 2: narrative entries (4 per page, "utilize additional copies of Page #2")**

| Field | Form field(s) | Values |
|---|---|---|
| CLS/PC code | `CLS_PC1`…`4` (drop-down) | C1…C11, P1…P7 |
| Task ID | `TaskID1`…`4` (drop-down) | **H** Hospitalization · **TC** Total Care · **M** Monitoring · **PA** Physical Assist · **VP** Verbal Prompts · **HOH** Hand Over Hand · **R** Refusal · **I** Independent · **ED** Education/Day Program · **LOA** Leave of Absence (two of the PDF's drop-downs omit ED, a form bug) |
| Staff Action / Outcome | `ProgressNote1`…`4` (free text) | the narrative |
| Staff Initials | `Staff Initials`…`_4` | |
| Shift | `AM STAFF`, `PM STAFF`, `MN STAFF` (×4) | AM / PM / MN |
| Progress Code | `ProgressCode1`…`4` (drop-down) | **IP** Increased Progress · **DP** Decreased Progress · **SP** Same Progress |
| Print name | `PRINT NAME1`…`_4` | |
| Staff Signature, Credentials | none (wet) | "Each staff member during their respective shifts must PRINT, INITIAL, and SIGN their name when documenting each rendered service" (deck) |

**Implications:**
- The PLAN draft's entry fields (shift, service, objective, minutes, task ID, narrative, progress code, author) are right. It is **missing**: authorized CLS/PC hours, CRSP name, program designation per note, staff credentials, and the supervisory signature date as a field the PDF prints.
- **The form's own unit of documentation is an *entry*: one staff member, one objective, one shift.** Page 1 is a roll-up of the entries. That supports storing entries and deriving the grid (§7.2).

### 1.3 Codes, units and money

- **H2016 & T1020, per diem.** The form title says so. The code chart appendix: "Personal Care (T1020) and Community Living Support (H2016) are **per diem** codes" (p. 8). "**Separate encounters/claims** are submitted for CLS/H2016 and for Personal Care/T1020" (p. 5). Place of service **14** (Specialized Residential AFC) only (p. 5). The home must be "licensed as an adult foster care and **certified as a mental health residential service provider**" (p. 5).
- **H2015 is a different service**: CLS per 15 minutes, used in unlicensed/in-home settings, and the code EVV applies to (§4.2). The PLAN draft's "CLS H2015/H0043" framing (in the Step 11 brief) does not apply to Precious AFC's licensed note. ⚠ unverified: H0043 did not appear on any DWIHN residential document I read.
- **What is paid:** "You will be reimbursed for what is authorized in the residential assessment **as long as it is accounted for in the progress note**. Document the services delivered, and if additional hours of CLS/PC services are needed for authorization, contact the CRSP SC/CM for a residential assessment review request" (Q&A 2024). And "The amount of PC hours and CLS hours that the individual is authorized for **must be accounted for on the note within the 24-hour period**" (Q&A 2024).
- **Implication:** the most useful number on screen is **today's CLS minutes and PC minutes against the authorized hours** ("CLS 140 / 180 min · PC 60 / 90 min"). A day below authorization is money at risk. That is what the admin dashboard should colour, not just "has entries".
- The unlicensed note offers an "Hours-to-Minutes" conversion chart (deck). The app does the arithmetic, so that is moot.

### 1.4 What START and END mean (the most misunderstood part)

DWIHN's answers, all from the Q&A 2024 sheet:
- "The START and STOP times are listed when the staff begins/end working with **that member**." Example: Sally's AM shift starts 8:30 AM but she first serves this member at 8:25 AM, so 8:25 is the START. Her last service is 4:25 PM, so 4:25 is the STOP.
- Multiple staff on one shift: "the start time signifies the time the **first staff** starts with the member. The end time signifies the time that the **last staff** worked with the member. The columns on the left side of Page 1 account for multiple staff initials … Page 2 allows for each staff to enter the details."
- Gaps are fine: "There can be gaps in between rendered services. The note accounts for the time that the first service was initiated … and the time the last service was provided."
- Repeated work on one objective (8:10–8:40, then 11:10–11:40): "The start and end time **doesn't change** in this circumstance."
- "During one single 8-hour shift, you only need to document when start time for when the first service was delivered and the end time for when the last service was delivered. The number of minutes providing each service is listed on left side of Page #1. It is then totaled at the end of the 24-hour period."
- One staff, three members: "Three members have **3 different notes** because they all have different treatment plan goals and authorizations."
- "In summary, what's has changed? The only change is that the staff will now enter the time that they deliver the first service to a member (start time) and the last service to a member (end time)."

**Implications (judgment):**
1. START/END is **one window per (service, shift)** on page 1 (`CLS_AM_START`, `PC_AM_START`, …), not per objective. The PLAN draft's per-entry `startTime`/`endTime` is still worth keeping, because it is the raw evidence: the window is `min(start)`/`max(end)` over that shift's entries for that service. It is also what the time-clock check needs (§4.3).
2. Minutes are **not** `end − start`: gaps are expected. Validate `minutes ≤ end − start` per entry and `Σ minutes ≤ window` per (service, shift).
3. Overlapping windows **across residents** are normal: one DCW serves three or four members at once (Q&A 2024). Any "overlap" check must never flag concurrency across residents (§4.3).

### 1.5 Narrative: what a good entry looks like

- DWIHN deck (rev. 2/17/2026), "Progress Note DOs and DON'Ts":
  - "DO: Document a summary of services provided (WHAT you did)";
  - "DO NOT … write your own personal opinions, frustrations, reactions or feelings";
  - "DO: BE SPECIFIC";
  - "DO: Use quotations for facts explaining Member's comments";
  - "DO NOT: Do not scribble, scratch out, or write side-notes".
- DWIHN accepts short objective-specific wording: "client cleared table with 3 or less prompts" is "good if the goal is for the member to clear the table" (Q&A 2024).
- Which goals: "The ones you work on that (24-hour) day" (Q&A 2024). Midnight shift documents overnight monitoring under **C10** if the IPOS and assessment call for it (Q&A 2024). Sleep monitoring was removed as a separate line in 2024 and folded into C10 (Q&A 2024).
- CLS vs PC for medication: "Reminding and observing a member while taking their medication would be … CLS, whereas physically (hands-on) providing the medication … is … PC" (Q&A 2024). Useful as helper text on C9 vs P6.
- Day program: Task ID **ED** "noting the timeframe of attendance: Johnny attended Day Program from 9 AM to 2 PM", and "If a member receives services at another program that are being billed … DCW staff **cannot bill for services during that same time**. This is correct." (Q&A 2024.)
- A neighbouring CMH's training (HealthWest, Muskegon) lists what its waiver audits score: "Service documentation supports **how** CLS intervention was completed (assisting, prompting, reminding, cueing, observing, guiding, and/or training)" and "Service documentation supports IPOS goals and objectives". It gives good/bad pairs ("Bad Note: Went to the mall. Calvin had fun. It was a good day."). Different PIHP region, same Medicaid rules; useful as in-app examples.
- **Implication:** the Task ID *is* the "how" (VP, PA, HOH, I, TC, M). Requiring it per entry gets the audit's main question answered with one tap. The free text then only has to say what happened.

### 1.6 Signatures on the paper form

- **Staff:** every page-2 entry carries print name, initials, signature and **credentials**. "Only Page 2 requires DCW staff signatures" (Q&A 2024).
- **Supervisor:** one "Provider Supervisory Signature" + date per daily note (form p. 1). The provider or designee also tallies the day's minutes (deck).
- **Member/guardian:** only for respite and in-home CLS staffing, not licensed residential (deck; Q&A 2024).
- **"Digital signatures"** — DWIHN contradicts itself:
  - deck (rev. 7/25/2024, still in the 2/17/2026 deck): "**Digital signatures are prohibited.**" (twice);
  - Q&A 2024, answering "Can you cite where in the Medicaid manual that we cannot have a digital signature?": "**Digital signatures are acceptable only if you are utilizing a secure E-signature program.**"
  - **Judgment:** the deck's rule targets typed names or pasted images on the fillable PDF. The Q&A answer, the MPM (§3.1) and Michigan's UETA (§3.1) all allow a secure electronic signature. **Precious AFC should get DWIHN Residential Services' written OK** for "electronic notes signed inside a secure system" before going paperless (Decision Q1). Contact named on DWIHN's documents: residentialreferral@dwihn.org, (313) 989-9513.

### 1.7 Which days can be billed (what an LOA or hospital day means)

Code chart appendix, pp. 8–9:
- "The beneficiary must receive **at least one activity** within the service for that day to be reported and the activity must relate to the goals as specified in the IPOS. If the beneficiary receives NO service on a day (i.e, **midnight to midnight**), this day cannot be counted/reported/billed."
- Not reportable: the day of discharge or transfer to another per-diem setting; the same day by two homes; days with "a **hospitalization or nursing home stay**".
- Leaves: "the beneficiary may be absent from the home for other leaves, e.g., visits with family/friends. For both the day they leave and the day they return, IF they receive at least one activity in Personal Care and/or CLS, then that day may be reported. **If the person is out of the home on leave for an entire 24-hour day, that day is not reportable.**"

**Implications:**
- An **LOA or hospital day is a record that nothing billable happened**. It should be a day-level state with a reason (`leave` / `hospital`), not an entry. Partial days use the H/LOA Task IDs on entries, plus at least one real service entry if the day is billed.
- "Midnight to midnight" is the billing day. That collides with an overnight MN shift (§4.4).
- A move to another home of the same org (Step 10 `moveToHome`) on day D: only one home may report D. The log for D belongs to one home (`dailyLogs.homeId`) (judgment: the receiving home, matching Step 10's same-day stays; confirm with Baba, Q11).

### 1.8 What auditors look for, and the common failures

**Who audits:**
- **DWIHN Medicaid Claims Verification** "twice a year beginning in March", sampled "in accordance with OIG standards" (DWIHN Provider Manual p. 91).
- The MDHHS contract attachment *Medicaid Services Verification — Technical Requirements* (P6.4.1, FY19 copy) tells PIHPs to test each sampled claim for:
  - "a) code is approved under this contract";
  - "b) eligibility of the beneficiary on the date of service";
  - "c) service is included in the beneficiaries individual plan of service";
  - "d) the **date/time** of service";
  - "e) service provided by a **qualified practitioner** and falls within the scope of the code billed/paid";
  - plus amounts.
  - It also tells them to run "**data analytics** to identify claims/encounters that cannot be valid", e.g. "multiple providers providing the same service to the consumer in one day, individual clinicians providing an **unexpectedly high daily volume**".
  - Failure means recoupment: "Recoupment must be required and collected from providers whose claims/encounters are determined to be invalid."
- **DWIHN Corporate Compliance** (provider meeting packet, Aug 30, 2024) lists, under "heightened scrutiny": "**Billing for services not rendered**", "Workforce training", "Workforce Background Check", "**Unsupported clinical documentation**", "Failure to update staffing records in MHWIN". It also warns that documentation sent after an investigation's due date may not be considered.
- **LARA** consultants review "daily logs and charts" when checking resident behaviour interventions (R 400.641 TA, p. 53). AFC licensing does not require the DWIHN note itself (judgment), but they will read it.
- MDHHS/HHS-OIG: I found no OIG audit specific to Michigan CLS documentation. The closest is HHS-OIG's Indiana report on unsupported community integration and habilitation services (⚠ search excerpt; not fetched).

**Common failures and what the app does about each (judgment, built from the sources above):**

| Failure | Source | Design answer |
|---|---|---|
| **Cloned / copy-forward notes** ("worded exactly like or similar to the previous entries") | CMS *EHR Decision Table*: "Cloned documentation lacks the patient-specific information necessary to support services rendered to each patient"; CMS *Documentation for Behavioral Health Practitioners*: "Make sure auto-fill and keyword features are turned off. Watch for 'cloned' notes" | No copy-forward of narratives. No saved default text. Warn when a narrative matches one of the author's recent ones for that resident (§6, §7.2). |
| **Default-populated values** (minutes pre-filled and never touched) | CMS *EHR Decision Table*, "Populating via Default … may encourage overdocumentation to meet reimbursement requirements, even when services are not medically necessary or are never delivered"; recommends "the addition of free text when using auto-population" | The plan's typical minutes are a **hint**, not a saved value. One tap "Use 30 min" is a positive action per entry. Never pre-create entries. |
| **Missing start/end times** | MPM §14.7; DWIHN memo Sept 3, 2024 | Entry start/end required; window derived. |
| **Service not in the IPOS** | MSV (c) | Entries only for objectives in the active plan version. "Add objective" is an admin plan edit, with helper text that the SC/CM must add it to the IPOS (Q&A 2024). |
| **Unqualified or untrained staff** | MSV (e); DWIHN compliance list | Credentials on the member (§7.2); training/background checks are **Later** (PLAN §13 certifications). |
| **Billing a day with no service, LOA or hospital day** | Code chart pp. 8–9 | Day-level away state; export marks it "Not billable: leave/hospital". |
| **Billing during day program or another billed service** | Q&A 2024 | ED entries record the window; warn on CLS/PC entries inside it. |
| **Unexpectedly high daily volume** per staff | MSV data analytics | Admin report: a staff member's summed minutes across residents vs their punched time (soft, informational). |
| **Late or back-dated entries** | CMS PIM 3.3.2.5 | Server timestamps; entries made long after the service are labelled "Late entry" (§3.3). |
| **Overwritten or erased entries** | CMS PIM 3.3.2.5; DWIHN "Do not scribble, scratch out"; "Cross out the mistake and initial it" | Versioned edits, original kept, editor + time shown (§3.3). |
| **Unsigned notes; no supervisor review** | MPM §14.7 "signed and dated"; form p. 1 | Attestation at save; admin review/sign-off per day (§3.2). |

---

## 2. The IPOS link

### 2.1 Who writes what

- **IPOS:** written by the CRSP SC/CM "in coordination with Member/Guardian, & Residential Provider" (deck, "Purpose of Progress Notes"). "The home provider is responsible for completion of the note and the staff delivering the services" (Q&A 2024).
- **Residential Assessment:** completed by DWIHN's Residential Care Specialist (deck, footnote 1). It sets the **authorized CLS and PC hours**, which are "Located in MHWIN" (deck). DWIHN Provider Manual p. 99: "These services are assessed during the completion of the Residential Assessment that is completed by the Residential Care Specialist. All services must be authorized by DWIHN and indicated in IPOS to be completed by the CRSP."
- **IPOS goals = wishes + medical necessity:** "IPOS goals not only include what the member wants. It also needs to include areas of medical necessity … including areas evaluated and recommended through the Residential Assessment" (Q&A 2024).

### 2.2 How often it changes

- MPM BH/IDD §2.1 (p. 10): "The individual plan of service shall be **kept current and modified when needed** … A formal review of the plan … shall occur **not less than annually**". Each plan "must contain the expected date any authorized service is to commence, and the specified amount, scope, and duration of each authorized service." The beneficiary gets a copy "within 15 business days of completion of the plan."
- MPM §11.3: PC services, amount, scope and duration are "reviewed and approved at least once per year during person-centered planning".
- Code chart appendix p. 8: the CLS/PC assessment "should occur at least annually. For transitional placements, this should be done every quarter."
- DWIHN Q&A 2024: "Goals and Objectives can be changed **as often as needed** in the IPOS." To add a goal not on the note: "You can add/change the CLS/PC goals on the top of the progress note (Page #1). If you need a goal added to the IPOS, you will have to contact the CRSP SC/CM to complete an **addendum** to the member's plan."
- The SC/CM itself can change mid-month, and the home may not learn of it "until 30 or 45 days later" (Q&A 2024). DWIHN accepts "to the best of your knowledge".
- Some homes photocopy pre-typed headers "for 6 months at a time" (Q&A 2024). That is the paper habit a "monthly template" imitates.

### 2.3 Monthly template vs the IPOS period (challenge to the PLAN draft)

- Nothing in DWIHN or MDHHS is **monthly**. The IPOS is annual with addenda at any time. Authorized hours change on reassessment. The SC/CM changes whenever it changes. The CM/SC *Monthly Monitoring Note* (DWIHN Provider Manual p. 99) is the case manager's own form, not the home's.
- **Recommendation (judgment):** replace `residentPlans.effectiveMonth` with **effective-dated plan versions**: `effectiveFrom` (home-local date), immutable once a log has used it. A change creates a new version from a date, defaulting to today. Each daily log records the `planVersionId` it was written against, so a past note always prints the goals, objectives and hours that applied that day.
  - It covers "changes mid-month" with no special case.
  - It keeps history honest: editing April's plan in June must not rewrite April's PDFs.
  - It keeps the "monthly prompt" UX, as a nudge ("Is [resident]'s plan still current? Yes / Update"), with no data meaning. A plan that hasn't been confirmed in 35 days shows amber on the admin dashboard (Decision Q5).
- **The objective list is fixed (C1–C11, P1–P7).** Per resident, the plan picks which objectives are active, writes the per-resident description, sets which shifts each appears in, and gives an optional typical minutes. That matches the PLAN draft's `planObjectives`, minus the month.

---

## 3. Electronic records, signatures, amendments, retention

### 3.1 Is an electronic progress note with e-signature acceptable?

| Source | Text | Reading |
|---|---|---|
| MPM General Information §14.1 (p. 49) | "Providers must maintain, in English and in a legible manner, **written or electronic records** necessary to fully disclose and document the extent of services provided" | Electronic records: yes |
| MPM General Information §14.7 (p. 51) | "**Electronic signatures must be HIPAA compliant and specifically identify and authenticate the individual practicing practitioner.**" | E-signatures: yes, if tied to an authenticated individual |
| MPM BH/IDD §1.9, p. 9 (beneficiary e-signatures) | "Electronic signatures must not be stored or saved to be re-used at will or for convenience." | A principle to follow for staff too (judgment): sign each entry at the time, never "apply saved signature" |
| Michigan UETA, MCL 450.837 | "(1) A record or signature shall not be denied legal effect or enforceability solely because it is in electronic form. … (3) If a law requires a record to be in writing, an electronic record satisfies the law. (4) If a law requires a signature, an electronic signature satisfies the law." | State law baseline |
| MCL 450.839(1) | "An electronic record or electronic signature is attributable to a person if it is the act of the person", shown "in any manner, including a showing of the efficacy of any security procedure" | Unique login + audit trail = attribution evidence |
| CMS PIM ch. 3 §3.3.2.4.B | "providers need a system and software products that are **protected against modification**, etc., and should apply adequate administrative procedures … The individual whose name is on the alternate signature method and the provider bear the responsibility for the authenticity" | Medicare reviewer standard; a good bar for Medicaid too (judgment) |
| LARA AFC TA (rev. 10/7/2026), p. 11 and p. 50 | "Electronic records are acceptable if the consultant is given access"; "as long as the consultant is given **prompt access**" | Licensing: yes |
| DWIHN Provider Manual p. ~76 (Provider Information Systems Requirements) | "The Provider's Management Information System must have **full Electronic Medical Record (EMR) capability**"; must "provide the appropriate safeguards for 'protected health information (PHI) in accordance with HIPAA, the Michigan Mental Health Code, 42-CFR Part-2'"; "must be able to support various audits as prescribed by DWIHN, and the State of Michigan" | DWIHN expects electronic systems. (Judgment: this section reads as aimed at larger contracted providers, but it shows the direction.) |
| DWIHN deck vs Q&A | "Digital signatures are prohibited" vs "acceptable only if you are utilizing a secure E-signature program" | **Get written confirmation** (Decision Q1) |
| HIPAA | No e-signature standard was ever finalised. The Security Rule's relevant controls are unique user ID 164.312(a)(2)(i), audit controls 164.312(b), integrity 164.312(c)(1) and person authentication 164.312(d) (from Step 10 research §2.3) | Already met by the app's design |

**Bottom line (judgment):** Michigan law and the MPM accept electronic notes with electronic signatures that identify and authenticate the signer. DWIHN's own materials are inconsistent. A one-paragraph written confirmation from DWIHN Residential Services removes the risk.

### 3.2 What a defensible e-signature looks like in this app (judgment)

1. **Unique login, no shared accounts.** Already a rule (PLAN §11 Dec 22: "no kiosk/PIN mode — everyone signs in as themselves"). The house-tablet line "Clocking in as Jane D. · Not you? Sign out" applies to notes too ("Writing as Jane D.").
2. **Attestation at save:** the entry's Save button reads **"Sign and save"**, under a fixed line: "I provided this service and this note is accurate. — Jane Doe, DCW". Server stores `signedBy` (member), `signedAt` (server time), and the printed name and credentials **as they were at signing** (a later name change must not alter old notes).
3. **Freshness on shared devices:** the existing 15-minute IdleGate ("Are you Jane D.?") covers stale sessions. A password re-prompt per signature is not needed and Google users have no password (Step 10 §9.3) (judgment).
4. **Bound to content:** the signature covers exactly the saved version. Any later edit creates a new version with a **new signature by the editor** (§3.3).
5. **Supervisor review:** an admin "Review and sign" on the day: same attestation pattern ("I reviewed this note and the totals"), stored as `reviewedBy`/`reviewedAt`, printed as "Electronically signed by … on …" in the supervisory signature slot.
6. **The PDF prints** "Electronically signed by Jane Doe, DCW · Apr 5, 2026 2:14 PM" in each signature box, and a footer: "Signed electronically in Home. Signatures are tied to individual logins; the record keeps every version."

### 3.3 Late entries, corrections and "editable after submission"

- **CMS PIM ch. 3 §3.3.2.5** (Rev. 12633, eff. 06-10-24): "All services provided to beneficiaries are expected to be documented in the medical record **at the time they are rendered**. … documentation may need to be amended, corrected, or entered after rendering the service. **The date and author of any amendment, correction or delayed entry should be identifiable, and the change/addenda should be clearly and permanently denoted.**"
- **CMS Medicaid fact sheet, *Documentation Integrity in EHRs*:** EHR integrity features include "Auditable events and tamper resistance", "**Inability to change, overwrite, or delete audit log events**", "Ability to time-out access". The audit log "should always be operational, should be stored **as long as clinical records**, and should never be altered" (citing HHS-OIG OEI-01-11-00571).
- **CMS *Documentation for Behavioral Health Practitioners* fact sheet:** "Make sure all notes have a **date and time stamp** … Separate notes entered at different times … Make sure any **edits** to the patient's record are also initialed or identified with the person making the edit."
- **DWIHN (paper analogue):** "If you make a mistake, how do I fix it if I can't scratch it out? **Cross out the mistake and initial it** if needed" (Q&A 2024). The deck says "DO NOT: scribble, scratch out". In paper terms: keep the original visible, mark who changed it.
- **Michigan / DWIHN deadlines:** I found no DWIHN or MDHHS rule giving a window for late progress-note entries (⚠ unverified). The only hard clock is claims: services "are not payable if submitted beyond the **60-day** timeframe" (DWIHN Residential Provider Meeting Q&A, Feb 27, 2026, Q3–Q4).

**Answer to "editable after submission or versioned?" (judgment):** "editable" is fine; "overwrite" is not. Concretely:
- Every save writes a **new version** of the entry (author, time, content). The old version stays readable to admins ("Edited by Jane D. · Apr 5 3:10 PM · see original").
- **Before the day is reviewed:** the author can edit their own entries; each edit is a re-signature. Other staff cannot edit someone else's entry.
- **After admin review/sign-off:** entries are locked. A change is an **addendum** (a new entry or correction linked to the original, with a required reason: "Wrong minutes", "Wrong objective", "Late entry", "Other"). The day returns to "Needs review".
- **Late entry flag:** an entry saved more than N hours after its own `endTime` (default: after the end of the next calendar day) is labelled "Late entry · written Apr 7" on screen and on the PDF (Decision Q7).
- **Admins correct by addendum too** (never by editing a staff member's signed text), so authorship stays true.
- Where the versions live: **with the entry** (a `logEntryVersions` table or a bounded `versions[]` array), not only in `auditLog`. The note's history must be kept as long as the note, and the audit log is on a 6-year clock (§3.4).

### 3.4 Retention

| Rule | Period |
|---|---|
| MPM General Information §14.1 | "not less than **seven years from the DOS**, regardless of change in ownership or termination of participation in Medicaid … also extended to any subcontracted provider" |
| MDHHS MSV attachment §VI | PIHP keeps verification documentation **7 years** |
| LARA R 400.691(3) | resident records **2 years after discharge** (Step 10 research §1.5) |
| HIPAA 45 CFR 164.316(b)(2) | 6 years, for *policies and documentation of compliance actions*, not medical records (judgment; Step 10 cited the habit) |
| PLAN §6 audit log | 6 years |

**Implications:**
- **Daily logs and their version history: keep ≥ 7 years from the date of service.** Practically: never delete while the org is a customer (Step 10 rule), and the Later operator-exit export must include them.
- **Conflict:** the audit log's planned 6-year purge would drop the audit trail of a note before the note's 7-year term ends. Either the logs' own version history is complete without `auditLog` (recommended, §3.3), or the purge exempts log-related rows. PLAN §6 should say so (Decision Q8).
- The `residentAccessLog` 6-year term is unaffected (it records views, not the record).

---

## 4. Collaborative shift logging, EVV and the time clock

### 4.1 How shifts work on the form

- Three shift columns: AM, PM, MN ("Midnight") (form; deck).
- Several staff per shift may document on the same resident's note. Start/end are first/last service of the shift (§1.4).
- One staff, several members: one note per member (§1.4).
- What MN documents: "the start time for when the first service is delivered by the DCW staff and the end time for the last service delivered by the staff before the end of their shift"; overnight monitoring under C10 if in the IPOS (Q&A 2024).
- AM covering all authorized hours doesn't excuse PM/MN: "The hours that DCW staff are working with a member on CLS and PC objectives need to be documented" (Q&A 2024).

### 4.2 Is EVV required? **No, for AFC residential CLS/PC**

- **The federal rule:** 21st Century Cures Act §12006 added SSA §1903(l). It requires EVV for Medicaid personal care and home health "visits" with six data elements: type of service, person receiving, date, location, person providing, begin and end times (MPM *Electronic Visit Verification* chapter §1–§2.2, p. 1–2; MMP 26-10).
- **Michigan's EVV codes for Behavioral Health:** **H2015** (CLS, per 15 minutes) and **T1005** (respite, per 15 minutes) "require the use of EVV. Any PCS listed below that starts or ends in the beneficiary's home requires EVV" (MPM EVV §3.1, p. 4). **H2016 and T1020 are not on the list.**
- **The congregate exemption** (MPM EVV §3.2.B, p. 5, current Oct 1, 2026): "The Centers for Medicare & Medicaid Services (CMS) does not require EVV for PCS provided in settings offering 24-hour service availability or in congregate residential settings where 24-hour service is available. … an employee of a congregate residential setting furnishes services to multiple individuals throughout a shift (this example would **NOT require EVV**) … Congregate residential settings that provide PCS that do not require EVV include: **Adult Foster Care Homes**; Child Foster Care Homes; Homes for the Aged; Licensed Respite; and Residential settings … with 24 hours per day/7 days per week service availability to two or more unrelated individuals throughout a shift." Same list in MMP 23-76 (Dec 15, 2023) and MMP 24-21 (May 31, 2024).
- **2026 enforcement** (MMP 26-10, issued Feb 27, 2026, effective Apr 1, 2026): an 85 % quarterly threshold of EVV visits without manual edits, for providers whose services *require* EVV. It changes nothing for exempt settings.
- DWIHN: "Is everyone required to sign up for HHAexchange? Answer: Those providers who fall under the purview of Electronic Visit Verification (EVV) are required to" (Feb 27, 2026 Q&A, Q7). In Aug 2024 DWIHN didn't yet know how EVV would interact with progress notes (Q&A 2024). The exemption since settles it for licensed homes (judgment).
- **Implication:** no HHAeXchange integration, no GPS. The six EVV elements are still a good checklist for what each entry should prove (judgment): service type (objective), person (resident), date, location (home), staff (signed-in member), begin/end (entry times). The app gets all six for free, plus the punch as independent evidence of presence.

### 4.3 Checking notes against the time clock (an "EVV-like" check, judgment)

What can be checked, from strongest to softest:

| Check | Rule | Severity |
|---|---|---|
| **Author was clocked in at this home** | each entry's `[start, end]` lies inside one of the author's non-voided punches at `dailyLogs.homeId` (allow the 15-min early clock-in window and a small grace, e.g. 10 min after clock-out) | **Soft warning at save** ("You weren't clocked in at Merritt at 6:10 AM. Save anyway?"), and an admin review flag. **Not a block**: Step 8 has unscheduled punches, forgotten clock-ins fixed later by admins (8b), and a block would push staff to write false times. |
| Entry inside the shift column | the entry's times fall in the home's AM/PM/MN window (§4.4) | Auto-assign the column from the start time; warn if outside |
| Minutes fit the entry | `minutes ≤ end − start` | Hard (`VALIDATION`) |
| Shift minutes fit the window | Σ minutes per (service, shift) ≤ window length | Hard |
| No service during day program | CLS/PC entry overlapping an ED entry's window, same resident | Soft warning |
| No service on an away day | entries on a day marked leave/hospital for the full day | Hard: the day is either away or has services; switching needs a confirm |
| One staff, implausible volume | Σ a staff member's minutes across residents in a shift > their punched minutes × k (k ≈ number of residents served at once; start with "more than their punched time") | **Admin report only** (MSV "unexpectedly high daily volume"). Concurrency is legitimate. |
| Overlap **across residents** | — | **Never flagged** (Q&A 2024: one DCW, 3–4 members) |

- **Ordering problem:** punches can change after notes are written (8b edits, admin-added punches). Compute the check **at read time** for the admin view ("3 entries outside clock-in") rather than storing a flag that goes stale. Also show it at save time as a warning.
- **Bounds:** the author's punches in `[dayStart − 1 day, dayEnd + 1 day]` via `by_memberId_and_clockInAt` (Step 8's `MAX_PUNCH_MS` look-back applies): a handful of rows.

### 4.4 AM / PM / MN and the midnight problem

- The DWIHN note is one **date**. Medicaid's per-diem day is **"midnight to midnight"** (code chart p. 8). A typical MN shift (e.g. 11 PM–7 AM) straddles two dates.
- Two readings of a night shift that starts on day D:
  - (a) **MN belongs to the date it starts.** Day D runs AM → PM → MN like the columns on the form, and the "24-hour note" runs from the AM shift start to the next AM shift start.
  - (b) **MN belongs to the date it ends.** The note is midnight to midnight, so MN 12 AM–7 AM is the first column of D, and 11 PM–12 AM is the end of D−1.
- ⚠ unverified: no DWIHN text says which. The paper practice at Precious AFC decides it (Decision Q4).
- **Recommendation (judgment):** let each home set its three shift windows (default AM 07:00–15:00, PM 15:00–23:00, MN 23:00–07:00). An entry's column comes from its start time. Its **date is the home-local calendar date of its start time** under reading (b), which keeps billing days true to "midnight to midnight". Reading (a) is a per-home setting if Precious AFC's paper practice is the 7-to-7 day. Store the date on the log, never compute it in UTC (PLAN §6).
- **DST:** an MN shift on the fall-back night has 9 hours, on spring-forward 7. Store entry times as UTC instants plus the home's zone; display home-local. Minutes are entered, not derived, so DST doesn't break totals.
- **Shift labels vs Step 6 shifts:** shifts have no AM/PM/MN label. Derive the column from time, not from the scheduled shift. A staff member covering 3 PM–7 AM writes PM and MN entries.

---

## 5. PDF export without PHI touching Vercel

**Constraint (PLAN §11, Step 10):** no server component, route handler or server action reads resident data. The Next app on Vercel serves only static assets and the auth proxy. Generation must happen **in the browser** (data arrives from Convex over its websocket) or **inside Convex** (covered by the Convex BAA).

**Size of the job (Precious AFC):**
- ≤ 18 residents, 30 days.
- ~15–25 entries per resident-day (3 shifts × 5–8 objectives worked).
- So ~450–750 entries per resident-month, ~450 KB of text at ≤ 1,000 characters each.
- On DWIHN's official layout that is **1 page-1 + ⌈entries/4⌉ page-2s per day ≈ 5–7 pages a day, ~150–200 pages per resident-month.** A compact layout fits a day in 1–3 pages.

### 5.1 Options

| Option | Where PHI is processed | Pros | Cons |
|---|---|---|---|
| **A. In-app print view + `window.print()`** (Step 10's Print record pattern) | Browser only | Zero dependencies. Same code as the on-screen view. Chrome makes **tagged (accessible) PDFs** on "Save as PDF" since Chrome 85 (Chromium blog, Jul 29, 2020; ⚠ search excerpt, not fetched). Respects the existing rules (`document.title` stays "Residents · Home", logged as an `export` row). | The user must pick "Save as PDF". Page breaks are CSS-only (`break-inside: avoid`). Browser headers/footers may print the URL (org slug only) and date. Rendering 150 pages of DOM on a phone is slow. Output differs a little by browser. |
| **B. pdf-lib in the browser, our own layout** | Browser only | Precise layout, a real file named by us (`progress-notes-2026-04.pdf`, no names). Works on phones. pdf-lib is "Tested in Node, Browser, Deno, and React Native" (README). | **No tagged-PDF support** (README silent on accessibility). Standard fonts are WinAnsi only: "encoding errors will be thrown if you try to use a character with a font that does not support it", so names with non-Latin characters need an embedded font through `@pdf-lib/fontkit` ("subsetting does not work for all fonts"). ~300–500 KB more JS, lazy-loaded on the export screen. |
| **C. pdf-lib filling DWIHN's own fillable PDF** | Browser only | Pixel-identical to the form DWIHN trains on. The field names are known (§1.2: `C1_AM_Mins`, `TaskID1`, `ProgressNote1`, …). Fill, flatten, append per day. | 4 narratives per page 2, so duplicating page 2 per day means renaming or flattening fields. Long narratives overflow fixed boxes. The template is **1.9 MB**, so 30 days of copied pages could make a large file (⚠ untested). Field-name quirks (`CLS_START_END` is the AM end; two Task ID lists omit ED). Breaks when DWIHN revises the form. No signature fields, so e-signature text has to be drawn on. |
| **D. PDFKit (tagged, PDF/UA)** | Browser (bundled) or Convex Node | The only JS library found with documented **tagged PDF and a PDF/UA subset**: "Pass the option `tagged: true`", "`subset: 'PDF/UA'`" (pdfkit.org accessibility docs) | Browser use needs bundler polyfills (the docs page doesn't state browser support, ⚠ unverified). Lower-level API. One user report that tagging didn't take effect (⚠ search excerpt). |
| **E. Convex Node action** (`"use node"`, any of B–D server-side) | Convex (BAA-covered) | Same output on every device. Can be scheduled (e.g. month-end packets). | Node actions: 512 MiB memory default, **return value ≤ 16 MiB**, args ≤ 5 MiB, 25 min timeout (Convex limits page). A 200-page PDF may pass 16 MiB with embedded fonts, so it would need **file storage**, which then needs Step 10's authenticated HTTP file route (never `getUrl`) and stores *another* PHI copy at rest. Slower (cold start). More code paths to secure. |

### 5.2 Recommendation (judgment)

- **v1: Option A, a print view laid out like the DWIHN form** ("Print month" for one resident, admin-only), reusing the Step 10 print plumbing:
  - one page-1 grid per day (header, goals, authorized hours, the 18 objective rows × AM/PM/MN minutes + initials, start/end per service and shift, totals, the supervisory e-signature line);
  - then that day's narratives in a compact table (code, task, shift, narrative, progress, "Electronically signed by …, credentials, time"), with edit/late/addendum markers;
  - away days print as one line ("Leave of absence: not billable").
  - Logged first via an `export` access row (`residentAccessLog`, as in Step 10 §5.6).
  - It ships fastest, is accessible on Chrome, and adds no dependency.
- **Behind More options, or Later: Option B** ("Download PDF") once real case managers ask for a file rather than a print. Embed Plus Jakarta Sans via fontkit (already the app font; check its glyph coverage) or Noto Sans for wide coverage.
- **Option C** only if DWIHN tells Precious AFC that the official layout is required on exports (Decision Q2). The Q&A's "Utilize the standardized Progress Note" is about *what* is documented. Whether a printout must be DWIHN's exact PDF is ⚠ unverified.
- **Not E in v1:** it adds a PHI-at-rest copy and a file route for no gain at this scale.
- **Downloads land on the device.** On a shared house tablet the PDF sits in Downloads. Exports are admin-only, logged, and the dialog says "This file contains resident health information. Save it only on a secure device." (judgment).

---

## 6. Competitor UX patterns

Vendor marketing and help pages; feature depth is ⚠ where noted.

| Product | Pattern | Source |
|---|---|---|
| **SETWorks** (IDD/HCBS) | "Hard and soft stops catch exhausted authorizations, missing signatures, and overlapping services"; authorization panel "Soft stop at 90%", "Hard stop at 100%"; "Stops hold anything that would come back denied"; "built mobile first"; a "Documentation status" panel with "Notes due today", "Awaiting signature", "Notes overdue" and "Documentation on time 96% · Notes signed the same day, this week" | set-works.com (fetched) |
| **Therap** (IDD) | **T-Logs**: "an alternative to your logbooks and the daily notes that you share with other staff" (2014 catalog, ⚠ old). **ISP Data**: per-goal data collection against the service plan; Nov 7, 2024 release extended the "submission window … from six months to 13 months". **Case Notes**: submitted notes keep an "Update History" where you "select an Old Version and a New Version" to compare (North Dakota HHS how-to) | PR Newswire (fetched); ND HHS PDF (⚠ search excerpt) |
| **Axiom1** | A "Global Overlap setting" controls whether overlapping services may be documented across notes (release note May 18, 2026) | ⚠ search excerpt |
| **Sandata, HHAeXchange** | EVV-first: clock-in/out per visit with GPS and a manual-edit audit, the model MMP 26-10 enforces for in-home care | MPM EVV ch.; MMP 26-10 |
| **CareLogic, Procentive** | Clinical EHRs for CMHs, with service-note templates and signature workflows; not researched in depth (⚠ unverified) | — |
| **Michigan AFC-specific tools** ("MyAFC" and similar) | None found with public evidence of supporting the DWIHN note (⚠ unverified). One generic AFC/assisted-living EHR (eCare Plan Builders) appeared in search, with no DWIHN claim | search |

**Patterns to copy (judgment):**
1. **Shift-scoped, resident-first entry on a phone.** Open "Notes" → today's residents at my home → tap a resident → only **my shift's** objectives (from the plan) as rows. Each row: one tap opens a sheet with start–end (prefilled **now minus 30 min → now**, editable), minutes, Task ID chips (VP, PA, HOH, I, TC, M, R, …), progress chips (IP/SP/DP), a narrative box, and **Sign and save**. That is ~4 taps + a sentence.
2. **Defaults without cloning.** Prefill only what's *structural* (date, shift, resident, objective, time window from the clock). Never prefill the narrative or the progress code. Typical minutes is a chip ("30 min"), not a value. Warn on a narrative identical to one of the author's last 10 for that resident ("This matches your note from Apr 3. Notes should describe today.").
3. **Authorization meters** (SETWorks' soft/hard stops, softened): per resident per day, "CLS 140/180 · PC 60/90". Amber under target at shift end, never a block.
4. **Missing-documentation board** (SETWorks' "Notes due today / Awaiting signature / Overdue"): per home, today: residents × AM/PM/MN cells (✓ has entries · — nothing yet · away). Then "Needs review" (complete days not yet signed by an admin) and "Late entries". Yesterday's gaps go red. A query can't read the clock (guidelines), so the client passes "now" or the date.
5. **Version history on submitted notes** (Therap Case Notes): "Edited · see original" for admins.
6. **Staff see their own gaps**: on Dash during and just after a shift, "2 residents have no PM notes from you". PLAN §13 already lists "required logs before clock-out" as Later. A soft reminder at clock-out ("You have no notes for Ms. A today. Clock out anyway?") is cheap and fits Step 8's card (Decision Q9).

---

## 7. Convex modelling

### 7.1 Lazy creation and races

- **Convex mutations are serializable.** "At the end of the transaction, the writes all commit if every version in the read set is still the latest version of that record"; conflicts are retried automatically ("we can simply re-run the transaction"; docs.convex.dev/database/advanced/occ). There are **no unique constraints**. Uniqueness comes from reading the index range inside the mutation.
- **Get-or-create is safe:** `ensureDailyLog(residentId, date)` reads `by_residentId_and_date` `eq(resident).eq(date).unique()`. If absent, it inserts. Two staff racing: both read the empty range; the first commits; the second's read set is invalidated → **retried** → sees the row → returns it. One log, no error. Test it with two concurrent mutations in convex-test.
- **Create on first write, not on open (challenge to the draft).** "The log materializes the moment the first staff member opens" means a resident who is only *looked at* gets an empty log. That muddies the missing-log board ("log exists" ≠ "documented") and writes from a read path. Instead:
  - opening "Today" is the Step 10 grant mutation (`openLog` → `residentAccessLog` row, kind `log` or `profile`), which writes no log;
  - the screen renders the plan version for that date plus any existing entries;
  - the first **Sign and save** (or "Away today") calls a mutation that gets-or-creates the log and inserts the entry in one transaction.
- **Contention:** each entry is its own document. Avoid a counter or "shifts done" array on the `dailyLogs` doc patched by every save. Two staff saving at once would conflict and retry (harmless, but avoidable). Derive "AM/PM/MN has entries" from the entries (≤ ~40 per log). Only patch the log for day-level state (away, review), which is rare and admin-driven.
- **Plan version races:** "Update plan" vs a staff save on the same day. The save reads the plan version effective on the date and stores its id. The update inserts a new version effective from a date. If the update is effective *today*, the version a staff member saw may be superseded mid-shift; store the version id on the entry, not just the log, or refuse a version whose `effectiveFrom` ≤ any existing log date (judgment: **new versions start tomorrow by default; "from today" behind More options, only before any entry exists today**).

### 7.2 Schema sketch (non-binding; domain modelling refines it)

```
residentPlans            one per resident; holds the current pointer only (optional)
planVersions             orgId, residentId, homeId, effectiveFrom ("2026-04-14", home-local),
                         program ("IDD"|"AMI"), crspName?, scCmName?, iposGoals[≤4] (≤200 each),
                         authorizedClsMinutes, authorizedPcMinutes (per day),
                         objectives[≤18]: { code ("C1".."C11"|"P1".."P7"), description (≤200),
                                            shifts ("AM"|"PM"|"MN")[], typicalMinutes? },
                         confirmedAt, confirmedBy, createdBy
                         — immutable once any log references it; edits = a new version
                         indexes: by_residentId_and_effectiveFrom
dailyLogs                orgId, homeId, residentId, date ("YYYY-MM-DD"), planVersionId,
                         away?: { kind: "leave"|"hospital", note? },
                         reviewedBy?, reviewedAt?, reviewedVersion? (entries changed after review → "Needs review")
                         indexes: by_residentId_and_date (unique by code), by_homeId_and_date
logEntries               orgId, logId, residentId, homeId, date, shift ("AM"|"PM"|"MN"),
                         service ("CLS"|"PC") — derived from code, stored for indexes,
                         code, startAt, endAt (UTC ms), minutes, taskId, progressCode?, narrative (≤1000),
                         authorId, signedName, signedCredentials, signedAt,
                         status ("current"|"superseded"|"voided"), replacesId?, reason? (addendum/correction),
                         lateEntry? (derived at write: signedAt > end of next day)
                         indexes: by_logId_and_status, by_authorId_and_startAt (volume report), by_orgId
members.credentials?     short text ("DCW", "CNA", "QIDP"…), admin-set, printed with signatures
homes.shiftWindows?      { AM, PM, MN } start minutes (home-local), default 07:00/15:00/23:00
```

**Notes on the sketch:**
- **Versions as rows** (`status: superseded`, `replacesId`) rather than an embedded array: bounded reads stay simple, and an addendum is just another row. A day's current entries are `by_logId_and_status` `eq(log).eq("current")`.
- **Progress code optional** for Task IDs that aren't skill work (H, LOA, ED, R)? The form has one per entry. Ask (Decision Q6). Default: required except for H, LOA and ED.
- **Narrative required** for every entry (DWIHN's page 2 has one per entry). A minutes-only entry would make page 1 show minutes with no page-2 support, which is "unsupported clinical documentation".
- **Not stored:** totals, windows, the page-1 grid, the clock check. All derived at read time (PLAN draft already says so for totals).
- **Audit:** `auditLog` rows for each write with ids, codes, minutes, counts. **Never the narrative** (Step 10 §10 privacy rule). The narrative's history lives in `logEntries` versions (§3.3).

### 7.3 Read bounds

| Read | Bound (Precious AFC: ≤ 18 residents, 3 homes) |
|---|---|
| Staff "Today" for one resident | 1 log + ≤ ~60 entries (`current`) + 1 plan version + author names |
| Home board for a date | ≤ 18 logs (`by_homeId_and_date` `eq(home).eq(date)`) + their current entries (≤ 18 × 60 = 1,080 small docs) — or a lighter "which shifts have entries" read per log with `.take(60)`. Well inside 32,000 docs / 16 MiB per transaction (Convex limits). |
| Monthly export, one resident | ≤ 31 logs + ≤ 31 × 60 = 1,860 entries × ≤ ~1.2 KB ≈ **2.3 MB**, plus versions for markers. One query fits (16 MiB read limit); paging by week is a safe fallback if narratives grow. |
| Clock check for one entry or day | the author's punches in a ±1-day window: a few rows |
| Volume report | one member's entries in a shift window via `by_authorId_and_startAt`: tens of rows |

Every list uses `.take(n)` or `.paginate()` (guidelines). A day with > 60 current entries is refused (`VALIDATION`), a cap that also makes cloning visible (judgment; tune with real data).

### 7.4 Access, grants and privacy (from Step 10, applied)

- Every daily-log query calls `requireResidentGrant` (Step 10 §6). The screen opens a grant first. Staff writing notes are staff viewing PHI, so it is logged.
- Staff see and write logs for **current residents of active homes**. Admins see all, including moved-out residents' past logs (records kept, §3.4).
- **Staff edit only their own entries, and only until review** (§3.3). Admins review/sign and add addenda, never edit staff text.
- **The header's MHWIN ID and program are admin-only fields in Step 10.** Staff entry screens don't need them. The print/PDF view is admin-only, so the restriction holds (judgment).
- **Notifications and email:** missing-note reminders say "Notes need attention at Merritt" with no resident fields, ids only in rows (Step 10 §10). Never email narratives.
- **URLs:** no resident or log id in the URL. The notes screen is component state under `/[orgSlug]/residents` (or a new `/[orgSlug]/notes` route with no ids) (Step 10 §10).
- **IdleGate** wraps the notes screens (Step 10 §9.3 planned it).
- **Narratives are free text and PHI-dense:** cap length (1,000), `autoComplete="off"`, no `console.*`, and extend the **sentinel test** with a narrative marker.

### 7.5 Time

- `date` is the home-local calendar date (string). Entry times are UTC instants. Shift columns come from home-local minutes (§4.4). Use `convex/lib/localTime.ts`. Queries never call `Date.now()`; the board takes `today` from the client (guidelines).

---

## 8. Recommendations

### 8.1 Changes to the PLAN §3 Step 11 draft

1. **Title and codes:** "DWIHN Daily Progress Note, licensed settings, **H2016 (CLS) & T1020 (PC)**, per diem". Drop H2015/H0043 from Step 11 framing. EVV does not apply (§4.2).
2. **Plans become effective-dated versions** (`effectiveFrom` date, immutable once used), with **authorized CLS/PC minutes per day**, **CRSP name**, SC/CM name, program (IDD/AMI) and ≤ 4 IPOS goal lines. The monthly prompt stays as a "still current?" nudge (§2.3).
3. **Entries:** one per staff × objective × shift, each with start/end instants, minutes, Task ID, progress code, a required narrative and an attestation signature (name + credentials + server time). Page-1 minutes, initials and the START/END window per (service, shift) are **derived** (§1.4, §7.2).
4. **Logs are created on the first save, not on open.** Opening writes only the access-log grant (§7.1).
5. **LOA/hospital is a day-level "Away today"** state (leave / hospital), not billable; partial days use H/LOA Task IDs (§1.7).
6. **"Editable after submission" becomes "versioned":** authors edit their own entries until admin review (each edit re-signed, the original kept); after review, addenda with a reason. Late entries are labelled (§3.3).
7. **Supervisor review** = an admin e-signature per day; a change after review returns the day to "Needs review" (§3.2).
8. **Retention:** logs and their versions ≥ 7 years from DOS; the 6-year audit purge must not be the only history (§3.4).
9. **Time-clock check** as soft warnings + an admin flag, computed at read time; never flag cross-resident overlap (§4.3).
10. **Export v1 = admin print view in the DWIHN layout + `window.print()`**, logged as an `export` access row; a pdf-lib "Download PDF" later (§5.2).
11. New small fields: `members.credentials?`, `homes.shiftWindows?` (§7.2).

### 8.2 Simple-first shape (PLAN §11 Dec 21 rule)

- **Staff default:** "Notes" shows today's residents at my home with my shift's status. Tap → my shift's objectives → per objective "Add note" (time prefilled from now, task and progress chips, narrative, Sign and save). "Away today" behind ⋯.
- **More options (staff):** another shift's column (cover shifts), a past date (late entry, labelled), "No service this shift" with a reason.
- **Admin default:** a home board for today (residents × AM/PM/MN, authorized-hours meters), "Needs review" (sign days), plan setup per resident (a short wizard: program, hours, goals, objectives with shifts).
- **More options (admin):** plan history, addenda, the clock-check report, the volume report, print month, plan version "from today".
- Responsive 320 → 1920 px: on phones the objective rows are a single column with a bottom-sheet editor. On desktop the board is a grid and the review screen mirrors the page-1 layout.

### 8.3 Build order (suggestion)

- **11a:** plan versions + admin wizard; staff entry (own shift, sign and save, versions); away days; home board; access grant + IdleGate; tests (races, grants, cross-org, staff-can't-edit-others, sentinel).
- **11b:** admin review/sign-off, addenda after review, late-entry labels, clock check + volume report, print month (export row), monthly "still current?" prompt.

---

## 9. Questions for Baba (recommended defaults in **bold**)

1. **Will Precious AFC ask DWIHN Residential Services in writing whether electronic progress notes with in-app e-signatures are acceptable** (their deck says digital signatures are prohibited; their Q&A says a secure e-signature program is fine)? *Default: **yes, before go-live; build the e-signature as designed (§3.2) meanwhile. Keep paper as the fallback until DWIHN answers.***
2. **Does a printout have to be DWIHN's exact PDF layout, or is "the same fields, laid out like the form" enough?** *Default: **our print view mirroring the form (§5.2); fill DWIHN's own PDF only if DWIHN requires it.***
3. **Is Precious AFC certified as a specialized residential program (needed for H2016/T1020) at all three homes, and are all residents DWIHN-funded?** *Default: **assume yes; residents without DWIHN funding simply have no plan and no notes (notes are per resident, optional).***
4. **Which date does a night (MN) shift belong to, and what are each home's shift times?** *Default: **AM 7–3, PM 3–11, MN 11–7 per home; an entry's date is the calendar date it started (midnight-to-midnight billing day), unless Precious AFC's paper practice is the 7-to-7 day, then make that the home setting.***
5. **How often should admins confirm a resident's plan?** *Default: **no fixed cycle; a plan change starts from tomorrow; a "still current?" nudge after 35 days without a confirm; a new version whenever the IPOS, the hours or the SC/CM change.***
6. **Are a progress code and a narrative required on every entry?** *Default: **narrative always; progress code required except for H, LOA and ED entries.***
7. **When is an entry "late", and until when may staff fix their own notes?** *Default: **late = saved after the end of the day following the service; staff edit their own entries (each edit kept and re-signed) until an admin reviews the day; after that, only addenda with a reason.***
8. **Keep daily logs (and their edit history) at least 7 years, and exempt them from the planned 6-year audit purge?** *Default: **yes: 7 years from the date of service (Medicaid), never deleted while the org is a customer.***
9. **Remind staff at clock-out if they have no notes for a resident this shift?** *Default: **a soft reminder on the clock-out card ("No notes yet for 2 residents. Clock out anyway?"), never a block (blocking stays Later in PLAN §13).***
10. **Who can review and sign a day?** *Default: **any admin. A Manager or "designee" role is Later (PLAN §4: Admin and Staff only).***
11. **A resident moves to another home of the org mid-day: which home's log holds that day?** *Default: **the receiving home's (matches Step 10's same-day stays); the leaving home's entries that morning move with the resident's log.***
12. **What credentials do Precious AFC's staff carry (DCW, CNA, QIDP, none)?** *Default: **a free-text "Credentials" field per staff member, set by admins, defaulting to "DCW".***
13. **Should staff see the time-clock warning ("You weren't clocked in at 6:10 AM")?** *Default: **yes, as a warning at save; admins get a review list; never a block.***
14. **Export: one resident-month at a time, or a whole home's month?** *Default: **one resident-month (what a case manager or inspector asks for); a home batch is Later.***

---

## 10. Risks

- **DWIHN rejects electronic signatures.** Mitigation: Q1 early; the model already stores author, time and credentials per entry, so a paper-signature step could be layered on (print, sign, scan as a Step 10 document) without changing data.
- **Cloned notes by habit.** Staff will want "same as yesterday". Mitigation: no copy-forward, the duplicate-text warning, task/progress chips that make honest short notes fast, admin review.
- **Authorization money at risk unseen.** Mitigation: per-day meters against authorized minutes on the board.
- **Plan edits rewriting history.** Mitigation: immutable versions referenced by logs.
- **Time-clock warnings teaching staff to fake times.** Mitigation: warn, never block; compute at read time; admins resolve.
- **Night-shift date ambiguity** producing double-counted or missing billing days. Mitigation: Q4 before build; one rule per home; tests across midnight and DST.
- **Narratives leaking into non-PHI channels** (audit rows, notifications, errors, logs). Mitigation: the Step 10 sentinel test extended with narrative markers.
- **Retention mismatch** (6-year audit purge vs 7-year Medicaid). Mitigation: Q8; history lives with the entries.
- **DWIHN revises the form.** Mitigation: the print view maps from our model, so a layout change is a template edit. Option C (filling DWIHN's PDF) would break on every revision.
- **Source freshness:** the code chart appendix found is the Aug 2020 revision, and the MSV attachment is the FY19 copy (⚠: newer versions may exist). The MPM (Oct 1, 2026) and DWIHN's 2026 deck are current.

---

## Sources

**Project files (read this session):**
- `PLAN.md` §3 (Steps 8–12), §4–§11
- `docs/step-10-phase0-research.md` (format)
- `docs/step-10-phase0-domain-model.md` §3, §5.6, §6, §7, §9, §10
- `docs/step-9-phase0-research.md` (format)
- `GLOSSARY.md`
- `convex/schema.ts` (members 102–117, punches 470–506, residents 725+)
- `convex/lib/residentAccess.ts`
- `convex/_generated/ai/guidelines.md` (clock in queries, bounded reads, `.unique()`)

**DWIHN (downloaded and text-extracted unless marked):**
- Licensed form, *Daily Progress Note, Specialized Licensed Settings for CPT Codes H2016 & T1020*, Revision 10.2.2023 (fillable; 190 AcroForm fields listed this session): https://dwihn.org/sites/default/files/2026-02/DWIHN_LICENSED_Standardized_Progress_Note_(BLANK-Fillable)_10.02.23_.pdf
- *Specialized Residential Standardized Progress Note Training*, RS revision 2/17/2026: https://dwihn.org/sites/default/files/2026-02/DWIHN_Standardized_Progress_Note_PPT_Presentation_(02.17.2026).pdf
- *Residential Services Training FAQ Sheet, Standardized Progress Note Q & A*, Aug 30, 2024: https://dwihn.org/sites/default/files/2026-03/Standardized_Progress_Note_Training__Q-A_Sheet_08302024.pdf
- Corporate Compliance provider meeting packet, Aug 30, 2024 (includes the Sept 3, 2024 implementation memo): https://dwihn.org/sites/default/files/2026-03/Residential_Packet_8.30.2024_(1).pdf
- *Residential Provider Meeting Q&A*, Feb 27, 2026 (includes MMP 24-21 and the Feb 24, 2026 cybersecurity memo): https://dwihn.org/sites/default/files/2026-03/Residential_Provider_Meeting_Q_and_A_2.27.26.pdf
- *Provider Manual FY 23/24* (pp. 57, ~76, 91, 99–101): https://dwihn.org/sites/default/files/2026-01/provider_manual-23-24.pdf
- Document Library: https://dwihn.org/about-us/document-library (⚠ via search result)
- Old `dwihn.org/resources/upload/...` links (e.g. the 2023 Guidelines & Instructions) return 404 as of this session.

**MDHHS:**
- *Michigan Medicaid Provider Manual*, version Oct 1, 2026 (downloaded whole): https://www.mdch.state.mi.us/dch-medicaid/manuals/MedicaidProviderManual.pdf. Cited:
  - General Information for Providers §14.1 (p. 49), §14.4 (pp. 49–50), §14.7 (p. 51);
  - Behavioral Health and IDD Supports and Services §1.9 (p. 9), §2.1 plan of service (p. 10), §11 and §11.3 (pp. 106–107);
  - Electronic Visit Verification §1, §2.2, §3.1, §3.2.B (pp. 1–5).
- *Reporting of Community Living Support per diem (H2016) and Personal Care per diem (T1020) in Licensed and Certified Residential Settings*, code chart appendix, effective 10-1-2016, revised Aug 2020 (pp. 4–9), in: https://www.michigan.gov/documents/mdhhs/FINAL_MHCodeChart_July2021_2_738117_7.pdf
- *Medicaid Services Verification — Technical Requirements*, PIHP contract Attachment P6.4.1, FY19 (copy hosted by Macomb County CMH): https://mccmh.net/wp-content/uploads/2024/12/Medicaid-Services-Verification-Technical-Requirements.pdf
- MMP 23-76 (EVV, Dec 15, 2023; Aetna Better Health copy): https://fr.aetnabetterhealth.com/content/dam/aetna/medicaid/michigan/provider/pdf/abhmi_Final_Bulletin_MMP_23-76-EVV.pdf
- MMP 24-21 (EVV implementation, May 31, 2024), reproduced in the DWIHN Feb 27, 2026 Q&A above
- MMP 26-10 (EVV compliance, issued Feb 27, 2026, effective Apr 1, 2026; AlayaCare copy): https://alayacare.com/wp-content/uploads/2026/05/Final-Bulletin-MMP-26-10-EVV.pdf
- MDHHS EVV hub: https://www.michigan.gov/evv (⚠ via search result)

**Other Michigan:**
- MCL 450.837 (UETA §7): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-450-837
- MCL 450.839 (UETA §9, attribution): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-450-839
- LARA *AFC Technical Assistance Manual*, rev. 10/7/2026 (p. 11, p. 50, R 400.641 TA p. 53): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf
- HealthWest (Muskegon CMH), *Documenting CLS, Skill Building, and Respite Care*: https://healthwest.net/wp-content/uploads/2026/09/Documenting-CLS-Skill-Building-and-Respite-Care.pdf

**CMS / HHS:**
- *Medicare Program Integrity Manual*, ch. 3 (Rev. 13971, issued 09-30-26), §3.3.2.4 (Rev. 13008) and §3.3.2.5 (Rev. 12633): https://www.cms.gov/regulations-and-guidance/guidance/manuals/downloads/pim83c03.pdf
- CMS fact sheet *Documentation Integrity in Electronic Health Records*: https://cms.gov/files/document/ehrdocumentationfs062816pdf
- CMS *Ensuring Proper Use of Electronic Health Record Features and Capabilities: A Decision Table*: https://cms.gov/files/document/ehrdecisiontable062816pdf
- CMS fact sheet *Medicaid Documentation for Behavioral Health Practitioners*: https://cms.gov/Medicare-Medicaid-Coordination/Fraud-Prevention/Medicaid-Integrity-Education/Downloads/docmatters-behavioralhealth-factsheet.pdf
- HHS-OIG, Indiana unsupported community integration and habilitation services (⚠ search excerpt only): https://oig.hhs.gov/reports/all/2021/indiana-received-over-22-million-in-excess-federal-funds-related-to-unsupported-community-integration-and-habilitation-waiver-services-at-12-selected-service-providers/
- HIPAA Security Rule controls: as cited in `docs/step-10-phase0-research.md` §2.3

**Convex:**
- OCC and atomicity: https://docs.convex.dev/database/advanced/occ
- Limits: https://docs.convex.dev/production/state/limits

**PDF tooling:**
- pdf-lib README: https://github.com/Hopding/pdf-lib
- PDFKit accessibility: https://pdfkit.org/docs/accessibility.html
- Chromium blog, tagged PDF in Chrome 85 (⚠ search excerpt): https://blog.chromium.org/2020/07/using-chrome-to-generate-more.html

**Competitors:**
- SETWorks: https://set-works.com/ (fetched)
- Therap ISP Data release, Nov 7, 2024: https://prnewswire.com/news-releases/therap-enhances-person-centered-data-collection-tools-and-expands-data-submission-window-to-improve-individual-service-plans-and-long-term-care-within-the-human-services-sector-302298909.html (fetched)
- Therap case-note update history (ND HHS, ⚠ search excerpt): https://www.hhs.nd.gov/sites/www/files/documents/1915i/how-to-edit-case-notes-in-therap.pdf
- Axiom1 release note May 18, 2026 (⚠ search excerpt): https://axiom1.zendesk.com/hc/en-us/articles/49360888938388-System-Update-5-18-2026
