# Step 10 — Phase 0 Research
## Residents and launch readiness: Michigan AFC record rules, HIPAA, BAAs, competitor features, security, production, UX, decisions

**Written:** 2026-12-22
**Purpose:** primary-source findings that Baba, backend-demon and frontend-god can plan Step 10 from. PLAN §3 lists three parts for Step 10:
- residents, grouped by home;
- "Convex Professional + BAA, Resend BAA";
- production deploy, a backup review, a real-data migration plan and a final security pass.

This doc also corrects one PLAN assumption. Resend **will not** sign a BAA (§3.3), so the "Resend BAA" line becomes "**PHI never goes in email**", which is already the rule from Dec 20.

**How sources are marked:**
- Sources are rule and statute text, LARA's own Technical Assistance Manual, HHS/CMS pages, vendor security, pricing and docs pages, and project code.
- The **LARA AFC Technical Assistance Manual, revised Oct 7, 2026** was downloaded and text-extracted (`pdftotext`) this session. Page numbers are the manual's own. It quotes the consolidated *Licensing Adult Foster Care Facilities* rules (R 400.601–R 400.745). Older rule numbers (R 400.14xxx small group, R 400.15xxx large group, R 400.1401+ family homes) are cited only to show that the substance did not change.
- **⚠** means a search-engine excerpt or a secondary write-up only, not a fetched first-party page.
- **⚠ unverified** means I couldn't confirm the claim.
- **Judgment**, marked as such, is my reading, not legal advice. PLAN §9 says HIPAA status and legal questions go to a real lawyer. Several decisions below say "ask the lawyer" for that reason.

---

## 0. Project context this builds on

- **PLAN §3 Step 10:** "Residents grouped by home · Convex Professional + BAA, Resend BAA · Production deploy, backups reviewed, real-data migration plan, final security pass."
- **PLAN §6:**
  - "**Fake data only** until the Convex BAA is signed. No resident names anywhere until Step 10."
  - The `residents` placeholder row is `orgId, homeId, name, mhwinId, dob, serviceType, (TBD)` with `by_orgId`, `by_homeId`.
  - Soft delete only. Audit log is append-only, "every org-data mutation writes a row", with six-year retention.
- **PLAN §9:** "PHI = resident data. Treat the whole app as sensitive. BAAs before real resident data: Convex (Professional+), Resend, any vendor touching PHI. … keep data FHIR R4-friendly. HIPAA status and legal questions → a real lawyer."
- **PLAN §11 decisions that bind Step 10:**
  - "Staff see all residents, grouped by home" (undated).
  - "MHWIN ID lives on resident profile; SC/CM name on the monthly plan" (Oct 23).
  - "Daily logs moved after residents (Step 11) — they're PHI" (Oct 11). Incident reports (BCAL-4607) are Step 12 (Oct 23).
  - "**no resident data / PHI in any email, ever** — Resend won't sign a BAA" (Dec 20).
  - "Sending domain + app hosting (`SITE_URL`) still open" (Dec 20).
  - "Dev-only invite-link logging behind an env flag (default off, refused on prod)" (Dec 20).
  - Simple-first product rule (Dec 21).
  - Notes carry "no resident information" hints and are never emailed (Dec 21, Dec 22).
- **PLAN §10 open:** "Next app hosting (Vercel?) and whether it needs a BAA" · "Email sending domain (Resend)".
- **PLAN §12 Step 10 items (already parked):**
  - verify `/api/auth` error format on prod;
  - "resident identifiers never go in URLs";
  - add `src/app/robots.ts`.
- **PLAN §13 Later:** "MAR with sign-off · incidents with escalation · vitals, appointments, documents · resident funds ledger".
- **Code as it stands:**
  - `convex/convex.config.ts` declares the Convex env vars: `RESEND_API_KEY`, `RESEND_TEST_MODE`, `EMAIL_FROM`, `DEV_LOG_AUTH_LINKS`, `SITE_URL`.
  - `convex/lib/email.ts:124-145` `devEmailLoggingEnabled` already fails closed on any deployment other than the one the flag names, and whenever Resend test mode is off.
  - `convex/auth.config.ts` uses `CONVEX_SITE_URL`.
  - `src/components/convex-client-provider.tsx` reads `NEXT_PUBLIC_CONVEX_URL`.
  - `next.config.ts` is empty: no security headers.
  - `src/proxy.ts` runs Convex Auth's Next middleware on every non-asset path.
  - **No server-side Convex reads in `src/`**: there is no `fetchQuery`, `preloadQuery` or `convexAuthNextjsToken` (grep, this session). All org data flows browser ↔ Convex directly. That matters for the Vercel BAA question (§3.2).
  - `convex/crons.ts` has one job, the hourly Resend body cleanup. **The "monthly cron, 6-year window" for audit retention (PLAN §11, Nov 14) does not exist yet.** Nothing deletes audit rows today, which is safe.
  - `src/app/[orgSlug]/residents/page.tsx` is an empty `SectionEmpty`.
  - Convex Auth defaults (`node_modules/@convex-dev/auth/dist/server/implementation/`):
    - session total lifetime 30 days (`sessions.js:4`, overridable by `AUTH_SESSION_TOTAL_DURATION_MS`);
    - inactive lifetime 30 days (`refreshTokens.js:2`, `AUTH_SESSION_INACTIVE_DURATION_MS`);
    - JWT lifetime 1 hour (`tokens.js:4`).
  - Convex queries **cannot write**: "Queries are read-only, no write methods are available" (`node_modules/convex/dist/esm-types/server/registration.d.ts:170`). That shapes the "who viewed" design (§5.2).

---

## 1. What resident data a Michigan AFC home must keep

### 1.1 Which rule set applies

- The TA Manual (rev. 10/7/2026) quotes the consolidated rules. **R 400.603(1):** "R 400.601 to R 400.697 in parts 1 and 2 of these rules are applicable to **all adult foster care facilities**" (p. 10).
  - So the record rules below apply the same way to family, small group and large group homes. We don't need to know Precious AFC's licence type for record-keeping.
  - We do still need it for other things, e.g. R 400.717–745 fire rules for ≤ 6 residents.
- The pre-consolidation rules say substantially the same on records, so the findings are robust either way:
  - R 400.14316 (small group) and R 400.1422 (family) both require a separate record kept "2 years after the date of a resident's discharge" (LII copies of both, fetched).
  - The Aug 4, 2025 *Group Homes* TA Manual quotes R 400.14316 with the same list (p. 62–63).
- ⚠ unverified, the same as Step 7 research §4: the consolidated rules' exact effective date. The 10/2026 manual presents them as current.

### 1.2 The resident record: required contents (R 400.691)

**R 400.691(1):** "A licensee shall complete and maintain a separate record for each resident that includes all of the following" (TA Manual pp. 108–109).

| Item (rule text) | Kind of data | Fits Step 10 v1? (judgment) |
|---|---|---|
| (a) I. full name · II. **Social Security number** · III. date of birth · IV. marital status · V. veteran's status · VI. gender identity · VII. former address | Identity ("face sheet") | Name, DOB: **yes**. SSN: **no** (§1.6). Others: optional fields behind "More details". |
| (a) VIII. name, address, contact of "identified contact or designated representative" | Contacts | **Yes**: emergency contacts / representative |
| (a) IX. person and agency responsible for placement | Contacts | **Yes**, as a contact with role "Placing agency / case manager" |
| (a) X. funeral provisions, preferences, contact · XI. religious preference | Identity | Optional fields |
| (b) date of admission · (c) date of discharge and the address moved to | Stay | **Yes**: admission date required, discharge = soft "move out" |
| (d) I. health care appraisals · II. **medication administration record** · III. preferred health care professional and hospital · IV. medical insurance · V. instructions for supervising medication and procedures · VI. **emergency care instructions and advance directives** | Health | III, IV, VI as fields. I and V as **documents**. II (MAR) **out of v1**. |
| (e) resident care agreement · (f) assessment plan | Signed forms | **Documents**, with a "next review due" date (§1.3) |
| (g) "Admission and monthly weight record" | Measurement | Small and required. **Decision Q8.** |
| (h) incident reports | Report | **Step 12** |
| (i) resident funds and valuables record and refund agreement | Ledger | **Later** (PLAN §13 funds ledger). Refund agreement as a document. |
| (j) resident grievances · (k) discharge notice | Records | Documents (v1). A structured grievance log comes later. |

- **R 400.691(2):** a grievance record "must … include the nature of the grievance, the date of the grievance, and a statement indicating how the grievance was addressed" (p. 109).
- **R 400.615**, the resident register, which is a separate record from the resident record. It is a chronological register of **all** residents admitted, with "full name, date of birth, date of admission, date of discharge and location, if known" (p. 14). TA: "the resident register must include every resident that resided at the facility and not just the current residents."
  - The old Group Homes manual adds: "This permanent, chronological record is to be kept as long as the facility is licensed" (R 400.14210 TA, p. 27).
  - **Implication:** a resident list per home with a "Moved out" tab *is* the register, as long as discharged residents are never deleted.
- **DNR handling (R 400.689 TA, pp. 106–107):** the home must "Identify residents who have a valid DNR and verify authenticity", "**Have DNR orders immediately accessible if a crisis occurs**" and "Inform all staff of DNRs".
  - **Implication:** a DNR/advance-directive flag belongs on the face sheet that *staff* see, in a way they can't miss. This is the strongest argument that staff need some resident health data in the app at all.

### 1.3 Timed documents (the compliance clock)

| Document | Rule | When |
|---|---|---|
| Written **assessment plan** | R 400.685(2), (4), (5) | Before accepting the resident. Signed by the resident/representative, the responsible agency (if any) and the licensee "at the time of admission and **annually** thereafter". After an emergency admission: "within **7 calendar days**" (p. 101). (The old rule R 400.14301(5) said 15 days, so the consolidated rule tightened it.) |
| **Resident care agreement** | R 400.685(6) and later subrules | "at the time of a resident's admission". Reviewed at least annually (the old R 400.14301(9) says "at least annually or more often if necessary"). TA: "Electronic records of the resident care agreement are acceptable if the consultant has access" (p. 102). |
| **Health care appraisal** | R 400.685(10) | Completed "within the 90-day period before admission" and "at least **annually** thereafter". Emergency admission: "no later than **30 days** after admission" (TA p. ~104). |
| **Weight** | R 400.691(1)(g) | "Admission and **monthly**" |
| **Discharge notice** | R 400.687(4) | "30-day written notice before discharge", with a copy to the representative and the responsible agency. TA: keep "a copy of the written notice of discharge … in the resident record". |

**Implication (judgment):** a "due soon / overdue" indicator per resident is the cheapest useful compliance feature in v1. It covers the annual assessment plan, care agreement review and health care appraisal, and the monthly weight. The data it needs is a document type plus "date signed/completed", and the next due date is derived (+1 year, +1 month). Competitors sell this as "compliance" (ALIS lists "State forms" and "Community compliance", §4).

### 1.4 Medications (MAR), incidents, funds: what they require (scope context)

- **R 400.675 (medications), TA pp. 85–95.** Staff who supervise medication must "Complete an individual medication log" containing the medication, dosage, label instructions, time, "the initials of the person who administers the medication, which shall be entered at the time the medication is given", and "a resident's refusal". They must "Record the reason for each administration" of PRN medication.
  - The TA also expects a PRN-overuse review and "medication counts" in front of the consultant.
  - LII's copy of the old R 400.14312(4)(b) has the same elements.
  - **Implication:** a MAR is a real-time, per-dose, legally inspected log with pharmacy-order reconciliation. That is a Step-sized feature of its own and a liability if half-built. **Keep it out of v1** (PLAN §13 already has "MAR with sign-off").
- **R 400.693 (incidents), pp. 110–111.**
  - Report to the representative "within 48 hours" for unexpected death, unexpected and preventable inpatient admission, injury from hostility or self-harm needing outside medical attention or police, a disaster or fire evacuation over 24 h, or an elopement.
  - On elopement, police if the resident is not found "within 30 minutes".
  - Records go on "a department-approved form, or a facility form that contains the same information, and retained in the facility for 2 years".
  - "If the department requests an incident report, the licensee shall provide the report **in electronic form within 24 hours**."
  - This is Step 12. Step 10 only has to leave room for an incident to reference a resident.
- **R 400.637 (funds), pp. 43–50.**
  - Valuables record: description, date received, date returned, "signed at the time of receipt and return".
  - Funds: "record in the resident record a resident funds and itemized transactions".
  - "Electronic forms are acceptable."
  - The old R 400.14315 adds limits ($200 cap, $20 immediate access) and an annual accounting.
  - **Later**, and no money data in v1.

### 1.5 Retention, consultant access, confidentiality, the resident's own copy

- **Retention:**
  - resident records: "kept on file in the facility for **2 years** after the date of resident discharge unless a shorter retention is specified" (R 400.691(3), p. 109);
  - incident reports: 2 years (R 400.693(3));
  - the latest assessment plan: "up to 2 years after discharge" (R 400.685(4));
  - the register: as long as licensed (above).
  - **Judgment:** the app should never hard-delete resident data while the org is a customer. A discharged resident is soft-moved-out. Purge only on org exit (§5.9), or later through a deliberate "purge discharged > N years" tool.
- **Electronic records are fine, if the consultant gets access.** TA, repeatedly:
  - "Electronic records are acceptable if the consultant is given access to the electronic records" (R 400.617-era text, p. ~12);
  - "Electronic forms and records are acceptable" (pp. 43–50);
  - "Electronic records are acceptable as long as the consultant is given **prompt access**" (p. 50).
  - R 400.605(1): "make available to the department any document necessary to determine compliance".
  - The TA recommends "a centralized, clearly labeled system (binder or secure digital folder)" and the division's *Example Resident Record Format Outline* (p. 15–16).
  - **Implication:** during an unannounced inspection an admin must be able to open a resident's record and show or print each required item quickly, at the home, possibly on a phone. A per-resident "Record checklist" (each R 400.691 item: on file / missing / due) is exactly what a consultant walks through.
  - **Do not give consultants their own logins in v1** (judgment). The admin shows the record. A read-only "inspector" role is Later.
- **Confidentiality (statute):**
  - MCL 400.712(3) (AFC Facility Licensing Act §12(3)): "The records of the residents of a facility shall be confidential and properly safeguarded." They are open only to the department director and agents, a contracting state department, parties to a contested case, or by court order.
  - They are open to the resident "unless medically contraindicated" and to the guardian.
  - Resident rights R 400.681(3)(r): "Have confidentiality of records" (p. ~99).
  - R 400.701 / old R 400.14207 TA: written personnel policies must cover "Confidentiality requirements, including requirements specified in law" (Group Homes manual p. 21).
- **The resident's copy:** R 400.687(10): "A licensee shall provide copies of resident records when requested by the resident and resident's designated representative", at no more than copy cost (p. 106). **Implication:** a "Print / download record" for admins is a real requirement (Later in the app; paper still works in v1).
- **Staff schedule records (already relevant):** R 400.639(3) keeps the daily schedule 90 days (Step 8 research §3.6). Nothing new for Step 10.

### 1.6 Social Security numbers: don't store them in v1

- R 400.691(1)(a)(II) lists SSN in the resident record.
- Michigan's Identity Theft Protection Act defines "personal information" as a name linked to an SSN, a driver licence/state ID number, or a financial account number with its access code (MCL 445.63(r)).
- A breach of *unencrypted* personal information triggers notice to residents "without unreasonable delay" (MCL 445.72(1)). A vendor that maintains data it doesn't own must notify the owner (MCL 445.72(2)).
- **Judgment:**
  - SSNs add breach-notice exposure (state law, on top of any HIPAA exposure) for no workflow benefit in v1. Nothing in the app uses them.
  - The paper record or the operator's existing system can keep the SSN, and the rule doesn't say the record must be in one medium.
  - The same goes for insurance member IDs (store "Medicaid / Medicare / other" as free text, no IDs) and bank or funds data.
  - **Decision Q6.**

---

## 2. Does HIPAA apply?

### 2.1 The test

- **Covered entity** (45 CFR 160.103) includes "A health care provider who transmits any health information in electronic form in connection with a transaction" for which HHS adopted a standard. **Health care provider** includes any "person or organization who furnishes, bills, or is paid for health care in the normal course of business". **Health care** means "care, services, or supplies related to the health of an individual" (LII, fetched).
- CMS "Are You a Covered Entity?" decision chart: if a provider does not conduct the standard transactions electronically, it "is not a covered health care provider" (⚠ via search excerpt of the CMS chart). Per HHS FAQ, a provider becomes covered if "their paper claims were submitted to a health care clearinghouse or a billing service" that converts them (⚠ via search excerpt).
- **Direct data entry counts.** DDE is "the direct entry of data (for example, using dumb terminals or web browsers) that is immediately transmitted into a health plan's computer" (45 CFR 162.103). A provider using a plan's DDE "must use the applicable data content and data condition requirements of the standard" (45 CFR 162.923(b)). (⚠ both via search excerpt of the CMS DDE guidance.)
- **Business associate** (160.103): one who "creates, receives, maintains, or transmits protected health information" on a covered entity's behalf, including subcontractors of a business associate. If the operator is covered, **we (the SaaS) are their business associate**, and Convex and any other PHI-touching vendor are our subcontractors. Each link needs a BAA (45 CFR 164.308(b), 164.502(e)).

### 2.2 What that means for AFC operators

- **Private-pay-only AFC homes that bill nobody electronically are usually *not* covered entities** (judgment from the test above). That is the "most AFC homes aren't covered" intuition.
- **Precious AFC is probably different (judgment, ask the lawyer):**
  - Its residents are DWIHN clients with IPOS plans, CLS/PC service codes, MHWIN IDs and SC/CM case managers (PLAN Step 11, §11 Oct 23).
  - If the home bills DWIHN (a Medicaid managed-care plan) for CLS/PC **electronically**, it is a covered entity. That includes entering claims or encounters through a web portal (DDE), or through a billing service or clearinghouse.
  - **Ask Baba how Precious AFC bills DWIHN** (Decision Q1).
- **Even if not covered, the data is still regulated:**
  1. **AFC Licensing Act:** resident records "shall be confidential and properly safeguarded" (MCL 400.712(3)).
  2. **Michigan Mental Health Code:** information "acquired in the course of providing mental health services to a recipient shall be kept confidential", and the section names a "contract provider" among record holders (MCL 330.1748(1)).
     - Judgment: a home delivering CMHSP/PIHP-funded CLS is plausibly a "contract provider". The statute doesn't define the term, and the lawyer should confirm.
     - Disclosure is allowed only as §748/748a permit (consent, court order, treatment/coordination/payment, and so on).
  3. **DWIHN provider contract:** network providers typically sign HIPAA/confidentiality terms with the PIHP. ⚠ unverified; I found no public DWIHN contract text. Ask Baba for Precious AFC's DWIHN agreement.
  4. **Breach notice:** MCL 445.72 if names plus SSN/ID/account numbers leak (§1.6).
  5. **Our own contracts and privacy policy** (§5.7).
- **Bottom line (judgment):** build as if HIPAA applies. The HIPAA Security Rule is the most concrete checklist available, BAAs for Convex are cheap (§3.1), and a SaaS that wants many AFC operators will meet covered ones. PLAN §9 already says this.

### 2.3 The HIPAA Security Rule controls that map onto the app

From 45 CFR 164.312 and 164.308 (LII, fetched). "R" means required and "A" means addressable.

| Control | Rule | What it means here |
|---|---|---|
| Unique user identification (R) | 164.312(a)(2)(i) | Already true: no shared logins (Step 8 decision: no kiosk/PIN) |
| Emergency access procedure (R) | 164.312(a)(2)(ii) | A written "how an admin gets the record when the app is down" (printable face sheets; §5.8) |
| Automatic logoff (A) | 164.312(a)(2)(iii) | Session lifetime (§5.1). Shared house tablets make this real. |
| Encryption (A) | 164.312(a)(2)(iv), (e) | Convex: AES-256 at rest, TLS in transit (§5.4) |
| Audit controls (R) | 164.312(b) | "record and examine activity in information systems that contain or use electronic protected health information". Writes are audited already. **Reads of resident data are not** (§5.2). |
| Integrity (R standard) | 164.312(c)(1) | Soft delete, audit log, no hard deletes |
| Person authentication (R) | 164.312(d) | Verified email + password/Google. No MFA available (§5.1). |
| Risk analysis (R) | 164.308(a)(1)(ii)(A) | A short written risk analysis before real data (launch checklist) |
| Information system activity review (R) | 164.308(a)(1)(ii)(D) | Someone actually looks at access logs (an admin "Recent access" view) |
| Termination procedures (A) | 164.308(a)(3)(ii)(C) | Deactivation already ends access immediately (Step 5.2) |
| Security incident procedures (R) | 164.308(a)(6)(ii) | Incident response runbook (§5.8) |
| Data backup and disaster recovery plans (R) | 164.308(a)(7)(ii)(A)–(B) | Convex daily backups plus a tested restore (§5.5) |
| BA contracts (R) | 164.308(b) | Convex BAA. Vercel BAA if Vercel touches PHI (§3). |
| Breach notice from a BA | 164.410(b) | A BA notifies the covered entity "without unreasonable delay and in no case later than **60 calendar days** after discovery" |

**Coming change:** the Jan 6, 2025 Security Rule NPRM would make MFA and encryption *required*. HHS has moved final action to **no earlier than July 2027**, and the current rule stays in force (⚠ via trade press: Fierce Healthcare, BankInfoSecurity, Paubox, Clark Hill). **Implication:** plan for MFA within a year of launch even though it isn't legally required today (§5.1).

---

## 3. BAAs

### 3.1 Convex: yes, on Professional

- Convex security page (fetched): "Provided businesses subject to HIPAA sign Convex's Business Associate Agreement they may process PHI on the platform." Also "Convex is SOC 2 Type 2 compliant", plus GDPR, and "hosted on AWS".
- Convex pricing page (fetched): **BAA: Professional ✓**, Business/Enterprise ✓, Free/Starter ✗. Professional is "$25 per developer/month". Professional also includes "HIPAA/SOC 2 reports", daily backups, log streaming, a "Standard built-in" audit log and custom domains. SAML/SSO and "Fast backup/restore" are Business+ ($2,500/mo minimum).
- **How to sign:** neither page gives the mechanism (self-serve vs. request). ⚠ unverified. Ask Convex support from the dashboard once on Professional.
- **What the BAA can't fix:** anyone on the Convex *team* can browse production data in the dashboard and read function logs. Keep the Convex team to Baba, never `console.log` resident fields, and treat dashboard data browsing as PHI access (§5.2).

### 3.2 Vercel: available on Pro for $350/month, but maybe not needed

- Vercel Pro docs (fetched, lastUpdated 2026-12-14): Pro platform fee "$20/month", and "**HIPAA BAA**: Healthcare compliance agreements for **$350/month**".
- Changelog (Sep 9, 2025, fetched): "available self service as a paid add on". "You must be on an Enterprise plan to request redlines." It also says "your customers can sign a BAA with you instead of with Vercel".
- HIPAA guide (fetched): "Vercel's HIPAA BAA covers our entire global infrastructure". Covered: CDN, Functions, build pipeline, env vars. Customer duty: "PHI never reaches a preview or test context that isn't covered by your controls". Secure Compute is Enterprise-only. Logs, Analytics, Speed Insights and v0 coverage is **not stated** (⚠ unverified; ask Vercel).
- **Does our Next app touch PHI? (judgment)** Today, no:
  - pages are client components talking to Convex over its own websocket, and there are no server-side Convex reads (§0);
  - Vercel sees static assets, URL paths (logged) and Convex Auth's proxied `/api/auth` requests (tokens and emails, not resident data).
  - The design stays BAA-free on Vercel as long as both of these hold:
    1. **resident identifiers never appear in URLs** (PLAN §12 already says so; use opaque Convex ids and never names, which matters because paths land in Vercel logs);
    2. **no server component, route handler or server action ever reads resident data** (an ESLint rule or review checklist item).
  - Risk: an auth token is not PHI, but it unlocks PHI. Whether a host that proxies auth tokens is a business associate is a lawyer question.
  - **Decision Q3:** skip the $350/mo add-on and keep PHI off Vercel (default), or buy it for belt and braces. Alternatives: Netlify, Cloudflare Pages or a static export also avoid the question. ⚠ I did not research their BAA terms.

### 3.3 Resend: no, never

- Resend security page (fetched): "**Resend is not HIPAA compliant and cannot sign a Business Associate Agreement.**" Also: SOC 2 Type II, TLS 1.3, encrypted at rest, "Email and log data is retained for 30 days", and customer data deleted "within 90 days" after termination.
- **Implication:** the existing rule ("no resident data / PHI in any email, ever", PLAN §11 Dec 20) is the only workable one. Step 10 should:
  - change PLAN §3/§9 "Resend BAA" to "PHI never emailed (Resend can't sign a BAA)";
  - add a test-level guard. Every email builder in `convex/lib/email.ts` takes ids/instants and renders fixed text, so a review rule ("no resident fields reach email code") plus a unit test per template is enough;
  - for resident-related notices later (Step 11 missing logs, Step 12 incidents), email says only "Something needs your attention in Home: open the app" and the detail stays in-app.

### 3.4 Email alternatives if PHI in email is ever wanted

| Provider | BAA? | Source |
|---|---|---|
| Amazon SES | Listed as HIPAA-eligible. "If you have a HIPAA Business Associate Addendum (BAA) in place with AWS, you can now start using Amazon SES" | AWS HIPAA Eligible Services Reference (Last Updated Mar 16, 2026) and the 2019 announcement (⚠ both via search excerpt) |
| Postmark | No: "Postmark is not HIPAA compliant … cannot sign Business Associate Agreements" | Postmark support article (⚠ via search excerpt) |
| Paubox | Sells HIPAA email (it is the source of several "is X HIPAA compliant" articles) | Vendor marketing, not researched |

**Recommendation (judgment):** don't. Email is a notification channel. Even with a BAA, the email lands in staff's personal Gmail, which has no BAA. The app is the record. Keep Resend and keep the no-PHI rule.

### 3.5 Other vendors in the path

| Vendor | Touches PHI? | Note |
|---|---|---|
| Google (OAuth sign-in) | No: identity only | — |
| GitHub (code) | Must not | Never commit real data, exports or seed files with real names (`.gitignore` the export path) |
| Convex log streams / error tracking (none yet) | Would, if logs carry PHI | Keep logs PHI-free. Any future Sentry-type tool needs scrubbing or a BAA. |
| Baba's laptop (backup downloads, CSV exports) | **Yes** | Disk encryption (BitLocker), and delete downloaded snapshots after the restore drill (§5.5) |

---

## 4. Competitor v1 resident feature sets

| Product | Resident profile / face sheet | Contacts | Documents | Notes / logs | eMAR | Incidents | Compliance/forms |
|---|---|---|---|---|---|---|---|
| **ALIS** (go-alis.com, fetched) | "Face sheets", "Digitized resident binder" | not listed | "Move-in paperwork", "Move-in packet", "Applicant checklist" | "Care charting" | "ALIS Clinical & eMAR", "Med Pass", "PRN tracking", "Digital Physician orders", "Pharmacy integration" | "incident tracking" | "State forms", "Community compliance" |
| **StoriiCare** (storiicare.com, fetched) | "detailed digital profiles and care plans" | emergency contacts (via its AI FAQ) | "Document Store" | "Progress Notes" | "Streamlined medication tracking" | "Incident Reports" | "HIPAA & GDPR compliant system" |
| **Eldermark** (eldermark.com, fetched; aladvantage.com now redirects here, so AL Advantage was absorbed) | not stated | "Family & resident comms" | "ElderForms … Document management" | "Clinical care & charting", "Real-time care docs" | "Electronic medication admin" | via "Risk Management" | "One assessment drives the care plan, the eMAR, and the pharmacy order" |
| **Caremerge** (caremerge.com, fetched) | "Senior Living EHR" (no detail) | "Family Engagement" | not stated | not stated | "Senior Living eMAR" | not stated | — |
| **Sevvi** | ⚠ unverified: site didn't resolve (DNS failure) this session | | | | | | |

**Takeaways.**
1. The common core is **profile/face sheet → documents → notes → eMAR → incidents**. eMAR is the most expensive piece and every vendor integrates pharmacies for it. That confirms MAR is not a v1 item for us.
2. **Face sheet** is the industry word for the one-page resident summary. It is also what a consultant or an ER needs. Use it.
3. **Documents with move-in checklists** (ALIS) map directly onto R 400.691's list. A checklist built from the rule is our AFC-specific edge over generic tools.
4. Nobody's public page highlights **who-viewed audit**. It is a compliance back-office feature, not a selling point, but HIPAA wants it (§2.3).
5. Notes/charting is the competitors' daily-use hook. For us that is **Step 11 (DWIHN daily progress note)**, so Step 10 doesn't need a free-text shift log. A generic notes field would duplicate Step 11 and invite PHI into the wrong place. **Decision Q9.**

**Suggested v1 (judgment):**
- **In:**
  - resident list per home (current / moved out);
  - face sheet;
  - emergency contacts and representative;
  - key health flags (DNR/advance directive, allergies, diet, mobility: short free text);
  - preferred doctor/hospital;
  - documents (upload/view, typed, dated, with "next review due");
  - a record checklist;
  - move in / move out / move to another home;
  - access log.
- **Out:** MAR, funds ledger, weights (or a minimal monthly weight: Q8), incident reports (Step 12), daily notes (Step 11), photos, SSN/insurance IDs, consultant logins, family portal.

---

## 5. Security and launch readiness

### 5.1 Auth hardening

- **Already done** (Steps 5.0–5.2):
  - verified email (OTP), password reset with rate limits;
  - Google sign-in refused when Google reports the email unverified;
  - `RATE_LIMITED` errors;
  - immediate access end on deactivation;
  - last-admin protection;
  - `@convex-dev/auth` 0.0.100 with the bug fixes.
- **Session lifetime:**
  - Convex Auth defaults to 30-day total and 30-day inactive sessions with a 1-hour JWT (§0).
  - Group homes share house devices (Step 8 decision: "Clocking in as Jane D. · Not you? Sign out").
  - Automatic logoff is addressable under 164.312(a)(2)(iii).
  - **Decision Q10.** Default: set `AUTH_SESSION_INACTIVE_DURATION_MS` to 12 hours (about one long shift plus margin) and keep the 30-day total. Also lock the Residents section client-side after 15 minutes idle ("Tap to continue as Jane"). Judgment: the client lock is UX only. The server session is the real control.
- **MFA:**
  - Convex Auth's docs list "Magic Links and OTPs", "OAuth" and "Passwords", with no MFA/TOTP/passkeys mentioned, and say "**Convex Auth is in beta**" (labs.convex.dev/auth, fetched).
  - Google sign-in inherits Google's 2-Step Verification if the user has it on.
  - **Decision Q11.** Default: v1 ships without app MFA. Encourage admins to use Google sign-in with 2-Step on. Plan TOTP or passkeys for admins within a year (HIPAA NPRM, §2.3).
  - Options for adding MFA later: a custom TOTP step in front of the resident queries, or moving to an auth provider with MFA (Clerk/WorkOS/Auth0). The second is a migration and needs its own research.
- **Password policy:** check `convex/passwordRequirements.ts` against NIST-style rules (length ≥ 8–12, a breached-password check optional) in the final security pass. ⚠ Not reviewed in this research.

### 5.2 Audit of PHI access ("who viewed")

- **Constraint:** Convex queries are read-only (§0), so a resident query **cannot** write its own access-log row.
- **Patterns, from simplest to strongest:**
  1. **Log on open (client-cooperative).** The profile screen calls a mutation `residents.logView({ residentId })` once per open. Cheap. A malicious authenticated member could call the query without logging, though they'd still have to be an org member with access.
  2. **View grant.** The profile and document queries return data only if a `residentAccessLog` row exists for (member, resident) within the last N hours. The screen calls `logView` first, then subscribes. This guarantees a row before data flows. Cost: one indexed read per query.
     - Judgment: `Date.now()` in a query makes caching less effective. Pass a coarse "hour bucket" argument, or accept the cost. Query volume here is tiny.
  3. **Data via mutations only.** No reactivity. Not worth it.
- **Recommendation (judgment):** use (2) for the profile and documents, and (1) for the list (log "viewed list of Merritt residents" at most once per hour per member). **Decision Q12.**
- **Where the logs go:**
  - a separate `residentAccessLog` table (orgId, homeId, residentId?, memberId, kind: list/profile/document/download, at), not `auditLog`. Views are high-volume and not "org-data mutations";
  - indexes `by_residentId_and_at` and `by_orgId_and_at`, read paged;
  - admin UI: "Recent access" on each resident ("Viewed by Jane D. · Today 2:14 PM") and an org-wide log;
  - **retention 6 years** (judgment: matches the audit log and HIPAA's documentation retention habit; cheap).
- **Downloads** of documents get their own row (kind `download`). They leave the system, so they matter most.
- **Outside the app:** Convex dashboard browsing and `npx convex export` are PHI access that no app log sees. Professional's "Standard built-in" audit log (pricing page) likely covers team actions. ⚠ unverified whether it records data browsing. Keep a manual "prod access" note in the runbook.

### 5.3 Access by role and home

- **Current decision:** "Staff see all residents, grouped by home" (PLAN §11).
- **HIPAA minimum necessary** (45 CFR 164.502(b), 164.514(d); ⚠ not fetched this session) asks that workforce access be limited by role.
- **Recommended v1 split (judgment, Decision Q4):**

| | Admin | Staff |
|---|---|---|
| Resident list (all homes, grouped by home; switcher picks the home) | ✓ | ✓ (keeps §11; staff float between homes) |
| Face sheet: name, preferred name, DOB/age, room, photo (Later), emergency contacts, DNR/advance directive, allergies, diet, mobility, preferred doctor/hospital | ✓ | ✓ read-only |
| Identity extras: marital/veteran status, gender identity, former address, funeral/religious preferences, insurance | ✓ | ✗ |
| Documents (care agreement, assessment plan, appraisal, discharge notice, …) | ✓ upload/view | ✗ by default. Per-document "Staff can view" toggle behind More options (e.g. a behaviour plan or diet order). |
| Create/edit/move in/move out | ✓ | ✗ |
| Access log | ✓ | ✗ |

- **Server-side:**
  - every resident function is an `orgQuery`/`orgMutation` with `getOwned` (NOT_FOUND across orgs, ADR 0001);
  - staff-shaped queries return a **staff projection** (separate return validator, so restricted fields can't leak by accident);
  - admin-only functions are `adminQuery`/`adminMutation`.
- **Archived homes:** residents must be moved first. Same rule as "archiving a home is blocked while it has future shifts" (PLAN §11).
- **Moving between homes:** an admin action that keeps one resident record (homeId changes, audited). The register implication: the record shows "Merritt Jan 2025 – Mar 2026 → Dixie". Judgment: store stays as `residentStays` rows (homeId, admittedAt, dischargedAt?, dischargeTo?) so each home's register is derivable. That is the FHIR-friendly *Encounter/EpisodeOfCare* shape PLAN §9 asks for.

### 5.4 Encryption at rest and in transit (Convex)

- Convex security page (fetched): "All customer data (source code, databases, file storage, search indexes) are encrypted at rest" with "256-bit AES". "All data in transit, both internally and externally, are encrypted using standard algorithms like TLS and SSH."
- **File storage caveat:** "Anyone with the URL can access the file without further authentication from your app." Storage URLs don't expire, and "To revoke a shared URL, delete the file" (docs.convex.dev/file-storage/serve-files, fetched).
  - **Implication:** resident documents must **never** be served with `ctx.storage.getUrl`.
  - Serve them through an **HTTP action** that "should authenticate the request and check that the caller can access the file before returning bytes". The response limit is 100 MiB, which is ample for scanned forms.
  - The HTTP action also writes the `download` access-log row (actions can run mutations).
  - Store only `storageId` on a `residentDocuments` row. Never return a storage URL from a query.
- **App-level field encryption:** not needed given the above (judgment). It would break search and indexes for little gain over AES-at-rest plus access control.

### 5.5 Backups and restore

- Convex backup docs (fetched):
  - "A backup is a consistent snapshot of your table data". Optionally includes file storage. It does **not** include "code, environment variables, scheduled functions".
  - Schedule: "Daily or Weekly"; "Scheduled backups require a Convex Pro plan".
  - Retention: "Daily backups are stored for 7 days. Weekly backups are stored for 14 days." "Manual backups are stored for 7 days."
  - "restoring is a destructive operation that wipes your existing data and replaces it with that from the backup". The docs recommend backing up first. "Existing files in the deployment will not be deleted when restoring."
  - Backups can be downloaded as `snapshot_{ts}.zip`.
- CLI (`npx convex export --help`, run this session): `npx convex export --prod --include-file-storage --path <dir>` exports data and files.
- **Plan (judgment):**
  1. Turn on **daily backups including file storage** on prod.
  2. **Restore drill before real data:** restore a prod backup into a throwaway deployment (preview or a second project, never prod itself), and spot-check counts and a few residents and documents. The project has a `convex-backup` skill for exactly this.
  3. **Monthly offsite copy:** download one backup to encrypted storage Baba controls. Convex keeps 7–14 days, and an offsite copy covers "the account itself is lost". Delete older copies on a schedule so PHI doesn't pile up on a laptop.
  4. Keep env vars documented in the runbook, because backups don't include them.
  5. **RPO ≈ 24 h, RTO ≈ hours** with Professional. "Fast backup/restore" is Business+. Accept this for v1 (Decision Q13).

### 5.6 Production deployment checklist (from the code)

- **Convex prod deployment env:**
  - `SITE_URL` = the real app origin;
  - `RESEND_API_KEY`;
  - `RESEND_TEST_MODE=false`;
  - `EMAIL_FROM` on the verified sending domain;
  - **`DEV_LOG_AUTH_LINKS` unset.** The code already refuses it when it names another deployment or test mode is off (`convex/lib/email.ts:124-145`), but unset is the rule;
  - Convex Auth keys (`JWT_PRIVATE_KEY`, `JWKS`), generated for prod, not copied from dev;
  - `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` with a prod redirect URI (`https://<prod>.convex.site/api/auth/callback/google`, or the custom domain);
  - optional `AUTH_SESSION_INACTIVE_DURATION_MS` (Q10).
- **Hosting env:** `NEXT_PUBLIC_CONVEX_URL` (prod), `CONVEX_DEPLOY_KEY` (prod deploy key, for `npx convex deploy` in the build), and `NEXT_PUBLIC_CONVEX_SITE_URL` if used.
- **Deploy flow:** `main` builds prod (Convex docs: production deploys can run "when changes merge to a branch such as `main`"). Previews must **never** point at prod data (Vercel HIPAA guide: PHI must never reach "a preview or test context").
- **Domains:**
  - app domain (Decision Q2);
  - Resend sending subdomain (e.g. `mail.<domain>`) with SPF, DKIM and DMARC;
  - optional Convex custom domain (Professional), so the Google OAuth consent screen and the auth callback show our domain.
- **Data start:**
  - prod starts empty;
  - grant platform admin via the CLI `platform.grant` internal mutation;
  - **never** import dev data, which contains fake residents and test accounts.
- **Web hardening:**
  - security headers in `next.config.ts` `headers()`: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (or `no-referrer`), CSP `frame-ancestors 'none'` (Next docs: `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md`, `02-guides/content-security-policy.md`);
  - `poweredByHeader: false`;
  - `robots.ts` disallow-all (PLAN §12);
  - `Cache-Control: no-store` on app pages (judgment: shared tablets and the back button).
- **PLAN §12 Step 10 items:** verify the `/api/auth` error format on prod, keep resident ids out of URLs, add `robots.ts`.
- **Rate limits** ("revisit at launch", PLAN §11): invites 30/h per org, schedule emails 300/h per org. Fine for Precious AFC.

### 5.7 Privacy policy and terms checklist (for a lawyer to finish)

- **Privacy policy:**
  - who we are;
  - what we collect (staff accounts, schedules, punches, resident records entered by the operator);
  - that the **operator owns resident data and we process it on their behalf**;
  - sub-processors (Convex, Vercel/host, Resend for non-PHI email, Google sign-in);
  - no sale, no ads, no AI training on customer data;
  - retention and deletion (§5.9);
  - security summary;
  - breach notice;
  - contact;
  - Michigan residents.
- **Terms of service / customer agreement:**
  - the operator is responsible for lawful collection and for its staff's access;
  - acceptable use (no PHI in shift, time-off or punch notes; those fields carry hints);
  - service levels "as is" for v1;
  - data export on request;
  - termination and deletion timeline;
  - limitation of liability;
  - Michigan governing law.
- **BAA with each covered operator** (if they are covered, §2.2). We sign a BAA *as their business associate*. Convex's BAA is our subcontractor flow-down. Template: HHS sample BA provisions.
- **Internal policies:**
  - a written risk analysis;
  - access policy (who at our company can see prod: Baba only);
  - incident response (§5.8);
  - backup/restore;
  - workforce confidentiality acknowledgement for anyone else who ever gets prod access.

### 5.8 Incident response (minimal runbook)

1. **Detect:** unusual access in the access log, a report from an operator, a vendor notice, or a lost device.
2. **Contain:**
   - deactivate the member or suspend the org (both exist);
   - rotate secrets (Convex Auth JWT keys invalidate sessions, deploy keys, Resend key);
   - revoke Google OAuth if relevant.
3. **Assess:**
   - which residents and fields, from the access log and audit log;
   - whether the data was encrypted (MCL 445.72 trigger);
   - whether PHI was involved.
4. **Notify:**
   - the operator **without unreasonable delay, ≤ 60 days** (BA duty, 164.410(b));
   - the operator decides on individual/HHS notice if covered, and on Michigan resident notice (MCL 445.72(1));
   - we notify as a data maintainer (MCL 445.72(2)).
5. **Record:** what happened and what changed (164.308(a)(6)(ii) "document security incidents and their outcomes").
6. **Emergency access** while the app is down (164.312(a)(2)(ii)): operators keep the latest printed face sheets and DNR orders in the house binder. That stays good practice regardless (R 400.689 TA: DNRs "immediately accessible").

### 5.9 Data deletion when an org leaves

- **The conflict:**
  - the operator must keep resident records 2 years after discharge (R 400.691(3)) and the register as long as licensed;
  - we shouldn't keep their PHI after they leave (judgment; also BAA "return or destroy" terms, HHS sample provisions).
- **Flow (judgment):**
  1. The operator asks to leave → we provide a **full export** (per-resident PDF/ZIP of face sheet, documents and access log, plus CSV of staff/time records). Building the export is Later, but it must exist before the first org ever leaves.
  2. A grace period (e.g. 30 days), with the org suspended.
  3. A **hard delete** of every row with that `orgId` and every stored file. This is a platform-admin internal action: batched, scheduled, logged in `platformAuditLog` (counts only).
  4. Backups age out by themselves within **14 days** (Convex retention, §5.5). Delete any offsite copies made before the deletion date, or keep them only under a written retention reason.
  5. Resend's 30-day logs hold no PHI by rule.
- This deliberately breaks "soft delete only" (PLAN §6) for one case. Record it as a decision (Q14).

---

## 6. Simple-first UX (desktop and 375 px)

**Principle:** residents are something staff *look up* and admins *maintain*. The default screens answer "who lives here and what do I need to know right now". The compliance machinery sits behind admin-only tabs and "More options".

### 6.1 Resident list (`/[orgSlug]/residents`)

- **Header:** "Residents" plus the existing home switcher. **No resident ids in the URL** (opaque ids in the path are fine; never names). The profile can be `/[orgSlug]/residents/r/[id]` with a Convex id, or a sheet with no URL change. Judgment: a sheet on 375 px, a side panel on desktop.
- **List:** a card or row per resident showing preferred name + last initial, age, room, and **badges only when needed**:
  - red **DNR** badge;
  - amber "Allergy" badge;
  - for admins only, an amber "2 forms due" badge.
  - Small homes have ≤ 6–12 residents, so there is no search or paging in v1.
- **Tabs:** "Living here" / "Moved out" (admins). The Moved out tab *is* the register.
- **Empty state (admin):** "Add your first resident". Staff see "No residents at Merritt yet."
- **Add resident (admin), simple-first:**
  - required: first name, last name, date of birth, move-in date, home (prefilled from the switcher);
  - everything else lives on the profile afterwards;
  - "More options" holds preferred name, room, MHWIN ID and service type (IDD/AMI).

### 6.2 Resident profile (face sheet first)

- **Top card ("Need to know"):** name, age, room, home, and **DNR / advance directive** (red, with "See document" for admins), allergies, diet, mobility/assistance. Staff see this and Contacts. That is their whole view by default.
- **Contacts:** representative/guardian, family, placing agency/case manager, doctor, hospital. **Tap-to-call** (`tel:`) links on phones. On 375 px these are the most-used buttons.
- **Admin tabs:**
  - **Details** (identity extras, insurance type, MHWIN ID);
  - **Documents** (grouped by type, each with "signed/completed on" and "next due");
  - **Record checklist** (the R 400.691 items: ✓ on file / ⚠ due soon / ✗ missing);
  - **Access** (recent views).
- **Moving:** "Move out" (date, where to, reason optional) and "Move to another home" (admins), behind a "⋯" menu with a confirm dialog.
- **Free text everywhere carries the hint** "Only what staff need to know. Don't copy medical records here." Every resident field is PHI, so the PHI hint used elsewhere doesn't fit. Instead fields have **length caps** (e.g. 200) to keep them face-sheet sized.

### 6.3 Documents

- **Upload:** pick type (Assessment plan, Resident care agreement, Health care appraisal, Discharge notice, Advance directive / DNR, Other) → date signed/completed → file. The "next due" date fills itself (+1 year for the annual ones).
- **On phones:** "Take photo" works through `<input type="file" accept="image/*,application/pdf" capture>`. A scan of a signed paper form is the realistic v1 flow. Judgment: e-signatures are Later.
- **View:** opens through the authenticated HTTP action. On 375 px, PDFs open in a new tab and images in a viewer. "Download" is logged.

### 6.4 Desktop vs 375 px

- **Desktop:** list on the left, face sheet in a side panel (Homebase-style master/detail).
- **375 px:**
  - full-width list;
  - tapping opens a full-screen sheet;
  - the "Need to know" card and contacts sit above the fold;
  - admin tabs become a segmented control under the header;
  - bottom tab bar unchanged (Residents is already a rail item).
- **Shared tablet:** the idle lock (Q10) covers the Residents screens after 15 min ("Continue as Jane D. / Sign out").

---

## 7. Data model sketch (non-binding; domain modeling refines it)

```
residents             orgId, homeId (current), firstName, lastName, preferredName?, dob ("YYYY-MM-DD"),
                      room?, mhwinId?, serviceType? ("IDD"|"AMI"),
                      dnr ("none"|"dnr"|"other_directive"|"unknown"), allergies?, diet?, mobility?,
                      details? { maritalStatus?, veteran?, genderIdentity?, formerAddress?, religion?,
                                 funeral?, insuranceType? }            ← admin projection only
                      status ("current"|"moved_out"), createdBy, updatedAt
                      indexes: by_orgId_and_status, by_homeId_and_status
residentStays         orgId, residentId, homeId, admittedAt, dischargedAt?, dischargeTo?, reason?
                      → the per-home register (R 400.615)
residentContacts      orgId, residentId, role ("representative"|"guardian"|"family"|"placing_agency"|
                      "case_manager"|"physician"|"hospital"|"other"), name, phone?, email?, address?,
                      isEmergency, order
residentDocuments     orgId, residentId, homeId, type, storageId, fileName, contentType, size,
                      completedOn ("YYYY-MM-DD"), nextDueOn?, staffCanView (default false),
                      uploadedBy, uploadedAt, voidedAt?, voidedBy?
residentAccessLog     orgId, homeId, residentId?, memberId, kind ("list"|"profile"|"document"|"download"),
                      documentId?, at
                      indexes: by_residentId_and_at, by_orgId_and_at, by_memberId_and_at
```

- Dates of birth and form dates are **calendar dates** (strings), not instants. That matches PLAN §6's "home-local date string, never UTC" for logs.
- Audit (`auditLog`) for every write, with **no free text or PHI in `before/after`**. Use the `hasNote`-style snapshot precedent (`convex/lib/shifts.ts` `shiftSnapshot`): field names changed, not values.
- FHIR-friendly mapping for later (PLAN §9): `residents` → Patient, `residentStays` → EpisodeOfCare, `residentContacts` → RelatedPerson/Patient.contact, `residentDocuments` → DocumentReference.

---

## 8. Decisions for Baba (recommended defaults in **bold**)

1. **How does Precious AFC bill DWIHN?** Through MHWIN or a billing service (electronic), or on paper? *Default: **assume electronic, so treat Precious AFC as a HIPAA covered entity and us as its business associate. Confirm with the lawyer.***
2. **App domain and email domain?** *Default: **one domain you own (e.g. `<name>.app`), app at the root, email from `mail.<domain>`.*** This unblocks `SITE_URL`, Resend and the Google OAuth prod setup.
3. **Hosting and the Vercel BAA ($350/mo)?** *Default: **Vercel Pro without the BAA, keeping PHI off Vercel** (no resident data in URLs, no server-side resident reads). Buy the add-on only if the lawyer says the auth proxy needs it.*
4. **What do staff see?** *Default: **all residents in the org (as decided), face sheet and contacts only, read-only. Documents are admin-only, with an optional per-document "Staff can view".***
5. **Upgrade Convex to Professional ($25/dev/month) and sign the Convex BAA now?** *Default: **yes, before any real resident is entered.** Fake data until signed (PLAN §6).*
6. **Store Social Security numbers or insurance ID numbers?** *Default: **no.** Keep them on paper or in the existing system. The app stores insurance type only.*
7. **Is a medication record (MAR) in v1?** *Default: **no. Later, as its own step.***
8. **Monthly weights in v1?** *Default: **a minimal "Add weight" (date + lbs) with a monthly due flag.** It is required by R 400.691(1)(g) and tiny. Or skip to keep v1 smaller.*
9. **Free-text resident notes or a shift log in Step 10?** *Default: **no. Step 11 daily logs is the notes feature.***
10. **Sign-out after inactivity?** *Default: **server session ends after 12 h without use. The Residents screen locks after 15 min idle ("Continue as …").***
11. **Two-step sign-in (MFA)?** *Default: **not in v1. Admins encouraged to use Google with 2-Step. Plan admin MFA within a year.***
12. **"Who viewed" logging?** *Default: **log every profile open, document view and download. Admins see "Recent access" on each resident. Keep logs 6 years.***
13. **Backups?** *Default: **daily, files included, a restore drill before launch, a monthly encrypted offsite copy.** About 24 h of possible loss is accepted.*
14. **When an operator leaves?** *Default: **full export, 30-day grace, then permanent deletion of their data** (the one exception to soft delete).*
15. **Moving a resident to another home?** *Default: **one record that moves (history kept per home), admin only.***
16. **Inspector/consultant logins?** *Default: **no. The admin shows the record from their own login.***
17. **Real-data migration?** *Default: **no bulk import. Admins type in current residents (≤ 18 for Precious AFC) after the BAA is signed. Old paper records stay in the binder.***

---

## 9. Launch-readiness checklist

**Legal and vendors**
- [ ] Lawyer: covered-entity status (Q1), BAA template for operators, privacy policy, terms, Mental Health Code §748 applicability
- [ ] Convex Professional + **Convex BAA signed** (before any real resident)
- [ ] Vercel decision (Q3): BAA add-on bought, *or* the "no PHI on Vercel" rules written into PLAN §5 and the review checklist
- [ ] PLAN §3/§9 updated: "Resend BAA" → "PHI never emailed (Resend can't sign a BAA)"
- [ ] Written risk analysis (1–2 pages) and incident runbook (§5.8)
- [ ] Privacy policy and terms pages live and linked from sign-up

**Production setup**
- [ ] Domain bought; DNS for app + Resend subdomain (SPF, DKIM, DMARC); Resend domain verified
- [ ] Convex prod env: `SITE_URL`, `RESEND_API_KEY`, `RESEND_TEST_MODE=false`, `EMAIL_FROM`, prod JWT keys, Google OAuth prod client + redirect URI; **`DEV_LOG_AUTH_LINKS` not set**
- [ ] Host env: prod `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOY_KEY`; previews point at dev, never prod
- [ ] Optional Convex custom domain
- [ ] Platform admin granted on prod via CLI; no dev data imported
- [ ] Security headers + `poweredByHeader: false` + `robots.ts` (§12)
- [ ] Verify `/api/auth` error format on prod (§12)
- [ ] Session lifetime env set (Q10)

**Data protection**
- [ ] Daily backups (with files) on prod; **restore drill** into a throwaway deployment passed
- [ ] Offsite backup procedure written; laptop disk encryption on
- [ ] Resident documents served only via an authenticated HTTP action (no `getUrl`); test that a non-member gets 404/403
- [ ] Access log on profile, document view and download; admin "Recent access" view
- [ ] Cross-org, staff-vs-admin and staff-projection tests for every resident function (convex-test)
- [ ] No resident field in any `console.log`, email template, audit `before/after`, notification row or URL (grep + tests)
- [ ] Convex team = Baba only; Vercel team reviewed; Auto Approval of repo committers off (Vercel docs)

**Final security pass**
- [ ] `convex-authz` / `convex-launch-readiness` skills run; senior-architect review
- [ ] Password requirements reviewed (§5.1)
- [ ] Rate limits revisited (PLAN §11 "revisit at launch")
- [ ] Audit-retention cron decision (PLAN §11 says monthly, 6 years; not built, which is fine)

**Go-live**
- [ ] Precious AFC admins enter current residents (no bulk import)
- [ ] House binder keeps printed face sheets/DNRs (emergency access)
- [ ] Baba click-through at 375 px and desktop, signed in as staff and as admin

---

## 10. Risks

- **Misreading HIPAA status.** If Precious AFC is covered and we treat it as not, we lack a BA agreement with them. Mitigation: Q1 + lawyer before real data.
- **Public file URLs.** One `ctx.storage.getUrl` on a resident document makes it world-readable forever (until the file is deleted). Mitigation: no storage URLs in resident code; test it.
- **PHI creep into non-PHI channels:** notes on shifts, time off and punches; email; logs; URLs. Mitigation: existing hints plus the checklist greps.
- **Dashboard access is invisible to app logs.** Mitigation: a single-person Convex team plus a runbook note.
- **Convex Auth is beta and has no MFA.** Mitigation: Q11 plan; Google 2-Step for admins.
- **Backup window:** 7–14 days of Convex retention. A slow-noticed corruption could outlive it. Mitigation: a monthly offsite copy.
- **Rule status:** the consolidated AFC rules' effective date is unconfirmed (§1.1). The record substance matches the old rules, so the risk is low.

---

## Sources

**Project code (read this session):**
- `PLAN.md` (§0–§15)
- `docs/step-8-phase0-research.md`, `docs/step-7-phase0-research.md` §4
- `convex/convex.config.ts`
- `convex/lib/email.ts` (124-230)
- `convex/crons.ts`
- `convex/auth.ts`, `convex/auth.config.ts`
- `src/proxy.ts`
- `src/components/convex-client-provider.tsx`
- `src/app/[orgSlug]/residents/page.tsx`
- `next.config.ts`
- `node_modules/@convex-dev/auth/dist/server/implementation/{sessions,refreshTokens,tokens}.js`
- `node_modules/@convex-dev/auth/dist/server/types.d.ts`
- `node_modules/convex/dist/esm-types/server/registration.d.ts` (160-172)
- `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md`
- `node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`
- `npx convex export --help` (run this session)

**Michigan AFC rules:**
- LARA *Adult Foster Care Technical Assistance Manual*, **revised Oct 7, 2026** (downloaded, text-extracted): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf. Cited: R 400.603 (p. 10), R 400.605, R 400.615 (p. 14), R 400.617 (pp. 15–16), R 400.637 (pp. 43–50), R 400.639 (p. 50), R 400.675 (pp. 85–95), R 400.681(3)(r), R 400.685 (pp. 101–104), R 400.687(4), (10) (pp. 105–106), R 400.689 (pp. 106–108), R 400.691 (pp. 108–109), R 400.693 (pp. 110–111).
- LARA *AFC Group Homes Technical Assistance Manual*, effective Aug 4, 2025 (copy via LeadingAge Michigan, text-extracted): https://cdn.ymaws.com/www.leadingagemi.org/resource/resmgr/resources_web_updates/2026/20261028_afc_group_home_ta_h.pdf. Cited: R 400.14207 (confidentiality policies), R 400.14208, R 400.14209, R 400.14210 (register TA), R 400.14311, R 400.14316 (pp. 62–63).
- LII copies of the pre-consolidation rules (fetched):
  - R 400.14301: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14301
  - R 400.14310: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14310
  - R 400.14311: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14311
  - R 400.14312: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14312
  - R 400.14315: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14315
  - R 400.14316: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14316
  - R 400.1422: https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-1422

**Michigan statutes (legislature.mi.gov, fetched):**
- MCL 400.712 (AFC Facility Licensing Act §12): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-400-712
- MCL 330.1748 (Mental Health Code, confidentiality): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-330-1748
- MCL 445.63 (Identity Theft Protection Act, definitions): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-445-63
- MCL 445.72 (security breach notice): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-445-72

**HIPAA (LII, fetched):**
- 45 CFR 160.103: https://www.law.cornell.edu/cfr/text/45/160.103
- 45 CFR 164.308: https://www.law.cornell.edu/cfr/text/45/164.308
- 45 CFR 164.312: https://www.law.cornell.edu/cfr/text/45/164.312
- 45 CFR 164.410: https://www.law.cornell.edu/cfr/text/45/164.410
- ⚠ via search excerpts:
  - CMS "Are You a Covered Entity?": https://www.cms.gov/about-cms/what-we-do/administrative-simplification/hipaa/covered-entities
  - CMS DDE guidance (45 CFR 162.103, 162.923(b)): https://www.cms.gov/files/document/guidance-direct-data-entry-dde-and-use-automated-tools-entering-data.pdf
  - HHS covered entities FAQ: https://www.hhs.gov/hipaa/for-professionals/faq/covered-entities
  - HHS sample BA provisions: https://www.hhs.gov/hipaa/for-professionals/covered-entities/sample-business-associate-agreement-provisions/
- ⚠ trade press on the Security Rule NPRM delay to July 2027:
  - https://www.fiercehealthcare.com/health-tech/feds-push-back-hipaa-security-rule-overhaul-july-2027
  - https://www.bankinfosecurity.com/feds-delay-planned-hipaa-security-rule-overhaul-to-mid-2027-a-32177
  - https://www.clarkhill.com/news-events/news/hipaa-security-rule-update-delayed-until-2027/
- 45 CFR 164.502(b)/164.514(d) (minimum necessary) were cited from memory, ⚠ not fetched this session.

**Vendors (fetched unless marked):**
- Convex:
  - security: https://www.convex.dev/security
  - pricing: https://www.convex.dev/pricing
  - backup/restore: https://docs.convex.dev/database/backup-restore
  - export: https://docs.convex.dev/database/import-export/export
  - production: https://docs.convex.dev/production
  - serving files: https://docs.convex.dev/file-storage/serve-files
  - Convex Auth: https://labs.convex.dev/auth
- Vercel:
  - Pro plan (lastUpdated 2026-12-14): https://vercel.com/docs/plans/pro-plan.md
  - changelog (Sep 9, 2025): https://vercel.com/changelog/hipaa-baas-are-now-available-to-pro-teams
  - https://vercel.com/guides/is-vercel-hipaa-compliant
  - https://vercel.com/kb/guide/hipaa-compliance-guide-vercel.md
- Resend security: https://resend.com/security
- ⚠ via search excerpts:
  - AWS HIPAA Eligible Services Reference: https://aws.amazon.com/compliance/hipaa-eligible-services-reference/
  - SES HIPAA eligibility (2019): https://aws.amazon.com/about-aws/whats-new/2019/07/amazon-ses-achieves-hipaa-eligibility
  - Postmark: https://postmarkapp.com/support/article/1041-is-postmark-hipaa-compliant

**Competitors (home pages, fetched; marketing level):**
- ALIS: https://www.go-alis.com/ (medtelligent.com redirects here)
- StoriiCare: https://storiicare.com/
- Eldermark: https://www.eldermark.com/ (aladvantage.com redirects here)
- Caremerge: https://www.caremerge.com/
- Sevvi: https://www.sevvi.com/ did not resolve (DNS error) this session; ⚠ unverified
