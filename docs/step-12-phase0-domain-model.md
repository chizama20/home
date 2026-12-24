# Step 12: Phase 0 Domain Model
## Incident reports: the LARA incident/accident report (BCHS-4607) plus DWIHN recipient-rights reporting. Staff phone flow, admin checklist with countdowns, notification log (which doubles as the HIPAA accounting of disclosures), print/PDF to fax, versions. Where operators differ, a setting with a preset.

**Inputs:**
- `docs/step-12-phase0-research.md`: all of it, especially the §0.2 corrections, §5 workflow, §6 privacy, §8 sketch and the §10 questions;
- PLAN.md §3 Step 12 (an old draft that the research corrects), §5, §6, §7, and §11 (the Step 10 rows, plus Dec 23's "Configurable, not one-size" row);
- `docs/step-10-phase0-domain-model.md`: the view grant (§6), the file route (§5.3), the orphan cleanup (§11.15), the privacy channels (§10). This doc follows its format;
- GLOSSARY.md;
- the code as it stands:
  - `convex/schema.ts`: `notifications` union, `homes`, `residents`, `residentContacts`, `residentAccessLog`, `residentDocuments`, `payrollSettings` as the settings precedent;
  - `convex/residents.ts`, `convex/residentDocuments.ts`, `convex/residentFiles.ts` (`authorize`, `cleanupOrphanUploads`), `convex/lib/residentAccess.ts` (`logAccess`, the grants, `getVisibleResident`);
  - `convex/lib/residentValidators.ts` (`contactRoleValidator` already has `guardian`, `representative`, `case_manager`, `placing_agency`, `physician`; `accessKindValidator`), `convex/lib/notifications.ts` (`createNotifications`), `convex/lib/rateLimits.ts`, `convex/crons.ts`;
  - `convex/_generated/ai/guidelines.md`: no wall clock in queries; scheduling; `_storage` metadata through `ctx.db.system.get`; record keys can't start with `$` or `_`.

**Status:** revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 23, 2026). Every MUST (M3–M10) and every SHOULD is applied; §20 lists them. **The review's nit list did not reach this revision** (the coordinator's message said "apply all of them" without the list). Nits that follow from the other changes are applied; the rest wait for the list.
- **Baba's decisions (Dec 23):**
  - the research defaults on all 14 questions (§17);
  - the "Configurable, not one-size" principle (PLAN §11);
  - answers to this doc's seven questions, with the review's adjustments (§16).
- Nothing here is built. Items marked **(rec.)** are recommendations.
- Fake residents only until the Convex BAA is signed (PLAN §6).
- **Unified with Step 11 (coordinator's addendum, Dec 23):** the shared names in §21 ("Shared with Step 11") override anything else here. §2 (settings layer), §3.1 (funding agencies), §3.2 (home facility fields) and §3.4 (signatures) are written to be referenced on their own.

---

## 0. Order of work inside Step 12

Step 12 builds on 10a (residents, contacts, the view grant, `IdleGate`) and 10b (the file route, the orphan cleanup). It shares files with Steps 9 and 11 (`schema.ts`, `lib/audit.ts`, `notifications`, `residentAccessLog`, `crons.ts`, `http.ts`). It uses Step 11's home note shifts in one optional fallback (§8.6). Each merge re-reads those files.

**The rule that makes the split safe:** from 12a on, every rule reads **resolved settings** through one entry point, `getIncidentSettings(ctx, { homeId? })` (§5.2). No component and no mutation hard-codes a phone number, a deadline or a category.
- **Before go-live** (dev, tests, an org with no row yet), the entry point resolves the default preset and reports `materialized: false`.
- **The go-live checklist materialises the row explicitly** (`incidentSettings.materialize`, §9.4), so production legal settings never ride a code default.
- **Filing refuses while `materialized` is false** ("An admin must confirm incident settings first"). Reporting, the call-now card and the checklist never wait on it: safety doesn't depend on configuration.

1. **F: Funding agencies (shared with Step 11; before 11a and 12b).** Built once, used by both steps:
   - `convex/lib/settings.ts` (the shared settings layer, §2), if no earlier sub-step has built it;
   - `agencySettings` (org, on the settings layer, seeded from the preset agencies) + `getAgencies(ctx)` + `effectiveAgency(resident, agencies)`;
   - `residents.fundingAgencyKey` (unset = the org default, `"none"` = no CMHSP) on the Details tab;
   - the admin screen **Settings → Organization → Funding agencies**;
   - `agencySettings.materialize` in the go-live checklist.
   - **If 12a lands before F**, 12a treats every resident as funded by the default preset agency (DWIHN), and switches to the per-resident agency when F lands. No 12a code changes, because it already calls `effectiveAgency`.
2. **12a: Report and accounts.** Works end to end on its own:
   - a staff member reports from a phone in under 2 minutes (who / what / when / where / what you did), sees the **call-now card** (APS, the resident's ORR, 911) when it matters, records "I called …", and sends it;
   - several residents become one report per resident, linked by an event;
   - an admin sees the report on Dash, reads the accounts, asks others for theirs, and edits the working form fields. An admin can also void a sent report as entered in error.
   - **backend:**
     - `lib/incidentRules.ts`, `lib/incidentSettings.ts` (the incident preset and forms as data; read-only), `lib/incidentAccess.ts`;
     - tables `incidentEvents`, `incidentReports`, `incidentStatements`, `incidentCalls`;
     - `residents.needsSupervisionToLeave` (admin-only);
     - `residents.markEnteredInError` voids the resident's incident reports in the same mutation (§13.7; **this differs from Step 11, which refuses**);
     - new `residentAccessLog` kinds and field;
     - `incidents.*`: the staff flow, requested accounts, the admin report (edit while submitted), void (submitted only in 12a), the Dash counts, the resident's Incidents tab;
     - notification kinds `incidentSubmitted`, `incidentStatementRequested`, `incidentStatementDue`, `incidentStatementAdded`, `incidentMissingCheck`;
     - the 30-minute missing-person check and the abuse account reminder;
     - the sentinel test, extended to every incident text field.
   - **UI:** the staff flow, the call-now card, "My reports", the admin Incidents page (Open list, report view, accounts, edit), the resident's Incidents tab, "Needs notice or supervision to leave" on the Details tab, the Dash card.
3. **12b: Notify, deadlines, sign, file, print** (after F).
   - **backend:**
     - `incidentNotifications` (append-only), suggestions from the resolved rules, contacts and agency;
     - `openDueAt` + deadline jobs + `checklistSummary` (§8.3);
     - the shared `signatureValidator` in `lib/signatures.ts` (reused if Step 11 built it first);
     - sign, **file** (version 1 with `fields` + `print`), **amend** through `pendingAmendment`, void of filed reports;
     - the file-time name scan;
     - print data, the monthly log, **Disclosures from incident reports**, the detail-free admin email nudge;
     - the home facility fields (§3.2); `residents.details.sex`.
   - **UI:** the checklist with countdown chips, Record / Not needed sheets, sign and file, amend, history, the print view rendered from the incident form, "Mark as faxed", the monthly log with Print, Disclosures, the facility fields in the home's own "Facility details" dialog (⋯ menu), Sex on Details.
4. **12c: Incident settings and attachments.**
   - **backend:**
     - `incidentSettings` mutations (`save`, `applyPreset`, `resetToPreset`, all with `confirmDiffCount`) and `materialize`;
     - re-syncing open reports' deadlines after a save;
     - the "LARA only" preset bundle, the OCHN starter form, and extra form fields;
     - `incidentAttachments` (upload, void, serving through the file route);
     - **the orphan cleanup learns about incident files in the same change** (§8.7).
   - **UI:** Settings → Incident reports, photos and fax confirmations on a report.
5. **Later:**
   - e-fax through a vendor with a BAA;
   - filling the state's AcroForm with pdf-lib;
   - "Return to author";
   - the employee-injury module (OSHA 300/301, WC-100);
   - an abuse-reviewer permission (with the Manager role);
   - an org retention policy (§4.1) and its purge;
   - a form editor;
   - custom recipients with deadlines;
   - per-home or per-resident rule switches.

Each part ends green, reviewed and click-tested.

**Why this split.**
- F is shared infrastructure that both steps need before their record-producing parts (11a's notes, 12b's filing).
- 12a is what must work at 2 AM: the account written before the shift ends, and the mandated call never delayed.
- 12b holds everything that makes a report a legal record: who was told, the signatures, the frozen version and the print. These depend on each other, so they ship together.
- 12c is configuration and files.

---

## 1. The model in one picture

```
Org ──< Home (facility fields: specializedResidential, licenseNumber, phone, licensedCapacity,
   │          licenseeName, localPolicePhone; admin-only)
   │      └──< IncidentEvent (one occurrence; groups linked reports; admin-only link)
   │              └──< IncidentReport (one per person directly involved; normally a Resident)
   │                     │  status draft | submitted | filed | entered_in_error | discarded
   │                     │  pinned: settingsRev, agencyKey, incidentFormKey
   │                     │  working fields (frozen once filed; amendments go through pendingAmendment)
   │                     │  openDueAt, deadlineJobs, checklistSummary                       (12b)
   │                     ├──< IncidentStatement (each staff member's account; immutable once sent)
   │                     ├──< IncidentCall ("I called APS at 2:14 AM"; append-only)
   │                     ├──< IncidentReportVersion (fields + print, frozen at filing and each amendment) (12b)
   │                     ├──< IncidentNotification (who was told, how, when; or "not needed")    (12b)
   │                     └──< IncidentAttachment (photo, hospital paper, fax confirmation)         (12c)
   ├── agencySettings   { presetKey, presetVersion, overrides }  (F; agencies with ORR numbers,
   │                                                              incidentFormKey, noteFormKey)
   ├── incidentSettings { presetKey, presetVersion, overrides }  (materialised at go-live)
   └──< settingsRevisions (each saved revision, for effective-dated keys; §2.4)

Resident ── fundingAgencyKey (F), needsSupervisionToLeave (12a), details.sex (12b)

Suggested notifications = pure f(report, resident, contacts, agency, home, settings at the report's rev)
openDueAt = the earliest open due (past or future), kept on the report by syncDeadlines
```

- **One report per person directly involved.** Others appear under "Other persons involved", other residents **by initials**.
- **The app never submits anything.** It produces the report and records who was told, when and how. The copy says "Mark as faxed", never "Send to DWIHN".
- **Staff write accounts; admins write the report.** Accounts and calls are append-only evidence.
- **A filed report's working fields never change.** Amendments are staged in `pendingAmendment` and filed as a new version.
- **Nothing is deleted** while the org is a customer. Instants are UTC ms; the home where it happened decides the zone (PLAN §6).

---

## 2. The shared settings layer (`convex/lib/settings.ts`, Steps 11 and 12)

This section is the contract the Step 11 doc also uses (unified 11/12 model, Dec 23).

### 2.1 Shape

- **A preset** is a **settings bundle**: plain data in code, `Preset<V> = { key, version, label, values }`, named `key@version` (e.g. `mi_afc_dwihn@1`).
  - Presets are never stored in the database.
  - A published `key@version` never changes; a fix ships as a new version. **A hash test pins each published version.**
- **A form** (Step 12's `INCIDENT_FORMS`, Step 11's note forms) is a **printed document definition**, also an immutable code constant `key@version`. It is not a preset. A preset may *name* a form.
- **One settings row per feature per org:** `{ orgId, presetKey, presetVersion, overrides, rev, effectiveFrom, updatedBy, updatedAt }`, for example `incidentSettings` (§6.10) and `agencySettings` (§3.1). Step 11 adds its own.
  - **`overrides`** is sparse and **strictly validated**: one `v.object` per feature, every field optional, no `v.any()`. Keyed lists are `v.record(itemKey, patch)`, and additions go in bounded arrays. Item keys are `[a-z][a-z0-9_]{0,39}`.
  - **`rev`** increases on every save. `effectiveFrom` is the save time (no future-dated settings in v1).
- **The row is materialised explicitly at go-live** (`<feature>.materialize`, an internal mutation run by the go-live checklist, or an admin's "Confirm settings" button). Production legal settings never ride a code default.
  - Without a row, the entry point resolves the default preset's current version and returns `materialized: false`. Record-producing actions that depend on settings (Step 12's filing) refuse until the row exists.
- **A preset update applies only through an explicit `applyPreset`** (choosing the same key's newer version, or another preset). Nothing changes when we ship a new version.
- **What is not a setting:** facts about a home (on `homes`, §3.2) and facts about a resident (on `residents`, §3.3). These are records, not preferences.

### 2.2 The helper API

```ts
// convex/lib/settings.ts (pure helpers + one table helper)
type Preset<V> = { key: string; version: number; label: string; values: V };

resolveLayers<V>(base: V, ...layers: Overrides<V>[]): V
  // the single merge: records patched by key, additions appended, scalars replaced;
  // layers applied in order (preset values ← org overrides ← an optional home layer)

presetDiff<V>(a: V, b: V): string[]
  // changed paths between two resolved values ("rules.orr.label", "customRecipients[c_ab12]");
  // confirmDiffCount = presetDiff(...).length

defineSettingsFeature<V, O>({
  feature: "incident" | "agency" | "note",
  presets: Preset<V>[], defaultKey,
  overridesValidator, validate,          // validate: bounds, locked items, cross-field rules
  effectiveDated: (keyof V)[],           // §2.4
})
```

**Mutations** (each feature exposes all three, plus `materialize`). Each takes `confirmDiffCount`, and a stale count → `CONFLICT` "Settings changed. Review again.":

| Mutation | Effect | `confirmDiffCount` = |
|---|---|---|
| `save({ overrides, confirmDiffCount })` | replaces the overrides (validated) | `presetDiff(currentResolved, newResolved).length` |
| `applyPreset({ presetKey, presetVersion, confirmDiffCount })` | switches `presetKey@presetVersion` and **clears** the overrides | `presetDiff(currentResolved, targetPreset.values).length` |
| `resetToPreset({ confirmDiffCount })` | clears the overrides, keeps `presetKey@presetVersion` | `presetDiff(currentResolved, preset.values).length` |

- Every save bumps `rev` and inserts a `settingsRevisions` row (§2.4).
- **Audit:** changed keys always. Values only for **enums, booleans and numbers**, **never strings** (labels and phone numbers stay out of audit rows). Shape: `{ feature, presetKey, presetVersion, rev, changed: string[], values?: Record<path, enum | boolean | number> }`.
- **Settings hold no PHI:** labels, office and agency numbers, member ids (named signers), booleans, numbers.
- **Locked items:** a feature may mark preset items `locked`. An override may relabel them, never disable or hide them (`validate` refuses). Step 12's are in §4.3.

### 2.3 Entry points

- `getIncidentSettings(ctx, { homeId?, at? })` → `{ settings, materialized, rev }`.
  - `homeId` adds the home layer: that home's facility fields and its `localPolicePhone` in the call-now list.
  - `at` resolves the effective-dated keys as of that instant (§2.4).
- `getAgencies(ctx)` → `{ agencies, defaultAgencyKey, materialized }`.
- Step 11's `getNoteSettings` follows the same shape.

### 2.4 Live vs effective-dated settings (the rule for both docs)

**A setting that decides how a record is filed is effective-dated. A setting that only changes behaviour going forward is live.**

- **Mechanism:** a shared table `settingsRevisions { orgId, feature, rev, effectiveFrom, presetKey, presetVersion, overrides, savedBy }`, indexed `by_orgId_and_feature_and_effectiveFrom` (proposed shared name; the coordinator confirms it with Step 11).
  - Effective-dated keys resolve from the revision in force at the record's anchor instant.
  - Live keys always resolve from the current row.
- **For an incident report** the anchor is `occurredAt`. The report pins `settingsRev` when it is started, and re-pins when `occurredAt` is edited before filing. Filing then freezes everything into the version (`fields` + `print`), so a filed report never depends on settings again.
- **Step 12 classification:**

| Effective-dated (decide how the report is filed) | Live (behaviour going forward) |
|---|---|
| the incident form (`incidentFormKey`, title, copy line, extra fields); recipient rules and custom recipients; categories (labels, meanings, hidden); the signer rule, default signer title, "two different people"; "filing waits for the checklist"; an agency's `incidentFormKey` and `hasOrr` | call-now numbers; location chips; staff access to sent accounts; report subjects; email nudges; photos; the due-soon window; the draft count; an agency's ORR phone, fax, email and hours (a corrected number applies now) |

- **The resident's agency** is a record field, not a setting. The report pins `agencyKey` at start; an admin can change it before filing ("Funding has changed? Pick the agency at the time of the incident").

---

## 3. Other shared contracts (Steps 11 and 12)

### 3.1 `agencySettings` (F; on the settings layer) and `residents.fundingAgencyKey`

- **Row:** `agencySettings { orgId, presetKey: "mi_agencies", presetVersion, overrides, rev, effectiveFrom, updatedBy, updatedAt }`. Index `by_orgId` (`.unique()`).
- **Preset `mi_agencies@1`** (`lib/agencyPresets.ts`):
  - `dwihn`: Detroit Wayne Integrated Health Network; ORR phone (888) 339-5595; secure fax (313) 833-2043; Mon–Fri 8:00–4:30; case-number label "MH-WIN member #"; `incidentFormKey: "lara_dwihn@1"`; `verified: true`.
  - `ochn`: Oakland Community Health Network; `hasOrr: true`; **numbers blank**; `verified: false`. We don't invent numbers.
  - `defaultAgencyKey: "dwihn"`.
- **`Agency`:** `{ key, name (≤ 80), shortName (≤ 20), hasOrr, orr?: { phone?, fax?, email?, hours? }, caseNumberLabel? (≤ 30), incidentFormKey?, noteFormKey?, verified, hidden }`.
  - `noteFormKey` is used by Step 11: its plan wizard defaults a resident's note form from the agency.
- **Overrides:** `{ agencies?: v.record(key, Partial<Agency> without key), customAgencies?: Agency[] (≤ 20, keys `a_` + 8 base32 characters), defaultAgencyKey? }`. `none` is a reserved key.
- **Hiding vs removing:** an agency used by residents can be hidden (no new assignments), never removed. `save` refuses with `CONFLICT` "3 residents use this agency".
- **`residents.fundingAgencyKey?: string`** (admin-only):
  - unset = the org's `defaultAgencyKey`;
  - `"none"` = no community mental health funding;
  - validated against `getAgencies` in `residents.create` / `updateDetails`.
- `effectiveAgency(resident, agencies)` (pure) → `Agency | null`. Both steps use it.
- **Admin screen:** Settings → Organization → Funding agencies (list, add, edit numbers, mark default, hide; a "Not verified" badge).

### 3.2 Home facility fields (12b; Step 11 may read them)

These are top-level optional fields on `homes`, **admin-only** (never in the staff projection of `homes.list` / `homes.get`), edited in a separate "Facility details" dialog from the home's ⋯ menu (built in F) through `homes.updateFacility({ homeId, ... })` (null clears; audit `changed`, with values only for the boolean and number):

| Field | Type | Notes |
|---|---|---|
| `specializedResidential?` | boolean | certified as a specialised residential program (R 330.1801–09); **unset = yes** (research Q6 default); decides the MDHHS critical-incident tags |
| `licenseNumber?` | string | ≤ 30; the form header; MDHHS death notices |
| `phone?` | string | ≤ 30; "Facility phone" |
| `licensedCapacity?` | number | 1–20; the fire rule (§4.2) |
| `licenseeName?` | string | ≤ 80; unset → the org name |
| `localPolicePhone?` | string | ≤ 30; the local police non-emergency number, added to the call-now card for that home |

### 3.3 Resident fields used by Step 12

| Field | Sub-step | Notes |
|---|---|---|
| `fundingAgencyKey?` | F | §3.1 |
| `needsSupervisionToLeave?` | 12a | boolean; UI label **"Needs notice or supervision to leave (per their plan)"**; **unset = yes**. "No" makes a missing resident "Missing (free to leave)" rather than an elopement (§13.3). Admin-only; on the Details tab |
| `details.sex?` | 12b | `"female" \| "male" \| "x"` (label "X / not specified"); admin-only, next to `genderIdentity`; printed from the resident on the DWIHN form; **never prefilled from past reports** |

All three go into the `residents.details` / `updateDetails` validators and stay out of `toStaffListRow` / `toStaffFaceSheet` (the Step 10 allow-list tests are updated).

### 3.4 `signatureValidator` (`convex/lib/signatures.ts`; shared)

```ts
export const signatureValidator = v.object({
  memberId: v.id("members"),
  name: v.string(),   // ≤ 80, the member's display name at signing
  title: v.string(),  // ≤ 60
  at: v.number(),     // server time (Date.now() in the mutation), never a client value
  method: v.union(v.literal("tap_confirm"), v.literal("typed_name")),
});
export function makeSignature(ctx, { title?, method }): Signature
```

- **Title:** the signer's `members.credentials` is the default; the feature's `defaultSignerTitle` setting ("Licensee Designee") is the fallback. The signer can edit it on the signing screen.
- **Method:** `tap_confirm` = "I confirm this is accurate" plus a tap (Step 12's default); `typed_name` = the signer typed their name (Step 11 may require it).
- The name and title are stored as they were at signing, so a later rename never alters a signed record.

---

## 4. Incident settings: the preset and what an org can change

### 4.1 The default preset `mi_afc_dwihn@1` ("Michigan AFC · LARA + DWIHN")

| Setting | Default | Org can change (overrides) | Research |
|---|---|---|---|
| **Incident form** (`incidentFormKey`) | `lara_dwihn@1`: BCHS-4607's sections in order plus DWIHN's MH-WIN #, DOB, age, sex | `lara_only`, `ochn_starter`; title, copy line, ≤ 20 extra fields. An agency's `incidentFormKey` wins for that agency's residents | §1.2, §2.3, Q2, Q12 |
| **Who gets told** | the rules in §4.2 | relabel any rule; switch off an unlocked one; edit the fixed numbers of fixed-recipient rules (APS, fire); add ≤ 20 **simple custom recipients** | §4.1, §5.2, Q1 |
| **Event categories** | §4.4 | relabel, hide (unlocked only), reorder; add ≤ 30 custom ones with an optional "counts as" meaning | §1.3, §2.2 |
| **Location chips** | Bedroom, Bathroom, Kitchen, Living room, Yard, Vehicle, Outing, Other | relabel, hide, add ≤ 10 | §5.1 |
| **Call-now numbers** | APS 855-444-3911; the resident's ORR (from the agency); 911 | relabel, edit, add ≤ 6; the LARA AFC complaint line 1-866-856-0126 ships switched off. A home's police non-emergency line comes from `homes.localPolicePhone` | §3.2 |
| **Signer rule** | any admin may sign as "Licensee Designee" | named designees (≤ 20 members); "two different people" (off) | §5.4, Q7 |
| **Default signer title** | "Licensee Designee" (the fallback when the signer has no `members.credentials`) | any text ≤ 60 | §1.2 |
| **Staff see their own sent accounts** | read-only, with "Received" / "Filed" | hidden after sending | §6.2, Q10 |
| **Report subjects** | residents only | also employees and/or visitors | §5.6, Q8 |
| **Admin email nudge (no details)** | on for "sent" and "overdue"; off for "due soon" | each on/off | §8.3, Q9 |
| **Photos and files** | on, admin-only; staff may attach to their own draft and see it until they send | off; staff may not attach | §8.5, Q11 |
| **Filing waits for the checklist** | on | off (written notices never block) | §5.1 |
| **Due-soon warning** | 4 hours | 1–12 | §8.3 |
| **Draft count on Dash** | on ("1 being written", never content) | off | Q1 |

**Not settings (cut by the review):**
- **Retention.** No setting in v1. The Settings page shows fixed text: "Home keeps every incident report while you're a customer. How long the law requires you to keep them is a question for your lawyer." **Future:** an org retention policy (shared with Step 11) with a **7-year floor for Medicaid-funded residents**; nothing is purged until it exists and the lawyer has answered.
- **Send method.** Manual fax in v1; e-fax is Later.
- **MH-WIN entry by us.** Q5's default stands (the case manager's agency enters it). An operator who does it themselves adds a custom recipient "DWIHN MH-WIN".
- **Per-home and per-resident rule switches.** A rule that doesn't apply is marked "Not needed" with a reason on that report.

The second bundled preset, `mi_afc_lara_only@1` ("Michigan AFC · LARA only"), has the `lara_only` form, no ORR/case-manager rules by default, and the same locked safety rules.

### 4.2 The preset's recipient rules (preset authoring language, internal)

The `RecipientRule` type (§6.11) is **internal**: preset authors write it in code. Admins see rules as plain rows and can only relabel, switch off unlocked ones, or edit fixed numbers.

Each rule's **anchor** is when its deadline counts from: `occurred`, `discovered`, `searchStart` (missing) or `requested` (licensing).

| Key | Recipient (form row) | When suggested | Anchor → due | Methods (default first) | Accounting? | Call-now? | Locked |
|---|---|---|---|---|---|---|---|
| `orr` | the resident's agency's **ORR** (ORR row) | every report whose resident's agency has an ORR, **except deaths** | `occurred` → **24 h** ("within 24 hours of occurrence") | **fax**, mail | yes | — | — |
| `orr_death` | the agency's **ORR** (ORR row) | a death (expected or unexpected) and the agency has an ORR | `discovered` → **24 h** ("within 24 hours of when the contractor becomes aware") | **phone + fax** | yes | — | — |
| `orr_verbal` | ORR by phone (ORR row) | abuse flag | `discovered` → **immediately** | **phone** | yes | **yes** | **yes** |
| `representative` | **Designated representative / guardian** (rep row; written notice tracked) | a rule event (a)–(e) **and** a `guardian` or `representative` contact exists. With no contact, it is suggested as "No representative named → Not needed" | `occurred` → **48 h** ("within 48 hours after" the event) | **phone**, then written | no | — | — |
| `case_manager` | **Responsible agency / case manager** (responsible-agency row; written notice tracked) | every report whose resident has an agency | `discovered` → **same day** (the next local midnight, at least 4 h after) | **phone**, fax, operator's own email | no | — | — |
| `aps` | **Adult Protective Services** (APS row) | abuse flag | `discovered` → **immediately** | **phone** 855-444-3911 | yes | **yes** | **yes** |
| `police_missing` | **Law enforcement** (police row) | elopement, not found | `searchStart` → **30 min** | **phone / 911** | yes | **yes** | **yes** |
| `police_criminal` | **Law enforcement** (police row) | flag "suspected criminal abuse or assault" | `discovered` → **immediately**; written **72 h** | phone, then written | yes | **yes** | **yes** |
| `physician` | **Physician or RN** (physician row; written notice tracked) | injury with outside care, medication error, illness, hospital admission, ER visit, death | none | phone, fax | no | — | — |
| `licensing` | **Licensing consultant** ("AFC Licensing" row on DWIHN's form, "Other" on LARA's) | **switched off**; suggested once "LARA asked for this" is recorded; always addable by hand | `requested` → **24 h**, electronically | operator's own email, portal | yes | — | — |
| `fire` | **Fire department / Bureau of Fire Services** ("Other" row) | fire **and** (`licensedCapacity ≥ 7` **or capacity unknown**: rec., the safe default; the admin marks Not needed when it doesn't apply) | `discovered` → **immediately** | phone | no | — | — |

- **Immediate rules count as overdue until recorded** (§8.3). On screen: "Call now · not recorded yet".
- **Late discovery:** a rule anchored on `occurred` can already be overdue when someone finds out late. That is the honest state. The row says "Due 2 hours ago (counted from when it happened)", the late reason prints, and the anchor choices are on the consultant and DWIHN lists (§15).
- **"Not needed"** reasons: "No representative named", "Not a listed event", "Already reported by …", "Not funded by a CMHSP", "Expected death (hospice / natural)", "Home under 7 residents", "Other" (+ note ≤ 200). The print shows "N/A".
- **Suggestions can't be dismissed silently.** Each needs a Done or Not needed row before filing (when that setting is on).

**Simple custom recipients (v1):** `{ key, name (≤ 80), organization?, phone?, fax?, method, when: { kind: "every_report" } | { kind: "meanings", meanings: Meaning[] (≤ 10) } }`. A custom recipient has **no deadline**: it shows as a checklist row with no countdown and uses form row "Other". Deadlines for custom recipients are Later.

### 4.3 Locked preset items

Relabel only; never switched off or hidden. `validate` refuses, and the UI shows a lock with "Required by law: can't be turned off".
- **Rules:** `aps`, `orr_verbal`, `police_missing`, `police_criminal`.
- **Categories:** `abuse_neglect`, `elopement`, `death_unexpected`.

### 4.4 The preset's categories

Each has a stable `key`, a label, a built-in **meaning** the rules read, and an order. A custom category picks the meaning it "counts as" (or none).

| Key / meaning | Label | Rule event | DWIHN / MDHHS critical | Implies |
|---|---|---|---|---|
| `death_unexpected` 🔒 | Unexpected death | (a) | yes | death prompts |
| `death_expected` | Expected death (hospice / natural) | — | DWIHN ORR wants every death | death prompts |
| `hospital_admission` | Admitted to hospital | (b) unless "planned" | yes when due to injury or medication error | — |
| `er_visit` | ER or urgent care | — | yes when due to injury or medication error (specialised homes) | outside care |
| `injury` | Injury | (c) with outside care or police | — | — |
| `fall` | Fall | — | — | — |
| `aggression` | Aggression toward others | (c) with outside care or police | risk event | — |
| `self_harm` | Self-harm | (c) with outside care or police | risk event | — |
| `elopement` 🔒 | Missing / left without supervision | (e) | DWIHN missing member | missing flow |
| `police` | Police called | (c) when with harm | risk event | police involved |
| `arrest` | Arrest | — | yes (specialised homes) | police involved |
| `medication_error` | Medication error | — | yes when harm or its risk | — |
| `illness` | Illness | — | — | — |
| `abuse_neglect` 🔒 | Suspected abuse, neglect or exploitation | — | ORR / APS | abuse flag |
| `physical_management` | Physical hold used | — | risk event | — |
| `fire_disaster` | Fire, disaster or evacuation | (d) when displaced over 24 h | — | — |
| `behavior` | Behaviour episode | — | — | — |
| `refusal` | Refused care or medication | — | — | — |
| `property_damage` | Property damage | — | — | — |
| `other` | Something else | — | — | — |

### 4.5 Incident forms (`INCIDENT_FORMS`)

A **form** is a printed document definition, not a preset (§2.1). Built-in forms are immutable code constants `key@version` in `INCIDENT_FORMS`, pinned by the same hash test as presets: `{ key, version, title, subtitle, sections[], notificationRows[], copyDistribution, footer, extraFields[] }`.
- **Sections** list field refs from a fixed catalogue (`facility.licenseNumber`, `subject.dob`, `subject.caseNumber`, `subject.sex`, `narrative.whatHappened`, `notify.representative`, `sign.licensee`, `extra.*`, …).
- **Extra fields** (`extra.*`): `{ key, label, type: "text" | "date" | "yesNo" | "choice", options?, maxLength }`, with values on the report as `extraFields: [{ key, value }]`. **A new funder's form is a new `INCIDENT_FORMS` constant, never a schema change.**
- **The report pins `incidentFormKey` (`key@version`) at start; filing stores the resolved `print` model in the version** (§6.4). The renderer keeps supporting every section kind it ever printed (fixture tests).
- **`lara_dwihn@1`** (the default form of preset `mi_afc_dwihn@1`), in order:
  - header (facility name, license #, address, phone, licensee);
  - person directly involved (name; Resident / Employee / Visitor; address; city/state/zip; phone; case number with the agency's label; DOB; age; sex);
  - others involved / witnesses (4 lines, then a continuation page);
  - facts (date, time, employee assigned, location);
  - the three narratives (flowing onto extra pages);
  - medical;
  - the notification grid (rep, physician/RN, responsible agency, APS, ORR, law enforcement, AFC Licensing, 2 × Other; notified date/time and written-notice date where the form has them);
  - the two signatures;
  - DWIHN's copy line;
  - "Completion is required".
  - The union of BCHS-4607 (Rev. 11-25) and DWIHN's form.
- **`lara_only@1`:** BCHS-4607's 72 fields exactly.
- **`ochn_starter@1`:** `lara_only` plus the agency's case-number label. **⚠** Built without OCHN's form; Settings shows "Check this layout with your CMHSP" (§15).

---

## 5. Helpers

### 5.1 `lib/incidentRules.ts` (12a, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `NARRATIVE_MAX = 4000`, `SHORT_MAX = 200`, `NAME_MAX = 80`, `PHONE_MAX = 30` | field limits (location text 100, facility 120, diagnosis 500) |
| `MAX_RESIDENTS_PER_EVENT = 12`, `MAX_OTHERS = 10`, `MAX_CATEGORIES = 8`, `MAX_STATEMENTS = 20`, `MAX_CALLS = 20`, `MAX_EXTRA_FIELDS = 20`, `MAX_VERSIONS = 50` | bounds |
| `LATE_THRESHOLD_MS = 60 min`, `MISSING_POLICE_MS = 30 min`, `BACKDATE_MAX_DAYS = 365` | |
| `validateFacts({ occurredAt, discoveredAt, lateReason, now })` | `occurredAt ≤ discoveredAt ≤ now + 5 min`; back-date bound; late reason past the threshold |
| `meaningsOf(categoryKeys, settings)` | the built-in meanings |
| `ruleEvents(report, settings)` | R 400.693(1)(a)–(e): `{ event, certain }[]` (uncertain → the checklist asks) |
| `isCritical(report, home, settings)` | the DWIHN/MDHHS tag (`homes.specializedResidential`, unset = yes) |
| `initials(resident)` | "J.D."; on a collision within one report, plus the room |
| `findNamedResidents(texts, candidates)` | the name scan (§8.5): whole-word, case-insensitive matches of candidates' first, last and preferred names (≥ 3 letters) → candidate ids. Shared by the server check and the client hint |
| `toStaffDraftView`, `toStaffStatementView`, `toStaffRequestedView` | **explicit picks only**. Requested = `{ statementId, residentLabel, occurredAt, homeName }` and nothing else (§10.1) |
| `changedFields(before, after, keys)` | field names for audit |
| `lateBy(report)` | "Reported 2 days after" when `submittedAt − discoveredAt > 24 h` |

### 5.2 `lib/incidentSettings.ts` (12a read; 12c write)

- `incidentSettingsFeature = defineSettingsFeature({ feature: "incident", presets: [mi_afc_dwihn@1, mi_afc_lara_only@1], defaultKey: "mi_afc_dwihn", overridesValidator: incidentOverridesValidator, validate, effectiveDated })` (§2.2, §2.4).
- `INCIDENT_FORMS`: `lara_dwihn@1`, `lara_only@1`, `ochn_starter@1`.
- `getIncidentSettings(ctx, { homeId?, at? })` (§2.3): the row (`by_orgId .unique()`), the revision in force at `at` for effective-dated keys (`settingsRevisions`), the home layer, then `resolveLayers`. **The only way rule code gets settings.** Reports call it with `at: report.occurredAt` (through the pinned `settingsRev`).
- `incidentFormFor(settings, agency)`: the agency's `incidentFormKey` ?? the settings' `incidentFormKey`.
- `incidentOverridesValidator`:
  ```
  v.object({
    incidentFormKey?, form?: { title?, copyDistribution?, extraFields?: ExtraFieldDef[] (≤ 20) },
    rules?: v.record(ruleKey, { label?, enabled?, phone?, fax? }),
    customRecipients?: CustomRecipient[] (≤ 20),
    categories?: v.record(key, { label?, hidden?, order? }),   customCategories?: CategoryDef[] (≤ 30),
    locations?: v.record(key, { label?, hidden? }),             customLocations?: { key, label }[] (≤ 10),
    callNow?: v.record(key, { label?, phone?, enabled? }),      customCallNow?: { key, label, phone }[] (≤ 6),
    signers?: { mode: "any_admin" } | { mode: "named", memberIds (≤ 20) },
    defaultSignerTitle?, requireDifferentSigners?, staffOwnAccounts?: "read_only" | "hidden",
    subjects?: { employees?, visitors? }, emailNudge?: { submitted?, overdue?, dueSoon? },
    files?: { enabled?, staffMayAttach? }, filingNeedsChecklist?, dueSoonHours?, showDraftCount?,
  })
  ```
- `validate`:
  - record keys must exist in the preset (no orphan overrides);
  - locked items can't get `enabled: false` / `hidden: true`;
  - named signers must be active admins at save time (a member deactivated later triggers the fallback, §8.4);
  - phone format; custom keys unique.

### 5.3 `lib/incidentNotify.ts` (12b, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `suggestNotifications({ report, resident, contacts, agency, home, settings })` | `Suggestion[]`: `{ ruleKey, formRow, label, candidates, anchor, dueAt?, writtenDueAt?, urgency: "immediately" \| "deadline" \| "none", why }` (fixed text) |
| `dueAt(rule, report, home)` | the anchor instant + hours; `same_day` = the next local midnight after the anchor in the home's zone, at least `minHours` after it; `immediately` = the anchor; DST-safe through `lib/localTime.ts` |
| `checklistState(suggestions, rows)` | per suggestion `open \| done \| not_needed \| written_pending`, plus `summary = { open, done, notNeeded, writtenPending, readyToFile }` and `openDueAt` = the earliest due among **open** suggestions (past or future; immediate rules included) |
| `deadlineState(dueAt, now, dueSoonHours)` | `ok \| dueSoon \| overdue`; **UI only**, with the client clock |
| `accountingRows(rows, reports)` | §8.6 |
| `printGrid(form, rows)` | the notification grid ("N/A" for not needed) |

### 5.4 `lib/incidentAccess.ts` (12a)

- `requireIncidentListGrant(ctx, homeId)`, `requireMineGrant(ctx)`, `requireIncidentGrant(ctx, reportId)`: the Step 10 §6.2 session rules.
- `getVisibleReport(ctx, reportId)`: admins any report of the org; staff only a report they created or hold a statement on, and only through the staff projections; otherwise `NOT_FOUND`.
- `getOwnedForReport(ctx, table, id, reportId)`: loads a child row (statement, call, notification, attachment) with `getOwned` and requires `row.reportId === reportId`, else `NOT_FOUND`. Used by every ownership check in §9.8.

---

## 6. Schema

Every table has an `orgId`-first index (PLAN §6). The PLAN §6 placeholder row for `incidentReports` is replaced (row texts in the report).

### 6.1 `incidentEvents` (12a)

`orgId, homeId, occurredAt, createdBy, clientKey (≤ 40), reportCount (≤ 12)`. Indexes `by_createdBy_and_clientKey` (idempotent start), `by_orgId`.

### 6.2 `incidentReports` (12a; 12b fields marked)

| Field | Type | Notes |
|---|---|---|
| orgId, homeId, eventId | ids | `homeId` = where it happened |
| residentId? | Id<residents> | set for a resident subject (the default and only kind unless the setting allows more) |
| subject | `{ kind: "resident" } \| { kind: "employee", memberId?, name } \| { kind: "visitor", name, phone?, address? }` | |
| status | `"draft" \| "submitted" \| "filed" \| "entered_in_error" \| "discarded"` | §7.1 |
| createdBy | Id<members> | |
| createdVia | `"staff_flow" \| "admin" \| "phone_intake"` | |
| occurredAt, discoveredAt | number | `discoveredAt` defaults to `occurredAt` |
| occurredApprox? | `true` | |
| lateReason? | string | ≤ 200; required past `LATE_THRESHOLD_MS` |
| categories | string[] | ≤ 8 keys |
| flags | object | `abuseSuspected?`, `criminalSuspected?`, `outsideMedicalCare?`, `policeInvolved?`, `plannedAdmission?`, `displacedOver24h?`, `expectedDeath?` |
| location | `{ chip?, text? }` | |
| assignedMemberId? | Id<members> | |
| whatHappened, actionsTaken, correctiveMeasures | string | ≤ 4,000 |
| treatment? | `{ facility?, phone?, careGivenAt?, diagnosis? }` | |
| others | array (≤ 10) of `{ kind: "resident", residentId, witness } \| { kind: "staff", memberId, witness } \| { kind: "visitor" \| "other", name, witness }` | |
| missing? | `{ searchStartedAt, foundAt?, freeToLeave }` | `freeToLeave` copied from `!needsSupervisionToLeave` at the time |
| extraFields | `{ key, value }[]` (≤ 20) | |
| incidentFormKey | string | `key@version`, resolved at start (agency → settings); changeable before filing |
| settingsRev | number | the incident settings revision in force at `occurredAt` (§2.4); re-pinned when `occurredAt` changes before filing |
| agencyKey? | string | the resident's effective agency at start (`none` → unset); an admin may change it before filing |
| submittedAt?, updatedAt | number | |
| missingCheckJobId? | Id<_scheduled_functions> | |
| voided? | `{ at, by, reason, note? }` | `"wrong_resident" \| "duplicate" \| "not_an_incident" \| "other"` |
| **12b:** licensingRequestedAt? | number | |
| **12b:** completedSignature? | Signature | cleared by any working-field edit before filing |
| **12b:** currentVersion | number | 0 until filed |
| **12b:** filedAt? | number | |
| **12b:** pendingAmendment? | `{ by, since, patch }` | `patch` = a sparse object of working fields (the same validators, all optional) |
| **12b:** openDueAt? | number | the earliest open due, past or future; unset when nothing with a due is open |
| **12b:** deadlineJobs? | `{ dueSoonId?, overdueId?, forDueAt, notifiedDueSoonFor?, notifiedOverdueFor? }` | |
| **12b:** checklistSummary? | `{ open, done, notNeeded, writtenPending, readyToFile }` | kept by `syncDeadlines` for the list and Dash |

Indexes:

| Index | Serves |
|---|---|
| `by_orgId_and_status_and_occurredAt` | the Open tab's `submitted` part; Dash counts |
| `by_orgId_and_openDueAt` | `gt("openDueAt", 0)`: Dash due times; the Open tab's filed-with-open-items part; the settings resync batches |
| `by_residentId_and_openDueAt` | resync when a resident's agency or contacts change (`gt 0`); also the Incidents tab (`eq(resident)`) |
| `by_homeId_and_occurredAt` | the monthly log |
| `by_createdBy_and_status` | the draft count; a staff member's drafts |
| `by_eventId` | linked reports (≤ 12) |

### 6.3 `incidentStatements` (12a)

| Field | Type | Notes |
|---|---|---|
| orgId, homeId, reportId, eventId | ids | |
| residentId? | Id<residents> | |
| authorId | Id<members> | |
| status | `"requested" \| "draft" \| "submitted" \| "discarded"` | |
| whatISaw, whatIDid | string | ≤ 4,000 |
| takenBy? | `{ memberId, method: "phone" \| "in_person" }` | |
| addendumTo? | Id<incidentStatements> | |
| copiedFrom? | Id<incidentStatements> | a copy made by "Copy to another report" |
| movedTo? | `{ statementId, at, by }` | set once on the original when copied; the **only** field ever set on a submitted statement |
| requestedBy? | Id<members> | |
| dueAt?, reminderJobId? | | the abuse rule (§8.6) |
| signedName?, submittedAt? | | |
| updatedAt | number | |

Indexes: `by_reportId` (≤ 20), `by_authorId` ("My reports": newest 50), `by_orgId`.

### 6.4 `incidentReportVersions` (12b)

| Field | Type | Notes |
|---|---|---|
| orgId, reportId | ids | |
| residentId? | Id<residents> | |
| version | number | 1, 2, … |
| kind | `"filed" \| "amended"` | |
| reason? | string | ≤ 200, required for `amended` |
| fields | object | **the working fields as filed** (the same validator as the report's working fields): what an amendment starts from and what `cancel` compares against |
| print | object | **the resolved print model**: facility header, subject block (name, DOB, age at the incident, sex, case number with label), others (residents as initials), category labels, narratives, treatment, extra fields with labels, the notification grid as of filing, both signatures, and the resolved layout |
| signatures | `{ completed: Signature, licensee: Signature }` | |
| filedBy | Id<members> | |

`_creationTime` = when. Indexes `by_reportId_and_version`, `by_orgId`. Never patched or deleted.

### 6.5 `incidentCalls` (12a): append-only

| Field | Type | Notes |
|---|---|---|
| orgId, homeId, reportId | ids | |
| residentId? | Id<residents> | |
| statementId? | Id<incidentStatements> | the caller's statement, when recorded from the staff flow |
| numberKey | string | the call-now entry (`aps`, `orr`, `police_911`, a custom key) |
| label, phone | string | snapshots (≤ 60, ≤ 30) |
| at | number | when they called (≤ now + 5 min, ≥ now − 24 h) |
| recordedBy | Id<members> | |
| voided? | `{ at, by, reason }` | admin only; the row stays |

Indexes: `by_reportId` (≤ 20), `by_orgId`. Never patched except `voided`.

**Why its own table (M3).** A call recorded after the account was sent must not patch the sent statement. Calls are separate evidence that the checklist confirms against.

### 6.6 `incidentNotifications` (12b): append-only

| Field | Type | Notes |
|---|---|---|
| orgId, homeId, reportId | ids | |
| residentId? | Id<residents> | |
| ruleKey? | string | unset for hand-added "Other" |
| formRow | `"representative" \| "physician_rn" \| "responsible_agency" \| "aps" \| "orr" \| "law_enforcement" \| "licensing" \| "other"` | |
| stage | `"notice" \| "written"` | |
| outcome | `"done" \| "not_needed"` | |
| recipient? | `{ name, organization?, phone?, fax? }` | snapshot |
| contactId?, agencyKey? | | |
| method? | `"phone" \| "fax" \| "efax" \| "portal" \| "email_by_operator" \| "in_person" \| "mail"` | |
| at? | number | required for `done` |
| reference? | string | ≤ 60 |
| notNeededReason? | `{ reason, note? }` | |
| purpose | `"required_by_law" \| "abuse_report" \| "health_oversight" \| "law_enforcement" \| "treatment" \| "personal_representative" \| "other"` | |
| inAccounting | boolean | derived from `purpose` and `outcome` at insert |
| callId? | Id<incidentCalls> | it confirms a recorded call |
| attachmentId? | Id<incidentAttachments> | 12c |
| recordedBy | Id<members> | |
| voided? | `{ at, by, reason }` | |

Indexes: `by_reportId` (≤ 60), `by_residentId_and_inAccounting`, `by_orgId`.

### 6.7 `incidentAttachments` (12c)

`orgId, homeId, reportId, residentId?, purpose ("photo" | "medical" | "fax_confirmation" | "other"), notificationId?, storageId (never returned), contentType (pdf/jpeg/png), size (≤ 15 MiB), uploadedBy, voided?`. No original file name. Indexes `by_reportId` (≤ 20), `by_storageId`, `by_orgId`.

### 6.8 `agencySettings` (sub-step F)

§3.1. Plus the shared `settingsRevisions` table (§2.4).

### 6.9 Changes to existing tables

| Table | Change | Step |
|---|---|---|
| `residentAccessLog` | kinds (`<feature>_<verb>`) `incident_list` (with `homeId` for an admin's home list; without it for a staff member's own list), `incident_view`, `incident_export`, `incident_file_view`, `incident_file_download`; fields `incidentReportId?`, `incidentAttachmentId?`; indexes `by_sessionId_and_kind_and_incidentReportId`, `by_incidentReportId` | 12a (file kinds 12c) |
| `notifications` | variants `{ orgId, memberId, homeId, kind, reportId, dueAt?, readAt? }` for `incidentSubmitted`, `incidentStatementRequested`, `incidentStatementDue`, `incidentStatementAdded`, `incidentMissingCheck` (12a); `incidentDueSoon`, `incidentOverdue` (12b). No resident, category or text | 12a/12b |
| `homes` | `specializedResidential?`, `licenseNumber?`, `phone?`, `licensedCapacity?`, `licenseeName?`, `localPolicePhone?` (§3.2) | 12b |
| `residents` | `fundingAgencyKey?` (F); `needsSupervisionToLeave?` (12a); `details.sex?` (12b) (§3.3) | F/12a/12b |

### 6.10 `incidentSettings` (12c; read from 12a)

`orgId, presetKey, presetVersion, overrides (incidentOverridesValidator), rev, effectiveFrom, updatedBy, updatedAt`. Index `by_orgId` (`.unique()`). Materialised at go-live (`incidentSettings.materialize`); every save also writes a `settingsRevisions` row. §2.

### 6.11 `RecipientRule` (code only: preset authoring)

```
{ key, label, locked?, formRow,
  recipient: { kind: "contact_roles", roles } | { kind: "agency_orr" } | { kind: "fixed", name, phone?, fax? } | { kind: "manual" },
  when: { kind: "every_report", fundedOnly } | { kind: "any_of", meanings, flags, ruleEvents, requiresContact?, minCapacity?, deathOnly?, excludeDeath? } | { kind: "on_request" },
  due: { kind: "within_hours", hours, anchor: "occurred" | "discovered" | "searchStart" | "requested" }
     | { kind: "same_day", minHours, anchor } | { kind: "immediately", anchor } | { kind: "none" },
  writtenNotice?: { tracked: true, withinHours? }, methods, purpose, callNow, defaultEnabled }
```

### 6.12 Audit (`AuditAction` additions)

- `incidents.start`, `submit`, `discard`, `update`, `submitStatement`, `requestStatement`, `takeStatement`, `copyStatement`, `addAccount`, `markFound`, `void`, `logExport`;
- `incidentCalls.record`, `incidentCalls.void`;
- `residents.updateDetails` (existing; now also covers `fundingAgencyKey` (F), `needsSupervisionToLeave`, `sex` by name in `changed`);
- 12b: `incidents.signCompleted`, `file`, `startAmendment`, `takeOverAmendment`, `cancelAmendment`, `fileAmendment`, `homes.updateFacility`, `incidentNotifications.add`, `incidentNotifications.void`;
- F: `agencySettings.materialize`, `save`, `applyPreset`, `resetToPreset`;
- 12c: `incidentAttachments.create`, `incidentAttachments.void`, `incidentSettings.materialize`, `save`, `applyPreset`, `resetToPreset`;
- `residents.markEnteredInError` (existing) records `voidedIncidentReports: n`.

**Settings audit rows** follow §2.2: changed keys always, values only for enums, booleans and numbers, never strings.

**`before`/`after` never hold incident content:** ids, statuses, versions, category and rule keys, form rows, methods, outcomes, enum reasons, `changed` names, counts, `nameScanOverridden: true`.

**Named exception:** autosaves to a staff member's **own private draft** write no audit row; `submit` writes one (as `notifications.markRead`, PLAN §11 Dec 22).

---

## 7. State machines

### 7.1 A report

```
(start, staff)  ──→ draft          (private to the author; the Dash shows a count only)
(start, admin)  ──→ submitted      (no automatic statement for the admin; "Add my account" is optional)
draft ──submit (author)──→ submitted
draft ──discard (author)──→ discarded   (kept; admins can list discarded drafts; the confirm says so)
submitted ──file (signer)──→ filed (v1)                                            (12b)
filed ──startAmendment──→ filed + pendingAmendment ──fileAmendment (reason)──→ filed (v n+1)   (12b)
                                                     └──cancelAmendment──→ filed (patch cleared)
submitted ──void──→ entered_in_error          (12a)
filed ──void──→ entered_in_error              (12b)
```

- `entered_in_error` and `discarded` are terminal. **Drafts can't be voided** (admins can't see them); a deactivated author's draft can be taken over (§13.19).
- **A filed report's working fields never change.** Edits during an amendment go into `pendingAmendment.patch`. `fileAmendment` applies the patch to the working fields and writes version n+1 in the same mutation.
- **Any admin can cancel or take over an amendment** (`takeOverAmendment` sets `by` to the caller); only `pendingAmendment.by` can edit the patch or file it.

### 7.2 A statement

```
(requested by admin) → requested ──author opens──→ draft ──submitStatement──→ submitted (immutable)
(staff flow)                                       draft ──discard──→ discarded
submitted ──"Add to my account"──→ a new statement (addendumTo)
submitted ──copyStatement (admin; same resident)──→ a new submitted copy (copiedFrom) on the other report
                                                    + the original gets movedTo (set once)
```

### 7.3 Calls, notification rows, attachments

`(insert) → active ──void (admin, reason)──→ voided` (kept; drops out of the checklist and the accounting).

### 7.4 A suggestion (derived)

`open` → `done` / `not_needed`. Rules with written notice: `done` → `written_pending` until a `written` row exists. `written_pending` never blocks filing.

---

## 8. Rules, invariants and deadline scheduling

### 8.1 Writing rules

- **Starting a report:** any active member, at any active home, about residents current in the org (More options: "Someone from another home"). Admins may also start one for a former resident ("A former resident").
- **Staff edit only their own draft and statements.** After sending, "Add to my account" only.
- **Admins edit working fields while `submitted`;** after filing only through `pendingAmendment`.
- **Mutations compute deadlines** with `Date.now()` and the home's zone; queries return instants; the UI computes countdowns.
- **A statement sent after filing** (an addendum or a late requested account) sends `incidentStatementAdded` to active admins and puts a "New since filing → Amend?" banner on the report until an admin amends or dismisses it (dismissal is per report, stored as `newSinceFilingSeenAt` on the report).

### 8.2 Filing (12b)

`incidents.file({ reportId, title, expectedUpdatedAt, confirmNamesOk? })` (a signer, §8.4) refuses unless:
1. status `submitted`;
2. the incident form's required fields are present (subject, date and time, location, what happened, action taken; corrective measures may be "None needed");
3. when `filingNeedsChecklist` is on: `checklistSummary.open === 0`;
4. `expectedUpdatedAt` matches (`CONFLICT` "This report changed. Review it again.");
5. the **name scan** passes, or `confirmNamesOk` is true (§8.5);
6. the org's incident settings are materialised (§2.1; always true in production after go-live).

In one mutation:
- the completed signature, if missing, and the licensee signature (`makeSignature`, `method: "tap_confirm"`);
- build `fields` + `print`; insert v1;
- status `filed`, `currentVersion: 1`, `filedAt`;
- `syncDeadlines` (written notices may still be open);
- audit.

`fileAmendment` follows the same checks on the patched fields, then applies the patch, inserts v n+1 with the reason and fresh signatures, and clears `pendingAmendment`.

### 8.3 Deadline scheduling (12b; Convex scheduler, in-app only)

**`syncDeadlines(ctx, reportId)`** (internal helper) is called:
- inside every mutation that can change a due: submit, update, file, fileAmendment, void, notification add or void, call record (it can satisfy nothing alone, but confirms are cheap to recompute), the licensing request, `markFound`;
- by `residents.updateDetails` when `fundingAgencyKey` changes, and by contact add/remove, for that resident's open reports (`by_residentId_and_openDueAt` `gt 0`, plus that resident's `submitted` reports);
- after incident or agency settings saves: open reports in batches of **50** (`by_orgId_and_openDueAt` `gt 0`, then `submitted` via `by_orgId_and_status_and_occurredAt`), continuing with `runAfter(0)` and a cursor.

It:
1. Runs `suggestNotifications` + `checklistState` → `summary`, `openDueAt`. Reports that are `draft`, `discarded` or `entered_in_error` get `openDueAt` unset and their jobs cancelled.
2. Patches `checklistSummary` and `openDueAt` (a no-op write is skipped).
3. Jobs: if `deadlineJobs.forDueAt === openDueAt`, nothing to do. Otherwise cancel the old ids, then:
   - if `openDueAt − dueSoonHours > now + 15 min`, `runAt` that moment with `{ reportId, kind: "dueSoon" }`;
   - if `openDueAt > now`, `runAt(openDueAt, { reportId, kind: "overdue" })`;
   - if `openDueAt ≤ now` (an immediate rule, or late) and `notifiedOverdueFor ≠ openDueAt`, `runAfter(0, overdue)`. **Exception:** inside `submit`, set `notifiedOverdueFor = openDueAt` instead, because `incidentSubmitted` already went to the same admins;
   - store `{ dueSoonId, overdueId, forDueAt: openDueAt }`.

**`internal.incidentDeadlines.fire({ reportId, kind })`:**
1. Re-loads the report; missing or terminal → no-op.
2. **Calls `syncDeadlines`** (recompute, rather than trust the scheduled value).
3. `overdue`: if `openDueAt ≤ now` and `notifiedOverdueFor ≠ openDueAt` → notices to active admins (≤ 50) `incidentOverdue { homeId, reportId, dueAt: openDueAt }`, the email nudge when on, then set `notifiedOverdueFor`.
4. `dueSoon`: if `now ≥ openDueAt − dueSoonHours`, `openDueAt > now`, and `notifiedDueSoonFor ≠ openDueAt` → `incidentDueSoon`, then set `notifiedDueSoonFor`.
5. Otherwise no-op. The recompute already rescheduled.

**Arguments are `{ reportId, kind }` only** (the sentinel test checks `_scheduled_functions`).

### 8.4 Signers (12b)

- `any_admin` (default): any active admin. The title defaults to the signer's `members.credentials`, then to `defaultSignerTitle`.
- `named`: listed members who are still active admins. **If none is, any admin may sign**; the audit row records `signerFallback: true`; Settings shows a red banner (Baba Q4).
- `requireDifferentSigners`: the licensee must differ from the completer. Off by default (Baba Q3).

### 8.5 The name scan (M8)

- **Invariant 8 covers structured fields only:** `others` residents print as initials, and the print model never contains another resident's name from a structured field.
- **Free text gets a check at filing** (and at amendment filing):
  - `findNamedResidents` over `whatHappened`, `actionsTaken`, `correctiveMeasures`, `treatment.diagnosis` and text extra fields;
  - candidates: the residents in `others`, the other reports' residents in the same event, and residents current at the incident home (≤ 200), **excluding the subject**;
  - any match → `CONFLICT` "This report names another resident. Use initials." (field `namesOtherResident`, data `{ count }`, no names);
  - the admin can fix the text, or confirm "These aren't residents' names" (`confirmNamesOk: true`, audited `nameScanOverridden`).
- **The same function runs client-side** as a live hint under each narrative (it has the names already: the home's resident list is granted). Staff see the hint in their statement too; statements aren't printed on the faxed report, so the server check is on the report only.
- Short or common names (< 3 letters) are skipped; a known limitation, listed in the tests.

### 8.6 The abuse account deadline

When the abuse flag is set (by category or switch) on a draft, `saveDraft` sets the author's `statement.dueAt` to the first that applies:
1. the end of the author's **published shift** at any home whose span contains now;
2. else the end of the shift tied to the author's **open punch**;
3. else the end of the **home's current note shift window** from Step 11's `homeNoteShifts` (if Step 11 has shipped);
4. else `discoveredAt + 8 h`.

Reminders, all in-app (`incidentStatementDue`, to the author only):
- `statementReminder` runs at `dueAt − 30 min` if the statement isn't sent, and again at `dueAt`;
- an admin gets `incidentSubmitted`-style visibility only after sending.

Never blocks anything.

### 8.7 Files (12c)

- **Upload:** `incidentAttachments.generateUploadUrl` (an admin, or the author on their own draft when allowed) → POST → `create`. Checks shared with `residentDocuments.create` through `lib/files.ts` (`checkUpload`, fresh uploads only, `by_storageId` double-submit).
- **Serving:** `POST /resident-files` gains `{ kind: "residentDocument" | "incidentAttachment", orgId, id, disposition }`. A missing `kind` means `residentDocument`. `authorize` branches with the same CORS, bearer, access row before bytes, magic bytes, `no-store`, sandbox CSP and status mapping (Step 10 §5.3). Staff: own uploads while the report is their `draft`.
- **Orphan cleanup:** `isOwnedFile(ctx, storageId)` in `lib/files.ts` reads `residentDocuments.by_storageId` and `incidentAttachments.by_storageId`. A schema-walk test asserts every table with a `v.id("_storage")` field is in its list. The `crons.ts` comment points at `lib/files.ts`.

### 8.8 Disclosures from incident reports (M10)

- `inAccounting = outcome === "done" && purpose ∈ { required_by_law, abuse_report, health_oversight, law_enforcement, other }`.
- `accountingRows` keeps **done rows of voided reports** (the information left the home all the same), labelled "Report later marked entered in error". Voided **rows** drop out.
- Each entry: date (`at`), recipient and organisation (with fax or phone as the address), a generated description ("Incident report of Dec 23, 2026"), the purpose in words.
- The view is titled **"Disclosures from incident reports"**: it does not cover disclosures made outside incident reports (lawyer item 1).

### 8.9 Invariants

1. Every incident-scoped query returns data only to a live session with the matching access row (`incident_view`, `incident_list`, `incident_list` (no home), or the profile grant for the Incidents tab and Disclosures). **Named exceptions:** `incidents.dashSummary` (counts and due instants, no ids or names), and `incidentSettings.forFlow` (no resident data; it checks `getVisibleResident` for the ids it's given).
2. A filed report's working fields never change; versions are never patched.
3. A submitted statement's content is never patched (`movedTo` is the one write, set once).
4. Calls and notification rows are never patched except to set `voided`.
5. Nothing incident-related is hard-deleted (source scan).
6. Staff-reachable return validators equal the staff projections' keys (allow-list tests for draft, statement and requested views).
7. One report per person directly involved; `eventId` and sibling ids never reach staff.
8. **Structured fields:** other residents appear by initials only in every print model and in the admin view's "Other persons". Free text is covered by the name scan (§8.5).
9. No incident content in URLs, titles, emails, notifications, audit `before`/`after`, errors, logs or scheduled-function args. **Named exception:** `incidentMissingCheck` names the kind of check ("A missing-person check at Merritt is due now"): a deliberate safety exception to "notifications say no category". It holds no resident and goes only to the reporter and admins.
10. `openDueAt` and `checklistSummary` equal what `checklistState` computes from current data after every syncing mutation.
11. Every stored file is owned by a row `isOwnedFile` knows about.
12. When a resident is marked entered in error, every non-terminal incident report about them is voided in the same mutation (§13.7). **Step 11 refuses instead** (a resident with notes can't be marked entered in error); the difference is deliberate, see §21.

---

## 9. Function specs (summary)

**Common:** access wrappers; `getOwned`; `getVisibleReport`; grants (§8.9.1). Missing grant → `FORBIDDEN` "Open the report again" (the UI's `useIncidentGrant` opens first). **Ownership checks are listed per function in §9.8**, each with a test.

### 9.1 Staff flow (12a)

- `incidents.start({ homeId, residentIds (1–12), clientKey, facts? })` → `{ eventId, reports: [{ reportId, statementId?, residentId }] }`.
  - Idempotent on `(createdBy, clientKey)`.
  - Staff: `draft` reports plus one `draft` statement each.
  - Admin: `submitted` reports and **no statement**.
  - Rate limit `incidentStart` 30/h. Audit.
- `incidents.saveDraft({ eventId, facts?, statement?, applyToAll })` → the caller's drafts; no audit; schedules the missing check (§13.3) and the abuse reminder (§8.6).
- `incidentCalls.record({ reportId, statementId?, numberKey, at })` → the author on a report they can see (draft or sent), or an admin. Appends a call (≤ 20 per report); audit.
- `incidents.markFound({ reportId, foundAt })` → the author or an admin; cancels the missing check.
- `incidents.submit({ eventId })` → the caller's drafts → `submitted`; their statements → `submitted` with `signedName`; empty working narratives start from the statement text; `incidentSubmitted` (+ nudge); `syncDeadlines` (12b); audit.
- `incidents.submitStatement({ statementId })` → the author's `requested`/`draft` statement (an addendum, or one an admin asked for) → `submitted`. After filing → §8.1's `incidentStatementAdded`.
- `incidents.discard({ eventId })` → the confirm reads "Discard this report? Admins can still see discarded drafts."
- `incidents.addAccount({ reportId })` → a new statement draft (`addendumTo` the caller's sent one, or a first account for an admin-started report).
- `incidents.openMine({})` / `incidents.mine({})` (`incident_list` (no home) grant) → **`by_authorId`, newest 50**:
  - `{ statementId, reportId, status, staffStatus, residentLabel, homeName, occurredAt, categoryLabels }` for the author's own drafts and sent accounts;
  - `requested` rows come back as `toStaffRequestedView` (resident label, date/time, home only);
  - with `staffOwnAccounts: "hidden"`, only `requested` and `draft` rows;
  - `residentLabel` = "A former resident" unless the resident is current at an active home.
- `incidents.openReport({ reportId })` → `incident_view` every call.
- `incidents.myDraft({ reportId })` (grant) → `toStaffDraftView` (own facts, own statements, own calls, call-now numbers, the missing countdown); for a requested statement, `toStaffRequestedView` until the author starts it.
- `incidentSettings.forFlow({ homeId, residentIds? })` (no grant) → chips, call-now numbers (distinct numbers, not who they belong to), file and subject switches. **`getVisibleResident` on each id.**

### 9.2 Admin (12a)

- `incidents.openList({ homeId })`, `incidents.list({ homeId, tab: "open" | "month", month? })` (list grant). **The Open tab** = the home's reports that are `submitted`, or `filed` with `openDueAt` set or `checklistSummary.open > 0` or `writtenPending > 0`, or with a `pendingAmendment`, or with an unseen "new since filing" account. Drafts, discarded and entered-in-error reports are excluded. Sorted by `openDueAt` ascending (none last), then `occurredAt` descending. ≤ 200.
- `incidents.forResident({ residentId, paginationOpts })` (profile grant) → 25 a page.
- `incidents.report({ reportId })` (report grant) → the working report, the subject block, statements with authors, calls, versions (metadata), the access count.
  - Other persons show residents **as initials** (invariant 8).
  - Linked reports come as `{ reportId, initials }`, with **"Open linked report"**, which calls `openReport` for that id (its own grant row).
- `incidents.update({ reportId, patch })` → `submitted` only (12b adds the amendment path); clears `completedSignature`; syncs; audit `changed`.
- `incidents.requestStatement({ reportId, memberId })`, `incidents.takeStatement({ reportId, authorId, whatISaw, whatIDid, method })`.
- `incidents.copyStatement({ statementId, toReportId })` → **same resident and same org only**; a submitted statement → a new submitted copy (`copiedFrom`) on the target and `movedTo` on the original. The emptied duplicate report can then be voided `duplicate`.
- `incidents.voidReport({ reportId, reason, note?, copyTo? })` → `submitted` (12a) or `filed` (12b). `wrong_resident` + `copyTo.residentId` creates a new `submitted` report with copied facts and statements (`copiedFrom`).
- `incidents.takeOverDraft({ reportId })` → a deactivated author's draft → `submitted`, `createdVia: "phone_intake"`.
- `incidents.discardedDrafts({ homeId, paginationOpts })` (list grant).
- `incidents.dashSummary({ homeId? })` (no grant) → `{ open, beingWritten?, dueTimes: number[] }` (from `by_orgId_and_openDueAt`, sorted, no ids).
- `incidents.whoViewed({ reportId, paginationOpts })` (report grant).

### 9.3 Notify, sign, file, print (12b)

- `incidentNotifications.add({...})`, `incidentNotifications.voidRow({ notificationId, reason })` (§6.6 rules; ≤ 60 per report; sync; audit).
- `incidents.recordLicensingRequest({ reportId, requestedAt })`.
- `incidents.signCompleted({ reportId, title })`, `incidents.file(...)` (§8.2).
- `incidents.startAmendment({ reportId })`, `updateAmendment({ reportId, patch })` (only `pendingAmendment.by`), `takeOverAmendment`, `cancelAmendment` (any admin), `fileAmendment({ reportId, reason, title, expectedUpdatedAt, confirmNamesOk? })`.
- `incidents.dismissNewSinceFiling({ reportId })`.
- `incidents.logExport({ reportId?, homeId?, month?, residentId?, what: "report" | "accounts" | "monthlyLog" | "disclosures" })` → `incident_export` + audit.
- `incidents.printData({ reportId, version?, include })` (report grant) → a version's `print`, or the current print model with today's notification grid; `accounts` for an investigation print.
- `incidents.monthlyLog({ homeId, month })` (list grant).
- `incidentNotifications.disclosures({ residentId, before })` (profile grant; `before` from the client as the request date) → ≤ 500.
- `homes.updateFacility`, `residents.updateDetails` (+ `sex`).
- Internal: `incidentDeadlines.fire`, `incidents.missingCheck`, `incidents.statementReminder` (re-check pattern).

### 9.4 Settings and agencies (12c)

- `incidentSettings.get({})` → `{ resolved, materialized, presetKey, presetVersion, rev, newerVersion?, presets, forms, locked }`.
- `internal.incidentSettings.materialize({ orgId })` (go-live checklist) and `incidentSettings.materialize({ confirm: true })` (admin "Confirm settings") → writes the row from the default preset's current version with no overrides; a no-op if a row exists.
- `incidentSettings.save({ overrides, confirmDiffCount })`, `applyPreset({ presetKey, presetVersion, confirmDiffCount })`, `resetToPreset({ confirmDiffCount })` (§2.2) → validated; `rev` + `settingsRevisions`; audit per §2.2; resync open reports (§8.3). A preset update ("v2 available") is an `applyPreset` to the same key's newer version.
- **Sub-step F:** `agencySettings.get`, `materialize`, `save`, `applyPreset`, `resetToPreset` (same contract; hide, never remove an agency in use); resync the affected residents' open reports.
- `incidentAttachments.generateUploadUrl`, `create`, `voidAttachment`; rate limit `incidentUpload` 60/h.

### 9.5–9.7 (reserved for the coordinator's merges with Steps 11 and 10c)

### 9.8 Ownership checks (M9): same report, same resident, same org

Each check returns `NOT_FOUND` (or `VALIDATION` for a bad key) and has a test in `incidents.test.ts` / `incidentNotifications.test.ts`.

| Function | Check |
|---|---|
| `start` | every `residentId` in the org, current (or former, admins only), not `entered_in_error`; `homeId` active in the org |
| `saveDraft`, `submit`, `discard` | every report in the event has `createdBy === caller` and is `draft` |
| `saveDraft` facts | `others[].residentId` in the org and ≠ the subject; `others[].memberId` / `assignedMemberId` members of the org; category, location and extra-field keys exist in the resolved settings / incident form |
| `incidentCalls.record` | `statementId` (if given) belongs to the same report **and** to the caller; the report is visible to the caller; `numberKey` exists in the resolved call-now list (or the agency ORR) |
| `submitStatement`, `addAccount` | the statement's `authorId === caller`; an addendum's original is on the same report |
| `requestStatement`, `takeStatement` | `memberId` / `authorId` an active member of the org; the report is not terminal |
| `copyStatement` | source statement and target report in the org; **target report's `residentId` === the source report's `residentId`**; target not terminal; the source is `submitted` with no `movedTo` |
| `voidReport` `copyTo` | `residentId` in the org, not `entered_in_error` |
| `update` / `updateAmendment` | as `saveDraft` facts |
| `incidentNotifications.add` | `contactId` belongs to the **report's resident** and isn't removed; `agencyKey` = the resident's effective agency; `callId` belongs to the **same report**; `ruleKey` exists in the resolved rules; `written` has an active `notice` row of the same rule on the same report |
| `incidentNotifications.voidRow`, `incidentCalls.void` | the row's org; the report not `entered_in_error` (void history freezes with the report) |
| `incidentAttachments.create` | `notificationId` (if given) belongs to the **same report**; staff: the report is their own `draft` |
| file route `incidentAttachment` | the attachment's org and report; staff rule above |
| `residents.updateDetails` | `fundingAgencyKey` ∈ `getAgencies` (not hidden for a new assignment) or `"none"` |
| `agencySettings.save` | custom keys unique within the org; removing a used agency refused; `defaultAgencyKey` exists and isn't hidden |
| `incidentSettings.save` | named signers are active admins of the org; override record keys exist in the preset |
| `openReport` (sibling) | the sibling shares `eventId` and the org |

---

## 10. Privacy and access

### 10.1 Access by role

| | Admin | Staff |
|---|---|---|
| Report an incident; call-now card; record a call | ✓ | ✓ |
| Own drafts and statements | ✓ | ✓ |
| Own sent accounts afterwards | ✓ | read-only with status (setting: hidden) |
| A requested account before starting it | — | resident label, date/time and home only |
| Other statements, the formal report, calls by others, notifications, versions, linked reports | ✓ | ✗ |
| Edit, sign, file, amend, void | ✓ (filing per the signer rule) | ✗ |
| Monthly log, Dash card, Incidents tab, Disclosures, who viewed | ✓ | ✗ |
| Photos and files | ✓ | own uploads until sending |
| Settings, funding agencies, facility fields | ✓ | ✗ |

- Wrong role → `FORBIDDEN`; another org or another person's report → `NOT_FOUND`.
- Platform admins gain no access.
- No abuse-reviewer role in v1. If the alleged person is an admin, the staff member still has the call-now numbers.

### 10.2 The PHI channels (Step 10 §10 carried over)

| Channel | Rule | Enforced by |
|---|---|---|
| URLs | `/[orgSlug]/incidents` only; `?view=incident` / `?view=report` without ids; the Incidents tab lives inside the Step 10 profile | URL test extended |
| Titles | "Incidents · Home", printing included | UI test |
| Forms | `autoComplete="off"`; **nothing in localStorage / IndexedDB** (drafts autosave to Convex) | render test; source scan |
| Emails | only the detail-free nudge ("Something needs your attention in Home", a button to `/<slug>/dash`; no home, resident, category, time or the word "incident") | `sendNudgeEmail(ctx, { memberId, orgSlug })` takes nothing else; `lib/email.ts` imports no incident module |
| Notifications | ids, home, `dueAt`; `incidentMissingCheck` is the named exception (§8.9.9) | sentinel test |
| Audit | §6.12 | `changedFields`; sentinel test |
| Errors | never a name, category or text (the name-scan error carries a count only) | sentinel test |
| Scheduled args | `{ reportId \| statementId, kind }` | sentinel test |
| Logs | no `console.*` of incident docs | sentinel test |
| Vercel | no server reads; the PDF is built in the browser | Step 10 bans |
| Downloaded PDF | `incident_export` first; the "Delete the file after faxing" hint; printing straight to a printer or fax is offered first | UI |
| Multi-resident | initials in structured fields; the name scan for free text; the event link admin-only, never printed | print test; scan tests |

### 10.3 The email nudge (12b)

- Kinds: `incidentSubmitted`, `incidentOverdue`, optionally `incidentDueSoon`.
- To active admins with a verified email; rate limit `incidentNudge` 1 per 30 min per admin.
- Resend has no BAA; acceptable only because the message has no PHI and no detail (lawyer item 4).

### 10.4 The view grant for incidents

| Event | Kind | When |
|---|---|---|
| Admin opens a home's Incidents list or monthly log | `incident_list` | once per session per home |
| Staff open My reports | `incident_list` (no home) | once per session |
| Opening a report (including "Open linked report") or one's own draft or sent account | `incident_view` | every open |
| Print / Save as PDF | `incident_export` | every time |
| Attachment view / download | `incident_file_view` / `incident_file_download` | every fetch |
| Incidents tab, Disclosures | the Step 10 `profile` grant | (the profile open is logged) |

`useIncidentGrant` mirrors `useResidentGrant`.

---

## 11. Races and bounds

### 11.1 Races

| Race | What serialises it |
|---|---|
| Double tap or retry on start | `by_createdBy_and_clientKey` |
| Two admins file | status + `updatedAt` read → the second gets `CONFLICT` "Already filed by Ann K." |
| Edit vs file | `expectedUpdatedAt` |
| Two admins start an amendment | `pendingAmendment` read → `CONFLICT` "Ann K. is amending this report" (then "Take over" is offered) |
| Take over vs file amendment | both read `pendingAmendment.by`; the filer's check fails after a takeover |
| Deadline fires vs the last notification recorded | the fire recomputes through `syncDeadlines`; nothing is due → no notice |
| Settings save vs submit | both touch the report (the resync patches it); one retries |
| Void vs file | status check |
| Copy statement twice | `movedTo` read on the source → the second `CONFLICT` |
| A call recorded while the author submits | separate rows; no shared document is patched except the report's sync, which retries |
| Missing check vs Found | `markFound` cancels the job; a started job re-reads `foundAt` |
| Orphan cleanup vs fresh upload | the cleanup touches files over 2 h old; create refuses uploads over 1 h old |
| Mark resident entered in error vs a report being started | both read the resident document; `start` refuses an `entered_in_error` resident, and `markEnteredInError` reads the resident's reports (`by_residentId_and_openDueAt` `eq(resident)`, ≤ 200) to void them → one retries and sees the other |

### 11.2 Read bounds (Precious AFC: 3 homes, ≤ 18 residents, ~40 staff; 10–40 reports a month)

| Read | Bound |
|---|---|
| `list` Open | ≤ 200 `submitted` + ≤ 200 with `openDueAt` (one home: filtered by home in code from org indexes, or `by_homeId_and_occurredAt` for the month tab) |
| `monthlyLog` | ≤ 301 reports (summary from `checklistSummary`; ORR/rep status from ≤ 60 rows each) |
| `report` | 1 report + ≤ 20 statements + ≤ 20 calls + ≤ 50 version headers + ≤ 12 siblings + ≤ 20 contacts + settings + agencies (≤ 20) |
| `mine` | 50 statements + their reports and residents |
| `dashSummary` | `by_orgId_and_openDueAt` ≤ 200 + `submitted` ≤ 200 + drafts ≤ 200 |
| `disclosures` | ≤ 500 rows + their reports (statuses) |
| name scan | ≤ 200 candidates × 4 fields of ≤ 4,000 characters |
| resync | 50 reports per batch |
| deadline fire | 1 report + checklist inputs + ≤ 50 admins |

---

## 12. UI: simple-first, More options behind

Every screen works fluidly from 320 px to 1920+ px and at 200 % zoom. States are in words as well as colour; nothing is hover-only; tap targets are ≥ 44 px.

### 12.1 Staff: "Report an incident" (under 2 minutes at 375 px)

- **Entry points:** staff Dash button; the Residents header; the face sheet's ⋯ menu ("about Maggie"); My reports in the account menu.
- **One sheet** (full screen on phones, ≤ 640 px dialog on desktop):
  1. **Who:** resident chips (multi); More options "Someone from another home", and when allowed "An employee or visitor"; otherwise "Staff injury? Tell your admin and see the workers' comp poster."
  2. **What:** top 8 chips + More. Abuse, missing or death **shows the call-now card first**.
  3. **When:** "Just now" or "Earlier"; More options "We found out later" (+ reason), "About this time".
  4. **Where:** chips + short text.
  5. **What happened:** "What did you see?" / "What did you do?". Hints "Facts only." and "Use initials for other residents." plus the live name hint.
  6. **Send to admins** with "Sign as Jane D.".
- **Footer on every step:** "Need to call? APS · ORR · 911" (+ the home's police line).
- **Autosave** to Convex ("Saved" / "Not saved yet"); an unsent-report banner on Dash and at clock-out.
- **My reports:** "Being written" / "Received" / "Filed" / "An admin asked for your account"; "Add to my account". Discard confirm: "Admins can still see discarded drafts."

### 12.2 The call-now card

- **Abuse:** "Call now, before you finish this report. The law says right away, by phone." Buttons **APS 855-444-3911**, **the resident's ORR**, **911 if anyone is in danger**; "I called APS at [now ▾]" (an `incidentCalls` row). Never blocks.
- **Missing:** "Search now. If not found by **2:44 AM**, call the police (911)." A live countdown, **Found**, "Called police at …". A resident whose plan doesn't need supervision to leave: "Their plan lets them leave on their own. Call the police if you're worried, and tell your admin now."
- **Death:** "Call 911 unless they have a DNR and the death was expected." (DNR from the face sheet.) "Your admin must tell the rights office within 24 hours."
- **Fire:** "Get everyone out. Call 911."

### 12.3 Admin: Incidents (`/<slug>/incidents`)

- **Header** "Incidents · Merritt"; tabs **Open** (§9.2) | **This month**; **Report an incident**; ⋯ menu: Print monthly log, Discarded drafts, Settings.
- **Rows** (admins see names in their own list): "**Maggie J.** · Fall · Dec 23, 2:14 AM", a status, countdown chips ("ORR due in 5 h", "APS call · not recorded", "Overdue 2 h"), "Linked: 1 other", "Reported 2 days after".
- **Report view** (side panel on desktop, full-screen sheet at 375 px):
  - **next step** sentence + primary action;
  - **Checklist** (12b; a right column at ≥ 1280 px): Record / Not needed; "Jane D. recorded a call to APS at 2:14 AM → Confirm";
  - **Accounts** (copy into the report; Ask someone; More options: write one down from a phone call; Copy to another report);
  - **The form** (others shown as initials; More options for treatment, others, employee assigned, extra fields; the live name hint);
  - **Sign and file** (12b);
  - **History** (versions; "New since filing → Amend?"; Viewed by);
  - **⋯ menu:** Amend, Take over amendment, Entered in error, Print accounts.
- **Print view:** the incident form at Letter size; narratives flow; "Amended Dec 26 (version 2). Reason: …"; the delete-after-faxing hint; generic title.

### 12.4 Resident profile (Step 10), admin

- **Details:** "Funding agency: DWIHN (default) ▾"; "Needs notice or supervision to leave (per their plan): Yes ▾"; Sex (12b).
- **Incidents** tab; More options **Disclosures from incident reports** (Print).

### 12.5 Dash (admin)

"**Incidents** · 2 open · 1 overdue · next due in 3 h → Review", plus "1 being written". No names.

### 12.6 Settings (12c, admin)

- **Incident reports:**
  - preset card ("Michigan AFC · LARA + DWIHN (v1) · 2 changes", **Change preset**, **Reset to preset**, "Version 2 available → Review", each confirming with the `presetDiff` list); before go-live, "Confirm settings";
  - **Who gets told** (rule rows with locks; relabel; switch off unlocked; edit APS/fire numbers; More options: add a recipient — name, phone, fax, method, every report or chosen categories);
  - **Categories**; **Locations**; **Call-now numbers**; **Incident form** (pick a form, preview, title, copy line, extra fields); **Signing**; **Staff access**; **Photos**; **Email nudges** (exact text shown);
  - the retention text (§4.1).
- **Settings → Organization → Funding agencies** (sub-step F): DWIHN with numbers; Add agency; default; hide; "Not verified" badge.
- **Homes → Facility details** (12b): license #, phone, capacity, specialised residential, licensee name, local police number.
- At 375 px each section is its own screen.

---

## 13. Edge cases (explicit options and states)

1. **Several residents.** One report each in one event; facts typed once; initials for others; the event link admin-only; each report has its own checklist; aggression → two linked reports.
2. **Employee or visitor.** Other persons by default. With the subject setting, a subject with no `residentId`, no resident rules (only custom recipients and "Other"), the workers' comp pointer, logged as `incident_view` with no `residentId`.
3. **Missing resident.** "When did you notice?" = `discoveredAt` = `missing.searchStartedAt`; `missing.freeToLeave` copied from the resident.
   - Supervision needed (default): the 30-minute countdown, `police_missing`, and `missingCheck` at +30 min (`incidentMissingCheck` to the reporter and admins unless found or the police call is recorded).
   - Free to leave: "Missing (free to leave)", no 30-minute rule, no (e) event; DWIHN's missing-member note still shown.
4. **Death.** `orr_death` 24 h from learning of it (Death Log # as reference); representative for an unexpected death only; an unticked reminder "Move out (deceased) in Residents when ready", never automatic.
5. **Suspected abuse or neglect.** The locked category or the switch; the call-now card; `aps` + `orr_verbal` (immediately, overdue until recorded); criminal → `police_criminal` + 72 h written; the author's account due by shift end (§8.6). Nothing blocks.
6. **Discovered late.** `discoveredAt` with a reason; each rule's own anchor (§4.2), so occurrence-anchored rules may already be overdue (honest); the print shows both times and the reason; "Reported N days after".
7. **Resident moves out, moves home or is marked entered in error.** The report keeps its home and resident. A staff draft about a resident who moved out can still be sent ("A former resident" afterwards). **Marking the resident entered in error voids their incident reports** in the same mutation: drafts become `discarded`, submitted and filed reports become `entered_in_error` with reason `resident_entered_in_error`, deadline jobs are cancelled (≤ 200; past that, `CONFLICT` "Contact support"). The confirm says "This also voids 2 incident reports. If any were faxed, tell the people you sent them to." Notification rows stay, so Disclosures still list what left the home. **Step 11 refuses this action for a resident with notes; Step 12 voids**, because a report about the wrong person must not keep running deadlines, while notes are billing records that need a human decision (§21). Archived homes keep their reports for admins.
8. **Amendments.** `pendingAmendment` → reason → re-sign → v n+1; any admin can cancel or take over; earlier versions printable; notifications never need an amendment.
9. **Disclosures.** §8.8, including done rows of voided reports, labelled.
10. **Orphan cleanup.** `isOwnedFile` and the schema-walk test (§8.7).
11. **Several witnesses.** Requested accounts (staff see only the resident label, time and home until they start); independent writing; **Copy to another report** for same-resident duplicates (original marked moved); then void the empty duplicate.
12. **Phone intake.** An admin-started report has no automatic statement; "Write down an account given by phone" (`takenBy`).
13. **A wrong call or notification row.** Void (admin) and add the right one.
14. **LARA asks.** `licensingRequestedAt` → licensing row due in 24 h.
15. **No CMHSP.** `fundingAgencyKey: "none"` → no ORR or case-manager rows; call-now shows APS and 911.
16. **Another CMHSP.** Its ORR numbers and incident form; blank numbers show "Add the rights office's fax in Settings → Organization → Funding agencies"; the row can still be recorded by hand.
17. **No representative named.** One-tap Not needed.
18. **Missing facility details.** A blank line on the print; "Add Merritt's license number" once. Unknown capacity → the fire row is suggested (Not needed: "Home under 7 residents").
19. **A deactivated author's draft.** Counted in "being written"; "Take over this draft".
20. **A signer no longer a designee.** Past signatures stay as signed; the rule applies at signing.
21. **DST and zones.** The incident home's zone; the print shows the zone abbreviation on ambiguous times.
22. **Settings change with reports open.** Resync in batches of 50; filed versions untouched.
23. **An old incident.** Up to a year back; deadlines already overdue.
24. **Flaky network.** Queued mutations; `clientKey`; no local copy.
25. **Idle lock mid-report.** The draft is on the server; "Yes, continue" reopens it.
26. **A statement after filing.** `incidentStatementAdded` + "New since filing → Amend?".
27. **The narrative names another resident.** The live hint, then the filing `CONFLICT` with "These aren't residents' names" (audited).

---

## 14. Tests to write

**Pure** (Vitest):
- `settings.test.ts`:
  - `resolveLayers`: records by key, additions, scalars, layer order;
  - `presetDiff` paths;
  - effective-dated keys resolve from the revision at `at`, live keys from the current row;
  - unknown `key@version` → throws;
  - **each published preset and `INCIDENT_FORMS` version's hash is frozen**.
- `incidentRules.test.ts`:
  - `validateFacts`, `ruleEvents` (a)–(e), `isCritical` (specialised unset = yes), `initials`;
  - `findNamedResidents` (whole word, case, preferred names, < 3 letters skipped);
  - **staff projection allow-lists** (draft, statement, requested views).
- `incidentSettings.test.ts`:
  - the strict overrides validator (unknown keys refused);
  - locked items refuse `enabled: false` / `hidden`;
  - custom recipients have no due;
  - every `lara_*` form covers BCHS-4607's 72 fields; `lara_dwihn` covers DWIHN's extras.
- `incidentNotify.test.ts`:
  - suggestions for a fall, unexpected death (`orr_death` from discovery; `orr` not suggested), expected death, abuse (immediate → `openDueAt` = discovered, overdue), criminal, elopement, free-to-leave missing;
  - fire at capacity 6 / 7 / unknown;
  - no CMHSP, no representative, licensing requested;
  - **each anchor** (late discovery: `orr` overdue at once, `case_manager` from discovery);
  - same-day near midnight and across DST;
  - `checklistState.summary`;
  - `accountingRows` keeps done rows of voided reports and drops voided rows and treatment rows.
- `agencyPresets.test.ts`: virtual rows with no stored rows; `effectiveAgency` (unset, `none`, hidden).

**Convex** (convex-test): `incidents.test.ts`, `incidentCalls.test.ts`, `incidentNotifications.test.ts`, `incidentDeadlines.test.ts`, `incidentSettings.test.ts`, `agencySettings.test.ts`, `incidentAttachments.test.ts`, extended `residentFiles.test.ts` and `residents.test.ts`:
- **access by role and org** for every function; staff `NOT_FOUND` on others' reports and statements; return-key scans (no `eventId`, siblings, others' statements or calls).
- **every ownership check in §9.8**, one test each.
- **grants:** without the open mutation → `FORBIDDEN`; another session or member doesn't count; deleted session; "Open linked report" needs its own row.
- **staff flow:** multi-resident start; idempotent `clientKey`; no audit on `saveDraft`; submit; admin start has no statement; `submitStatement` for requested and addendum statements; after filing → `incidentStatementAdded`; `mine` newest 50 by author; hidden setting; requested view keys only; a draft about a moved-out resident can still be sent; discard.
- **calls:** append-only (no patch except `voided`; source scan); a call after sending doesn't touch the statement.
- **copy statement:** same resident only (another resident → `NOT_FOUND`); `movedTo` set once; second copy → `CONFLICT`.
- **filing and amendments:** required fields; checklist gate; stale `expectedUpdatedAt`; double file; v1 `fields` + `print` (initials, labels, signatures); working fields unchanged after filing; amendment patch → v2 with reason; cancel and take over by another admin; only `by` edits; the name scan `CONFLICT` and override (audited); the signer rule and fallback.
- **void:** submitted and filed only (draft → `CONFLICT`); copy-to-resident.
- **residents:** `fundingAgencyKey` validation (unknown → `VALIDATION`; hidden refused for new assignment; `none`); `needsSupervisionToLeave` default; `sex` admin-only; staff projections unchanged; `markEnteredInError` voids the resident's reports (drafts discarded, others entered in error, jobs cancelled, notification rows kept).
- **deadlines** (fake timers): submit sets `openDueAt` and `checklistSummary`; immediate rules overdue at once without a duplicate notice at submit; recording moves `openDueAt`; a fire recomputes (stale job → no notice); due-soon and overdue notified once per due; filed with written pending keeps a job; void clears; agency change resyncs through `by_residentId_and_openDueAt`; settings save resyncs in batches of 50; missing check at +30 min and no-op after Found; statement reminder fallbacks (shift, punch, note shift, +8 h).
- **disclosures:** keeps done rows of a voided report, labelled.
- **settings:** `materialize` writes the row once; filing refused while unmaterialised; `save` / `applyPreset` / `resetToPreset` with stale `confirmDiffCount` → `CONFLICT`; each save writes a revision; a report started before a rule change keeps the old rule (effective-dated) while a call-now number change applies at once (live); audit rows hold no string values.
- **agencies:** seeding on first save; one default; removal refused while used.
- **files (12c):** upload checks; staff only on own draft; the file route kind; 404s; magic bytes; access row per success; **orphan cleanup keeps incident files**; schema-walk test.
- **sentinel test, extended:** markers in every narrative, statement, call label, other person's name, treatment, extra field, late reason, recipient, reference, notes, void note, amendment reason and patch; every mutation and scheduled function; no marker in audit, notifications, platform audit, scheduled args, errors, `ConvexError.data` or `console.*`.
- **email scan;** **retention scan** (no `ctx.db.delete` on incident tables).

**UI and repo checks:**
- no dynamic segment under `incidents`; allow-listed params;
- generic `document.title`;
- `autoComplete="off"`;
- no storage APIs in `src/features/incidents`;
- `tel:` links come from settings (scan for phone literals in components);
- countdown copy from `deadlineState`;
- the live name hint;
- two-resident print with initials;
- 320 / 375 / 768 / 1280 / 1920 px and 200 % zoom in click-throughs.

---

## 15. Open questions for the lawyer, the licensing consultant and DWIHN

**Lawyer:**
1. ORR and LARA disclosures under 164.512. Is the notification log enough as the accounting of disclosures (164.528)? **The view covers only disclosures from incident reports**; other disclosures need their own log (Later). Should done rows of voided reports stay in the accounting (our default: yes, labelled)?
2. Electronic signatures under Michigan UETA.
3. Retention: 2 vs 6 vs 10 years. No setting until answered; Home keeps everything.
4. The detail-free email nudge through a vendor without a BAA.
5. Initials and the name scan as "minimum necessary"; MCL 330.1723's name stripping.
6. Downloaded PDFs and browser-captured photos on staff phones.
7. Whether 164.512(c)(2) (informing the individual of an abuse report) needs a checklist line.

**Licensing consultant:**
1. Routine copies, or only on request?
2. Is our BCHS-4607-equivalent print accepted?
3. **Deadline anchors:** does the 48-hour representative notice run from the event or from when the home learned of it? The 30-minute elopement clock from noticing (our default) or from the elopement?
4. How to judge "unexpected and preventable" admissions.
5. Employee or visitor subjects on this form at all?

**DWIHN (and OCHN):**
1. The DWIHN Incident Reporting Policy and Procedures text.
2. Is our layout accepted? Is e-fax accepted?
3. Must every unusual occurrence be faxed?
4. **Deadline anchors:** "24 hours of occurrence" for a late-discovered incident: from occurrence (our default; shown as overdue) or from discovery?
5. MH-WIN access for providers.
6. Are age, DOB and sex required?
7. OCHN: ORR numbers, its form, its deadline.

---

## 16. Baba's answers to this doc's questions (Dec 23, with the review's adjustments)

1. **Draft count on Dash:** yes, a count only; a setting turns it off.
2. **Discarded drafts:** kept and hidden; admins can list them; the discard confirm tells staff.
3. **The same admin may sign both lines:** yes; "two different people" is a setting.
4. **No active named designee:** any admin may sign; the audit row marks the fallback; Settings shows a red banner.
5. **Missing and free to leave:** stored on the resident as `needsSupervisionToLeave` ("Needs notice or supervision to leave (per their plan)"), default yes (§3.3).
6. **Funding agencies:** one `residents.fundingAgencyKey` and one per-org `agencySettings` row on the settings layer, seeded from the preset agencies, built in shared sub-step F; Step 11 uses the agency's `noteFormKey` (§3.1).
7. **Sex:** `residents.details.sex` (admin-only, next to `genderIdentity`), printed from the resident, never prefilled from past reports (§3.3).

Also decided: the shared `signatureValidator` (§3.4).

No new questions for Baba in this revision. The anchor questions are for the consultant and DWIHN (§15).

---

## 17. Resolved research answers (Baba took every default, Dec 23)

1. Licensing consultant: optional row, off; send when asked.
2. One print layout with both forms' fields.
3. License number on Homes (with the other facility fields, §3.2).
4. ORR from the resident's funding agency (DWIHN default; none → no ORR row).
5. MH-WIN stays with the case manager's agency.
6. Assume specialised residential (`homes.specializedResidential`, unset = yes).
7. Any admin signs as licensee designee (named designees optional).
8. Residents only as subjects (setting allows more); the employee log is Later.
9. A content-free admin email for "sent" and "overdue".
10. Staff see their own sent account read-only (setting: hidden).
11. Photos allowed, admin-only, through the file route.
12. Our layout (Option A); the state's AcroForm Later.
13. Manual fax with "faxed at"; e-fax Later.
14. Lawyer items in §15.

---

## 18. Glossary changes

GLOSSARY.md "Incident reports (Step 12)" section:
- **Clock Start** is replaced by **Deadline Anchor** (each rule's own anchor);
- **Preset** = a settings bundle (`key@version`); new **Form** = a printed document definition (`INCIDENT_FORMS`); **Form Preset** is replaced by **Form** + **Incident Form**;
- **Statement** mentions copies;
- **Recipient Rule** mentions locked rules and simple custom recipients;
- new **Call Record** and **Facility Details**; **Funding Agency** wording updated (agency list in Settings → Organization).

## 19. Files to create or modify

**F (shared with Step 11):**
- `convex/lib/settings.ts` (+ test; `resolveLayers`, `presetDiff`, `defineSettingsFeature`), `convex/lib/agencyPresets.ts` (+ test);
- `convex/agencySettings.ts` (+ test), `convex/residents.ts` (`fundingAgencyKey` in `create` / `updateDetails`);
- `convex/schema.ts` (`agencySettings`, `settingsRevisions`, `residents.fundingAgencyKey`);
- `src/features/settings/organization/funding-agencies/**`, `src/features/residents/**` (the Details field).

**12a:**
- `convex/lib/incidentSettings.ts`, `convex/lib/incidentRules.ts` (+ tests), `convex/lib/incidentAccess.ts`, `convex/lib/incidentValidators.ts`;
- `convex/incidents.ts`, `convex/incidentCalls.ts`, `convex/incidentSettings.ts` (`forFlow`) (+ tests);
- `convex/schema.ts` (`incidentEvents`, `incidentReports`, `incidentStatements`, `incidentCalls`, `residents.needsSupervisionToLeave`, `residentAccessLog`, notification variants), `convex/residents.ts` (`updateDetails`, `markEnteredInError` voids incident reports), `convex/lib/residentRules.ts` / `residentValidators.ts`, `convex/lib/residentAccess.ts`, `convex/lib/audit.ts`, `convex/lib/rateLimits.ts`, `convex/notifications.ts`, the sentinel test;
- `src/features/incidents/**`, `src/app/[orgSlug]/incidents/page.tsx`, `src/features/residents/**` (Incidents tab, Details field, face-sheet entry), `src/features/dash/**`, rail and account menu.

**12b:**
- `convex/lib/signatures.ts` (shared; reuse if Step 11 built it), `convex/lib/incidentNotify.ts` (+ test);
- `convex/incidentNotifications.ts`, `convex/incidentDeadlines.ts` (+ tests), `convex/incidents.ts` (sign, file, amend, print, monthly log, licensing request);
- `convex/schema.ts` (`incidentReportVersions`, `incidentNotifications`, report 12b fields, the `homes` facility fields, `residents.details.sex`), `convex/homes.ts` (`updateFacility`), `convex/residents.ts`, `convex/lib/email.ts` (`sendNudgeEmail`), `convex/lib/rateLimits.ts`;
- `src/features/incidents/**` (checklist, sign/file, amend, history, print, monthly log, disclosures), `src/features/homes/**` (facility details), `src/features/residents/**` (sex).

**12c:**
- `convex/incidentSettings.ts` (get, materialize, save, applyPreset, resetToPreset), `convex/incidentAttachments.ts` (+ tests);
- `convex/lib/files.ts` (`checkUpload`, `isOwnedFile`), `convex/residentFiles.ts`, `convex/residentDocuments.ts` (use `lib/files.ts`), `convex/http.ts`, `convex/crons.ts` (comment), `convex/schema.ts` (`incidentSettings`, `incidentAttachments`);
- `src/features/settings/incident-reports/**`, `src/features/incidents/**` (photos, fax confirmations).

**Go-live checklist:** `internal.agencySettings.materialize` and `internal.incidentSettings.materialize` for Precious AFC (`docs/go-live-checklist.md`, coordinator).

---

## 20. Review changes applied (Dec 23)

- **Settings simplified:**
  - `incidentSettings = { presetKey, presetVersion, overrides }`;
  - the shared settings contract (§2; now `lib/settings.ts`, see the addendum);
  - `incidentHomeSettings` cut (→ the `homes` facility fields, §3.2) and `incidentResidentSettings` cut (→ `residents.needsSupervisionToLeave`, §3.3);
  - `RecipientRule` internal; simple custom recipients;
  - retention, send method and MH-WIN-by-us dropped;
  - locked items (§4.3).
- **Split:** sign/file/amend/versions into 12b; `fundingAgencyKey` first into 12a, then (addendum) into shared sub-step F.
- **M3** `incidentCalls`; `callId`; copy-with-link, same resident.
- **M4** versions `fields` + `print`; `pendingAmendment`; any admin cancels or takes over.
- **M5** `openDueAt`, `deadlineJobs`, `by_orgId_and_openDueAt`; immediate = overdue until recorded.
- **M6** per-rule anchors; `orr` / `orr_death`; anchor questions for the consultant and DWIHN.
- **M7** `toStaffRequestedView` + tests; `submitStatement`.
- **M8** structured-only invariant; the name scan.
- **M9** ownership table §9.8.
- **M10** voided-report rows kept; "Disclosures from incident reports"; lawyer item 1.
- **SHOULDs:**
  - statements after filing;
  - abuse deadline chain with the Step 11 fallback;
  - the fire recomputes;
  - resync index and batch 50;
  - `checklistSummary`;
  - `mine` by author, newest 50;
  - initials and "Open linked report" in the admin view;
  - `forFlow` visibility check;
  - void from submitted/filed only;
  - the discard copy;
  - no automatic admin statement;
  - fire suggested when capacity is unknown;
  - the `markEnteredInError` guard;
  - `incidentMissingCheck` as a named exception;
  - the Open tab defined.
- **Nits:** the list didn't reach this revision; the ones implied by the changes above are applied.

- **Addendum (unified 11/12 model):**
  - `lib/settings.ts` (`resolveLayers`, `presetDiff`);
  - rows materialised at go-live;
  - `save` / `applyPreset` / `resetToPreset` with `confirmDiffCount`;
  - effective-dated vs live keys (§2.4);
  - audit values only for enums, booleans and numbers;
  - `incidentFormKey` / `INCIDENT_FORMS`;
  - `agencySettings` in shared sub-step F with `noteFormKey`;
  - `incident_<verb>` access kinds;
  - `signatures.ts` with `method` and the `members.credentials` default title;
  - facility fields as top-level `homes` fields;
  - no retention setting (7-year Medicaid floor noted);
  - entered-in-error residents' reports voided (Step 11 refuses).

---

## 21. Shared with Step 11

The unified 11/12 model (coordinator, Dec 23). Both docs use these exact names.

| Contract | Name / shape | Here |
|---|---|---|
| Settings layer | `convex/lib/settings.ts`: `resolveLayers(base, ...layers)`, `presetDiff(a, b)`, `defineSettingsFeature(...)` | §2 |
| Feature settings row | `{ orgId, presetKey, presetVersion, overrides, rev, effectiveFrom, updatedBy, updatedAt }`; overrides sparse and strictly validated | §2.1, §6.10 |
| Materialisation | the row is materialised explicitly at go-live (`<feature>.materialize`); legal settings never ride a code default | §2.1 |
| Preset updates | only through an explicit `applyPreset` | §2.1, §2.2 |
| Mutations | `save` / `applyPreset` / `resetToPreset`, each with `confirmDiffCount` = `presetDiff(...).length` | §2.2 |
| Entry points | `getIncidentSettings(ctx, { homeId? })` (+ `at`); Step 11's `getNoteSettings` | §2.3 |
| Settings audit | changed keys always; values only for enums, booleans and numbers, never strings | §2.2 |
| Live vs effective-dated | a setting that decides how a record is filed is effective-dated; a setting that only changes behaviour going forward is live. Mechanism: `settingsRevisions { orgId, feature, rev, effectiveFrom, presetKey, presetVersion, overrides, savedBy }` (**proposed shared name, to be confirmed with Step 11**) | §2.4 |
| Presets | settings bundles named `key@version` (e.g. `mi_afc_dwihn@1`), never stored; a hash test pins each published version | §2.1 |
| Forms | printed document definitions; immutable code constants `key@version`. Step 12: `incidentFormKey`, `INCIDENT_FORMS` (`lara_dwihn@1`, `lara_only@1`, `ochn_starter@1`) | §4.5 |
| Funding agencies | `agencySettings` (org, same layer, seeded from preset `mi_agencies@1`: `dwihn`, `ochn`); `Agency = { key, name, shortName, hasOrr, orr?, caseNumberLabel?, incidentFormKey?, noteFormKey?, verified, hidden }`; `getAgencies(ctx)`; `effectiveAgency(resident, agencies)` | §3.1 |
| Resident funding | `residents.fundingAgencyKey?` (unset = org default; `"none"` = no CMHSP) | §3.1 |
| Shared sub-step | **F**, before 11a and 12b; admin screen Settings → Organization → Funding agencies | §0 |
| Access-log kinds | `<feature>_<verb>`: `incident_view`, `incident_list`, `incident_export`, `incident_file_view`, `incident_file_download` | §6.9, §10.4 |
| Signatures | `convex/lib/signatures.ts`: `signatureValidator = { memberId, name, title, at, method }`; default title from `members.credentials`, fallback `defaultSignerTitle` | §3.4 |
| Home facility facts | top-level admin-only `homes` fields: `specializedResidential?`, `licenseNumber?`, `phone?`, `licensedCapacity?`, `licenseeName?`, `localPolicePhone?` | §3.2 |
| Retention | no setting in v1; a future org policy with a **7-year floor for Medicaid-funded residents** | §4.1 |
| Entered-in-error resident | **Step 12 voids** the resident's incident reports in the same mutation; **Step 11 refuses** the action while notes exist. Deliberate: a report about the wrong person must not keep running deadlines, while notes are billing records that need a human decision | §13.7, §8.9.12 |

Two names here are this doc's choice and need the coordinator's confirmation: `settingsRevisions` (the revision table) and `localPolicePhone` (for "local police number").
