# Step 12 — Phase 0 Research
## Incident reports: the LARA incident/accident report (BCHS-4607), DWIHN and recipient-rights reporting, APS, HIPAA disclosures, sending, workflow, privacy, competitors, Convex model, decisions

**Written:** 2026-12-23
**Purpose:** primary-source findings that Baba, backend-demon and frontend-god can plan Step 12 from. PLAN §3 Step 12 is a draft. This doc tests each line of it against the current rules and corrects four of them (§0.2).

**How sources are marked:**
- Sources are rule and statute text, the current LARA form, LARA's own Technical Assistance Manual, DWIHN's provider manual and MH-WIN guide, MDHHS documents, HHS/OSHA regulation text, vendor docs, and project code.
- Downloaded this session and text-extracted with `pdftotext`. Page numbers are the documents' own:
  - the **LARA AFC Technical Assistance Manual, revised Oct 7, 2026** ("TA Manual");
  - the **current LARA form BCHS-4607 (Rev. 11-25)**;
  - the **DWIHN Provider Manual FY 23/24** (posted 2026-01);
  - the **DWIHN MH-WIN Procedural Guidance Manual, Feb 2026 v1**;
  - the **DWIHN incident report form**;
  - **MDHHS DCH-0727** (abuse and neglect reporting chart);
  - **MDHHS PIHP Reporting Requirements** (rev. July 29, 2020);
  - **MDHHS Adult Services Manual ASM 055/060**.
- **⚠** means a search-engine excerpt, a secondary write-up, or a page I couldn't fetch. **⚠ unverified** means I couldn't confirm the claim.
- **Judgment**, marked as such, is my reading, not legal advice. PLAN §9 says legal questions go to a real lawyer.

---

## 0. Project context and what this changes

### 0.1 What binds Step 12

- **PLAN §3 Step 12 (draft):**
  - BCAL-4607 fields;
  - a notifications grid: AFC Licensing, Physician/RN, Responsible Agency, Designated Rep/Guardian, APS, ORC, Law Enforcement, Other;
  - "Fax recipients within 24 hrs: ORC, AFC Licensing, DWIHN, Case Manager, Guardian, Home Manager (phone)";
  - two signature lines ("supervisor + reviewer");
  - "Admin-only: staff can flag an incident; admin fills and submits";
  - storage by month and by resident, and an admin dashboard of open incidents.
- **PLAN §6:**
  - placeholder row `incidentReports`: `orgId, homeId, residentId?, personType, date, location, description, actionsTaken, correctiveMeasures, notifications, status` with `by_orgId`, `by_residentId`;
  - soft delete only;
  - the audit log is append-only and kept 6 years;
  - "Only add a table when its step starts."
- **PLAN §11 (Dec 20, Dec 22), Step 10 decisions:**
  - Precious AFC is treated as a HIPAA covered entity;
  - **no PHI on Vercel** (no resident data in URLs or server-side reads);
  - **PHI never emailed** (Resend can't sign a BAA);
  - every resident view is logged first (the **view grant**, `docs/step-10-phase0-domain-model.md` §6);
  - files only through the authenticated `/resident-files` HTTP action (domain model §5.3);
  - 15-min lock plus 12 h server session;
  - no resident ids in URLs or names in titles (domain model §10);
  - notifications hold ids and instants only.
- **Step 10 research §1.4** already noted R 400.693 and said "Step 10 only has to leave room for an incident to reference a resident."
- **Code as it stands:**
  - `residentContacts.role` already has `guardian`, `representative`, `case_manager`, `placing_agency`, `physician` (`convex/lib/residentValidators.ts:72`). Those are exactly the notification recipients below.
  - `accessKindValidator` is `list | profile | document_view | document_download` (`:85`), so Step 12 adds kinds.
  - `convex/crons.ts` runs `residentFiles.cleanupOrphanUploads` daily. Its comment says: "Any future feature that stores files must be added to the check in convex/residentFiles.ts, or its files get deleted." **Incident photos must be added to that check** (§8.5).
  - `ctx.scheduler.runAt` is already used for expiries (`convex/timeOff.ts:240`, `convex/shiftRequests.ts:160`). The deadline notice copies that pattern.

### 0.2 Corrections to the PLAN draft (each sourced below)

| PLAN draft says | What the sources say | § |
|---|---|---|
| Report to **AFC Licensing** within 24 h | **Not required any more.** Since **June 9, 2023** the incident rule names only the resident's **representative** (within **48 h**, five event types). LARA sees reports at inspection, or **"in electronic form within 24 hours after the request."** The old "written report to … the adult foster care licensing division within 48 hours" was deleted. The form's copy line still lists "Licensing Consultant", so this is a question for Baba's consultant. | 1.1, 1.3 |
| **Fax** to everyone within 24 h | The **24 h fax is DWIHN's rule, to DWIHN's Office of Recipient Rights (ORR)**: "all incident reports involving recipients of services are faxed or mailed to DWIHN ORR within 24 hours of occurrence", and "all Incident Reports must be faxed over". Deaths: ORR within 24 h of knowledge. Other recipients have their own deadlines and methods, from "immediately by phone" (APS, police) to 48 h (representative). | 2, 3 |
| One report can hold several people | The form has **one "Name of Person Directly Involved"**. Others are "Other person(s) involved / witnesses". DWIHN: "UPLOAD INCIDENT REPORTS ONLY FOR THE MEMBER IN QUESTION". Therap links one report per person. So **one report per directly involved resident**, linked. | 1.2, 6 |
| Staff only **flag**; the admin writes | DWIHN: "**Everyone witnessing or providing assistance must write an Incident Report.**" MDHHS DCH-0727 (abuse/neglect): "A written report on an incident report form must be made **before the end of your shift**." Staff must be able to write their own account, not just raise a flag. | 3, 5 |
| Signatures "supervisor + reviewer" | The form's two signatures are "**Signature of Person Completing Report**" and "**Signature of Licensee / Licensee Designee / Administrator**". | 1.2 |
| "ORC" | The office is the **Office of Recipient Rights (ORR)**. The form says "Office of Recipient Rights (if applicable)". Use "ORR" (Glossary). | 1.2 |

---

## 1. The LARA incident/accident report

### 1.1 The rule now (R 400.693, consolidated rules)

TA Manual pp. 110–111 (Subpart J, "Filing reports"), reproduced on the back of the form:

- **(1)** "If a resident has a representative identified in writing on the resident's care agreement, a licensee shall report to the resident's representative **within 48 hours** after any of the following:
  - (a) Unexpected or unnatural death of a resident.
  - (b) Unexpected and preventable inpatient hospital admission.
  - (c) Physical hostility, self-inflicted harm, or harm to others resulting in injury that requires outside medical attention or law enforcement involvement.
  - (d) Natural disaster or fire that results in evacuation of residents or discontinuation of services greater than 24 hours.
  - (e) Elopement from the facility if the resident's location is unknown."
- **TA on (a):** "Expected and natural deaths … including residents enrolled in a licensed hospice program and/or … deaths … that do not occur at the facility, do not require the submission of an incident report to the resident's identified representative."
- **TA on (b):** "Hospitalization … is **not** defined as an emergency room visit, but is defined as any time a resident is admitted to a hospital due to an unexpected and preventable illness or accident."
- **(2) Elopement:** "facility staff shall conduct an immediate search … If the resident is not located **within 30 minutes** after the initiation of the search, staff shall contact law enforcement." The form's back page words it "within 30 minutes after the elopement occurred". The app should use the stricter reading: 30 minutes from when the absence is noticed.
- **(3)** "An incident must be recorded on a department-approved form, or a facility form that contains the same information, and retained in the facility for **2 years**." TA: "Licensee may choose to use their own form … The licensee's form must contain the same information as the department-approved form."
- **(4)** "The department may review incident reports during a renewal inspection or special investigation … If the department requests an incident report, the licensee shall provide the report **in electronic form within 24 hours after the request**. The department shall maintain and protect these documents in accordance with … privacy laws."
- **Definitions (TA pp. 5–6):**
  - **Incident:** "an intentional or unintentional event in which a resident sustains physical or emotional harm, dies unexpectedly or unnaturally, is displaced by a natural disaster, or elopes."
  - **Elopement:** "a resident who has a service plan that requires notice or arranged supervision to leave the facility and is absent without notice or supervision." So an elopement depends on the resident's plan. A resident free to come and go who is late back is not an elopement under the rule (judgment). DWIHN still treats a missing member as critical (§2.2).
- **The record:** R 400.691(1)(h) puts "Incident reports" in each resident's record (TA p. 109). The licensee's records list (TA p. 31) adds "Accident records and incident reports" to the licensee's records.
- **The rule changed in 2023.** The LII copy of the small-group rule R 400.14311 carries the same text, with history "2023 MR 11, **Eff. 6/9/2023**". The JCAR draft (2022-047) shows what was deleted:
  - "a written report to the resident's designated representative, responsible agency, and **the adult foster care licensing division within 48 hours**" of a death, any accident or illness requiring hospitalization, serious hostility, and the arrest of a resident;
  - a 24-hour written report for unexplained absences.
  - The MDHHS Adult Services Manual (ASM 055, 10-1-2016) still describes the old duty ("submit the incident of death to the responsible agency and also their license consultant within 48 hours"). It predates the change. **Judgment:** many operators, and some consultants, still work from the old rule. That is probably where the PLAN's "AFC Licensing within 24 h" came from.
- **Electronic records are fine.** TA, repeatedly: "Electronic records are acceptable if the consultant is given access" (Step 10 research §1.5). Subrule (4) asks for the report "in electronic form" on request, so a PDF is exactly what's wanted.

### 1.2 The current form: BCHS-4607 (Rev. 11-25)

The LARA page "AFC Licensing Division Incident/Accident Report" links to `BCHS4607-1125-fillable.pdf`, a fillable AcroForm with 72 fields (counted this session). **The form is now numbered BCHS-4607, not BCAL-4607.** Fields, in order:

| Section | Fields |
|---|---|
| Header | Name of Facility/Home · License Number · Facility Address · Facility Phone · Licensee Name |
| Person directly involved | Name · **Resident / Employee / Visitor** (radio) · Address · City/State/Zip · Phone · Case Number (if applicable) |
| Other person(s) involved / witnesses | 4 × (Name · Resident / Employee / Visitor) |
| Facts | Date of Incident · Time (AM/PM) · Name of Employee Assigned to Resident (if applicable) · Location of Incident ("Kitchen, Yard, etc.") |
| Narrative (each "attach separate sheet if necessary") | Explain What Happened / Describe Injury (if any) · Action taken by Staff / Treatment Given · Corrective Measures Taken to Remedy and/or Prevent Recurrence |
| Medical | Name of Treating Physician / Health Care / Medical Facility / Hospital · Phone · Date Care Given · Time · Physician's Diagnosis of Injury, Illness or Cause of Death, if known |
| Person(s) notified | **Designated Representative / Legal Guardian**: Notification Date/Time + Written Notice Date · **Physician or RN (if applicable)**: Notification + Written Notice · **Responsible Agency**: Notification + Written Notice · **Adult Protective Services (if applicable)**: Notification · **Office of Recipient Rights (if applicable)**: Notification · **Law Enforcement Agency (if applicable)**: Notification · **Other (please specify)**: 2 × Notification |
| Signatures | Signature of Person Completing Report + Print Name and Title + Date · Signature of Licensee / Licensee Designee / Administrator + Print Name and Title + Date |
| Footer | "COPY DISTRIBUTION: Resident Record, Licensing Consultant, Responsible agency (if required by rule) and Designated representative" · "COMPLETION: Is Required · CONSEQUENCE: Violation of Adult Foster Care Administrative Rule" |

- **There is no "AFC Licensing" row on the current LARA form.** The PLAN's grid has one because it matches **DWIHN's version** of the form (§2.3).
- **The radio "Resident / Employee / Visitor"** survives from the old rules, which covered "each accident or incident involving a resident, staff member, or visitor" (⚠ search excerpt of an older form). The current R 400.693 is about residents only. Employee injuries are a workers' comp and OSHA matter (§5.6).
- **"Case Number (if applicable)"** is not explained on the form. Judgment: the responsible agency's case or member number. For DWIHN residents that is the MH-WIN member number, which Step 10 stores as `mhwinId` (admin-only).

### 1.3 Reportable vs. internal-only (LARA view)

| Event | LARA requires | Note |
|---|---|---|
| Any incident (harm, unexpected death, disaster displacement, elopement) | **Record it** on the form or an equivalent; keep 2 years in the home | R 400.693(3) |
| The 5 listed events, where a representative is named in the care agreement | **Report to the representative within 48 h** | R 400.693(1). The method isn't specified. The old rule said phone, then written. The form tracks "Notification Date/Time" and "Written Notice Date". |
| Elopement | Immediate search; **police at 30 min** | R 400.693(2) |
| LARA asks for a report | Send it **electronically within 24 h of the request** | R 400.693(4) |
| Minor events without harm (a fall with no injury, a refusal, a behaviour episode) | Not an "incident" under the definition | But DWIHN wants **any unusual occurrence** documented (§2.1). Treat them as reportable to ORR for DWIHN residents. |
| Fire (homes with 7 or more residents) | "immediately notify the local fire department and the bureau of fire services" | R 400.18109, cited in the TA's training section (p. 31) |
| Property damage | R 400.647(18) (cited, TA p. 31) | Not resident PHI. Out of scope. |

---

## 2. DWIHN and MDHHS: incidents and critical events

### 2.1 Two DWIHN tracks: Incident Reports (ORR) and Critical/Sentinel Events (MH-WIN)

MH-WIN Guidance Manual (Feb 2026), p. 7, "What's the difference":
- "**Incident Reports** are monitored and processed mainly through the Office of Recipient Rights and look for Mental Health Code violations in the Standard of Care as well as Abuse and Neglect issues. **Everyone witnessing or providing assistance must write an Incident Report.**"
- "**Critical Events** are generated from the Incident Report – only one person enters the Critical/Sentinel event into MH-WIN."
- Glossary p. 3: an Incident Report is "Filed with the Office of Recipient Rights (ORR) detailing any unusual occurrences – **any incident that disrupts the normal routine or program of the member** must be documented through the incident reporting process."

**Track A, Incident Reports to DWIHN ORR (this is the home's job).** DWIHN Provider Manual FY 23/24, §13 Office of Recipient Rights, "Contractor and Sub-contractor responsibilities":
- (10) "Ensuring that **all incident reports** involving recipients of services are **faxed or mailed to DWIHN ORR within 24 hours of occurrence**, in accordance with the DWIHN Incident Reporting Policy and Procedures."
- (11) "Ensuring that **all deaths** of recipients of services are reported to DWIHN ORR **within 24 hours of when the Contractor or Sub-contractor becomes aware** of the death."
- p. 106: "The ORR accepts complaints via mail, telephone (hotline), fax. 313 833-2043 … In case a provider's office is not equipped with a fax machine, please email us at orrcomplaints@dwihn.org. **However, all Incident Reports must be faxed over.**"
- The crisis-plan section: "Once crisis has ended be sure to complete an Incident Report and submit to DWMHA … and/or complete the e-Critical/Sentinel Event form in MH-WIN."
- DWIHN's ORR page (fetched) lists toll-free **(888) 339-5595** and **secure fax (313) 833-2043**, open Mon–Fri 8:00–4:30. The provider manual prints "1-888-399-5595", which looks like a typo, since the MH-WIN guide and the ORR page both say 339.
- ⚠ unverified: the "DWIHN Incident Reporting Policy and Procedures" itself. It is referenced but I found no public copy. Ask Baba for the version in Precious AFC's contract.

**Track B, Critical/Sentinel Events in MH-WIN (normally the CRSP's job).**
- Provider Manual p. 91: "It is the expectation that the **CRSP staff** report, review, and enter critical events, sentinel events, and member deaths into the MH-WIN Critical Event/Sentinel Event Module. CRSP staff are required to attend the Critical/Sentinel Event face-to-face training prior to being authorized access … CRSPs are to report events … **within 24 hours of knowledge of the event**."
- The **CRSP** (Clinically Responsible Service Provider) is the case management / supports coordination agency, i.e. the resident's "responsible agency" or case manager (Provider Manual §12).
- **Judgment:** an AFC home that is a residential provider and not the CRSP usually doesn't enter MH-WIN events. It writes the incident report, faxes it to ORR, and notifies the case manager fast enough for the CRSP to meet its own 24 h. **Ask Baba** whether Precious AFC has MH-WIN critical-event access (Q5).

### 2.2 Event types and deadlines

**MDHHS critical incidents** (PIHP Reporting Requirements, rev. July 29, 2020, pp. 22–23). The PIHP reports these monthly, "within 60 days after the end of the month", with consumer ID, event date and type:
- **Suicide** (anyone actively receiving services);
- **Non-suicide death**, for people in a Specialized Residential facility (R 330.1801–09) or receiving community living supports, supports coordination, targeted case management and similar;
- **Emergency medical treatment due to injury or medication error**, for people in Specialized Residential or on certain waivers;
- **Hospitalization due to injury or medication error** (same population);
- **Arrest of consumer** (same population).

**MDHHS "Event notification"**, by the PIHP within **48 hours**: "Any death that occurs because of suspected staff member action or inaction or any death that is the subject of a recipient rights, licensing, or police investigation." The report includes name, Medicaid ID, "Date, time, and place of death (**if a licensed foster care facility, include the license #**)" and the preliminary cause.

**DWIHN definitions** (MH-WIN guide pp. 3–7):
- **Critical incident**: "all suicide or non-suicide deaths, emergency medical treatment due to injury or medication error, hospitalization due to injury or medication error, arrest of member."
- **Medication errors**: "Wrong medication, wrong dosage, double dosage, or missed dosage which resulted in death or loss of limb or function or the risk thereof."
- **Injury**: emergency treatment counts "when medical staff indicate that injury occurred (Evidence: Documentation of diagnosis … uploaded into the Event)." That is why the form's "Physician's diagnosis" field matters.
- **Risk events**, reported internally: harm to self or others needing emergency treatment or hospitalization; "**Police Calls** … by staff of specialized residential settings, or general (AFC) residential homes … during a behavioral crisis"; "**Emergency Use of Physical Management**".
- **Sentinel event**: an "unexpected occurrence involving death … or serious physical or psychological injury, or the risk thereof." Once determined (within 48 h of entry), the CRSP has 3 days to start, and 15 business days to finish, a root cause analysis (p. 29).
- **Suspicious or unexpected death**: "Must be reported within 2 days."
- **Missing member**: "Vulnerable Person Banner … Enter and select the category 'Missing – Contact MCPN Immediately'."
- **Death process** (pp. 18–19), for the CRSP:
  - within 24 h of knowledge, after verifying with the medical examiner, hospital or funeral home, call ORR (888-339-5595) for a **Death Log number**, or fax the request to (313) 833-2043;
  - enter the critical event immediately ("Do not wait for the DL#");
  - complete the "Report of Death" within 10 business days (not needed for deaths in hospitals, hospice or nursing homes).

**Which population is Precious AFC?** The MDHHS categories (EMT, hospitalization, arrest) apply to people "living in a **Specialized Residential facility** (per Administrative Rule R330.1801-09)". The TA Manual lists "Certification as a specialized program, if applicable" among licensee records (p. 31). **Ask Baba** whether the homes are certified specialized residential (Q6). It changes which categories trigger critical-event follow-up.

**Staleness:** the PIHP requirements are dated 2020. The FY26 CMHSP reporting requirements hosted by DWIHN didn't download (an HTML page came back). The categories have been stable for years. ⚠ the current FY27 text is unverified.

### 2.3 DWIHN's version of the form

`dwihn.org/documents/DWIHN_Incident_Report_ORR.pdf` (fetched), titled "Detroit Wayne Integrated Health Network — INCIDENT / ACCIDENT / ILLNESS / DEATH / ARREST / ETC.":
- The same layout as the LARA form, **plus** "MH-WIN Member number", "Age", "Date of Birth" and "Sex".
- The subject is "Name of Resident/Recipient" (residents only).
- The notification grid **includes "AFC Licensing"**.
- "COPY DISTRIBUTION: Resident Record, Licensing Consultant, **Office of Recipient Rights**, Responsible agency (if required) and Designated representative."
- **Judgment:** the DWIHN form is a superset of BCHS-4607. One print layout holding the union of both forms' fields satisfies R 400.693(3) ("a facility form that contains the same information") and what DWIHN ORR expects. Q2 asks which form Precious AFC uses today.

### 2.4 Is there an API?

- **MH-WIN** is a web application with personal logins and an authentication code ("NEVER SHARE YOUR PERSONAL LOG IN INFORMATION … copy and paste the Authentication Code", MH-WIN guide p. 9). Access requires annual face-to-face training (Provider Manual p. 91). **I found no public API, and judgment says there won't be one for a provider-side app.** DWIHN feeds MDHHS's CRM/CIS itself: "Information is HIE'd to MDHHS daily" (p. 19).
- **DWIHN ORR** takes incident reports **by fax** (§2.1).
- **LARA** has **no submission channel** for routine incident reports. The incident report page lists no online form (fetched; a search excerpt claiming an "online form" didn't match the live page ⚠).
- **So the app is never the submission channel.** It produces the report and keeps the record of who was told, when, and how. A person sends it.

---

## 3. Recipient rights (ORR) and APS: abuse and neglect

### 3.1 Who must report, to whom, how fast

MDHHS **DCH-0727 "Requirements for Reporting Abuse and Neglect"** (4/2018, fetched), one row per law:

| Law | Report to | What | Who must report | When |
|---|---|---|---|---|
| Mental Health Code §723 (recipient abuse) | **ORR** at the CMHSP | "Sexual, Physical, Emotional or Verbal Abuse, Neglect, Serious Injury, Death, Retaliation or Harassment" | "All employees, contract employees, or volunteers" of MDHHS, CMHSPs and licensed private psychiatric hospitals | "A verbal report must be made **immediately**. A written report on an incident report form must be made **before the end of your shift**." To "your immediate supervisor and to the Recipient Rights Office". |
| Adult Protective Services Law (PA 519 of 1982) | **APS**, hotline **855-444-3911** | "Sexual, Physical or Mental Abuse, Neglect, Maltreatment, Exploitation" | "Any person employed by an agency licensed to provide … health care, education, social, or other human services" | "A verbal report must be made **immediately**. A written report at the discretion of the reporting person." |
| Mental Health Code §723 (criminal abuse) | **Police** (local or MSP) | "Assault (other than patient-patient assault/battery), Criminal Sexual Abuse, Homicide, Vulnerable Adult Abuse" | MDHHS/CMHSP employees and contract employees; mental health professionals | Verbal **immediately**; written **within 72 hours**, with a copy to the chief administrator of the responsible agency |

- **"Is it necessary to report to more than one agency? YES** … reporting to one agency does not absolve the reporting person from the responsibility of having to report to other agencies." For APS, "MDHHS has typically accepted one report from agencies."
- The chart also lists the **LARA AFC complaint intake, 1-866-856-0126**, as the agency "responsible for investigating abuse or neglect in a licensed foster care home".
- **Statute check:**
  - **MCL 400.11a(1)** (fetched): mandated reporters include anyone "employed, licensed, registered, or certified to provide health care, educational, social welfare, mental health, or other human services" and employees of agencies licensed to provide them. A reporter who "suspects or has reasonable cause to believe" must report "immediately, by telephone or otherwise". A written report "may" follow. Contents: name, description, and if possible age, guardian and next of kin.
  - **MCL 400.11e** (fetched): failure to report means civil liability for damages "proximately caused by the failure to report" and "a civil fine of not more than $500.00 for each failure".
  - **MCL 330.1723** (fetched): anyone employed by or under contract with a licensed facility or CMHSP, or employed by a provider under contract with one, who suspects **criminal** abuse of a recipient reports "immediately" to police, then in writing within 72 hours to police and the responsible agency's chief administrator. The report "becomes part of the recipient's clinical record" with the reporter's and the accused's names deleted. Good-faith reporters are immune, and retaliation is barred.
- **TA Manual p. 31:** direct care training must cover PA 519 (APS). "Mandated reporters are to contact law enforcement or the Michigan Department of Health and Human Services (**855-444-3911**) **immediately** when they have reasonable cause to suspect … vulnerable adult abuse or neglect." The AFC Division publishes a "Mandatory Reporting Policy Template".
- **R 330.7001** (⚠ search excerpt of LII): **failing to report** suspected Class I abuse or neglect is itself Class I neglect under the recipient-rights rules.

### 3.2 Does the app need a "call APS/ORR now" prompt?

**Yes (judgment).**
- The duty is **personal and immediate, by voice**: "verbal … immediately". A form submitted at the end of a shift is too late for that step.
- Every mandated reporter has the duty, so staff, not just admins, must see the numbers.
- The app must **never sit between a staff member and the call.** If an admin is the person involved, a staff-only "flag to admin" would route the report to them. The prompt shows the numbers directly, and the staff member decides.

What the prompt does:
- When the reporter (staff or admin) ticks **"I suspect abuse, neglect or exploitation"**, or picks a category that implies it, show a blocking-but-dismissable card:
  - **APS 855-444-3911** and the resident's **ORR** (DWIHN ORR 888-339-5595), as `tel:` links;
  - **911** if anyone is in danger.
- Text: "Call now, before you finish this report. The law says right away, by phone."
- The card records **"I called APS at 2:14 AM"** as a timestamped notification row (§5.3), but **never blocks the report** if they haven't.
- **Elopement**: "Search now. If not found by **2:44 AM** (30 minutes), call the police (911)." A live countdown from the time noticed, then a "Called police at …" row.
- **Death**: "Call 911 unless there is a valid DNR and death is expected" (link to the face sheet's DNR, Step 10). Then "Call ORR within 24 h".
  - ⚠ unverified: Michigan medical examiner notification duties for unexpected deaths. MH-WIN's death process assumes the ME is involved. Leave it to the admin checklist ("Other"), not a hard rule.
- **Phone numbers are org settings** (seeded with the statewide APS line and DWIHN ORR), because a resident's ORR depends on their CMHSP (Q4). Never hard-code them in components.

---

## 4. Sending the report

### 4.1 What each recipient accepts

| Recipient | Required? | Deadline | How (source) |
|---|---|---|---|
| **DWIHN ORR** (DWIHN-funded residents) | Every incident | **24 h of occurrence**; deaths 24 h of knowledge | **Fax (313) 833-2043**, or mail. Email only "if a provider's office is not equipped with a fax machine", "however, all Incident Reports must be faxed over" (Provider Manual pp. 106–107). Deaths also by phone. |
| **Representative / guardian** | The 5 R 400.693(1) events (if named in the care agreement) | **48 h** | Not specified. The form tracks a phone notification and a written notice date. The old rule: phone, then written. |
| **Responsible agency / case manager (CRSP)** | DWIHN expects it, since the CRSP enters MH-WIN within 24 h of knowledge | ASAP, in time for the CRSP's 24 h | Phone plus fax or email (judgment; the CRSP's own preference) |
| **APS** | Suspected abuse, neglect, exploitation | **Immediately** | **Phone 855-444-3911**; written optional (MCL 400.11a) |
| **Police** | Elopement not found in 30 min; suspected criminal abuse | 30 min / immediately; written within 72 h for §723 | Phone / 911 |
| **Physician or RN** | "if applicable" | — | Phone; written notice tracked |
| **LARA licensing consultant** | **Only on request** (rule), but the form's copy line lists them | 24 h after a request, electronically | Email or upload of a PDF (judgment; the rule says "electronic form") |
| **Fire department / Bureau of Fire Services** | Fires, 7+ resident homes | Immediately | Phone (R 400.18109) |

### 4.2 HIPAA lets the home make these disclosures

All from 45 CFR 164.512 (LII, fetched):
- **(a)** disclosures "**required by law**", limited to what the law requires;
- **(c)(1)** to "a social service or protective services agency" about someone the entity "reasonably believes to be a victim of abuse, neglect, or domestic violence". **(c)(2)** "promptly inform the individual that such a report has been or will be made", unless that would cause serious harm;
- **(d)(1)** to a **health oversight agency** for "licensure or disciplinary actions" and inspections. That covers LARA and, by judgment, the ORR's monitoring role;
- **(f)** to law enforcement under the listed conditions.
- The guardian or representative is usually the resident's **personal representative** (164.502(g), cited from memory ⚠). The case manager is **treatment** or care coordination.

**Accounting of disclosures (45 CFR 164.528, fetched).** The resident can ask for an accounting of disclosures over the "six years prior". Treatment, payment and operations, disclosures to the individual, and a few others are excluded. **Required-by-law, abuse-report and health-oversight disclosures are not.** Each entry needs "the date of the disclosure", "the name of the entity or person who received the protected health information" (with address if known), "a brief description", and the purpose.
- **So the notification checklist doubles as the accounting of disclosures** for APS, ORR, police and LARA, if each row stores recipient, date/time and a purpose.
- Rows for the guardian, the case manager and the physician are excluded from the accounting, but still tracked for R 400.693.
- This is a cheap, real HIPAA win (judgment).

### 4.3 Fax and PHI: what's safe in v1

- **HHS on fax** (FAQ 482 and FAQ 356, ⚠ search excerpts of hhs.gov): faxing PHI is permitted with reasonable safeguards, e.g. "first confirming the fax number with the intended recipient", "pre-program frequently used numbers", and "placing the fax machine in a secure location".
- **Our constraints:**
  - PHI never emailed by us (Resend has no BAA);
  - no PHI on Vercel;
  - Convex has a BAA (Professional; Step 10).
- **v1 recommendation (judgment):**
  1. The app renders the report **in the browser** from data the client already holds via Convex: a print view plus "Save as PDF", the same pattern as Step 10's Print record (domain model §5.6). No server route and no Vercel involvement. `document.title` stays generic, so the PDF's default filename and header hold no name.
  2. The admin **sends it themselves** with Precious AFC's existing fax: a machine, or an e-fax service they already use, which needs its own BAA if it is a cloud service. That is the operator's covered-entity relationship, not ours.
  3. The app records **"Faxed to DWIHN ORR · Dec 23, 3:10 PM · by Ann K."** with method `fax`, and optionally a photo or PDF of the **fax confirmation sheet** as an attachment (strong evidence at a recipient-rights review).
  4. Every "send" is a **notification row**, so the checklist, the 24 h countdown and the accounting of disclosures come from one table.
- **Caveat on the PDF:** a downloaded PDF is PHI sitting in the device's Downloads folder, outside our logs.
  - Mitigations: log an `incident_export` access row first (Step 10's view-grant pattern);
  - show a one-line hint, "Delete the file after faxing. The report stays safe in Home.";
  - prefer the browser print dialog straight to a printer or fax driver.
  - Judgment: acceptable. It is what the paper workflow already does, with better logging.
- **Exact form vs. our layout:**
  - **Option A (recommended):** our own print layout mirroring BCHS-4607's sections, labels and order, plus the DWIHN extras (MH-WIN #, DOB, age), headed "AFC Incident / Accident Report (BCHS-4607 equivalent)". The narratives flow onto extra pages. R 400.693(3) and the TA explicitly allow "a facility form that contains the same information". One code path, no fixed-box overflow, prints well from phones.
  - **Option B:** fill LARA's own AcroForm client-side with **pdf-lib**. pdf-lib supports `getForm`, `getTextField().setText`, `flatten`, `addPage` and `embedPng/Jpg` in the browser (pdf-lib.js.org, fetched). The fixed narrative boxes need "see attached" continuation pages, field names are messy ("RadioButto13"), and a form revision breaks it. Keep it for Later if a consultant insists on the state's form.
- **Later: fax API with a BAA.** Vendors that advertise HIPAA fax with a BAA and an API, all ⚠ vendor or review pages, not verified:
  - Documo/mFax ("HIPAA Compliance & BAA", API on some tiers);
  - WestFax (API from the $29.95/1,500-page plan, per a review);
  - Fax.Plus (BAA only on Enterprise with Advanced Security Controls);
  - eFax (BAA on Business/Corporate only, not Personal).
  - A review warns that "plan-gated HIPAA compliance is the single most common buying trap."
  - **Design:** a Convex action calls the vendor (Convex holds the BAA chain; Vercel stays out), stores the vendor's delivery receipt, and fills `notifiedAt` from the receipt.
  - **Needs:** a BAA with the vendor (we'd be a business associate subcontracting to them), fax numbers as org settings, and a per-page cost. Not v1.

---

## 5. Workflow

### 5.1 The flow (recommended)

```
Staff (phone, during or right after)          Admin (licensee / designee)
─────────────────────────────────────         ─────────────────────────────────────────────
1. "Report an incident"  (2 taps from          4. Sees it on Dash: "1 incident · ORR due in 21 h"
   anywhere; home preselected)                 5. Opens it: staff account(s) + the formal form
2. Quick facts: who (resident pick-list),         prefilled from the drafts and the face sheet
   what kind (chips), when (now / earlier),    6. Completes: narratives, treatment, corrective
   where (chips + text), what you did             measures, other persons, assigned staff
   ↳ safety prompts (§3.2) appear inline       7. Notification checklist (§5.3): each row
3. "Send to admins"  → status `submitted`         Notify / Not needed + who/how/when
   (their own account, signed + timestamped)   8. Print / Save PDF → fax → mark "Faxed 3:10 PM"
   Draft autosaves; "finish before you         9. Signs "Licensee / designee" → status `filed`
   clock out" nudge (Step 8 clock-out)            (version 1 frozen)
                                               10. Later facts → "Amend" (version 2, reason)
```

- **Speed for staff:**
  - DCH-0727 wants the written account "before the end of your shift", and Therap's design goal was a "minimum checklist type data set that can be completed quickly" (Therap whitepaper, fetched).
  - So: chips for kind and location, a resident pick-list from the home's current residents, "Now" as the default time, and one short "What happened" text with a hint ("Facts only: what you saw and did").
  - Target: under 2 minutes on a 375 px phone.
- **Each staff member writes their own account** (a "statement"), per DWIHN's "everyone witnessing or providing assistance must write an Incident Report". The admin's formal report quotes or merges from them. Statements are kept as written, signed and timestamped.
- **The admin can start one too** (e.g. a call from the hospital). The admin is then the "person completing the report".
- **Statuses:**
  - `draft` (private to the author);
  - `submitted` (admins see it; the clock is visible);
  - `filed` (the licensee/designee has signed, v1 frozen);
  - `amended` (still filed; vN+1);
  - `entered_in_error` (void with a reason, kept; admin only).
  - "Ready to file" means required fields are complete and every suggested notification is either done or marked "Not needed" with a reason.
  - **Filing doesn't wait on every notification.** A late written notice can be added after filing (§5.4).

### 5.2 Which notifications to suggest

Derived, never stored as a rule (a pure `lib/incidentRules.ts`, shared with the UI):

| Trigger | Suggested row | Due |
|---|---|---|
| Resident's funding is DWIHN (or any CMHSP with an ORR) | **ORR**: fax the report | occurredAt + 24 h (death: knowledge + 24 h) |
| Category ∈ {unexpected death, unplanned hospital admission, hostility/self-harm with outside medical care or police, disaster/fire evacuation > 24 h, elopement} **and** a representative or guardian contact exists | **Representative / guardian** | occurredAt + 48 h |
| Any CMHSP-funded resident | **Responsible agency / case manager** (the `case_manager` / `placing_agency` contact) | "today" (the CRSP has 24 h) |
| "Suspect abuse / neglect / exploitation" | **APS** (phone) and **ORR** (phone) | immediately |
| Elopement | **Police** | noticedAt + 30 min |
| Suspected criminal abuse, assault | **Police**; written follow-up | immediately; 72 h |
| Injury with outside treatment, med error, illness | **Physician or RN** | — |
| Always available | **Licensing consultant** (on request or per consultant), **Other** | request + 24 h |

- Each row has **"Not needed"** with a short reason picker ("No representative named", "Not a listed event", "Already reported by …"). The PDF prints "N/A" there, which is what the form's "(if applicable)" expects.
- **The checklist suggests and the admin decides.** The rules and funding mix are messy enough that hard-blocking would be wrong (judgment). Suggestions can't be dismissed silently: each needs Done or Not needed before "Ready to file".

### 5.3 The notification row

Fields:
- recipient kind (`representative | guardian | responsible_agency | orr | aps | physician_rn | law_enforcement | licensing | fire | other`);
- recipient name or organization, prefilled from the resident's contacts (Step 10 `residentContacts`) or org settings;
- **verbal/first notification at** (date-time);
- **written notice at** (date, for the rows where the form has it: representative, physician, responsible agency);
- method (`phone | fax | email_by_operator | portal | in_person | mail`);
- by whom;
- optional reference ("Death Log #", "APS intake #", "Police report #");
- optional attachment (fax confirmation);
- `notNeededReason?`.

**Append-only:** a wrong row is voided and re-added, never edited. It is evidence, and it is the accounting of disclosures (§4.2).

### 5.4 Signatures, filing, amendments

- **Two signatures, as on the form:**
  - "Person completing report": the admin who completed it, or the staff author for their own statement;
  - "Licensee / licensee designee / administrator".
- **The signature is a typed or confirmed name plus a tap** ("I confirm this report is accurate"), stored as member id, name and title at the time, plus a server timestamp. The same pattern as Step 11's supervisor sign-off.
- Michigan's Uniform Electronic Transactions Act gives electronic signatures legal effect. ⚠ MCL 450.837 is cited from memory, not fetched. Lawyer item, low risk given the TA's "electronic records are acceptable".
- **Filing freezes v1:** a snapshot of every reportable field and the signatures goes into `incidentReportVersions`.
- **After filing:**
  - **notifications can still be added**: they are the log, not the report;
  - **content changes are amendments**: "Amend" opens an edit with a required reason ("New information from hospital"); saving writes vN+1 and re-signs; earlier versions stay viewable and printable.
  - The print shows "Amended Dec 26 (version 2). Reason: …".
  - **Never overwrite** (PLAN §6 soft-delete rule, and recipient-rights investigations read the original).
- **Void** (`entered_in_error`, e.g. the wrong resident): admin only, with a reason; the report is kept and hidden from lists. If it was already faxed, the admin must also tell the recipients (the hint says so).

### 5.5 Retention

- LARA: at least **2 years** in the home (R 400.693(3)); resident records 2 years after discharge (R 400.691(3)).
- HIPAA accounting of disclosures: **6 years** (164.528(a)(3)).
- Medicaid managed-care subcontractor records: commonly **10 years** (42 CFR 438.3(u), ⚠ from memory; DWIHN contract text not seen).
- **Recommendation:** never delete while the org is a customer (the Step 10 rule), with operator-exit export (Later). The same retention as the access log and audit log.

### 5.6 Employees and visitors

- The form's subject can be an Employee or a Visitor (§1.2), but the current R 400.693 duties are about residents.
- **Employee injuries carry other duties:**
  - **OSHA/MIOSHA recordkeeping:** the partial-exemption industry list (29 CFR 1904 Subpart B App. A, fetched) lists NAICS 6211–6215 and 6244, **not** 623 (nursing and residential care). The small-employer exemption is only for "10 or fewer employees at all times during the last calendar year" (1904.1). **Precious AFC (~40 staff) must keep the OSHA 300/301 log.** Michigan runs MIOSHA, a state plan; ⚠ its Part 11 mirrors federal rules, from memory.
  - **Severe-injury reporting:** fatality "within eight (8) hours"; in-patient hospitalization, amputation or loss of an eye "within twenty-four (24) hours" (1904.39, fetched).
  - **Workers' comp:** the WC-100 Employer's Basic Report of Injury, for disability beyond 7 consecutive days, death or specific loss. The sources differ: "beyond 7" (the form and state guidance) vs "7 or more" (R 418.10115) (⚠ search excerpts of michigan.gov/LII).
- **Recommendation:**
  - **v1: residents only** as the "person directly involved".
  - Employees and visitors can appear as **other persons involved / witnesses**.
  - A staff injury gets a plain "Staff injury? Tell your admin and see the workers' comp poster" pointer, not a form.
  - An employee-injury module (OSHA 300 log, WC-100 data) is **Later**. It is HR data, not PHI of residents, and has a different audience and retention (OSHA: 5 years, ⚠ from memory). Q8.

---

## 6. Privacy

### 6.1 Several residents in one event

- **The sources:**
  - the form has one "person directly involved" (§1.2);
  - DWIHN: "**UPLOAD INCIDENT REPORTS ONLY FOR THE MEMBER IN QUESTION**" (MH-WIN guide p. 28);
  - Therap: "GERs can also be linked so that events that happen to a group, such as a car accident, can be investigated **individually to meet HIPAA requirements** and linked for reporting", via "Multiple Individual Events (MIE)" (Therap whitepaper, fetched);
  - each report sits in that resident's record (R 400.691(1)(h)), and the resident or representative can get copies (R 400.687(10));
  - MCL 330.1723 strips names from the copy that enters the clinical record.
- **Recommendation (judgment):**
  - **One report per resident directly involved**, sharing an `eventId` so the admin sees "Linked: 1 other report".
  - The quick staff flow lets them pick **several residents**. Submitting creates one draft per resident, copying the shared facts (time, place, what happened), and the admin edits each.
  - **Inside a resident's report, other residents appear by initials** ("Resident J.D.") in "Other persons involved". The printed or faxed copy for Resident A never names Resident B. Staff and visitors appear by name and role.
  - The link between reports is **admin-only** and never printed.
  - Each report gets its own notification checklist. B's guardian gets B's report.
- **Resident-to-resident aggression** is the common case: A hits B means two reports, A's ("harm to others") and B's ("injury"), linked.

### 6.2 What staff see

| | Staff | Admin |
|---|---|---|
| Report an incident; their own drafts | ✓ (own only) | ✓ |
| Their own submitted statements | ✓ read-only, with status "Received" / "Filed" | ✓ all |
| Other staff's statements, the formal report, notifications, versions | ✗ | ✓ |
| Monthly incident log | ✗ | ✓ |
| Incidents on a resident's profile | ✗ (judgment: the face sheet stays minimal, decision 4 in Step 10) | ✓ "Incidents" tab |

- Why staff don't see others' statements: witnesses write independently (a recipient-rights investigation wants independent accounts), and the alleged person may be staff.
- Therap restricts suspected-abuse reports further ("can only be reviewed by reviewers with access to suspected Abuse, Neglect, or Exploitation events"). With only Admin/Staff roles, admin-only is the closest fit. **A finer "ANE reviewer" permission → Later** (with the Manager role).

### 6.3 Logging and channels (Step 10 rules carried over)

- **View grant:** opening a report calls `incidents.open({ reportId })`, which writes a `residentAccessLog` row (new kind `incident_view`, `residentId` set, new `incidentReportId` field) before any query returns it. Print/PDF writes `incident_export`. Attachments go through the file route with `document_view`/`document_download`. A staff member opening their own draft is also logged, which is cheap and consistent.
- **No ids in URLs:** `/[orgSlug]/incidents` is one route; the open report is component state, at 375 px `?view=incident` with no id (domain model §10).
- **No PHI in notifications, audit rows, emails, logs, errors or scheduled-function args:** ids, kinds, home and instants only. Extend the **sentinel test** to incidents (marker text in every narrative field).
- **Free text** is unavoidable here: the narrative *is* the record. Caps: ~4,000 characters per narrative. Hint: "Facts only. Use initials for other residents."
- `autoComplete="off"` on every incident form; the idle lock (`IdleGate`) wraps the incidents screens.

---

## 7. UX patterns from competitors

| Product | What's public | Source |
|---|---|---|
| **Therap GER** (12 states use it as the state tool) | 3 components: quick entry by the DSP, then review, then approval. Notification level High/Medium/Low shown Red/Orange/Yellow on the To Do list. Reviewer "T-Notes" can return a report to the author. "I have reviewed this Report" checkbox plus text. Pattern search ("five falls in a short period of time can raise the level to High"; "incidents being reported hours or days after occurrence" also raises it). Linked multi-person events. Abuse-suspected reports restricted to designated reviewers. | Therap whitepaper "Therap Incident Management System" (fetched, last update 5/22/2020) |
| **State GER rules on Therap** | Nebraska: "submission of GER in Therap within 24 hours"; Alabama: "Approved GERs due to ADMH within 72 hours" | ⚠ search excerpts of Therap state mapping docs |
| **Astalty** (not AFC, but the same shape) | Separate "Incident Notifications" (on submit), "Incident Deadline Notifications" (before a reporting deadline), follow-up when stuck in a status | ⚠ search excerpt |
| **SETWorks, CareLogic, MyAFC** | ⚠ unverified: no public module docs found this session | — |

**What to borrow (judgment):**
1. **A countdown chip per report:** "ORR due in 5 h" (amber under 6 h, red overdue), computed from `occurredAt` and the rules (§5.2). It sits on the Dash card and the report header, like Step 10's "Due soon / Overdue".
2. **A Dash card for admins:** "Incidents · 2 open · 1 due in 3 h". Tap opens the list filtered to open. No names on the Dash, the same as Step 10's "forms due" count (an id-free count query, the named exception).
3. **Return to author** (Therap T-Note), simplified: "Ask [name] for more detail" sends an in-app notice to the author. They edit their statement and resubmit. Later, if v1 is too big.
4. **Monthly incident log** per home (the inspection view): date and time, resident, category, filed?, ORR sent?, representative notified?, amended?, with Print. Admin-only, logged as `list`. This is what a consultant flips through. Step 10's register pattern.
5. **Late-reporting signal:** show "Reported 2 days after" when `submittedAt − occurredAt > 24 h`. A cheap version of Therap's pattern flag.
6. Severity levels (High/Medium/Low): **not in v1.** Categories drive the required notifications, and a separate severity picker is one more decision for staff at 2 AM (simple-first rule).

---

## 8. Convex modelling (non-binding sketch; domain modelling refines it)

### 8.1 Tables

```
incidentEvents          — the occurrence; groups linked reports (admin-only link)
  orgId, homeId, occurredAt (instant), createdBy

incidentReports         — one per resident directly involved (the BCHS-4607)
  orgId, homeId, eventId, residentId
  status               draft | submitted | filed | entered_in_error
  occurredAt           instant (home tz for display)    noticedAt?  (elopement, found-down)
  categories           ("death_unexpected" | "death_expected" | "hospital_admission" | "emergency_treatment"
                        | "injury" | "fall" | "hostility" | "self_harm" | "harm_to_others" | "elopement"
                        | "police" | "arrest" | "medication_error" | "illness" | "abuse_neglect_suspected"
                        | "physical_management" | "fire_disaster" | "property" | "behavior" | "other")[]
  location             short text (chips + free)        assignedMemberId?
  whatHappened, actionsTaken, correctiveMeasures       (≤ 4,000 each; current working text)
  treatment?           { facility, phone, careGivenAt, diagnosis }
  others[]             { kind: resident|staff|visitor, residentId? | memberId? | name?, witness: bool }
  completedBy?, licenseeSignedBy?/At?, currentVersion, filedAt?
  voidedAt?/By?/Reason?
  createdBy, submittedAt?, updatedAt

incidentStatements      — each staff member's own account (DWIHN "everyone … must write")
  orgId, reportId, residentId, authorId, text, status draft|submitted, submittedAt?

incidentNotifications   — the checklist = the accounting of disclosures (append-only)
  orgId, reportId, residentId, recipientKind, recipientName, method?, notifiedAt?,
  writtenNoticeAt?, reference?, notNeededReason?, attachmentId?, recordedBy, voidedAt?/By?

incidentReportVersions  — frozen snapshot at filing and at each amendment
  orgId, reportId, version, snapshot (v.object of every printed field), reason?, signedBy, signedAt

incidentAttachments     — photos, hospital papers, fax confirmations
  orgId, reportId, residentId, storageId (never returned), contentType, size, uploadedBy, voidedAt?
```

- **Why split statements from the report:** independent authorship, staff-only-their-own access, and the admin's formal text stay clean.
- **Why a version table, not patching:** filed content must be reproducible exactly as faxed. The current working fields can change only through an amendment that writes the next snapshot.
- **Org settings (new, small):** `incidentSettings { orgId, licenseNumber? per home, orrName, orrPhone, orrFax, apsPhone (default 855-444-3911), licensingConsultant? }`. The license number belongs on `homes` (the form's header, and MDHHS's death notification asks for it). Q3.

### 8.2 Indexes (named per PLAN §6)

| Index | Serves |
|---|---|
| `incidentReports.by_orgId_and_status_and_occurredAt` | Dash count and the open list (`submitted`) |
| `incidentReports.by_homeId_and_occurredAt` | the monthly log per home (range on a home-local month → instants) |
| `incidentReports.by_residentId_and_occurredAt` | the resident's Incidents tab |
| `incidentReports.by_createdBy_and_status` | staff "My drafts" |
| `incidentReports.by_eventId` | linked reports |
| `incidentStatements.by_reportId`, `.by_authorId_and_status` | admin view; staff's own |
| `incidentNotifications.by_reportId`, `.by_residentId` | checklist; per-resident accounting of disclosures |
| `incidentReportVersions.by_reportId_and_version` | history, print of vN |
| `incidentAttachments.by_reportId`, `.by_storageId` | list; orphan cleanup and double-submit check |
| every table `by_orgId` | PLAN §6 |

### 8.3 The deadline notice (no PHI)

- On **submit** (and when the admin changes `occurredAt` or categories), compute the earliest open due time (ORR 24 h, representative 48 h…). Then `ctx.scheduler.runAt(due − 4h, internal.incidents.remindDue, { reportId, dueAt })` and `runAt(dueAt, …overdue)`. Store the returned scheduled ids on the report and `ctx.scheduler.cancel` them on reschedule or filing.
  - Convex: `runAt` "returns the ID of the scheduled function"; `cancel(id)` stops it if not started; scheduling from a mutation is atomic; scheduled mutations "run exactly once"; up to 1000 per function (docs.convex.dev/scheduling/scheduled-functions, fetched).
- **The scheduled mutation re-checks** (like `timeOff.expire`): if the report is filed and the row is done, do nothing. Otherwise insert a notification for each active admin:
  - `{ orgId, memberId, homeId, kind: "incidentDueSoon" | "incidentOverdue", reportId, dueAt }`;
  - rendered as "An incident report at Merritt is due by 3:40 PM";
  - **no resident, no category, no text** (PLAN §11, the notifications rule).
- **On staff submit:** `incidentSubmitted` to admins ("A staff member sent an incident report from Dixie").
- **In-app only in v1.** The Resend email path must not handle these kinds (a test, as for resident data).
  - **Open question:** a content-free email or push to admins ("Something needs your attention in Home"). It contains no PHI, and a 2 AM incident with a 24 h clock is exactly when admins aren't in the app. Q9.
- **Never `Date.now()` in queries** (guidelines): the countdown is computed in the UI from `dueAt` and the client clock. Dash "overdue" uses the client clock too.

### 8.4 Access (wrappers from `convex/lib/access.ts`)

- Staff: `staffMutation` create/edit own drafts and statements; queries return only `createdBy == me` / `authorId == me`, with a narrow return validator (no other statements, no notifications).
- Admin: `adminQuery` behind the view grant for any report; `adminMutation` for complete, notify, sign, file, amend, void.
- `getOwned` on every id → `NOT_FOUND` across orgs. A staff member probing another's report gets `NOT_FOUND` too.
- **Rate limit** creation (e.g. 60/hour per member), in line with Step 10 uploads.
- **Audit:** `incidents.create/submit/file/amend/void`, `incidentNotifications.add/void`, with ids, kinds, status and version only.

### 8.5 Attachments via the Step 10b file route

- Upload: `generateUploadUrl` (admin, or staff on their own draft) → POST → `incidentAttachments.create` (allow-list PDF/JPEG/PNG, ≤ 15 MiB, magic bytes when served). This is `residentDocuments.create`'s checks reused.
- Serve: extend `POST /resident-files` (`convex/residentFiles.ts` `authorize`) with a discriminator `{ kind: "incidentAttachment", id }`, or a sibling action. The same CORS, bearer, logging-before-bytes, `no-store` and sandbox headers. **Never `getUrl`.**
- **Orphan cleanup must count `incidentAttachments.by_storageId`**, or the daily cron deletes incident photos (`convex/crons.ts` comment).
- Photos of injuries are sensitive. Default: admin-only. A staff author sees their own uploads until submit.

### 8.6 Bounds (Precious AFC: 3 homes, ≤ 18 residents)

A busy month is perhaps 10–40 reports org-wide (judgment, ask Baba). Monthly log ≤ 200 per home-month; notifications ≤ 15 per report; statements ≤ 10; versions ≤ 20; attachments ≤ 20. Bound every `.take()`.

---

## 9. Recommendations

1. **Rename and re-scope in PLAN:**
   - "BCAL-4607" → "**BCHS-4607 (LARA AFC Incident/Accident Report, Rev. 11-25)**";
   - "ORC" → "**ORR**";
   - drop "AFC Licensing within 24 h" (licensing gets reports **on request within 24 h**, or per the consultant, Q1);
   - the 24 h fax is **to the resident's ORR (DWIHN)**.
2. **One report per resident directly involved**, linked by an event (admin-only link). Other residents appear by initials on each copy.
3. **Staff write their own account** from a phone in under 2 minutes, not just a flag. Admins complete the formal report. Statuses: draft → submitted → filed (→ amended vN) / entered in error.
4. **Inline safety prompts for everyone:** abuse/neglect → call APS 855-444-3911 and ORR now; elopement → search, police at 30 min (live countdown); danger → 911. They record "called at" rows but never block.
5. **A suggested notification checklist** derived from categories, the resident's contacts and funding. Each row is Done (who/how/when, written-notice date where the form has one) or Not needed (reason). Append-only. It doubles as the **HIPAA accounting of disclosures**.
6. **Sending in v1 = a client-side print/PDF** (our BCHS-4607-equivalent layout plus the DWIHN extras), faxed by the admin with their own fax, then marked "Faxed at …" with an optional confirmation-sheet photo. The app is never the submission channel; there is no API to MH-WIN or ORR. Fax API with a BAA → Later.
7. **Filing freezes a version.** Amendments are new versions with a reason, and notifications can be added after filing. Never overwrite, never delete while a customer.
8. **Deadline notices** via `scheduler.runAt` (due − 4 h, and due), in-app, with no PHI. A Dash card "Incidents · N open · next due in X". A monthly incident log per home with Print.
9. **Privacy carried over from Step 10:** the view grant (`incident_view`, `incident_export`), no ids in URLs, sentinel test, idle lock, attachments only through the authenticated file route, and the orphan cleanup updated.
10. **Residents only as the subject in v1.** Employees and visitors are "other persons". The employee-injury module (OSHA 300/301 is required for Precious AFC; WC-100) → Later.
11. **Org settings for phone and fax numbers and home license numbers.** Nothing agency-specific hard-coded.
12. **Before build:** get Precious AFC's current paper practice (which form, who they fax, whether they have MH-WIN access) and the DWIHN Incident Reporting Policy text from their contract.

---

## 10. Questions for Baba (recommended default in **bold**)

1. **Does your licensing consultant want incident copies as a routine?** The rule since June 2023 says only "on request, within 24 h", but the form's copy line still lists the consultant. *Default: **a "Licensing consultant" row that is optional, off by default; send when asked.***
2. **Which form do you use today: LARA's BCHS-4607 or DWIHN's "Incident/Accident/Illness/Death/Arrest" form?** *Default: **one print layout with every field of both (allowed: "a facility form that contains the same information").***
3. **Each home's LARA license number**, for the form header and MDHHS death notices. Store it on the home? *Default: **yes, an admin-only field on Homes.***
4. **Are all residents DWIHN-funded?** Southfield is in Oakland County, so some residents could be funded by Oakland's CMH (OCHN) with its own ORR. *Default: **the ORR comes from the resident's funding agency (a setting per agency; DWIHN seeded). A resident with no CMHSP gets no ORR row.***
5. **Do you (not the case manager's agency) enter critical events in MH-WIN?** *Default: **no. The app tells you to notify the case manager the same day, and leaves MH-WIN to them.***
6. **Are the homes certified as specialized residential programs (R 330.1801–1809)?** It decides which DWIHN/MDHHS critical-incident categories apply. *Default: **assume yes for DWIHN residents; the categories are suggestions either way.***
7. **Who files: any admin, or only the licensee or a named designee?** *Default: **any admin can file and sign as "licensee designee"; their name and title print.***
8. **Employee and visitor injuries in Step 12?** *Default: **no. Residents only as the subject; staff and visitors only as other persons. An employee-injury log (OSHA 300, WC-100) later.***
9. **Should admins get a content-free email ("Something needs your attention in Home") when a staff member submits an incident, or when a deadline is near?** No PHI, but it does go through Resend. *Default: **yes for "submitted" and "overdue", no detail at all. In-app for everything else.***
10. **Can staff see their own submitted reports afterwards?** *Default: **yes, read-only, their own statement and its status only. Never others' statements or the formal report.***
11. **Photos of injuries?** *Default: **allowed as attachments, admin-only, through the secure file route. Staff see only their own uploads until they submit.***
12. **Exact AcroForm or our layout?** *Default: **our BCHS-4607-equivalent layout (Option A). Fill the state PDF only if your consultant or ORR rejects it.***
13. **Fax in v1: your own fax machine or e-fax, with the app tracking "faxed at"?** *Default: **yes. A BAA fax API later, if faxing becomes the bottleneck.***
14. **Lawyer items to add to the Step 10 list:** ORR/LARA disclosures under 164.512; whether the notification log suffices as the accounting of disclosures; e-signature validity (UETA); record retention (2 years vs. 6 vs. a DWIHN contract's 10). *Default: **build as recommended; the lawyer confirms before real data.***

---

## 11. Risks

- **Following the old rule.** Staff and consultants may still expect "licensing within 48 h". Mitigation: Q1, plus a help line in the checklist ("Licensing: only when asked, since June 2023").
- **The app looking like it "submitted" something.** Mitigation: copy says "Mark as faxed", never "Send". There is no "Submitted to DWIHN" status, only notification rows with who/how/when.
- **Delaying the mandated call.** Mitigation: §3.2 prompts for staff, numbers shown before the form, and a report that never needs the admin before calling.
- **PHI in a multi-resident copy.** Mitigation: one report per resident, initials for others, a print test with two residents.
- **A downloaded PDF left on a phone.** Mitigation: logging, the hint, print-first.
- **Stale agency documents.** The PIHP requirements are dated 2020, the DWIHN manual FY 23/24, the DCH-0727 4/2018. Mitigation: categories are suggestions and numbers are settings, so a change is a settings edit, not a deploy.
- **Orphan cleanup deleting incident files** if §8.5 is missed. Mitigation: a test that an incident attachment survives the cron.

---

## Sources

**Project (read this session):**
- `PLAN.md` §0, §3 (Steps 10–12), §5, §6, §9, §11 (Dec 20, Dec 22)
- `docs/step-10-phase0-research.md` (§0–§10, Sources)
- `docs/step-10-phase0-domain-model.md` §1, §3.4–3.6, §5.3–5.6, §6, §10
- `GLOSSARY.md`
- `convex/crons.ts`
- `convex/schema.ts` (notifications, 275–400)
- `convex/lib/residentValidators.ts` (72–90)
- `convex/timeOff.ts:240`, `convex/shiftRequests.ts:160`
- `convex/residentFiles.ts` (orphan cleanup)
- `convex/_generated/ai/guidelines.md` (scheduling, no `Date.now()` in queries)
- `node_modules/convex` 1.46.0

**Michigan AFC licensing (LARA):**
- *AFC Technical Assistance Manual*, revised Oct 7, 2026 (downloaded, text-extracted): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/AFC-TA-Manual-10-2026.pdf. Cited: definitions (m) elopement, (p) incident (pp. 5–6); records list (p. 31); training on reporting requirements, PA 519, 855-444-3911, R 400.18109 fire reporting (p. 31); R 400.687(6) (p. ~105); R 400.691 (pp. 108–109); **R 400.693 (pp. 110–111)**.
- "AFC Licensing Division Incident/Accident Report" page (fetched with curl; WebFetch got 403): https://www.michigan.gov/lara/bureau-list/bchs/adult/licensees/content-no-comp/afc-licensing-division-incident-accident-report
- **Form BCHS-4607 (Rev. 11-25)**, fillable (downloaded, text and field names extracted): https://www.michigan.gov/lara/-/media/Project/Websites/lara/bchs/afc/BCHS4607-1125-fillable.pdf
- R 400.14311 (LII, fetched; history "2023 MR 11, Eff. 6/9/2023"): https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-400-14311
- JCAR draft 2022-047 (small group homes), old vs. new R 400.14311 text (fetched): https://www.legislature.mi.gov/Publications/JCAR/JCAR%20Files/2022%20Documents%20Received/Draft%20Proposed%20Rules/2022-047%20LR%20Adult%20Foster%20Care%20Small%20Group%20Homes_DraftRuleVersion_8.doc.htm
- MDHHS Adult Services Manual ASM 055 (10-1-2016) and ASM 060 (1-1-2018) (downloaded): https://dhhs.michigan.gov/OLMWEB/EX/AS/Public/ASM/055.pdf, https://dhhs.michigan.gov/OLMWEB/EX/AS/Public/ASM/060.pdf
- ⚠ search excerpt: older BCAL-4607 (Rev. 1-16) text on "resident, staff member, or visitor" (clasi.edvance360.com copy).

**DWIHN / MDHHS (behavioral health):**
- DWIHN *Provider Manual FY 23/24* (downloaded): https://dwihn.org/sites/default/files/2026-01/provider_manual-23-24.pdf. Cited: crisis-plan section; BTPRC five reportable categories and "Critical/Sentinel Events and Incident Reporting and Process" (pp. 91–92); §12 Residential; **§13 Office of Recipient Rights, responsibilities 10–11 and "all Incident Reports must be faxed over" (pp. 106–108)**.
- DWIHN *MH-WIN Procedural Guidance Manual: Reporting Critical Incidents/Events, Sentinel Events and Death Report Process*, Feb 2026 v1 (downloaded): https://dwihn.org/sites/default/files/2026-04/FEBRUARY_2026_V1_GUIDANCE_MANUAL.pdf. Cited: glossary (pp. 2–7), "What's the difference" (p. 7), entering events and login (pp. 9–10), death process (pp. 18–19), attachments "only for the member in question" (p. 28), RCA timelines (p. 29).
- DWIHN incident report form (downloaded): https://www.dwihn.org/documents/DWIHN_Incident_Report_ORR.pdf
- DWIHN Office of Recipient Rights page (fetched): https://dwihn.org/customer-service/office-recipient-rights
- MDHHS *PIHP Reporting Requirements*, rev. July 29, 2020 (downloaded): https://www.michigan.gov/documents/mdhhs/PIHP-Reporting-Requirements_704455_7.pdf. Cited: Critical Incident Reporting (p. 22), Event Notification (p. 23).
- ⚠ not retrieved (HTML returned): DWIHN-hosted FY26 CMHSP Reporting Requirements; DWIHN Incident Report Flowchart (Feb 2020, fax 313-833-2043 per search excerpt).

**Abuse/neglect reporting:**
- MDHHS **DCH-0727** "Requirements for Reporting Abuse and Neglect" (4/2018, downloaded): https://www.michigan.gov/documents/mdhhs/DCH-0727_624151_7.pdf
- MCL 400.11a (fetched): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-400-11a
- MCL 400.11e (fetched): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-400-11e
- MCL 330.1723 (fetched): https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-330-1723
- ⚠ search excerpts: R 330.7001 (failure to report is Class I neglect), R 330.7035 (LII): https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-330-7035

**HIPAA:**
- 45 CFR 164.512 (LII, fetched): https://www.law.cornell.edu/cfr/text/45/164.512
- 45 CFR 164.528 (LII, fetched): https://www.law.cornell.edu/cfr/text/45/164.528
- ⚠ search excerpts: HHS FAQ 482 (https://www.hhs.gov/hipaa/for-professionals/faq/does-hipaa-permit-a-doctor-to-share-patient-information-for-treatment-over-the-phone/index.html) and FAQ 356 (https://www.hhs.gov/hipaa/for-professionals/faq/356/can-a-physicians-office-fax-patient-medical-information-to-another-physicans-office/index.html) on faxing.
- From memory, ⚠ not fetched: 164.502(g) personal representatives; 42 CFR 438.3(u) retention; MCL 450.837 (UETA).

**Employee injuries:**
- 29 CFR 1904 Subpart B App. A (fetched): https://www.osha.gov/laws-regs/regulations/standardnumber/1904/1904SubpartBAppA
- 29 CFR 1904.1 (fetched): https://www.osha.gov/laws-regs/regulations/standardnumber/1904/1904.1
- 29 CFR 1904.39 (fetched): https://www.osha.gov/laws-regs/regulations/standardnumber/1904/1904.39
- ⚠ search excerpts: Michigan WC-100 and R 418.10115: https://www.michigan.gov/leo/bureaus-agencies/wdca/Employers-and-Business-Owners, https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-418-10115

**Competitors:**
- Therap, "Therap Incident Management System" whitepaper (downloaded, last update 5/22/2020): https://www.therapservices.net/whitepaper/Therap-Incident-Management-System.pdf
- ⚠ search excerpts:
  - Therap state mappings (Nebraska, Alabama): https://www.therapservices.net/resources/alabama/AL-Incident-Mapping-170312.pdf
  - Astalty incident deadline notifications: https://docs.astalty.com.au/guide/notifications/incident-follow-up-notifications
- ⚠ unverified: SETWorks, CareLogic and MyAFC incident modules (no public docs found).

**Tools and vendors:**
- Convex scheduled functions (fetched): https://docs.convex.dev/scheduling/scheduled-functions
- pdf-lib (fetched): https://pdf-lib.js.org/
- ⚠ vendor and review pages (fax with BAA):
  - https://www.documo.com/plans
  - https://www.fax.plus/fax-api/hipaa-fax-api
  - https://westfax.com/hipaa-fax/index.html
  - https://mfax.to/blog/best-hipaa-compliant-online-fax-service/
  - https://efax.com/hipaa-compliance
