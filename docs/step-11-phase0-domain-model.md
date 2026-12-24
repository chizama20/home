# Step 11: Phase 0 Domain Model
## Daily notes: the DWIHN Daily Progress Note (licensed, H2016/T1020) as the default Note Form, other forms by preset; service plans, shift-scoped entry, e-signatures, versions and addenda, away days, review, the time-clock check, the print month

**Inputs:**
- `docs/step-11-phase0-research.md`: all of it, including the five corrections to the PLAN draft (§8.1) and the 14 questions (§9).
- `docs/step-12-phase0-domain-model.md`: the shared settings layer, funding agencies and signatures (revised in parallel with the same names; §2.1 here lists what is shared).
- PLAN.md: §3 Step 11 (the old draft), §5, §6, §7, §11 (the Step 10 rows above all), §13.
- `docs/step-10-phase0-domain-model.md`: residents, stays, the view grant (§6), `IdleGate` (§9.3), privacy (§10), print (§5.6), format.
- `docs/step-8-phase0-domain-model.md`: punches, `EARLY_WINDOW_MS`, `MAX_PUNCH_MS`, the clock card (§11a).
- GLOSSARY.md.
- The code: `convex/schema.ts` (`members`, `homes`, `punches`, `residents`, `residentStays`, `residentAccessLog`), `convex/lib/residentAccess.ts` (`logAccess`, `requireResidentGrant`, `getVisibleResident`), `convex/lib/residentValidators.ts` (`accessKindValidator`), `convex/residents.ts` (`moveToHome`, `moveOut`, `markEnteredInError`), `convex/lib/localTime.ts`, `convex/lib/punchRules.ts`.

**Status:**
- Revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 23, 2026): M1–M7, S1–S13 and the nits are applied, along with the shared names agreed with Step 12.
- Nothing here is built.
- **Fake residents only until the Convex BAA is signed** (PLAN §6).

**Baba's decisions (Dec 23):**

| Decision | What it means here |
|---|---|
| "Defaults" on all 14 research questions | §15 |
| **The "dynamic" principle:** "be dynamic enough to have different options, different styles that are used so we aren't subject to one … add the edge cases as options as well." | Where operators really differ, a setting with a preset that matches Precious AFC and DWIHN; edge cases are explicit options or states (§2, §10) |
| **Simple-first** | Staff get a fast, shift-scoped phone entry with nothing to configure; settings live in admin Settings, behind a preset |
| **Signature mode until DWIHN answers:** the paper note stays the record of truth, and the app runs alongside it in `electronic`. If DWIHN says yes in writing, the app becomes official with nothing to migrate. If no, `paper` mode: a daily print signed at the home. `both` is deferred. | §2.5 |

---

## 0. Order of work

Step 11 builds on 10a's residents, stays and view grant and on Step 8's punches. It needs nothing from 10b/10c except shared files.

0. **Shared sub-step "Settings and funding agencies"** (before 11a and 12b; one build serves both steps).
   - backend:
     - `convex/lib/settings.ts`: `resolveLayers`, `presetDiff(a, b)`, `presetHash` (each published preset version pinned by a test), `defineSettingsFeature` (resolve with `{ at? }`, save, applyPreset, resetToPreset, materialize);
     - table `settingsRevisions { orgId, feature, rev, effectiveFrom, presetKey, presetVersion, overrides, savedBy }` (append-only; one row per save, for effective-dated keys);
     - `convex/lib/signatures.ts`: `signatureValidator` `{ memberId, name, title, at, method }` with `method: "tap_confirm" | "typed_name"`; `makeSignature(ctx, { title?, method })` applies the title rule (§2.1);
     - `convex/lib/agencyPresets.ts`: **one preset `mi_agencies@1`** ("Michigan community mental health"): `dwihn` (verified numbers, `incidentFormKey: "lara_dwihn@1"`, **`noteFormKey: "dwihn_licensed@1"`**) and `ochn` (blank numbers, no forms, `verified: false`), default `dwihn`; `effectiveAgency(resident, { agencies, defaultAgencyKey })` (`"none"` or an unlisted key → null);
     - `convex/lib/agencies.ts`: `agencyFeature`, `getAgencies(ctx, orgId, { at? })` → `{ agencies, defaultAgencyKey, materialized, rev }`, `checkFundingAgencyKey`;
     - table `agencySettings { orgId, presetKey, presetVersion, overrides, rev, effectiveFrom, updatedBy, updatedAt }` with `get`, `save` / `applyPreset` / `resetToPreset` (`confirmDiffCount`), `materialize` (admin) and `materializeForOrg` (internal, run by the go-live checklist);
     - `residents.fundingAgencyKey?` (in `create` / `updateDetails`);
     - `members.credentials?` (≤ 20 characters; unset reads "DCW", `credentialsOf`) and `members.setCredentials`;
     - the admin-only home facility fields: `specializedResidential?`, `licenseNumber?`, `phone?`, `licensedCapacity?`, `licenseeName?`, `localPolicePhone?`.
   - UI: Settings → Organization → **Funding agencies**; "Funding agency" on the resident's Details tab; "Credentials" on Team → member; the new fields in the home dialog.
1. **11a: Note Forms, note settings, shift layouts, service plans** (admin set-up; nothing for staff yet). Done means:
   - an admin sets up a resident's plan in a short wizard; the form defaults from the resident's funding agency, and the wizard warns on a payer mismatch;
   - Settings → Daily notes shows "Michigan AFC · DWIHN licensed (v1)", with every option behind More options;
   - each home runs AM 7–3 / PM 3–11 / MN 11–7 by default, changeable from tomorrow.
   - backend:
     - `lib/noteForms.ts` (built-in forms as immutable `key@version` constants with a hash test);
     - `lib/noteSettings.ts` (presets, `getNoteSettings`);
     - `lib/noteDay.ts` (pure, with tests);
     - tables `noteSettings`, `noteHomeSettings`, `servicePlans`;
     - `noteSettings.get`, `save`, `applyPreset`, `resetToPreset`, `homeShifts`, `saveHome`;
     - `servicePlans.forResident`, `current`, `create`, `withdraw`, `confirm`, `stopNotes`, `upgradeForm`;
     - the `residents.markEnteredInError` and `moveOut` guards (they bite once 11b adds entries).
   - UI: the Plan tab and wizard, Settings → Daily notes, Settings → Homes → Shifts for notes.
2. **11b: Staff entry, away days, the home board.** Done means:
   - staff open Residents → Notes, see today's residents with their own shift's status, and tap one to see only their shift's objectives;
   - they **Sign and save** entries, edit their own (each edit kept and re-signed), and mark a resident away;
   - the clock, duplicate, day-program and window warnings show at save; late entries are labelled; the clock-out card reminds them about missing notes;
   - admins see the board with authorized-minutes meters;
   - everything sits behind the notes grant and the IdleGate.
   - **In 11b the staff edit window is fixed at "until review"**, and review only arrives in 11c, so nothing locks yet and no addendum path is needed.
   - **11b alone can't go live for billing.** Billing needs 11c's supervisor review and print month. 11b runs alongside the paper notes (the record of truth, §2.5).
   - backend:
     - `lib/noteMath.ts` (pure, with tests);
     - tables `dailyNotes`, `noteEntries`; access kind `notes_view`;
     - `dailyNotes.open`, `day`, `saveEntry`, `editEntry`, `voidEntry`, `setAway`, `clearAway`, `homeToday`, `board`, `myGaps`, `gapCounts`;
     - `lib/notesHome.ts` `onResidentMoved` (called from `residents.moveToHome`).
   - UI: Residents → **Notes** (staff list, resident day sheet, entry sheet, away sheet, admin board); the clock-out reminder; Dash cards.
3. **11c: Review, locks and addenda, reports, print month, paper mode.** Done means:
   - an admin reviews and signs a day;
   - a locked entry (day reviewed, or the staff edit window passed) changes only by an addendum with a reason, and the day shows "Changed after review";
   - history is one tap away;
   - the clock-check and staff-volume reports, the "still current?" nudge and the other edit windows work;
   - `paper` signature mode works (the daily print signed at the home), ready in case DWIHN says no;
   - **Print month** prints one resident's month, logged as `notes_export`.
   - backend: `dailyNotes.review`, `reviewQueue`, `addAddendum`, `history`, `clockCheck`, `volumeReport`, `logExport`, `month`, `printDay`, `markPaperFiled`; the retention scan; the sentinel test extended.
   - UI: the review panel (page-1 grid), addendum and history sheets, Needs review, the reports, the print views (month and day).

**Later:**
- custom forms (`{ source: "custom", formId }` is already in the form-reference validator, so no migration);
- presets for other PIHPs/CMHs once their forms are in hand;
- the whole-home month export, "Download PDF" (pdf-lib), filling DWIHN's own PDF (only if required);
- `both` signature mode;
- a "leaving home holds the day" option, and plan changes "from today";
- notes required before clock-out (PLAN §13);
- a Manager/designee reviewer role.

**Why this split.**
- The shared sub-step is the one place both steps' settings and agencies come from, so neither step invents its own.
- 11a is admin-only data that every note hangs on.
- 11b is the daily staff path and every PHI-dense write, with the grant, the IdleGate and versioning from the first entry.
- 11c is the supervisor and audit layer that billing depends on.

---

## 1. The model in one picture

```
Org ── agencySettings (shared; preset mi_agencies@1): agencies[ key, …, noteFormKey? "dwihn_licensed@1" ], defaultAgencyKey
 ├── noteSettings: { presetKey, presetVersion, overrides, rev, effectiveFrom }   (missing → mi_afc_dwihn@current,
 │                                       live; materialised explicitly at go-live; plans refused until then)
 ├── settingsRevisions (shared): every save of agencySettings / noteSettings
 └──< Home ── noteHomeSettings (sparse): shiftLayouts[ { effectiveFrom, noteDay, shifts[1..4] → AM|PM|MN } ]

Built-in Note Forms (code, immutable): dwihn_licensed@1 ("DWIHN rev. 10.2.2023"), generic_afc@1
   services · objectives · task codes (kind) · progress codes · rules · print labels
   referenced as form: { source: "built_in", key, version }   (custom: Later)

Resident (fundingAgencyKey) ──< ServicePlan version (effectiveFrom; form; program; CRSP, SC/CM; ≤ 4 goals;
   │                                   authorized minutes per service; objectives × columns × typical minutes)
   │                                   immutable once used; "notes off" versions
   └──< DailyNote (resident × note day; created on first save) ── home (holds the day), plan version, form,
            │        away (reason copied), review (signature + stamp), changedAfterReviewAt, paperFiledOn
            └──< NoteEntry version (one author × one objective × one shift: start, end, minutes, task code,
                                    progress code, narrative, signature; current | superseded | voided;
                                    late = a chain fact; addendum)

Derived, never stored: the page-1 grid, START/END windows, totals and meters, billable status per service,
the clock check, the volume report.

Member ──< residentAccessLog kinds: notes_view (new), notes_export (new, with period), list (reused)
```

- **The unit is a signed entry.** Page 1 of the DWIHN form is derived from entries (research §1.2).
- **Nothing is overwritten.** Every save is a new version. Once an entry is locked, changes are addenda with a reason (research §3.3).
- **What a form decides is data** (services, codes, required fields, print labels), so a new payer style is a new constant: no schema change.
- **Every past note prints as it was.** A note points at its plan version and form `key@version`. Entries store column, date, signature (name and title) and the late flag at save. Away reasons are copied.

---

## 2. Settings, presets and Note Forms

### 2.1 The shared settings layer (identical in Step 12)

| Rule | Step 11 piece |
|---|---|
| **Presets are code data** `{ key, version, label, values }`. A published version never changes; each is pinned by a hash test (`presetHash`). | `NOTE_PRESETS`: **`mi_afc_dwihn@1`** "Michigan AFC · DWIHN licensed" (default), **`generic_afc@1`** "Generic AFC daily note" |
| **A feature row** = `{ presetKey, presetVersion, overrides, rev, effectiveFrom }` (`rev` bumped on every save; `effectiveFrom` = the save time; each save also appends a `settingsRevisions` row). `overrides` is sparse and **strictly validated** (unknown keys refused). The effective value is `resolveLayers(preset@version, row.overrides, home?)`. Because the version is pinned, a new preset version never changes an org's rules unless an admin applies it. | `noteSettings` (§4.1) |
| **No row = the current version of the default preset, live.** **The row is materialised only by an explicit act**: the go-live checklist runs the internal `noteSettings.materializeForOrg({ orgId, byMemberId })` (as `agencySettings.materializeForOrg` does), or an admin taps "Use these settings" (`noteSettings.materialize`). **Never as a side effect** of `servicePlans.create`, `save` or `applyPreset`. `servicePlans.create` **refuses until the row exists** (`CONFLICT` "Confirm the daily-notes settings first"), so **no note can exist under an unpinned preset**. | §5.1, §5.2 |
| **Mutations:** `save` (an overrides patch), `applyPreset` and `resetToPreset`, both with `confirmDiffCount` (stale → `CONFLICT`) | `noteSettings.save` / `applyPreset` / `resetToPreset` |
| **Entry point:** one resolver per feature | `getNoteSettings(ctx, { homeId? })` (Step 12: `getIncidentSettings`) |
| **Home layer:** one sparse document per home; a missing field inherits | `noteHomeSettings { orgId, homeId, shiftLayouts: versions[], …sparse }` |
| **Resident layer** | none here. The Service Plan is Step 11's resident layer, and it is effective-dated, which a sparse override isn't |
| **Audit:** changed keys always; values only for enums, booleans and numbers (never strings) | `changed: ["lateEntry"], values: { lateEntry: "end_of_next_day" }` |
| **Filing vs behaviour:** a setting that decides how a record is *filed* is **effective-dated** (the shared mechanism: resolve with `{ at }` against `settingsRevisions`); a behaviour-only setting is **live** | Notes declare no `settingsRevisions`-dated keys (`effectiveDated: []`): their filed settings carry their own dates. Filed: the shift layout and `noteDay` (versions with `effectiveFrom`), the plan's form. Live: everything else. Anything a record needs later is **copied onto the record at write** (column, date, late, away reason, signature) |
| **Funding agencies:** `agencySettings` (org, preset `mi_agencies@1`) + `residents.fundingAgencyKey` (unset = the default agency; `"none"` = no CMHSP); `Agency.noteFormKey?`, a versioned form key (`"dwihn_licensed@1"`); read with `getAgencies(ctx, orgId, { at? })` and `effectiveAgency(resident, { agencies, defaultAgencyKey })` | `servicePlans.create` defaults its form from `effectiveAgency(...)?.noteFormKey`, then the default agency's; `unplannedResidents` applies to `"none"`; the wizard warns on a mismatch |
| **Signatures:** `signatureValidator` `{ memberId, name, title, at, method }` in `convex/lib/signatures.ts`, built only by `makeSignature`. `method` is *how* the signer signed: `tap_confirm` (an attestation plus a tap) or `typed_name`. **Title rule (decided):** `members.credentials` if set; otherwise staff → "DCW", admins → `defaultSignerTitle` ("Administrator"); the signer may edit it on the signing screen | entry and review signatures use `method: "tap_confirm"`. Kept **distinct from** the notes `signatureMode` setting (`electronic` / `paper`), which decides whether the app's signature is the record at all (§2.5) |
| **Retention:** no setting; a 7-year floor | §9 |
| **Glossary:** a *Preset* is a settings bundle; a *Form* is a printed document definition (key + integer version; the payer's revision is display data) | Note Forms (§2.2) |

**Nothing to configure for the default path.**
- With no row, the resolver gives `mi_afc_dwihn@1`.
- A home without `shiftLayouts` gets the org's (the preset's three 8-hour layout).
- A resident without `fundingAgencyKey` gets DWIHN, whose `noteFormKey` is `dwihn_licensed`.
- Staff never see a setting.

**Guardrails that are deliberately not settings** (research §1.8):
- no narrative prefill or copy-forward;
- the duplicate-narrative warning;
- typical minutes as a hint;
- versions always kept;
- server timestamps;
- notes never in audit rows, emails or notifications;
- the grant before reads;
- the 7-year floor.

### 2.2 Built-in Note Forms (immutable code constants)

`lib/noteForms.ts` exports `NOTE_FORMS`, keyed `key@version` (integer versions). A published version never changes, and a test pins each one's hash. A payer's revision is a new version. Records hold `form: { source: "built_in", key, version }`. The `{ source: "custom", formId }` arm is reserved for Later custom forms.

| Field | `dwihn_licensed@1` (display: "DWIHN rev. 10.2.2023") | `generic_afc@1` |
|---|---|---|
| name | "DWIHN Daily Progress Note · Licensed settings (H2016 & T1020)" | "Daily care note (generic AFC)" |
| services | `CLS` Community Living Supports · H2016 · per day; `PC` Personal Care · T1020 · per day | `CARE` Daily care · no code |
| objectives | C1–C11 (CLS), P1–P7 (PC), with the form's labels and helper text (C9 vs P6: "Reminding and watching = C9 (CLS). Hands-on help = P6 (PC)."; C10: "Overnight checks go here if the plan calls for them") | Meals · Hygiene and dressing · Medication reminders · Activities · Behaviour support · Health and safety · Overnight checks · Community outing · Other |
| task codes | service: TC · M · PA · VP · HOH · I; refusal: R; elsewhere: ED; absence: H · LOA | Independent · Verbal prompt · Physical help · Hand over hand · Total care · Watched (service); Refused (refusal); Away (absence) |
| progress codes | IP · SP · DP; **required** for service and refusal codes, **hidden** for ED, H, LOA (research Q6) | Better · Same · Worse; optional |
| narrative | required, ≤ 1,000 | required, ≤ 1,000 |
| start and end | **required** | **required** (M3: every form records times; minutes-only notes can't support a clock check or a window) |
| header | program (IDD/AMI), MHWIN ID, CRSP + SC/CM, ≤ 4 goals, authorized minutes per service | ≤ 4 goals |
| supervisor signature | one per day | offered, never nagged |
| print | the one data-driven daily layout (§11.4): DWIHN column labels AM · PM · MN, credentials printed | the same layout with the form's labels |
| attestation | "I provided this service and this note is accurate." | same |
| review attestation | "I reviewed this note and the totals." | "I reviewed this note." |

Task code kinds decide behaviour, so a new form needs no code change:

| Kind | Minutes | Objective | Billing | Example |
|---|---|---|---|---|
| `service` | ≥ 1, counted | required | counts | VP, PA |
| `refusal` | ≥ 0, counted if > 0 | required | a refusal-only day is `check` (§3.4) | R |
| `elsewhere` | 0 (a window) | optional | no; counted entries inside it warn | ED |
| `absence` | 0 (a window) | optional | no; a day with any H is `check` | H, LOA |

**Bounds** (`validateNoteForm`, run by the hash/validity test):
- services 1–4, objectives 1–40, task codes 1–16, progress codes 0–6;
- codes 1–8 characters, unique within their list;
- labels ≤ 80, helper text ≤ 200;
- `narrativeMax` 200–2,000.

**Why no OCHN form yet.** No other payer's note has been read field by field, and a preset built from guesses would defeat the principle. A new payer form is one constant. §13 asks the consultant for the forms.

### 2.3 Note settings and defaults (`mi_afc_dwihn@1`)

| Setting | Options | Default | Filed or live | Ships |
|---|---|---|---|---|
| `shiftLayouts` | effective-dated layout versions (§2.4) | three 8-hour, `noteDay: calendar` | **filed (effective-dated)** | 11a |
| `unplannedResidents` | `no_notes` · `generic_form` | **`no_notes`** (research Q3): applies to residents with funding agency `"none"` | live | 11a |
| `signatureMode` | `electronic` · `paper` | **`electronic`** (Baba, §2.5) | live (the mode is copied onto each entry version) | `electronic` 11b; `paper` 11c |
| `lateEntry` | `end_of_next_day` · `hours` (12, 24, 48, 72) | **`end_of_next_day`** (research Q7) | live (copied as the chain's late flag) | 11b |
| `staffEditWindow` | `until_review` · `same_note_day` · `hours` (1–72) · `never` | **`until_review`** (research Q7) | live | `until_review` in 11b; the rest 11c |
| `staffReadDays` | 0–31 | **7** (Baba Q2) | live | 11b |
| `staffBackdateDays` | 0–31 | **7** (Baba Q2) | live | 11b |
| `awayReasons` | ≤ 10 `{ key, label, printCode }`, merged by `key` | Hospital (H) · Leave of absence (LOA) · Home visit (LOA) · Day program (ED) · Other (LOA) | live (copied onto the note) | 11b |
| `awaySetBy` | `anyone` · `admins` | **`anyone`** | live | 11b |
| `planNudgeDays` | off · 30 · 35 · 60 · 90 · 180 | **35** (research Q5) | live | 11c |
| `clockOutReminder` | on · off | **on** (research Q9) | live | 11b |
| `clockMismatch` | `warn` · `off` | **`warn`** (research Q13) | live | 11b |
| `staffSeeAuthorized` | on · off | **off** | live | 11b |
| `selfReview` | `allowed` · `another_admin` | **`allowed`** (Baba Q3) | live | 11c |

**Not a notes setting:** the signer's title. It follows the shared title rule in `makeSignature` (§2.1); members' credentials are set on Team (≤ 20 characters, unset reads "DCW", research Q12).

**Constants, not settings** (S11): `CLOCK_GRACE_MS` = 10 min after clock-out (Step 8's `EARLY_WINDOW_MS` before clock-in). Export is always the resident-month (whole-home → Later). One print layout. The receiving home holds a move day. Plan changes start tomorrow.

`generic_afc@1` differs in: default agency form `generic_afc`, `unplannedResidents: generic_form`, `lateEntry: hours 24`, review optional (from the form).

**No `defaultFormKey`.** The form comes from the resident's funding agency (`Agency.noteFormKey`), then the default agency's. Precious AFC's default agency is DWIHN, so the default form is `dwihn_licensed`.

### 2.4 Shift layouts

A layout version: `{ effectiveFrom, noteDay, shifts }`.
- **`noteDay`** (S11, replacing a day start plus a crossing rule):
  - **`calendar`** (default): midnight to midnight. An entry belongs to the calendar date its start falls on (the billing day, research §4.4 reading b). An MN shift therefore files its 11 PM–midnight part on day D and its midnight–7 AM part on D+1.
  - `from_first_shift`: the note day starts at the first shift's start (e.g. 7 AM to 7 AM), and an entry belongs to the day whose window contains its start.
- **`shifts`**: 1–4 shifts `{ key, label, startMin, column }` that tile the 24 hours:
  - `key` is stable, `s1`…`s4`;
  - `label` ≤ 20;
  - `startMin` on a 15-minute step;
  - `column` ∈ `AM | PM | MN` (several shifts may share one; the default follows the order).

| Quick layout | Shifts | noteDay |
|---|---|---|
| **Three 8-hour (default)** | AM 7:00 · PM 15:00 · MN 23:00 | calendar |
| Three 8-hour, 7-to-7 | same | from_first_shift |
| Two 12-hour | Days 7:00 (AM) · Nights 19:00 (MN) | calendar |
| Custom | 1–4 | either |

- **Org versions** live in `noteSettings.overrides.shiftLayouts`, **home versions** in `noteHomeSettings.shiftLayouts`. A home version may be `{ effectiveFrom, inherit: true }` ("Use the org's shifts" from a date). Resolution for a date: the home's newest version ≤ date; inherit or none → the org's newest version ≤ date; none → the preset's.
- Every change starts **tomorrow** by default. "From today" (More options) is refused once any affected home has a note today with an entry (§7.3).
- ≤ 10 versions per document. Entries store their own column, shift and date, so old versions are needed only for back-dated entries (≤ 31 days). Older versions may be pruned once no back-dating window reaches them.

**Why columns are fixed.** Plans belong to a resident who can move between homes. An objective says "AM and PM", and each home maps its own shifts onto those columns. DWIHN prints exactly those three columns.

### 2.5 Signature method (Baba's decision, Dec 23)

**Until DWIHN answers in writing**, the paper note stays the record of truth and the app runs alongside it in **`electronic`** mode:
- staff "Sign and save" in the app with the attestation; each version stores `signatureMode: "electronic"` and the signature snapshot from `makeSignature` (`{ memberId, name, title, at, method: "tap_confirm" }`);
- Precious AFC keeps billing from, and showing auditors, the paper notes until the letter arrives;
- the app's own records are complete and signed from day one.

**DWIHN says yes** → the app becomes the official record **with nothing to migrate**: the electronic signatures already on file are the signatures, and the paper notes stop.

**DWIHN says no** → `paper` mode (11c):
- entries are saved with "Save" and store `signatureMode: "paper"`; the snapshot still records who saved it and when (`tap_confirm`), but the print shows blank wet-signature lines instead of "Electronically signed";
- each day's note is printed (`dailyNotes.printDay`, an `export`-style logged print of one resident-day) and signed at the home on the blank print-name, initials and signature lines;
- an admin marks the day "Signed paper copy filed" (`markPaperFiled`); the signed copy can be scanned as a Resident Document.

**`both` is deferred.** `signatureMode` is copied onto every entry version, so a switch never changes how old entries print.

---

## 3. Helpers (pure, shared with the UI)

### 3.1 `lib/noteDay.ts` (11a)

| Export | Meaning |
|---|---|
| `DEFAULT_SHIFT_LAYOUT` | §2.4 default |
| `validateShiftLayout` | 1–4 shifts; unique keys; labels 1–20; distinct 15-minute starts tiling the day; valid columns |
| `layoutOn(orgVersions, homeVersions, presetLayout, date)` | §2.4 resolution |
| `shiftInstanceAt(instant, layout, zone)` | `{ shiftKey, label, column, shiftDate, startsAt, endsAt }`. `shiftDate` = the local date the instance started. Bounds come from `zonedWallToUtc`: the fall-back night's MN is 9 h, spring-forward's 7 h |
| `noteDateFor(instant, layout, zone)` | per `noteDay` |
| `noteDayBounds(date, layout, zone)` | `[start, end)`: 23, 24 or 25 h across DST |
| `currentShift(now, layout, zone)` | the staff screen's default |
| `startChips(now, shift, typicalMinutes?)` | S4: the start options for "ended now": "15 min ago", "30 min ago" (or the typical minutes), "1 h ago", "Since the shift started" |

### 3.2 `lib/noteForms.ts` (11a)

`NOTE_FORMS`, `getForm(ref)`, `latestVersion(key)`, `validateNoteForm`, `formHash` (test), `taskKind`, `progressRule` (`required | optional | hidden`), `serviceOf`, `unitsFor(minutes, unit)` (display only), `formRefValidator`.

### 3.3 `lib/noteSettings.ts` (11a) and `getNoteSettings`

- `NOTE_PRESETS`, `DEFAULT_PRESET_KEY = "mi_afc_dwihn"`, `noteOverridesValidator` (strict).
- `noteFeature = defineSettingsFeature({ feature: "note", table: "noteSettings", effectiveDated: [] , … })`; `getNoteSettings(ctx, { homeId? })` → `{ values, materialized, presetKey, presetVersion, rev, homeLayouts }`.
- `isLate(endAt, signedAt, rule, zone)`.
- `isLocked(entryTip, note, settings, caller, now)` (S1): reviewed, or (author is staff) the edit window passed.

### 3.4 `lib/noteMath.ts` (11b)

| Export | Meaning |
|---|---|
| `MAX_ENTRIES_PER_NOTE = 60`, `MAX_VERSIONS_PER_ENTRY = 20`, `MAX_ENTRY_MS = 12 h`, `REASON_NOTE_MAX = 200`, `AWAY_NOTE_MAX = 200`, `CLOCK_GRACE_MS = 10 min`, `MOVE_REHOME_MAX_DAYS = 31` | |
| `validateEntry(input, form, plan, now)` | `startAt < endAt ≤ now + 2 min`; ≤ 12 h; integer minutes; **`minutes ≤ (endAt − startAt)` (hard, per entry)**; ≥ 1 for service, 0 for elsewhere/absence; objective in the plan and in the entry's column; codes in the form; progress per rule; narrative 1–max |
| `groupKey(entry)` | `(service, column, shiftDate)` |
| `authorWindowFits(entries, authorId)` | **hard (M5):** per group, an author's Σ minutes ≤ the span of that author's own window (their earliest start to latest end) |
| `combinedWindowFits(entries)` | **soft warning (M5):** per group, everyone's Σ minutes ≤ the combined window (two staff can serve one resident at once, e.g. a two-person transfer) |
| `columnWindows(entries)` | per group `{ startAt: min, endAt: max, minutes }`: DWIHN START/END. Under `calendar`, MN on one note day can have two windows (early morning, late night), and both print |
| `grid`, `totals`, `meter` | page 1; totals per service; vs authorized |
| `billableStatus(note, entries, form)` | **per service (S3):** `billable` (≥ 1 counted entry with minutes > 0, not away, no H entry), `not_billable` (away all day, or no counted minutes for it), `check` (counted minutes only from refusals, or any H entry that day). Display only; `check` is on the DWIHN question list |
| `outsidePunches(entry, punches, homeIds, now)` | **S5:** true unless `[startAt, endAt]` lies inside one **non-voided** punch at one of `homeIds`, widened by `EARLY_WINDOW_MS` before clock-in and `CLOCK_GRACE_MS` after clock-out; an **open punch runs to `now`** |
| `elsewhereOverlap(entry, entries)` | a counted entry inside an elsewhere window |
| `normalizeNarrative`, `isDuplicateNarrative(s, candidates)` | lowercased, whitespace and punctuation collapsed; equal, or ≥ 90 % token overlap when both are ≥ 40 characters |
| `tipsPerChain(rows)` | the newest row per chain |
| `initials(name)` | from the signature snapshot |

---

## 4. Schema changes

Every new table has an `orgId`-first index. None is ever hard-deleted (§9).

### 4.1 `noteSettings` (new, 11a)

- Fields: `orgId`, `presetKey`, `presetVersion`, `overrides` (sparse, `noteOverridesValidator`: any §2.3 key, `shiftLayouts` versions included), `rev`, `effectiveFrom`, `updatedBy`, `updatedAt`. Every save appends a `settingsRevisions` row (`feature: "note"`).
- Index: `by_orgId` (`.unique()`).
- No row → the current version of `mi_afc_dwihn`, live. Written only by `materialize` / `materializeForOrg` (§2.1).

### 4.2 `noteHomeSettings` (new, 11a): sparse

- Fields: `orgId`, `homeId`, `shiftLayouts?` (≤ 10 versions: `{ effectiveFrom, inherit?: true, noteDay?, shifts? }`), `updatedBy`, `updatedAt`. A missing field inherits; later home-level overrides join as optional fields.
- Indexes: `by_homeId` (`.unique()`), `by_orgId`.

### 4.3 `servicePlans` (new, 11a): one row per version

| Field | Type | Notes |
|---|---|---|
| orgId, residentId | ids | |
| status | `"active" \| "withdrawn"` | withdrawn = an unused upcoming version taken back |
| effectiveFrom | string | home-local date |
| notesOff? | `true` | "no notes from this date"; the fields below unset |
| form? | `formRefValidator` | `{ source: "built_in", key, version }` |
| program? | `"IDD" \| "AMI"` | defaults from `residents.serviceType` |
| crspName?, scCmName? | string ≤ 80 | "to the best of your knowledge" |
| goals | string[] | ≤ form `maxGoals`, each ≤ 200 |
| authorized | `{ service, minutesPerDay }[]` | 0–1,440 |
| objectives | `{ code, description, columns[], typicalMinutes? }[]` | description ≤ 200; columns non-empty; typical 5–480, a hint |
| confirmedAt, confirmedBy | | the only patch besides `status` and `usedAt` |
| usedAt? | number | set when a note first binds it; **then immutable and not withdrawable** |
| createdBy | Id<members> | |

Indexes:
- `by_residentId_and_status_and_effectiveFrom`: the version for a date (`.lte(date).order("desc").first()`) and history (`.take(100)`);
- `by_residentId_and_usedAt`: `markEnteredInError` (`.gt("usedAt", 0).first()`);
- `by_orgId`.

Invariant: at most one active version per (resident, effectiveFrom). A same-date create withdraws the unused one, else `CONFLICT`.

### 4.4 `dailyNotes` (new, 11b)

| Field | Type | Notes |
|---|---|---|
| orgId, residentId | ids | |
| homeId | Id<homes> | **the home holding the day.** Every entry of the note belongs to it (§6.3) |
| date | string | the note day |
| planVersionId? | Id<servicePlans> | unset only for `"none"`-funded residents on the generic form |
| form | `formRefValidator` | |
| away? | `{ reasonKey, reasonLabel, printCode, note?, setBy, setAt }` | label and print code copied; note ≤ 200 |
| review? | `{ signature: signatureValidator, stamp: number, selfReviewed: boolean }` | `stamp` = the `expectedStamp` it was signed against (M2); `selfReviewed` = the reviewer authored a current entry (S9) |
| changedAfterReviewAt? | number | set by any addendum after review; cleared by a new review |
| paperFiledOn?, paperFiledBy? | | `paper` mode (11c) |
| createdBy | Id<members> | |

Indexes:
- `by_residentId_and_date`: unique by code; the month; the move range;
- `by_homeId_and_date`: board, review queue;
- `by_orgId`.

**Created on the first save or away mark, never on open.** An ordinary save never patches it: only away, review, addenda after review, paper filing and the home move do. That keeps concurrent saves off one document.

### 4.5 `noteEntries` (new, 11b): one row per version

| Field | Type | Notes |
|---|---|---|
| orgId, noteId, residentId | ids | no `homeId`: the note's home is the entry's (M6) |
| date | string | = the note's date |
| chainId? | Id<noteEntries> | unset on version 1 (its `_id` names the chain); version 1's id on later versions |
| version | number | 1…20 |
| status | `"current" \| "superseded" \| "voided"` | one tip (`current` or `voided`) per chain |
| column, shiftKey, shiftLabel, shiftDate | | from the holding home's layout at save |
| service | string | from the objective |
| objectiveCode? | string | required for service/refusal kinds |
| taskCode, progressCode? | string | |
| startAt, endAt, minutes | number | required on every form (M3) |
| narrative | string | **PHI**: never in audit, notifications, email, errors or logs |
| narrativeBy | Id<members> | who typed this text; carried verbatim through admin corrections |
| authorId | Id<members> | who provided the service (version 1's author) |
| signature | `signatureValidator` | from `makeSignature(ctx, { method: "tap_confirm" })`: the signer of *this* version, with the title from the shared rule at that moment |
| signatureMode | `"electronic" \| "paper"` | the notes `signatureMode` in force when this version was saved; decides how it prints |
| signedAt | number | = `signature.at`, flat for the index |
| late? | `true` | **a chain fact (S2):** decided when version 1 is saved and carried unchanged to later versions. Later versions print "Edited \<date\>" instead |
| addendum? | `true` | a change made after the entry was locked (S1) |
| reason? | `{ kind, note? }` | kinds `wrong_minutes \| wrong_time \| wrong_objective \| wrong_codes \| wrong_resident \| entered_by_mistake \| late_entry \| other`; note ≤ 200; required on addenda and voids |
| acknowledged? | `("clock" \| "duplicate" \| "day_program" \| "window")[]` | warnings the signer saved past |

Indexes:
- `by_noteId_and_status`: a day's current entries (`.take(61)`), voided tips;
- `by_chainId_and_version`: history (≤ 20);
- `by_authorId_and_startAt`: the clock-out reminder, the same-shift duplicate check, the volume report;
- `by_residentId_and_narrativeBy_and_signedAt`: the author's recent narratives for this resident;
- `by_residentId_and_status_and_date`: `markEnteredInError` (`eq("current").first()`) and the `moveOut` guard (`eq("current")` `.order("desc").first()`) (S7);
- `by_orgId`.

### 4.6 Changes to existing tables

- **Shared sub-step** (same shapes as Step 12):
  - `agencySettings { orgId, presetKey, presetVersion, overrides, rev, effectiveFrom, updatedBy, updatedAt }` (preset `mi_agencies@1`), resolving to `agencies: Agency[]` and `defaultAgencyKey`; `Agency.noteFormKey?` (`"dwihn_licensed@1"`);
  - `settingsRevisions { orgId, feature: "agency" | "note" | …, rev, effectiveFrom, presetKey, presetVersion, overrides, savedBy }`;
  - `residents.fundingAgencyKey?`;
  - `members.credentials?` (≤ 20 characters, unset reads "DCW");
  - the admin-only home facility fields `specializedResidential?`, `licenseNumber?`, `phone?`, `licensedCapacity?`, `licenseeName?`, `localPolicePhone?`. Step 11 reads only `specializedResidential` (the plan wizard's warning).
- `residentAccessLog`: kinds **`notes_view`** and **`notes_export`**; field **`period?`** (`"YYYY-MM"` for a month print, `"YYYY-MM-DD"` for a paper-mode day print). The list grant is reused for `homeToday`/`board`. `logAccess` gains both variants.
- `requireResidentGrant(ctx, residentId, kind)`: for `notes_view` / `notes_export` it reads `by_sessionId_and_kind_and_residentId` **`.order("desc").first()`**, the newest row (M1), and returns it so callers can bound dates by its `_creationTime`. `requireListGrant` gets the same `.order("desc")` and also returns the row.
- `residents.markEnteredInError` (S7): also refuses when the resident has a **current entry** (`noteEntries.by_residentId_and_status_and_date` `eq("current").first()`) or a **used plan** (`by_residentId_and_usedAt`). Unused plans, and notes with only voided entries, don't block. **Step 11 refuses here, whereas Step 12 voids the resident's incident records**: a signed note of care must survive a mistaken record until someone voids its entries one by one, with reasons.
- `residents.moveOut` (S7): refuses `dischargedOn` earlier than the newest date with a current entry → `CONFLICT` "Notes were written after that date. Void them first or pick a later date."
- `residents.moveToHome` calls `onResidentMoved` from `convex/lib/notesHome.ts`. That module imports nothing from `dailyNotes.ts` (§6.3).

### 4.7 Audit (`AuditAction` additions)

`noteSettings.save`, `noteSettings.applyPreset`, `noteSettings.resetToPreset`, `noteSettings.saveHome`, `servicePlans.create`, `servicePlans.withdraw`, `servicePlans.confirm`, `servicePlans.stopNotes`, `servicePlans.upgradeForm`, `dailyNotes.saveEntry`, `dailyNotes.editEntry`, `dailyNotes.voidEntry`, `dailyNotes.setAway`, `dailyNotes.clearAway`, `dailyNotes.homeMove`, `dailyNotes.review`, `dailyNotes.addAddendum`, `dailyNotes.markPaperFiled`, `dailyNotes.logExport`. The shared sub-step adds `agencySettings.*` and `members.setCredentials`.

- **Allowed in `before`/`after`:** ids, version numbers, statuses, `changed` (field names), `reason.kind`, counts, the export period, setting keys, and setting values only for enums, booleans and numbers.
- **Never allowed:** narratives; objective, task or progress codes; minutes; times; away reasons or notes; goals; descriptions; CRSP or SC/CM names; authorized minutes; reason notes; away-reason labels.

---

## 5. Function specs

**Common rules:**
- Access wrappers everywhere; `getOwned` for ids.
- Mutations read `Date.now()` and derive dates in the relevant home's zone. Queries don't read the clock: they take `date`/`now` from the client and bound them against server-stamped rows.
- Error messages are fixed text.
- **Soft warnings** use the "Save anyway" pattern: `CONFLICT` with field `warnings` and data `{ warnings: [{ kind: "clock" } | { kind: "duplicate", scope: "this_resident", on: date } | { kind: "duplicate", scope: "other_resident" } | { kind: "day_program" } | { kind: "window" }] }`. **No resident id or name in a warning.** The UI re-calls with `acknowledge`.

### 5.1 Note settings (11a)

- `noteSettings.get` (orgQuery `{}`):
  - **staff** get the behaviour subset they use (`signatureMode`, `awayReasons` labels, `awaySetBy`, `clockMismatch`, `clockOutReminder`, `staffSeeAuthorized`, `staffReadDays`, `staffBackdateDays`, `lateEntry`, `staffEditWindow`);
  - **admins** get `{ effective, stored: boolean, presetKey, presetVersion, presetUpdateAvailable, changedPaths, presets }`.
- `noteSettings.materialize` (adminMutation `{}`; "Use these settings") and `noteSettings.materializeForOrg` (internalMutation `{ orgId, byMemberId }`, the go-live checklist; checks the named member is an active admin): write the row pinning the default preset's current version; a no-op when it exists. Audit `noteSettings.materialize`.
- `noteSettings.save` (adminMutation `{ patch, confirmDiffCount }`): **refused until materialised** (`CONFLICT` "Confirm the daily-notes settings first"); strict validation; merges into `overrides`; an override equal to the preset value is dropped (stays sparse); bumps `rev`, appends a `settingsRevisions` row. Audit.
- `noteSettings.applyPreset` (adminMutation `{ presetKey, confirmDiffCount }`) / `resetToPreset` (`{ confirmDiffCount }`): `overrides` is cleared, except `shiftLayouts` versions whose `effectiveFrom ≤ today` (filed history is never dropped). The new preset's layout takes effect **tomorrow** as a new org version. A stale count → `CONFLICT`. Doesn't touch homes, agencies or plans. Refused until materialised, like `save`; applying a preset never materialises. Audit.
- `noteSettings.homeShifts` (orgQuery `{ homeId, date }`) → `{ current, upcoming | null, timezone }`.
- `noteSettings.saveHome` (adminMutation `{ homeId, layout | "inherit", effectiveFrom? }`): active home. `effectiveFrom` defaults to tomorrow and must be ≥ today. **Today** is refused once that home has a note today with a current entry: `CONFLICT` "Notes were already written today. Start this tomorrow." It replaces an upcoming version on the same date. Org-level layout changes go through `save` with the same rule over every inheriting home. Audit.

### 5.2 Service plans (11a)

- `servicePlans.current` (orgQuery `{ residentId, date }`; a `notes_view` or `profile` grant) → the staff-safe plan: `{ state: "active" | "notesOff" | "none", goals, objectives: [{ code, label, description, columns, typicalMinutes, helper }] }`. It never returns program, CRSP or SC/CM names, or authorized minutes (unless `staffSeeAuthorized`).
- `servicePlans.forResident` (adminQuery `{ residentId }`; `profile` or `notes_view` grant) → versions (`.take(100)`), newest first, with `usedAt`, confirmer name, form name and `confirmedAt`.
- `servicePlans.create` (adminMutation `{ residentId, form?, effectiveFrom?, program?, crspName?, scCmName?, goals, authorized, objectives, acknowledge? }`) → `{ planVersionId }`:
  1. Resident `current`. **`noteSettings` must be materialised**, else `CONFLICT` "Confirm the daily-notes settings first" (the wizard links to Settings → Daily notes).
  2. Form: the argument, else `effectiveAgency(resident, await getAgencies(ctx, orgId))?.noteFormKey` (a versioned key, e.g. `"dwihn_licensed@1"`), else the default agency's; parsed into `{ source: "built_in", key, version }`.
  3. **Soft warnings** (`acknowledge`):
     - `payer_mismatch`: the form isn't the resident's agency's ("This resident's funding agency uses a different form.");
     - `not_specialized`: the DWIHN licensed form at a home whose `specializedResidential` isn't true ("H2016/T1020 need a certified specialized residential home.").
  4. Fields validated against the form.
  5. `effectiveFrom`: **tomorrow** by default and for every later version (changes from today → Later). The resident's **first** plan may start today, or back to the current stay's `admittedOn`, as long as no note exists on those dates.
  6. A same-date unused version is withdrawn. Audit.
- `servicePlans.withdraw` (adminMutation `{ planVersionId }`) → only while `usedAt` is unset. Audit.
- `servicePlans.confirm` (adminMutation `{ residentId }`) → patches `confirmedAt`/`confirmedBy` on the current version. Audit.
- `servicePlans.stopNotes` (adminMutation `{ residentId, from }`) → a `notesOff` version (default from tomorrow). Audit.
- `servicePlans.upgradeForm` (adminMutation `{ residentId, toForm, effectiveFrom? }`) → a new version on the newer form from tomorrow. Objectives carry over by code. Returns `{ droppedCodes[] }`. "A newer DWIHN form is available" on the Plan tab leads here. Audit.

### 5.3 Opening and reading (11b)

- `dailyNotes.open` (orgMutation `{ residentId }`) → `getVisibleResident`; `logAccess({ kind: "notes_view", homeId, residentId })` **on every call**.
- `dailyNotes.homeToday` (orgQuery `{ homeId, date }`; list grant) → the staff list per current resident (`.take(201)`):
  ```
  { residentId, firstName, lastName, preferredName, room,
    planState, columnsWithObjectives, away: boolean,                          // S10: no reason for staff
    columns: { AM: { entries, mine }, PM: …, MN: … } }
  ```
  **Staff date bound (M1):** `date ≥ localDate(newest list-grant row._creationTime, home zone) − staffReadDays` and `≤` that date + 1; else `FORBIDDEN` "Open the list again". No narratives, codes or minutes.
- `dailyNotes.day` (orgQuery `{ residentId, date }`; `notes_view` grant) →
  ```
  { date, homeName, timezone, layout, plan (as servicePlans.current), form (services, objectives, codes, rules, attestation),
    note: { noteId, away: { reasonLabel, note? } | null, review: { name, at, selfReviewed } | null, changedAfterReview } | null,
    stamp,                                     // M2: max _creationTime over current and voided tips; 0 when none
    entries: [{ entryId, chainId, version, status, column, shiftLabel, objectiveCode, taskCode, progressCode,
                startAt, endAt, minutes, narrative, authorName, initials, signature: { name, title, at, method }, signatureMode,
                late, addendum, editedAt?, locked, canEdit, canVoid, canAddendum }],      // ≤ 60 current + voided tips
    window: { canWrite, reason?: "too_old" | "future" | "away" | "no_plan" } }
  ```
  - **Staff date bound (M1):** `date ≥ localDate(newest notes_view row._creationTime, home zone) − staffReadDays`; older → `NOT_FOUND`. A tab left open keeps its row's date; the 12 h session caps it.
  - Admins: any date.
- `dailyNotes.board` (adminQuery `{ homeId, date }`; list grant) → `homeToday`'s rows with the away reason, plus `meters` and `billable` per service, the review state (`none | reviewed | changedAfterReview | notRequired`), `lateCount`, `voidedCount`, `planStale`, `noteDayLabel` (S3: "Note day 7 AM–7 AM · billing days are midnight to midnight" when `from_first_shift`).
- `dailyNotes.myGaps` (orgQuery `{ punchId, now }`; **no grant, a count only**) → `{ count }`:
  - the caller's own open punch (else `NOT_FOUND`);
  - `now` clamped to `[clockInAt, clockInAt + MAX_PUNCH_MS]` (S6);
  - counts current residents at the punch's home whose current plan has objectives in a column the punch has covered up to `now`, minus away notes, minus residents with a **current** entry by the caller since `clockInAt` (`by_authorId_and_startAt` `.gte(clockInAt)` `.take(500)`, status `current` only);
  - no ids, no names.
- `dailyNotes.gapCounts` (adminQuery `{ homeId, date }`; no grant) → numbers only: `{ residentsWithPlans, missingByColumn, awayCount, needsReview }`.

### 5.4 Writing (11b)

- `dailyNotes.saveEntry` (orgMutation `{ residentId, objectiveCode?, taskCode, startAt, endAt, minutes, progressCode?, narrative, acknowledge? }`) → `{ entryId, noteId, date, late }`:
  1. `getVisibleResident` (staff: current at an active home).
  2. **The holding home and date:** take the stay covering `startAt`'s local date (none → `VALIDATION` "They didn't live here then"). On a move day the receiving home holds the day (§6.3). The **holding home's** layout gives the column, shift and `noteDateFor`.
  3. **Write window:** staff `date ≥ today − staffBackdateDays` ("That's too far back. Ask an admin."); admins any date ≥ the first stay's `admittedOn`; never in the future.
  4. **Plan for `date`:**
     - `notesOff` → `CONFLICT` "This resident has no plan for notes. Ask an admin.";
     - none, and the resident is funded → the same `CONFLICT`;
     - none, and `fundingAgencyKey: "none"` → `unplannedResidents` decides: refuse (default), or use the generic form with every objective in every column.
  5. `validateEntry`. The objective must be in the plan **and in the entry's column**.
  6. **Get-or-create the note** (`by_residentId_and_date` `.unique()`) with `homeId`, `planVersionId`, `form`; set the plan version's `usedAt` if unset.
  7. Away → `CONFLICT` "They're marked away today. Clear it first." Reviewed → `CONFLICT` field `locked` "This day was reviewed. Add a late entry instead." (the addendum sheet, 11c).
  8. Current entries (`by_noteId_and_status` `.take(61)`): the cap; **`authorWindowFits`** with the new entry (hard, M5: "Your minutes this shift add up to more than the time between your first and last service").
  9. **Warnings:**
     - `clock` (`clockMismatch: warn`): `outsidePunches` over the caller's punches (`by_memberId_and_clockInAt` `.gte(startAt − MAX_PUNCH_MS).lte(endAt)` `.take(50)`, voided excluded, open → `Date.now()`), with `homeIds` = the holding home, plus on a move day the other stay's home;
     - `duplicate` (M4), checked two ways:
       - **this resident:** `by_residentId_and_narrativeBy_and_signedAt` `.order("desc").take(40)` → `tipsPerChain` (current only) → the 10 most recent, compared;
       - **this shift:** the caller's entries `by_authorId_and_startAt` within the shift instance's bounds (`.take(50)`, current only, other residents), compared → "This matches your note for another resident this shift.";
     - `day_program`: `elsewhereOverlap`;
     - `window`: `combinedWindowFits` fails.
  10. Insert version 1: `status: current`, `signature` (`makeSignature(ctx, { method: "tap_confirm" })`), `signatureMode` (the setting now), `signedAt`, `late: isLate(...)` (the chain fact), `acknowledged`. Audit `{ noteId, entryId }`.
- `dailyNotes.editEntry` (orgMutation `{ entryId, …fields, reason?, acknowledge? }`) → `{ entryId }`:
  - the tip must be `current`;
  - the caller must be the **author** (admins included);
  - **not locked** (`isLocked`), else `CONFLICT` field `locked` "This note is locked. Add a correction." (S1);
  - the same checks as save, where the duplicate check excludes **this chain** (M4) and the window checks exclude the old version;
  - a new time in another note day is refused ("Void it and add it on the right day");
  - a no-op edit is refused;
  - inserts version n+1 (`chainId`, a fresh signature, `late` copied from version 1) and marks the old one `superseded`;
  - audit `{ entryId, chainId, version, changed }`.
- `dailyNotes.voidEntry` (orgMutation `{ entryId, reason }`) → the author, while **not locked** (S1: void follows the lock). A signed `voided` version with the content copied. Locked → the addendum path (11c). An admin may void a **deactivated** author's unlocked entry, with a reason. Audit.
- `dailyNotes.setAway` (orgMutation `{ residentId, date, reasonKey, note? }`) → per `awaySetBy`; date in the write window; get-or-create the note.
  - Any current counted entry → `CONFLICT` "This day has notes. For part of a day away, add a Hospital or Leave note instead."
  - Reviewed → `CONFLICT`.
  - The reason's label and print code are copied. Audit `{ noteId }`.
- `dailyNotes.clearAway` (orgMutation `{ noteId }`) → the same permissions; not when reviewed. Audit.

### 5.5 Review (11c)

- `dailyNotes.review` (adminMutation `{ noteId, expectedStamp }`):
  - recomputes the stamp (max `_creationTime` over current and voided tips); a mismatch → `CONFLICT` "The notes changed. Review again." (M2: also catches a void or an edit, which a count would miss);
  - `selfReview: another_admin` and the caller authored a current entry → `FORBIDDEN` "Another admin needs to review a day with your notes.";
  - sets `review { signature, stamp, selfReviewed }` and clears `changedAfterReviewAt`. Away days can be reviewed too. Audit.
- `dailyNotes.reviewQueue` (adminQuery `{ homeId, from, to }`; list grant; ≤ 31 days) → notes in range not reviewed, or changed after review, oldest first: `by_homeId_and_date` range **`.take(600)`** (18 residents × 31 days, with headroom), then a count read each.

### 5.6 Addenda and history (11c)

- `dailyNotes.addAddendum` (orgMutation) on a **locked** entry or a reviewed day, one of:
  - `{ kind: "late_entry", residentId, …fields, reason }`: a new chain with `addendum: true`; the same checks as save, minus the reviewed refusal;
  - `{ kind: "correction", entryId, …changed, reason }`: a new version. **The author** may change any field. **An admin correcting someone else's entry** may change only structured fields; the narrative is copied verbatim and `narrativeBy` is kept;
  - `{ kind: "void", entryId, reason }`: a voided version.

  Each one requires `reason`, sets `addendum: true` on the new row, and sets `changedAfterReviewAt` when the day is reviewed. Staff: their own entries (and their own late entries) within `staffBackdateDays`. Admins: any. Audit `{ noteId, entryId, chainId, reasonKind }`.
- `dailyNotes.history` (orgQuery `{ entryId }`; `notes_view` grant) → the chain (≤ 20) with signer, time, reason, `addendum`, and `changed` per version. Staff see their own entries' history; admins see any.

### 5.7 Reports, paper, export (11c)

- `dailyNotes.clockCheck` (adminQuery `{ homeId, date, now }`; list grant) → entries outside their author's punches (read time; punches change after notes). Reads the home-day's entries (≤ 18 × 60), then each distinct author's punches in `[dayStart − MAX_PUNCH_MS, dayEnd]` (`.take(50)`).
- `dailyNotes.volumeReport` (adminQuery `{ homeId, date }`; list grant) → per author: Σ counted minutes across residents per shift instance vs punched minutes. Information only; never a per-resident overlap flag.
- `dailyNotes.logExport` (adminMutation `{ residentId, period }`) → a `notes_export` row with `period` (`"YYYY-MM"` for a month, `"YYYY-MM-DD"` for a paper-mode day), plus audit. Called before any print view loads.
- `dailyNotes.month` (adminQuery `{ residentId, period: "YYYY-MM" }`; the newest `notes_export` row for (session, resident) must have this `period`) → per note: the header (from the plan version and form), away, review (with `selfReviewed`), paper filed, current and voided entries with markers, and the original version of each edited entry. ≈ 2.3 MB max. Fallback if narratives grow: `monthPart({ residentId, period, week })`.
- `dailyNotes.printDay` (adminQuery `{ residentId, date }`; the newest `notes_export` row's `period` = `date`) → one resident-day in the same shape, for `paper` mode's daily signed print. In `paper` mode staff may also print the current day for residents at their home (`logExport` allows staff for `period` = today in `paper` mode only).
- `dailyNotes.markPaperFiled` (adminMutation `{ noteId, filedOn }`) → `paper` mode. Audit.

---

## 6. State machines

### 6.1 An entry

```
(new) ──saveEntry (author signs)──→ current v1 (late decided here, for the chain)
current vN ──editEntry (author, unlocked, re-signs)──→ superseded vN + current vN+1
current vN ──voidEntry (author, unlocked, reason)──→ superseded vN + voided vN+1
── locked (day reviewed, OR a staff author's edit window passed) ──
current vN ──addAddendum correction | void──→ vN+1 (addendum) · note.changedAfterReviewAt if reviewed
reviewed day ──addAddendum late_entry──→ new chain (addendum)
```

| | Author (staff) | Other staff | Admin, own entry | Admin, staff's entry |
|---|---|---|---|---|
| Edit / void while unlocked | ✓ | ✗ | ✓ (until review) | ✗ (void only for a deactivated author) |
| Addendum once locked | own, within `staffBackdateDays` | ✗ | ✓ | structured fields + void; never the narrative |
| Review | ✗ | ✗ | per `selfReview` | ✓ |

### 6.2 A note

```
(none) ──first save | setAway──→ open
open ──setAway (no counted entries)──→ away ──clearAway──→ open
open | away ──review──→ reviewed ──addendum──→ changedAfterReview ──review──→ reviewed
(paper mode) any ──markPaperFiled──→ same state, paperFiledOn set
```

### 6.3 A home move (M6)

`residents.moveToHome({ residentId, homeId, movedOn })` calls `onResidentMoved(ctx, { residentId, toHomeId, movedOn, today })` from `convex/lib/notesHome.ts`, which imports nothing from `dailyNotes.ts`:
- **The receiving home holds every day from `movedOn`.** The hook re-homes the resident's notes in `[movedOn, today]` (`by_residentId_and_date` range, `.take(32)`), setting `homeId = toHomeId`.
- **Refusals** (in the same transaction, so the whole move fails):
  - the range is longer than 31 days → `CONFLICT` "This move is too far back. Contact support.";
  - any note in range is reviewed → `CONFLICT` "A reviewed day falls after this move date. Pick a date after it, or contact support."
- **Entries have no `homeId`**; they belong to their note's home. On day D (the move day), the clock check accepts punches at **either** home (D has stays at both). Entries already written keep their stored column and shift. **New entries on D use the holding home's layout.**
- Audit `dailyNotes.homeMove { noteIds count }`.
- The leaving home's board shows the resident on D as "Moved to Dixie today", read-only.
- Moving out: Step 10's `moveOut`, with the back-date guard (§4.6). The discharge day prints "Discharge day: not billable" (code chart p. 8).

### 6.4 A plan version

```
(new) ──create──→ active (upcoming if effectiveFrom > today)
active (unused) ──withdraw | same-date replace──→ withdrawn
active ──first note binds──→ active + usedAt (immutable)
```

---

## 7. Rules, invariants, races, bounds

### 7.1 Invariants

1. At most one `dailyNotes` row per (resident, date).
2. One tip per chain. Versions are never patched except `current → superseded`.
3. Every version's `narrativeBy` is the member who typed that text.
4. A note binds one plan version and one form `key@version`. Used plans and built-in forms never change.
5. An away note has no current counted entries.
6. A locked entry changes only by an addendum. Any addendum on a reviewed day sets `changedAfterReviewAt`.
7. `minutes ≤ endAt − startAt` per entry; per author and group, Σ minutes ≤ that author's window.
8. Cross-resident overlap is never flagged.
9. Column, shift, date, signature (name, title, method) and the late flag are fixed at save. Away reasons are copied.
10. Every note and entry belongs to `note.homeId`. One home holds each resident-day.
11. Nothing in the notes tables is hard-deleted (§9).
12. Every resident-scoped query has its grant; staff date bounds come from the newest grant row. The named exceptions return counts only (`myGaps`, `gapCounts`).
13. Every read is bounded.
14. No note exists under an unpinned preset (§2.1).

### 7.2 Hard rules vs warnings

| Check | Kind |
|---|---|
| times, `minutes ≤ span`, author's window, objective in plan and column, codes, progress rule, narrative, cap, write window, away, reviewed or locked, lived here then | **hard** |
| outside the author's punches | **soft** ("You weren't clocked in at Merritt at 6:10 AM.") |
| matches your recent note for this resident | **soft** ("This matches your note from Apr 3. Notes should describe today.") |
| matches your note for another resident this shift | **soft** ("This matches your note for another resident this shift.") |
| inside a day-program window | **soft** ("They were at day program then.") |
| everyone's minutes this shift exceed the combined window | **soft** ("Together, this shift's notes add up to more minutes than the time from the first to the last service.") |
| late | **label** ("Late entry · written Apr 7") |

### 7.3 Races

| Race | What serialises it |
|---|---|
| Two first saves for one resident-day | both read `by_residentId_and_date` empty; the second retries, sees the note, inserts into it |
| Two saves to one note | each reads the current-entry range the other inserts into → one retries (harmless; the price of the cap and window rules) |
| Save vs review | review reads the tips; a save inserts → review retries → stamp mismatch → `CONFLICT`. A save after review reads `note.review` → `CONFLICT` |
| Void or edit vs review | the void/edit writes a tip in the range review read → retry → stamp mismatch (M2) |
| Two edits of one entry | both read the tip `current`; the second sees `superseded` → `CONFLICT` "This note changed. Reload it." |
| setAway vs save | setAway reads the entries; save reads `note.away` |
| First plan from today vs the first save | create reads `by_residentId_and_date` for its dates; the save inserts there and sets `usedAt` → one retries |
| Withdraw vs a note binding the version | both touch `usedAt` → withdraw sees it → `CONFLICT` |
| Layout "from today" vs a save | the layout change reads today's notes at the affected homes; the save writes there |
| moveToHome vs a save on the move range | both read the note(s); the hook patches `homeId` → the save retries and re-derives the holding home |
| moveToHome vs review of a note in range | review writes `review`; the hook reads it → refuses, or review retries on the re-homed note |
| moveOut back-date vs a save | `moveOut` reads `by_residentId_and_status_and_date`; the save inserts there |
| applyPreset vs save (settings) | both write the row; `confirmDiffCount` catches a stale preview |
| Deactivation vs a save | the wrapper reads the member row |

### 7.4 Read bounds (Precious AFC: 3 homes, ≤ 18 residents, ~40 staff)

| Read | Bound |
|---|---|
| `day` | ~8 point reads + ≤ 80 entries + names + grant |
| `homeToday` / `board` | ≤ 201 residents × (1 plan + 1 note + ≤ 61 entries): ~1,100 docs for Precious AFC, ≤ ~12,500 worst case |
| `saveEntry` | ~10 point reads + 61 entries + 50 punches + 40 + 50 narratives |
| `month` | ≤ 31 notes × ≤ 80 entries + originals, ≈ 2.3 MB |
| `printDay` | 1 note + ≤ 80 entries |
| `reviewQueue` | `.take(600)` notes + counts |
| `clockCheck`, `volumeReport` | one home-day's entries + ≤ 50 punches per author |
| `myGaps` | 1 punch + ≤ 201 × 2 + ≤ 500 own entries |
| `onResidentMoved` | ≤ 32 notes |
| `servicePlans.forResident` | `.take(100)` |

---

## 8. Access and privacy

### 8.1 Access by role

| | Admin | Staff |
|---|---|---|
| Notes list per home | ✓ any home, away reasons | ✓ active homes, current residents; "Away today" without a reason; dates within `staffReadDays` |
| A note day: objectives, goals, entries, narratives | ✓ any date, incl. moved-out residents | ✓ current residents, within `staffReadDays` of their latest open |
| Program, MHWIN ID, CRSP + SC/CM, authorized minutes | ✓ | ✗ (minutes only with `staffSeeAuthorized`) |
| Write an entry | ✓ any date within a stay | ✓ within `staffBackdateDays` |
| Edit or void own entry | until review | until locked |
| Change someone else's entry | ✗ (addendum: structured fields; void for deactivated authors) | ✗ |
| Away | ✓ | per `awaySetBy` |
| Review, reports, print month, plans, settings | ✓ | ✗ |
| Print today's note (`paper` mode only) | ✓ | ✓ residents at their home, today |
| Entry history | ✓ | own entries |

- Staff on admin functions → `FORBIDDEN`. Other orgs → `NOT_FOUND`. Staff on moved-out or archived-home residents → `NOT_FOUND`.
- **A deactivated member's past entries** stay exactly as signed; nobody edits them; admins void or correct by addendum with a reason.
- Platform admins gain no access.
- **Staff can read narratives for every current resident in the org** (Step 10's "staff see all residents"), within the 7-day window. The lawyer is asked about a narrower option (§13); it isn't built.

### 8.2 Grants

- `dailyNotes.open` → `notes_view`. `day`, `history` and `servicePlans.current` require it (`servicePlans.*` also accept `profile`). **The newest row anchors the staff date bound** (M1).
- `homeToday`/`board`/`reviewQueue`/`clockCheck`/`volumeReport` → the reused list grant (`residents.openList`). Its newest row anchors `homeToday`'s staff bound.
- `logExport` → `notes_export` with `period`. `month` / `printDay` require the newest such row to carry the same period.
- Named exceptions (counts, no ids, no names, not logged): `myGaps`, `gapCounts`.
- `useResidentGrant` gains `openNotes`, and reopens after the IdleGate.

### 8.3 PHI channels (Step 10 §10, extended)

| Channel | Rule |
|---|---|
| URLs | no resident, note or entry id; the Notes view is component state under `/[orgSlug]/residents`; allow-listed params `view=notes`, `view=resident`, `view=note` (no ids) |
| Titles | `document.title` stays "Residents · Home", including while printing |
| Forms | `autoComplete="off"` on the entry, away, plan and addendum forms |
| Emails, notifications | none in Step 11; the clock-out reminder is on-screen only |
| Audit | §4.7 |
| Errors and warnings | fixed text; `ConvexError.data` carries field names, warning kinds and dates, never a resident id |
| Logs | no `console.*` of notes or plans |
| Vercel | no server code reads notes; print happens in the browser |
| Free text | narrative hint "What you did and how they responded. Be specific. Quote their words."; reason and away notes ≤ 200, "Don't repeat the note here." |
| Downloads | the print dialog: "This contains resident health information. Save it only on a secure device." |
| IdleGate | wraps the Notes view; an open draft is lost on lock (no localStorage drafts); the sheet warns once a draft is 2 minutes old |

**Sentinel test (extended):** markers in narratives, away notes, reason notes, goals, descriptions, CRSP and SC/CM names, and away-reason labels. Run every notes and plans mutation, including the warning paths and the move hook. No marker may appear in `auditLog`, `notifications`, `platformAuditLog`, thrown messages, `ConvexError.data`, scheduled args or `console.*`.

---

## 9. Retention (no setting; a 7-year floor)

- **Kept at least 7 years from the date of service, and never deleted while the org is a customer:** `dailyNotes`, `noteEntries` (every version), `servicePlans`, `noteSettings`, `noteHomeSettings`, `agencySettings`.
- **Exempt from the planned 6-year purges (Later), by table list** (S8):
  - `auditLog` rows whose `table` is one of those tables;
  - `auditLog` rows with action `members.setCredentials` (the titles printed on notes);
  - `residentAccessLog` rows of kinds `notes_view` and `notes_export`.

  Each is kept until 7 years after `_creationTime` (≥ 7 years from the date of service, because no row is created before its service).
- The source-scan test covers the notes tables; the future `orgExit.ts` is the only carve-out. The operator exit's export includes the notes.
- PLAN §6 gets this line (coordinator).

---

## 10. Edge cases (each an explicit option or state)

1. **Away all day** → "Away today" with a configurable reason; "Away all day · Hospital: not billable". Partial days use H/LOA/ED entries; a day with any H shows `check`.
2. **Mid-day home move** → the receiving home holds every day from the move date. Back-dated moves re-home up to 31 days of unreviewed notes (§6.3). "Leaving home holds the day" → Later.
3. **No DWIHN funding** → `fundingAgencyKey: "none"` with `unplannedResidents` (no notes by default, or the generic form). Another CMHSP → its agency's `noteFormKey`. Funding ends → "Stop notes from …".
4. **Several staff on one shift** → each signs their own entries; page 1 shows all initials; START/END = first to last. Everyone's minutes over the combined window → a warning; one author's own minutes over their window → refused.
5. **One staff member, several residents at once** → normal and never flagged; the volume report is information only. A narrative copied across residents in the same shift → the "another resident this shift" warning.
6. **Deactivated staff** → entries kept as signed and reviewed normally; admins void or correct by addendum.
7. **DST nights** → 7 h or 9 h MN shifts, 23 h or 25 h note days; minutes are entered, so totals hold; tests at both changes.
8. **Plan change mid-day** → always from tomorrow; the day keeps its version.
9. **Amendments after review** → addenda with a reason; versions kept; "Changed after review".
10. **Retention vs the audit purge** → §9.
11. **Night shift across midnight** → `noteDay: calendar` files each part on its own calendar day (both print an MN window); `from_first_shift` gives the 7-to-7 day.
12. **Two 12-hour or four shifts** → custom layouts, mapped onto AM/PM/MN.
13. **Covering 3 PM–7 AM** → entries file by start time into PM and MN.
14. **Forgot to clock in** → the clock warning; the admin fixes the punch; the read-time check clears.
15. **An open punch** → counts up to now in the check.
16. **Entry crossing a shift boundary** → files by its start.
17. **Late entry** → labelled; the label belongs to the chain, and later edits print "Edited \<date\>".
18. **Reviewed, then a forgotten service** → "Add a late entry".
19. **Wrong resident** → void (`wrong_resident`), then a new entry, with the narrative deliberately not carried over.
20. **Moved out** → staff lose access; admins keep everything; moveOut can't be back-dated past existing notes.
21. **Entered in error** → refused while a current entry or a used plan exists (unlike Step 12, which voids).
22. **DWIHN revises the form** → a new `dwihn_licensed@2`; "A newer form is available" → `upgradeForm` from tomorrow.
23. **SC/CM change heard late** → a new version from tomorrow; past notes keep what the home knew.
24. **Authorized minutes short** → an amber meter; never a block.
25. **Repeated routine wording** → the warning; "Save anyway" is stored.
26. **Two tabs** → "This note changed. Reload it."
27. **Archived home** → admins still read its notes through the archived-homes picker.
28. **An admin who works shifts** → writes like staff; review per `selfReview`; a self-reviewed day prints "Reviewed by Ann Kim (also wrote 3 of these notes)".
29. **Credentials change** → future signatures only.
30. **Signature mode switched** (e.g. to `paper` after a DWIHN "no") → future entries only; earlier entries keep printing as electronically signed.
31. **Refusal-only day** → `check` ("Ask DWIHN whether a refusal day is billable", §13).
32. **Note day ≠ billing day** (`from_first_shift`) → meters are labelled.
33. **Paper and app disagree during the parallel run** → the paper note is the record of truth until DWIHN answers; the app's version history shows what changed and when.

---

## 11. UI (simple-first, More options, responsive 320 → 1920+)

**Principle:** staff *write for their shift*; admins *set up, review and print*. Every state in words. Loading, empty, error and success everywhere. Works at 320 px and 200 % zoom.

### 11.1 Where it lives

The Residents page gets a segmented control **Notes · Residents** (Baba Q1). Staff land on Notes; for admins Notes is the board. There's no new rail tab. Dash cards: staff during a shift ("**3 residents need PM notes** → Write notes"); admins ("Notes · Merritt: 2 with no PM notes · 4 days to review").

### 11.2 Staff

- **List:**
  - Header "Notes · Merritt · **PM shift** 3:00–11:00 PM".
  - Rows "**Maggie** Jones · Room 3" with my shift's status: "No PM notes yet" (amber after half the shift), "2 PM notes · 1 from you", "Away today", "No plan for notes" (muted).
  - Empty: "No residents at Merritt have a plan for notes yet. Ask an admin."
- **Resident day sheet** (full screen below 768 px, a side panel above):
  - Header "Maggie J. · Today · PM".
  - My shift's objectives as cards: code, label, the resident's wording, "typical 30 min", this shift's entries by anyone (collapsed narratives), and **Add note** (≥ 44 px).
  - "Earlier today", collapsed.
  - ⋯ More options: Another shift · Another day ("This will be marked as a late entry" when it will be) · Show all objectives in the plan · Away today · (`paper` mode) Print today's note.
- **Entry sheet** (full screen on phones, sticky action bar):
  1. **Time:** "Ended **now**" (end prefilled to now), and **start chips** (S4): "15 min ago", "30 min ago" (the typical minutes), "1 h ago", "Since 3:00 PM". No start is preselected; tap a chip or set the times.
  2. **Minutes:** empty, with chips (the span of the chosen time, the typical minutes, 15, 30). One tap is a deliberate act.
  3. **How:** task chips in words ("Verbal prompts · VP"); elsewhere and absence codes under "Away or at program…".
  4. **Progress:** chips; hidden when the code takes none.
  5. **What happened:** empty, with the placeholder hint and a counter near the limit.
  6. The attestation "I provided this service and this note is accurate. — **Jane Doe, DCW**" and **Sign and save** (`paper`: **Save**, "You'll sign today's printed note").
  7. "Writing as Jane D. · Not you? Sign out".

  Warnings appear as an amber panel listing each one, and the button becomes **Save anyway**. After save: "Saved · 3:41 PM" (or "Saved · marked as a late entry").
- **My entry** → Edit ("Sign and save changes") or ⋯ Delete note (reason chips) while unlocked. Once locked: "Locked · Add a correction".
- **Away today:** reason chips, an optional note, **Mark away**. If entries exist, the sheet says to use a Hospital or Leave note instead.
- **Clock-out card:** "**No notes from you yet for 2 residents this shift.**" with **Write notes** / **Clock out anyway**.
- **Idle lock:** Step 10's gate. With a draft over 2 minutes old: "Unsaved notes are cleared when the screen locks."

### 11.3 Admin

- **Board** (date stepper):
  - ≥ 1024 px: a table of Resident · AM · PM · MN · Meters (with billable status) · Review.
  - < 1024 px: cards.
  - The note-day label when it isn't calendar days.
  - Filter chips: All · Needs review · Missing notes.
  - ⋯ More options: Review queue · Clock check · Staff volume · Print month · Archived homes.
- **Review panel:**
  - the page-1 grid (objectives × AM/PM/MN minutes and initials, START/END, totals vs authorized, billable per service), scrolling inside its own card with a sticky first column below 768 px;
  - then the narratives with their markers;
  - **Review and sign** with the attestation;
  - per entry ⋯: History · Add a correction · Delete (deactivated authors);
  - `paper`: Print day · "Mark signed paper copy filed".
- **Plan tab** (11a):
  - the summary and "Confirmed Dec 1 by Ann K.";
  - stale: "Is Maggie's plan still current?" **Yes** / **Update**;
  - "A newer DWIHN form is available" → Upgrade;
  - the wizard: Form and program (defaulted from the funding agency; mismatch and specialized-home warnings inline) → Hours → Goals (≤ 4) → Objectives (checkboxes; wording, AM/PM/MN chips, typical minutes) → "Starts **tomorrow**";
  - More options: CRSP and SC/CM names, History, Withdraw upcoming, Stop notes.
- **Settings → Daily notes:**
  - the preset card "**Michigan AFC · DWIHN licensed (v1)** · 2 changes", with **Change preset** / **Reset to preset** (each confirms with the list of changes) and "A newer preset version is available" when one is;
  - visible: Signature method ("Sign in the app" · "Print and sign at the home", with a one-line explanation of each), Clock-out reminder, Clock-in warning;
  - More options: entries (late after, edit until, staff read and write days), away (reasons, who can mark), residents without a CMHSP, plans ("still current?" reminder), review (who), org shift layout;
  - each option shows its default.
- **Settings → Homes → Shifts for notes:** the layout with **Change** (up to 4 rows, a 24-hour preview bar, "Note day: Midnight to midnight / From the first shift", quick layouts, "Use the org's shifts"), effective from tomorrow.
- **Shared sub-step:** Settings → Organization → Funding agencies (incl. "Daily note form" per agency); the resident Details "Funding agency"; Team "Credentials".

### 11.4 Print (11c)

- **Print month** (admin): pick the period → the warning → `logExport` → the print view → `window.print()`.
- **Print day** (`paper` mode): the same view for one resident-day, with blank print-name, initials and signature lines per entry and for the supervisor.
- **One data-driven layout:** per day, page 1 (header, goals, authorized hours, the objective grid with column labels from the form, START/END per service and column, totals, billable status, the supervisory e-signature line with a self-review marker when it applies), then narratives (code · task · shift · narrative · progress · "Electronically signed by Jane Doe, DCW · Apr 5, 2026 2:14 PM").
- Markers: "Late entry · written Apr 7"; "Edited Apr 6 · original: 45 min"; "Addendum Apr 8 by Ann K. · Wrong minutes"; deleted entries struck through with the reason.
- Away days take one line. `break-inside: avoid`. The footer explains e-signatures. `document.title` stays unchanged.

### 11.5 Responsive

- 320 px: no page scroll sideways; chips wrap; full-screen sheets with sticky actions; tap targets ≥ 44 px; the grid scrolls inside its card.
- 1024 px: the board becomes a table and sheets become side panels.
- 1920 px+: a max width, the review panel beside the board, narrative lines ≤ ~75 characters.
- 200 % zoom behaves like 960 px.

---

## 12. Tests

**Pure:**
- `settings.test.ts` (shared): `resolveLayers` order, strict overrides, `presetDiff`, **a published preset hash pinned per version**.
- `noteDay.test.ts`: layout validation; `shiftInstanceAt`/`noteDateFor` for both `noteDay` values; DST (7 h and 9 h MN; 23 h and 25 h days; 1:30 AM on fall-back, both occurrences); resolution home → inherit → org → preset; `startChips`.
- `noteForms.test.ts`: **each built-in `key@version` hash pinned**; `validateNoteForm`; `progressRule`; generic requires start/end.
- `noteSettings.test.ts`: no row = `mi_afc_dwihn` current; `isLate` (end of next day across midnight and DST, hours); `isLocked` (reviewed; each edit window; admins until review).
- `noteMath.test.ts`:
  - `validateEntry` (`minutes > span` refused);
  - `authorWindowFits` (per author) vs `combinedWindowFits` (two authors at once → warning only);
  - `columnWindows` (gaps, two authors, the split MN);
  - `billableStatus` (billable, away, refusal-only → check, H → check, per service);
  - `outsidePunches` (early window, grace, open punch to now, voided excluded, two homes on a move day);
  - `isDuplicateNarrative`; `tipsPerChain`.

**Convex:**
- **Role and org** on every function.
- **Grants:**
  - no `open` → `FORBIDDEN`; `profile` row allows `servicePlans.current` but not `day`;
  - other sessions or members don't count; a deleted session → `FORBIDDEN`;
  - **the newest row anchors the staff bound** (an old row plus a new one: the bound follows the new one);
  - `homeToday`'s staff bound;
  - `month`/`printDay` need a `notes_export` row with the same period; staff may print only today and only in `paper` mode;
  - `myGaps`/`gapCounts` return no ids or names.
- **Projections:** staff `day`/`current`/`homeToday` key allow-lists (no program, MHWIN, CRSP/SC/CM, authorized minutes; no away reason).
- **Lazy creation race:** two concurrent first saves → one note.
- **Save:**
  - every hard rule;
  - each warning thrown and then accepted (`acknowledge` stored);
  - the duplicate check excludes the edited entry's own chain and catches the same-shift other-resident case **without a resident id in the error data**;
  - staff vs admin windows;
  - away, reviewed, `notesOff`, unfunded (`"none"` × both `unplannedResidents` values), outside a stay; the 61st entry.
- **Versions and locks:**
  - edit and re-sign; another member → `FORBIDDEN`;
  - a locked edit or void → `CONFLICT locked`;
  - `late` carried from version 1; a no-op refused; ≤ 20 versions.
- **Signature modes and titles:** `electronic` stores `signatureMode: "electronic"` with a `tap_confirm` signature; switching to `paper` changes only new entries; `markPaperFiled` only in `paper` mode; the title rule (credentials if set; else staff "DCW", admins `defaultSignerTitle`).
- **Review:** a stale stamp after an insert, **a void, or an edit** → `CONFLICT`; `selfReview`; `selfReviewed` stored; addenda set and re-review clears `changedAfterReviewAt`; an admin correction keeps the narrative and `narrativeBy`.
- **Plans:**
  - create refused until `noteSettings` is materialised, and neither `create` nor `applyPreset` materialises it;
  - tomorrow by default; the first plan back-dated to admission;
  - mismatch and specialized warnings;
  - withdraw refused once used; `upgradeForm` drops codes and reports them.
- **Layouts:** "today" refused after an entry; inherit; entries keep their columns after a change.
- **Settings:** `applyPreset`/`resetToPreset` with a stale count → `CONFLICT`; past layout versions kept; audit values only for enums, booleans and numbers.
- **Home move:**
  - re-homes `[movedOn, today]`;
  - refuses past 31 days or with a reviewed note in range;
  - a move-day entry clock-checks against either home;
  - new move-day entries use the holding home's layout.
- **Guards:** entered-in-error refused with a current entry or a used plan, allowed with only unused plans or voided entries; `moveOut` back-date refused.
- **Snapshots:** renames, credentials, away-reason labels and signature mode don't change past records.
- **Retention scan**; **sentinel**; **audit shape** (no narrative, codes or minutes).

**UI:**
- no dynamic segment, only allow-listed `view` params;
- titles unchanged;
- `autoComplete="off"`;
- a new entry has an empty start, minutes and narrative, with end = now;
- warnings rendered as text;
- 320 px and 200 % snapshots of the list, sheets, board and grid.

---

## 13. Open questions for DWIHN, the lawyer and the consultant

**DWIHN Residential Services** (residentialreferral@dwihn.org, (313) 989-9513):
1. Written confirmation that electronic notes signed in a secure system meet the documentation requirement. This decides whether the app becomes the record (§2.5).
2. Must a printout be DWIHN's exact PDF?
3. Which date does the MN shift's midnight–7 AM part belong to?
4. For 12-hour shifts, which columns should they print in?
5. Should ED entries carry minutes, or only the window?
6. Is a day with only refusals (R) billable? Is a day with a partial hospitalization (H) billable if it also has services? (The board shows `check`.)
7. Is there a deadline for late entries or corrections beyond the 60-day claims rule?
8. Does an addendum after a claim is submitted need more than a reason, author and date?

**Lawyer:**

9. The attestation wording and the "Electronically signed by" line.
10. **Minimum necessary:** staff can read narratives for every current resident in the org (7-day window). The narrower option is "only at homes where they had a punch or shift in the window" (raised, not built).
11. The 7-year floor and the operator exit (the notes go with the operator; we delete after the grace period).

**Licensing consultant:**

12. Will LARA accept electronic daily logs with prompt access on a device?
13. Is each Precious AFC home certified as a specialized residential program (`homes.specializedResidential`)?
14. Copies of other payers' current note forms (Oakland Community Health Network and others), for presets.

---

## 14. Simple-first summary

- **Staff:** Residents → Notes → tap a resident → my shift's objectives → **Add note** → start chip (end is now) · minutes chip · how chip · progress chip · a sentence → **Sign and save**. About 5 taps and a sentence.
- **Staff More options:** another shift, another day (late), all objectives, away, edit or delete my own note.
- **Admin:** board, Needs review, plan wizard. More options: every setting, layouts, history, addenda, reports, print month.

---

## 15. Resolved answers (Baba, Dec 23)

1. **Signature mode:** until DWIHN answers in writing, the paper note stays the record of truth and the app runs alongside it in `electronic`. If DWIHN says yes, the app becomes official with nothing to migrate. If no, `paper` mode (a daily print signed at the home). `both` is deferred. Precious AFC asks DWIHN in writing before relying on the app.
2. Our print mirrors the form; fill DWIHN's PDF only if required.
3. Assume certification and funding; `"none"`-funded residents have no notes (`unplannedResidents`).
4. AM 7–3 / PM 3–11 / MN 11–7; `noteDay: calendar`; the 7-to-7 day is a home option.
5. Plan changes start tomorrow; "still current?" after 35 days.
6. Narrative always; progress required except H, LOA, ED.
7. Late = after the end of the next day; staff edit until review; then addenda.
8. Keep notes 7 years; exempt them from the purge.
9. A soft clock-out reminder.
10. Any admin reviews (plus the `selfReview` option).
11. The receiving home holds a move day.
12. Credentials per member, default "DCW".
13. The clock warning at save; admins get a list; never a block.
14. Resident-month export.

---

## 16. For the coordinator (PLAN edits)

- §3 Step 11 title and done-when lines from §0; the shared sub-step added before 11a and 12b.
- §6 rows:
  - `residentPlans` + `planObjectives` → `servicePlans`; `dailyLogs` → `dailyNotes`; `logEntries` → `noteEntries`;
  - new `noteSettings` (+ `rev`, `effectiveFrom`), `noteHomeSettings`; shared (F) `agencySettings`, `settingsRevisions`, `residents.fundingAgencyKey`, `members.credentials`, the homes facility fields;
  - access kinds `notes_view`/`notes_export` + `period`;
  - the §9 retention line.
- §11 rows: the Dec 23 principle; the shared settings layer; the 14 defaults; **the signature-mode decision (§15.1)**; the §17 answers once given.

---

## 17. Questions for Baba (new decisions only; defaults in use)

1. **Where do notes live?** *Default: **a Notes view inside Residents that staff land on first, plus a Dash card during shifts; no new rail tab.***
2. **How far back can staff read and write notes?** *Default: **read the last 7 days, including other staff's notes for that resident; write up to 7 days back, labelled late. Admins: no limit.*** Both are settings.
3. **Can an admin review a day containing their own notes?** *Default: **yes; "another admin must review" is an option. The print marks a self-reviewed day.***

---

## 18. Files

- **Shared sub-step:**
  - built (F): `convex/lib/settings.ts`, `convex/lib/signatures.ts`, `convex/lib/agencyPresets.ts`, `convex/lib/agencyValidators.ts`, `convex/lib/agencies.ts`, `convex/lib/members.ts` (+ tests), `convex/agencySettings.ts`;
  - `convex/members.ts` (`setCredentials`), `convex/residents.ts` (`fundingAgencyKey`), `convex/homes.ts` (facility fields), `convex/schema.ts` (`agencySettings`, `settingsRevisions`);
  - UI: Settings → Organization → Funding agencies, resident Details, Team credentials, the home dialog.
- **11a:**
  - `convex/lib/noteForms.ts`, `convex/lib/noteSettings.ts`, `convex/lib/noteDay.ts` (+ tests);
  - `convex/noteSettings.ts`, `convex/servicePlans.ts` (+ tests);
  - `convex/residents.ts` (`markEnteredInError` and `moveOut` guards);
  - `convex/schema.ts`, `convex/lib/noteValidators.ts`, `convex/lib/audit.ts`, `convex/lib/errors.ts`;
  - `src/features/notes/**` (Plan tab, wizard, settings, shift editor).
- **11b:**
  - `convex/lib/noteMath.ts` (+ test);
  - `convex/dailyNotes.ts` (+ tests);
  - `convex/lib/notesHome.ts` (`onResidentMoved`, no import from `dailyNotes.ts`), `convex/residents.ts` (call it);
  - `convex/lib/residentAccess.ts` (kinds, newest-row grants), `convex/lib/residentValidators.ts`, `convex/schema.ts`, `convex/sentinel.test.ts`;
  - `src/features/notes/**` (list, sheets, board), `src/features/residents/**` (segmented control, `openNotes`, `view` params), the clock card, Dash cards, the URL test.
- **11c:**
  - `convex/dailyNotes.ts` (review, addenda, history, reports, `logExport`, `month`, `printDay`, `markPaperFiled`);
  - the retention scan;
  - `src/features/notes/**` (review panel, addendum and history sheets, reports, the print views).
- **GLOSSARY.md:** the "Daily notes" section.
