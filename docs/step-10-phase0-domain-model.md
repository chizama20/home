# Step 10: Phase 0 Domain Model
## Residents and launch readiness: face sheet, register, access log, documents, compliance due dates, session, launch checklist (operator exit designed, built Later)

**Inputs:** PLAN.md (all; especially §3 Step 10, §5, §6, §9, §11, §12 "Step 10"), `docs/step-10-phase0-research.md` (decisions 1–17 in §8, the §9 checklist), `docs/step-9-phase0-domain-model.md` and `docs/step-8-phase0-domain-model.md` (format), GLOSSARY.md, `convex/_generated/ai/guidelines.md` (file storage, HTTP endpoints, "do not read the wall clock in a query"), and the current code: `convex/schema.ts`, `lib/access.ts` (`orgQuery`/`adminMutation`, `getOwned`, `requireMember`), `lib/audit.ts`, `homes.ts` (`archive`), `members.ts`, `platform.ts`, `http.ts` (only `auth.addHttpRoutes`), `auth.ts`, `auth.config.ts`, `convex.config.ts`, `crons.ts`, `test.helpers.ts` (identity subject `userId|sessionId`), `eslint.config.*` (raw-builder restriction), `next.config.ts` (security headers, enforced minimal CSP + report-only full CSP, `poweredByHeader: false`), `src/app/robots.ts` (disallow all), `src/proxy.ts`, `node_modules/@convex-dev/auth/dist/server/types.d.ts` (`session.totalDurationMs`, `session.inactiveDurationMs`, `jwt.durationMs`; `getAuthSessionId` exported). Convex limits checked this session: HTTP action response "limited to 100 MiB", HTTP action memory 64 MiB, no request-size limit except multipart 20 MiB (docs.convex.dev/functions/http-actions, docs.convex.dev/production/state/limits).
**Status:** revised after senior-architect's pre-build review (APPROVE WITH CHANGES, Dec 22, 2026: MUST 1–10, every SHOULD and the nits applied). The review resolved the draft's three open questions (§16). **Every research default (decisions 1–17) is assumed**; Baba is answering in parallel and changes will be folded in. Nothing here is built. Items marked **(rec.)** are recommendations the review accepted. **Fake residents only until the Convex BAA is signed** (PLAN §6); 10a and 10b are built and click-tested on dev with invented people.

---

## 0. Order of work inside Step 10

Step 10 needs nothing from Steps 8b or 9 except shared files (`lib/audit.ts`, `schema.ts`, `eslint.config.*`) and the `homes.archive` guard, so 10a can be built in parallel with them (parallel pipeline rule) as long as each merge re-reads those files.

1. **10a Residents, face sheet, register, access log, session.** Works end to end on its own: an admin adds a resident (5 fields), fills the face sheet and contacts, moves them out, back in or to another home; staff open any current resident's face sheet read-only; every list and profile open is logged before data loads; admins see "Recent access" and the registers of every home, archived ones included; the Residents screens lock after 15 minutes idle; anyone idle for 12 hours is signed out.
   - backend:
     - `lib/residentRules.ts` (pure, with tests): name, date and text limits, `ageOn`, `validateStayDates`, the staff projections, `changedFields`;
     - `lib/residentAccess.ts`: `logAccess`, `requireListGrant`, `requireResidentGrant` (the view grant, §6);
     - tables `residents`, `residentStays`, `residentContacts`, `residentAccessLog`;
     - `residents.openList`, `list`, `register`, `openProfile`, `faceSheet`, `details`, `create`, `updateFaceSheet`, `updateDetails`, `moveOut`, `moveIn`, `moveToHome`, `markEnteredInError`;
     - `residentContacts.add`, `update`, `remove`;
     - `residentAccess.forResident`, `forOrg` (admin, paged);
     - `homes.archive` refuses while current residents live there;
     - `convex/auth.ts`: `session: { inactiveDurationMs: 12 h, totalDurationMs: 7 days }` (§9);
     - the privacy guards that must ship with the first resident field (§10: sentinel test, error-message rule, ESLint bans on `convex/nextjs` and `convex/browser` in `src/`, the no-`"use server"` / no-`route.ts` test, the URL test).
   - UI:
     - Residents page (list for the switcher's home, "Living here" / "Moved out" for admins, archived homes' registers behind ⋯), the add dialog, the profile panel/sheet (Need to know card, Contacts, admin tabs Details and Access), move out / move in / move to another home dialogs;
     - `useResidentGrant` (§6.3);
     - the app-wide idle tracker (12 h sign-out) and the reusable `IdleGate` ("Are you Jane D.?") over the Residents section (§9), built to be reused by Step 11.
2. **10b Documents, compliance due dates, weights.** An admin uploads a scanned form (type + date signed), sees what is due soon or overdue per resident and per home, records monthly weights, and walks a consultant through the record checklist; staff see the documents marked "Staff can view" (the DNR order by default).
   - backend:
     - `lib/residentCompliance.ts` (pure, shared with the UI, with tests): due dates, states, the record checklist;
     - tables `residentDocuments`, `residentWeights` (no stored compliance summary: computed at read time, §5.4);
     - `residentDocuments.generateUploadUrl`, `create` (with "replaces"), `void`, `setStaffCanView`;
     - `residentWeights.add`, `void`;
     - `residents.complianceInputs` (admin, list grant) and `residents.dueDatesForHome` (Dash: dates only, no ids, no names, no grant, §5.4);
     - **the authenticated file route**: `POST /resident-files` (+ `OPTIONS`) in `convex/http.ts`, `internal.residentFiles.authorize`, the magic-byte check (§5.3). **No `ctx.storage.getUrl` anywhere in resident code.**
     - `internal.residentFiles.cleanupOrphanUploads` (daily cron);
     - `faceSheet` returns the staff-visible documents; `details` returns all.
   - web config: the CSP gains the Convex site origin in `connect-src` and `frame-src blob:` (report-only and, once 10c enforces it, enforced).
   - UI:
     - Documents tab (grouped by type, newest first, "2 earlier" collapsed), upload sheet (type → date → file, "Take photo" on phones), Replace ("Newer version" / "Wrong file"), the in-app viewer (§5.3), Remove, "Staff can view";
     - Record checklist tab; "2 forms due" badges on the admin list; the "Forms due" card on admin Dash;
     - "Add weight" on the Details tab.
3. **10c Launch hardening.** Everything between "works on dev with fake people" and "Precious AFC types in real residents".
   - **Already done** (in the tree): security headers in `next.config.ts` (HSTS, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, enforced `frame-ancestors`/`object-src`/`base-uri`/`form-action`), `poweredByHeader: false`, `src/app/robots.ts`.
   - code:
     - **enforce the full CSP**: either nonces through `src/proxy.ts` (per-request nonce, `'strict-dynamic'`; costs dynamic rendering on every page), or keep `'unsafe-inline'` for scripts and record why in `next.config.ts` and PLAN §11 (no third-party scripts, no user HTML rendered anywhere, XSS surface is React-escaped text). Decide in the 10c review, then move the report-only policy into `Content-Security-Policy` after a clean click-through;
     - `Cache-Control: no-store` on app pages;
     - print record (in-app print view, no new route), register CSV, access-log CSV (§5.6);
     - final security pass (convex-authz, convex-launch-readiness, senior-architect), password rules, rate limits.
   - ops and legal: the launch checklist (§12), done by Baba and the lawyer, tracked in PLAN §0.
4. **Later: operator exit** (§8) and the "Download all documents (ZIP)" with `fflate`. Built when an operator gives notice, or before a second org signs up, whichever comes first. Until then a leaving operator's export is the per-document downloads, print records and CSVs, and deletion is a reviewed one-off.

Each part ends green, reviewed and click-tested.

**Why this split.** 10a is the part every staff member uses (who lives here, DNR, allergies, who to call) and carries what must exist before any resident data at all: projections, the access log and the session rules. 10b adds the only new infrastructure (file storage served through an HTTP action) and the admin-only compliance views; it is pure addition to 10a (new tables, no field changes). 10c is mostly configuration and paperwork. The operator exit is the most dangerous code in the app and nobody needs it on day one, so it waits for a real need with its design ready.

---

## 1. The model in one picture

```
Org ──< Home ──< Resident (current home; status current | moved_out | entered_in_error)
                    │  face sheet: names, DOB, room, DNR status, allergies, diet, mobility
                    │  details (admin): MHWIN ID, service type, insurance type(s), identity extras
                    ├──< Stay (home, admittedOn, emergency?, dischargedOn?, where to?)   ← the per-home Register
                    ├──< Contact (role, name, phones; email/address admin-only; removedAt?)
                    ├──< ResidentDocument (type, completedOn, file, staffCanView, voidedAt?)   (10b)
                    └──< Weight (measuredOn, pounds, voidedAt?)                                (10b)

Compliance due dates = pure f(current stay, newest document per type, last weight, today)   (never stored)

Member ──< AccessLogRow (kind list | profile | document_view | document_download | export,
                         sessionId, homeId?, residentId?, documentId?)   ← also the view grant
```

- **One resident record for life in the org.** Moving out, moving back in and moving to another home add Stays; nothing is deleted while the org is a customer (R 400.691(3): two years after discharge; the register "as long as the facility is licensed", research §1.2, §1.5).
- **The Register is derived:** a home's register is its Stays, newest admission first, with the resident's name, DOB and the stay's dates and "where to". Archived homes keep theirs (admins only).
- **Staff see a face sheet; admins see the record.** Separate functions, each with its own return validator (§5.1), never one shape with fields blanked.
- **Every list and profile open writes an access-log row before the data can load** (the view grant, §6). Document bytes leave Convex only through an HTTP action that logs first (§5.3).
- **Calendar dates are strings** (`"YYYY-MM-DD"`): DOB, admission, discharge, form dates, weigh dates. Never instants, never UTC days (PLAN §6). "Today" for a resident is the home-local date of their current home.
- **No SSN, no insurance member IDs, no photos, no medications, no free-text notes** (decisions 6, 7, 9).

---

## 2. Helpers

### 2.1 `lib/residentRules.ts` (new, pure, shared with the UI)

| Export | Meaning |
|---|---|
| `NAME_MAX = 50` | first, last and preferred names, trimmed, 1–50 |
| `SHORT_TEXT_MAX = 200` | allergies, diet, mobility, where to, contact organisation and address, identity extras: face-sheet sized on purpose (research §6.2) |
| `ROOM_MAX = 20`, `MHWIN_ID_MAX = 20` | `mhwinId`: letters, digits and hyphens only (an identifier, never a sentence) |
| `PHONE_MAX = 30` | digits, spaces, `+ ( ) - .` and `x`/`ext`; stored as typed; `telHref(phone)` builds the `tel:` link |
| `MAX_RESIDENTS_PER_ORG = 500` | a size bound (Precious AFC ≤ 18); create refuses past it ("Contact support") |
| `MAX_CONTACTS = 20`, `MAX_STAYS = 50` | per resident |
| `isCalendarDate(s)` | `YYYY-MM-DD` and a real date (Feb 29 only in leap years) |
| `ageOn(dob, today)` | whole years; the list shows the age, never the DOB |
| `validateDob(dob, today)` | real, not after today, at most 120 years ago |
| `validateStayDates({ dob, admittedOn, dischargedOn?, today, previousStays })` | `dob ≤ admittedOn ≤ today`; `admittedOn ≤ dischargedOn ≤ today`; a new stay starts on or after the previous stay's `dischargedOn` (no overlap; a same-day move is fine) |
| `toStaffListRow`, `toStaffFaceSheet` | **explicit picks only** (never a spread): §5.1's staff fields |
| `changedFields(before, after, keys)` | names of changed fields: the only thing audit rows say about a resident's data (§10) |
| `displayName({ firstName, lastName, preferredName })` | "Mary (Maggie) Jones"; the list uses preferred name + last name |

### 2.2 `lib/residentCompliance.ts` (new in 10b, pure, shared with the UI)

Inputs are calendar-date strings plus a `today` the **client** computes in the resident's home zone (queries never read the clock; they return dates and the UI derives states).

| Export | Meaning |
|---|---|
| `type ComplianceKind = "assessmentPlan" \| "careAgreement" \| "healthAppraisal" \| "weight"` | the four clocks (research §1.3) |
| `ANNUAL_KINDS` | the first three, each due 1 year after it was completed |
| `PRE_ADMISSION_WINDOW_DAYS` | **one constant per form type**: `healthAppraisal: 90` (R 400.685(10): "within the 90-day period before admission"); `assessmentPlan: 30`, `careAgreement: 30` (conservative: both are signed at admission; 30 days covers paperwork lead time). A form completed this many days or fewer before the current stay's admission counts for that stay. Confirm with the consultant (§16) |
| `EMERGENCY_GRACE_DAYS` | `assessmentPlan: 7`, `healthAppraisal: 30`, `careAgreement: 0` (R 400.685(5), (10)) |
| `DUE_SOON_DAYS` | 30 for the annual forms; for weight, the last 7 days of the month |
| `addYears(date, 1)` | Feb 29 → Feb 28 the next year |
| `dueDate(kind, { stay, latest })` | §2.2.1 |
| `complianceState(kind, input, today)` | `{ state: "ok" \| "dueSoon" \| "overdue" \| "missing", dueOn, lastOn }`; `missing` = nothing counts for the current stay yet (overdue once `dueOn` has passed) |
| `formsDue(inputs, today)` | the count for "2 forms due" (`dueSoon`, `overdue`, `missing`) |
| `recordChecklist(record, today)` | §4.3. **Not built yet** (10b backend, Dec 23): pending a scope call on whether it ships with 10b's Checklist tab |
| `describeDue(state)` | "Due Mar 3" / "Overdue since Jan 12" / "Missing: due at move-in (Jan 5)" / "Weighed Dec 3" |

#### 2.2.1 Due dates

- **Which admission a clock runs from** (10b review M1, PLAN §11). `stay` = the current (open) stay; `firstAdmission` = the most recent `move_in` stay (the same stay unless they moved between homes since). The assessment plan and care agreement run from `stay`; the health care appraisal (window and emergency grace) and the weight run from `firstAdmission`.
- **Annual forms.** `admission` = `stay` or `firstAdmission` as above; `latest` = the newest non-voided document of that type.
  - `latest` **counts** when `latest.completedOn ≥ admission.admittedOn − PRE_ADMISSION_WINDOW_DAYS[kind]`.
  - Counts → `dueOn = addYears(latest.completedOn, 1)`.
  - Doesn't count, or none → `dueOn = admission.admittedOn` (+ `EMERGENCY_GRACE_DAYS[kind]` for an emergency admission); state `missing`.
- **Moving to another home starts a new stay and restarts the assessment plan and care agreement only** (each home's own paperwork, PLAN §11): one completed before the new stay's window shows "Missing: due at move-in" for the new home. The appraisal and the weight carry over: a 6-month-old appraisal still counts, and a month missed at the old home is still overdue. **A readmission** (`moveIn`, a new `move_in` stay) restarts all four.
- **Weight (monthly, R 400.691(1)(g)).** Calendar months in the home's zone, from the month of `firstAdmission`.
  - A weight this month → `ok` ("Weighed Dec 3").
  - None this month → `dueOn` = the month's last day; `dueSoon` in its last 7 days, otherwise a quiet "Due by Dec 31" (no badge).
  - The previous month (since admission) ended with none → `overdue` ("No weight for November").
- **Moved-out residents have no due dates.**
- **Due-date overrides** ("the agency wants this reviewed sooner") → Later.

---

## 3. Schema changes

The PLAN §6 placeholder row for `residents` is replaced (the coordinator edits PLAN; row text in the report). Every table has an `orgId`-first index (PLAN §6).

### 3.1 `residents` (new, 10a)

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | |
| homeId | Id<homes> | the current home; for a moved-out resident, the last one |
| status | `"current" \| "moved_out" \| "entered_in_error"` | §4.1 |
| firstName, lastName | string | 1–50 |
| preferredName? | string | ≤ 50 |
| dob | string | calendar date |
| room? | string | ≤ 20 |
| dnrStatus | `"not_recorded" \| "dnr" \| "no_dnr"` | starts `not_recorded`; **the face sheet's most prominent fact** (R 400.689: "immediately accessible", "inform all staff") |
| allergyStatus | `"not_recorded" \| "none_known" \| "has_allergies"` | |
| allergies? | string | ≤ 200; required when `has_allergies`, cleared otherwise |
| diet?, mobility? | string | ≤ 200 each |
| mhwinId? | string | ≤ 20; **admin only** (PLAN §11 Oct 23) |
| serviceType? | `"IDD" \| "AMI"` | admin only; Step 11 reads it |
| insuranceTypes? | array (≤ 5) of `"medicaid" \| "medicare" \| "private" \| "va" \| "other"` | admin only; **type only, never a member or ID number** |
| details? | object | admin only: `maritalStatus?` (`single`/`married`/`divorced`/`widowed`/`other`), `veteran?: boolean`, `genderIdentity?` (≤ 50), `formerAddress?` (≤ 200), `religiousPreference?` (≤ 100), `funeralArrangements?` (≤ 200): the R 400.691(1)(a) extras behind "More details" |
| createdBy | Id<members> | |
| updatedAt | number | |

Indexes:

| Index | Serves |
|---|---|
| `by_homeId_and_status_and_lastName` | one home's list (`eq(home).eq("current")`, ≤ 200, by last name); `homes.archive`'s "any current resident?" (`.first()`) |
| `by_orgId_and_status` | the org cap; also serves `by_orgId` |
| `by_orgId_and_dob` | the duplicate check on create |

**Not here, on purpose:** SSN, insurance member IDs, bank or funds data, photos, medications, diagnoses, free-text notes, a stored compliance summary.

### 3.2 `residentStays` (new, 10a): the register

| Field | Type | Notes |
|---|---|---|
| orgId, residentId, homeId | ids | |
| admittedOn | string | calendar date (home-local) |
| admission | `"move_in" \| "transfer_in"` | `transfer_in` = from another home of the org |
| emergency? | `true` | an emergency admission (More options): shifts the first due dates |
| dischargedOn? | string | unset = the current stay |
| discharge? | `"moved_out" \| "transfer_out"` | |
| dischargeTo? | string | ≤ 200, "where to, if known" (R 400.615); admin only |
| dischargeReason? | `"moved_elsewhere" \| "hospital_or_nursing" \| "deceased" \| "other"` | optional, More options |
| createdBy, closedBy? | Id<members> | |

Invariants: a resident's stays never overlap; **exactly one open stay while `current`**, none otherwise; the open stay's `homeId` equals `residents.homeId`.

Indexes: `by_residentId_and_admittedOn` (history; the open stay is the last), `by_homeId_and_admittedOn` (the home's register, newest first, paged), `by_orgId`.

**Why stays, not resident fields.** The register is per home and lists everyone who ever lived there, including people who moved to another home of the org: one row per stay. It is also FHIR's `EpisodeOfCare` (PLAN §9).

### 3.3 `residentContacts` (new, 10a)

| Field | Type | Notes |
|---|---|---|
| orgId, residentId | ids | |
| role | `"guardian" \| "representative" \| "family" \| "case_manager" \| "placing_agency" \| "physician" \| "hospital" \| "pharmacy" \| "other"` | |
| name | string | 1–80 (a person or a place) |
| organization? | string | ≤ 80 |
| phone?, altPhone? | string | ≤ 30 |
| email? | string | admin only |
| address? | string | ≤ 200, admin only |
| isEmergency | boolean | sorts first, red Call button |
| sortOrder | number | |
| removedAt?, removedBy? | | **soft remove**: audit rows can't hold the contact's values (§10), so a hard delete would lose it |

Indexes: `by_residentId_and_removedAt` (`eq("removedAt", undefined)`, ≤ 20), `by_orgId`.

### 3.4 `residentDocuments` (new, 10b)

| Field | Type | Notes |
|---|---|---|
| orgId, residentId | ids | |
| homeId | Id<homes> | the resident's home at upload |
| type | `"assessmentPlan" \| "careAgreement" \| "healthAppraisal" \| "dischargeNotice" \| "dnrOrder" \| "advanceDirective" \| "other"` | `dnrOrder` = the signed DNR order; `advanceDirective` = a living will or patient advocate designation |
| title? | string | ≤ 80, required for `other`; hint "A short name. Don't type medical details." |
| completedOn | string | "Date signed or completed"; `dob ≤ completedOn ≤ today` |
| storageId | Id<_storage> | **never returned by any query** |
| contentType | `"application/pdf" \| "image/jpeg" \| "image/png"` | checked against the allow-list at create, and against the file's magic bytes when served |
| size | number | bytes, ≤ `MAX_FILE_BYTES = 15 MiB` |
| staffCanView | boolean | default **true only for `dnrOrder`** (resolved), false for every other type |
| replacesId? | Id<residentDocuments> | the document this one replaced as a newer version |
| uploadedBy | Id<members> | `_creationTime` is when |
| voidedAt?, voidedBy?, voidReason? | | `"wrong_file" \| "wrong_resident" \| "duplicate" \| "other"`; the file is kept |

- **The original file name is not stored** (it often contains the resident's name). Downloads are named from type and date: `care-agreement-2026-12-01.pdf`.
- **One file per document.** Multi-page forms go in as one PDF from the phone's built-in scanner; the upload sheet says so. Multi-image documents → Later.
- **Replace** asks **"Newer version"** (the old one stays, listed under "earlier") or **"Wrong file"** (the old one is voided `wrong_file` in the same mutation). Either way the new document **inherits `staffCanView`** and records `replacesId`.
- **Remove = void** with a reason: hidden from lists and staff, file kept, visible to admins under More options "Show removed". Nothing is deleted while the org is a customer.

Indexes:

| Index | Serves |
|---|---|
| `by_residentId_and_type_and_voidedAt_and_completedOn` | the newest non-voided document per type (`.order("desc").first()`), read-time compliance |
| `by_residentId_and_staffCanView_and_voidedAt` | the staff face sheet's documents (`eq(true).eq(undefined)`) without reading admin-only rows |
| `by_residentId` | the Documents tab (≤ 300, grouped in code) |
| `by_storageId` | orphan cleanup; double-submit check |
| `by_orgId` | |

### 3.5 `residentWeights` (new, 10b)

| Field | Type | Notes |
|---|---|---|
| orgId, residentId | ids | |
| measuredOn | string | first stay's `admittedOn ≤ measuredOn ≤ today` |
| pounds | number | 50.0–700.0, rounded to 0.1 |
| recordedBy | Id<members> | |
| voidedAt?, voidedBy? | | a mistyped weight is voided, not edited |

Indexes: `by_residentId_and_voidedAt_and_measuredOn` (the latest 24 in `details`; the last weight for compliance), `by_orgId`. Paging older weights → Later.

### 3.6 `residentAccessLog` (new, 10a): who viewed

| Field | Type | Notes |
|---|---|---|
| orgId | Id<orgs> | |
| memberId | Id<members> | who |
| sessionId | Id<authSessions> | the Convex Auth session (`getAuthSessionId`): the grant key (§6) and forensic value |
| kind | `"list" \| "profile" \| "document_view" \| "document_download" \| "export"` | |
| homeId? | Id<homes> | the list's home, or the resident's home at the time; unset for org-wide exports |
| residentId? | Id<residents> | unset for `list` and org-wide exports |
| documentId? | Id<residentDocuments> | the document kinds |

`_creationTime` is "when". Append-only; nothing patches or deletes a row except the 6-year retention purge (Later) and the operator exit (Later).

Indexes:

| Index | Serves |
|---|---|
| `by_sessionId_and_kind_and_residentId` | **the profile grant**: `eq(session).eq("profile").eq(resident).first()`, then `memberId` checked in code |
| `by_sessionId_and_kind_and_homeId` | **the list grant**: `eq(session).eq("list").eq(home).first()`, `memberId` checked in code |
| `by_residentId` | "Recent access" on a profile, newest first, paged |
| `by_orgId` | the org-wide log, newest first, paged |
| `by_memberId` | the org-wide log filtered to one person, paged |

**Why its own table, not `auditLog`.** Views are not org-data mutations, they are far more frequent, and they need per-resident and per-session indexes `auditLog` doesn't have.

### 3.7 `homes.archive` and `members`

- `homes.archive` also refuses while the home has a current resident (`by_homeId_and_status_and_lastName` `eq("current").first()`) → `CONFLICT` "Move this home's residents first." (as with future shifts, PLAN §11).
- `members`: nothing. Deactivation ends access at once through `requireMember`, including the file route.

### 3.8 Audit (`AuditAction` additions)

`residents.create`, `residents.updateFaceSheet`, `residents.updateDetails`, `residents.moveOut`, `residents.moveIn`, `residents.moveToHome`, `residents.markEnteredInError`, `residentContacts.add`, `residentContacts.update`, `residentContacts.remove`, `residentDocuments.create`, `residentDocuments.void`, `residentDocuments.setStaffCanView`, `residentWeights.add`, `residentWeights.void` (10b), `residents.exportRegister`, `residentAccess.export` (10c).

**`before`/`after` never hold a resident's data** (§10): ids, `changed: string[]` (field names), record statuses (`status: "moved_out"`), document `type`, counts. Never names, dates, DNR or allergy values, contact details, weights or `dischargeTo`.

---

## 4. State machines

### 4.1 A resident

```
(new) ──create (admin)──→ current   (stay 1 opens: move_in)
current ──moveToHome (admin)──→ current   (stay n closes transfer_out; stay n+1 opens transfer_in, same date)
current ──moveOut (admin)──→ moved_out   (open stay closes moved_out)
moved_out ──moveIn (admin, "Move back in")──→ current   (a new stay, any active home)
current | moved_out ──markEnteredInError (admin; no documents, no weights, one stay)──→ entered_in_error
```

- **Never deleted** while the org is a customer. `entered_in_error` (wrong person, duplicate) is terminal: hidden from the list, registers, counts and staff; kept with its audit rows; shown under More options "Show entries made in error". No time limit (the review dropped the 30 days): the three conditions are enough.
- Staff see only `current` residents of active homes; any other staff read → `NOT_FOUND`.
- **No scheduled moves.** Move dates are today or past; a future move is entered on the day.

### 4.2 A document (10b)

```
(upload) ──create──→ active ──void (reason)──→ voided (terminal; file kept)
active ──Replace "Newer version"──→ active (+ a newer active one)
active ──Replace "Wrong file"──→ voided wrong_file (+ the new one, same mutation)
active ──setStaffCanView──→ active
```

### 4.3 The record checklist (10b, derived)

| Line | ✓ when | ⚠ / ✗ |
|---|---|---|
| Name, date of birth, move-in date | always | |
| Designated representative or guardian | a contact with that role | ✗ "Add a representative" |
| Placing agency / case manager | either role | ⚠ "Add if the resident has one" |
| Doctor and hospital | a `physician` and a `hospital` contact | ✗ per missing one |
| Insurance type | non-empty | ✗ |
| DNR | `dnrStatus ≠ not_recorded`; when `dnr`, a `dnrOrder` document exists | ✗ "DNR status not recorded" / ⚠ "Upload the DNR order" |
| Assessment plan, care agreement, health care appraisal | `ok` | ⚠ due soon / ✗ overdue or missing |
| Weight | `ok` | ⚠ / ✗ |
| Discharge notice | moved-out residents: a `dischargeNotice` document | ⚠ |

Below it, greyed, **"Kept outside Home"**: Social Security number, medication record, funds and valuables, incident reports, grievances.

---

## 5. Function specs (summary)

**Common rules.** Access wrappers everywhere; resident ids through `getOwned` (`NOT_FOUND` across orgs, ADR 0001). Mutations derive "today" from `Date.now()` in the relevant home's zone. Queries take no clock argument: they return dates, and the UI derives ages and due states. **Every resident-scoped query requires its grant** (§6); missing → `FORBIDDEN` "Open the resident again", which the UI never hits because `useResidentGrant` opens first.

### 5.1 Lists and profiles (10a)

- `residents.openList` (orgMutation `{ homeId }`) → `null`. Staff: the home is active; **admins: any home of the org, archived included** (archived registers). Writes a `list` row unless one exists for (session, home) with this member.
- `residents.list` (orgQuery `{ homeId }`; list grant) → current residents of the home by last name, `.take(201)`: `[{ residentId, firstName, lastName, preferredName, dob, room, dnrStatus, allergyStatus }]`, the same staff-safe rows for every caller (`toStaffListRow`); `truncated`.
- `residents.register` (adminQuery `{ homeId, paginationOpts }`; list grant; active or archived home) → the home's stays, newest admission first: `{ stayId, residentId, name, dob, admittedOn, admission, dischargedOn, discharge, dischargeTo, status }`. Excludes `entered_in_error` (More options shows them).
- `residents.openProfile` (orgMutation `{ residentId }`) → `null`. Staff: resident `current` at an active home, else `NOT_FOUND`. Writes a `profile` row **on every call**.
- `residents.faceSheet` (orgQuery `{ residentId }`; profile grant) → **the staff projection, used by admins too** for the top of the profile:
  ```
  { residentId, firstName, lastName, preferredName, dob, room, homeId, homeName, status,
    dnrStatus, allergyStatus, allergies, diet, mobility,
    contacts: [{ contactId, role, name, organization, phone, altPhone, isEmergency }],   // ≤ 20
    documents: [{ documentId, type, title, completedOn, contentType }],                // 10b: staffCanView, not voided; the newest 50 uploads, always including the newest DNR order
    documentsTruncated }                                                                // 10b: more staff documents exist
  ```
- `residents.details` (adminQuery `{ residentId }`; profile grant) → `mhwinId`, `serviceType`, `insuranceTypes`, `details`, contact `email`/`address`, stays (≤ 50), all documents with `staffCanView` and uploader name (10b; voided with More options), the last 24 weights (10b), and the compliance inputs (§5.4).

**Why separate queries.** One return validator each; staff can't reach `details` or the admin summaries at all (`FORBIDDEN` from the wrapper), and an admin field added later can't leak to staff by accident.

### 5.2 Writes (10a)

- `residents.create` (adminMutation `{ homeId, firstName, lastName, dob, admittedOn, preferredName?, room?, mhwinId?, serviceType?, emergency?, allowDuplicate? }`) → `{ residentId }`.
  - Home active; fields validated; `validateStayDates` in that home's zone.
  - **Duplicate check:** `by_orgId_and_dob` `eq(dob)` + same first and last name (case-insensitive, trimmed), any status except `entered_in_error` → unless `allowDuplicate`, `CONFLICT` with field `duplicate` and `{ residentId, status, homeName }` in the error data (never the name). The dialog offers "Open their record", "**Move back in** instead" (moved-out match) and "Add anyway".
  - Org cap; insert (`dnrStatus`/`allergyStatus` `not_recorded`) and stay 1 (`move_in`); audit `{ residentId, homeId }`.
- `residents.updateFaceSheet` (adminMutation; optional fields, `null` clears) → resident `current` or `moved_out`; no change → no write; audit `changed`.
- `residents.updateDetails` (adminMutation `{ residentId, mhwinId?, serviceType?, insuranceTypes?, details? }`) → same pattern.
- `residents.moveOut` (adminMutation `{ residentId, dischargedOn, dischargeTo?, dischargeReason? }`) → `current`; dates; closes the open stay; status `moved_out`; audit. The dialog: "Keep the 30-day discharge notice in the record (Documents)." (R 400.687(4)).
- `residents.moveIn` (adminMutation `{ residentId, homeId, admittedOn, emergency? }`) → `moved_out`; active home; `admittedOn ≥` the last `dischargedOn`; opens a stay, patches `homeId`, status `current`; audit.
- `residents.moveToHome` (adminMutation `{ residentId, homeId, movedOn }`) → `current`, another active home; `movedOn` between the open stay's `admittedOn` and today in the **new** home's zone; closes `transfer_out` and opens `transfer_in` on `movedOn`; patches `homeId`; audit `{ residentId, fromHomeId, toHomeId }`.
- `residents.markEnteredInError` (adminMutation `{ residentId }`) → one stay, no documents, no weights; closes the stay on its admission date; status `entered_in_error`; audit. Else `CONFLICT` "This resident has records. Move them out instead."
- `residentContacts.add` / `update` / `remove` (adminMutation) → resident not `entered_in_error`; ≤ 20; `remove` sets `removedAt`; audit `{ residentId, contactId, role, changed }`.

### 5.3 Documents and the file route (10b)

**Upload (the Convex upload-URL pattern):**
1. `residentDocuments.generateUploadUrl` (adminMutation `{ residentId }`) → `{ uploadUrl }`; resident not `entered_in_error`; rate limit `residentUpload` 60/hour per member.
2. The browser POSTs the file to `uploadUrl` → `{ storageId }`. The UI pre-checks size and type (feedback only).
3. `residentDocuments.create` (adminMutation `{ residentId, storageId, type, completedOn, title?, staffCanView?, replaces?: { documentId, how: "newer" | "wrongFile" } }`) → `{ documentId }`:
   - `ctx.db.system.get("_storage", storageId)` (never `getMetadata`): missing → `VALIDATION`; `size > 15 MiB` (or empty) or `contentType` outside the allow-list → `VALIDATION` "Use a PDF, JPG or PNG under 15 MB." (field `file`). **The refused file is not deleted here:** a throwing mutation rolls back its own writes, `ctx.storage.delete` included, so delete-then-throw deletes nothing. The file has no `residentDocuments` row, so the daily orphan cleanup (§11.15) deletes it within 2–48 hours;
   - uploaded more than an hour ago (`_storage._creationTime`) → `VALIDATION` "Upload the file again" (field `file`): a storage id isn't bound to an org or member, so an old one can't be replayed (binding through an upload HTTP action → PLAN §12, before a second org);
   - `by_storageId` `.first()` exists → `CONFLICT` (double submit);
   - `replaces`: the document belongs to this resident and isn't voided; `newer` requires the same `type` (`VALIDATION`, field `documentType`), `wrongFile` may change it; `staffCanView` inherited from it (the argument is ignored); `wrongFile` voids it (`wrong_file`) in the same mutation;
   - otherwise `staffCanView` defaults per type (`dnrOrder` true, the rest false);
   - insert; audit `{ residentId, documentId, type, replacesId? }`.

**Serving: `POST /resident-files`** (`convex/http.ts`). **Never `ctx.storage.getUrl`**: a storage URL is readable by anyone who has it, forever (research §5.4).
1. **CORS.** `OPTIONS /resident-files` answers the preflight (204 for the app's origin; 403 with no CORS headers otherwise, no `Origin` included). A POST with any other `Origin` is refused 403 before the body, identity or file is read. A request with no `Origin` (not a browser) isn't refused by this step. Allowed origin = the origin of `SITE_URL` (`new URL(env.SITE_URL).origin`, so a trailing slash doesn't matter) (dev's `SITE_URL` is `http://localhost:3000`, so localhost works on dev and never on prod; never `*`). Headers: `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: POST, OPTIONS`, `Access-Control-Allow-Headers: Authorization, Content-Type`, `Vary: Origin`.
2. **Body** narrowed from `unknown`: `{ orgId: string, documentId: string, disposition: "inline" | "attachment" }`; else 400. Ids travel in the body, not the path.
3. `ctx.runMutation(internal.residentFiles.authorize, …)`. The caller's identity (`Authorization: Bearer <Convex Auth JWT>`, from `useAuthToken()`) propagates to the mutation, which:
   - `requireMember(ctx, orgId)`;
   - loads the document: other org, voided, missing → not found; staff: the resident must be `current` at an active home and `staffCanView` true, and `disposition` must be `"inline"` (**downloads are admin-only**, Baba's default, 10b UI review), else not found (staff can't learn a hidden document exists). Every staff refusal returns before the rate limit and the access row: no token spent, nothing logged;
   - rate limit `residentFileFetch` 600/hour per member;
   - **writes the access row** (`document_view` / `document_download`) before any byte leaves;
   - returns `{ storageId, contentType, filename }`.
4. `ctx.storage.get(storageId)` → `Blob`; missing → 404. **Magic-byte check** on `blob.slice(0, 8)`: `application/pdf` must start `%PDF-` (`25 50 44 46 2D`), `image/jpeg` `FF D8 FF`, `image/png` `89 50 4E 47`. Mismatch → 415 (logged with ids only, no content). The UI shows 415 as "This file is damaged. Upload it again." The access row was already written (the read was authorised); no bytes are sent.
5. **Status mapping** (codes, never detail): 400 bad body · 401 `UNAUTHENTICATED` · 404 `FORBIDDEN`, `NOT_FOUND`, `ORG_INACTIVE` (so membership can't be probed) · 415 magic mismatch · 429 `RATE_LIMITED` · 500 anything else, body empty.
6. Response headers: `Content-Type` = the stored allow-listed type, `Content-Disposition: inline|attachment; filename="care-agreement-2026-12-01.pdf"`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Referrer-Policy: no-referrer`.

Notes:
- `convex/residentFiles.ts` (`internalMutation`s) and `http.ts` join the ESLint raw-builder allow-list, as `inviteLinks.ts` did; the allow-list entries carry a comment saying why.
- Response size: 15 MiB is well under the HTTP action limits (response "limited to 100 MiB", 64 MiB memory; checked this session).

**The viewer (UI).**
- `fetch` with the bearer header; **on 401, force a token refresh and retry once** (the 1-hour JWT can expire between screen load and tap); other statuses → "This document can't be opened."
- **Build the Blob yourself with an allow-listed type**: `new Blob([await res.arrayBuffer()], { type })`, where `type` comes from the document row in `faceSheet`/`details` and must be one of the three allowed types (never the response's `Content-Type`). Then `URL.createObjectURL`.
- **Images only in `<img>`**. **Only `application/pdf` goes into an `<iframe>`** (desktop, in the profile panel) **or a new tab** (phones: iOS renders in-frame PDFs poorly; the window is opened synchronously on tap, then pointed at the Blob URL, for popup blockers). Blob URLs are revoked on close and on the idle lock.
- **Threat note (corrected).** A `blob:` URL takes the **app's** origin, not Convex's, so a Blob of HTML or SVG opened in a frame or tab would run as the app and could read the auth tokens in localStorage. That is why the type is allow-listed when the Blob is built, images never reach a frame, PDFs reach the browser's PDF viewer only, and the server refuses files whose bytes don't match their type. The serving headers (nosniff, sandbox CSP) protect direct responses, not Blobs.
- "Download" (admins only; staff see no Download button, and the route refuses them 404) uses `disposition: "attachment"` and saves the Blob with the generated filename.

- `residentDocuments.voidDocument` (adminMutation `{ documentId, reason }`; `void` is a reserved word, so the export can't be named `void`; the audit action stays `residentDocuments.void`) → audit `{ residentId, documentId, type, reason }`. "Wrong resident" adds: "Upload it to the right resident too."
- `residentDocuments.setStaffCanView` (adminMutation `{ documentId, staffCanView }`) → audit.

### 5.4 Compliance and weights (10b): computed at read time

- **Nothing is stored.** For one resident the inputs are 5 indexed `.first()` reads: the newest non-voided document of each annual type (3), the newest non-voided weight (1), and the open stay (1). `details` returns them; the UI runs `complianceState` with today.
- `residents.complianceInputs` (adminQuery `{ homeId }`; list grant) → `[{ residentId, stay: { admittedOn, emergency }, firstAdmission: { admittedOn, emergency }, assessmentPlanOn, careAgreementOn, healthAppraisalOn, lastWeighedOn }]` for the home's current residents (≤ 200 × 5 reads); the admin list merges it by id for "2 forms due".
- `residents.dueDatesForHome` (adminQuery `{ homeId }`; **no grant**) → the same inputs **without `residentId` or any name**, shuffled into a stable order by date: the admin Dash card computes "3 forms due at Merritt" from it. A named exception to invariant 1 (§7.2): dates without identities, for a count.
- `residentWeights.add` (adminMutation `{ residentId, measuredOn, pounds }`) → resident `current`; validation; audit `{ residentId, weightId }`.
- `residentWeights.voidWeight` (adminMutation `{ weightId }`; audit action `residentWeights.void`) → audit.

**Why not a stored summary.** It needed a writer called from five places and an invariant to keep true, for a list of at most a few dozen residents per home. Five reads per resident is cheap at this size, and stays correct by construction.

### 5.5 Access log (10a)

- `residentAccess.forResident` (adminQuery `{ residentId, paginationOpts }`; profile grant) → `{ at, memberName, role, kind, documentType }`, newest first: "Viewed by Jane D. · Today 2:14 PM", "Downloaded the care agreement · Ann K. · Dec 20".
- `residentAccess.forOrg` (adminQuery `{ paginationOpts, memberId? }`; **no grant**) → `{ at, memberName, kind, residentName, homeName }`. Residents → ⋯ → "Access log". **A named exception to invariant 1** (§7.2): it shows resident names next to who looked, no face-sheet data, admins only. Reading it is not logged.
- Staff can't see either.

### 5.6 Exports and print (10c)

- **Print record** (admin): an in-app print view of one resident (face sheet, contacts, details, stays, document list, last 12 weights, checklist) rendered inside the profile panel with `print:` styles; `window.print()` → "Save as PDF". **No new route, no id in the URL, and `document.title` stays "Residents · Home"** while printing (browsers put the title in the PDF's header and default filename). Logged first via `residents.logExport({ residentId })` (an `export` row). Covers R 400.687(10) and the emergency binder.
- `residents.exportRegister` (adminMutation `{ homeId: Id<homes> | null }`, active or archived home) → `{ filename, csv }`: name, DOB, admitted, discharged, where to; Step 9's `csvCell` escaping; filename without names (`register-merritt-2026-12-22.csv`); an `export` row + audit row.
- `residentAccess.exportCsv` (adminMutation `{ from, to }`) → **capped at 5,000 rows**; more → `VALIDATION` "Choose a shorter range." (a year of Precious AFC's views is well under it); audit row.
- Per-document downloads (10b) complete the operator's copy. The ZIP → Later with the operator exit.

---

## 6. "Who viewed": the view grant

### 6.1 The problem

Convex queries can't write (research §0), so a resident query can't log itself, and a client that skips the logging call could still subscribe. HIPAA wants reads of PHI recorded (164.312(b)) and reviewed (164.308(a)(1)(ii)(D)).

### 6.2 The pattern (decision 12)

1. The screen calls a **mutation** first (`openList`, `openProfile`), which writes an access row carrying the caller's `sessionId` (`getAuthSessionId(ctx)`).
2. Every resident-scoped **query** calls `requireResidentGrant(ctx, residentId)` or `requireListGrant(ctx, homeId)`:
   - `sessionId = getAuthSessionId(ctx)`; **`ctx.db.get(sessionId) !== null`** (the session document still exists: sign-out deletes it, so a JWT outliving a signed-out session grants nothing). **Expiry deletes nothing** in Convex Auth 0.0.100 (an expired session's document stays; only its refresh fails), so the open mutations also refuse a session past its `expirationTime` (`UNAUTHENTICATED`), and queries, which can't read the clock, rely on the 1-hour JWT expiring;
   - `by_sessionId_and_kind_and_residentId` `eq(session).eq("profile").eq(resident).first()` (or `by_sessionId_and_kind_and_homeId` for lists);
   - the row's `memberId` equals the caller's member (checked in code);
   - otherwise `FORBIDDEN`.
3. So **no resident data reaches a session that hasn't logged at least one view of that resident** (or that home's list). The grant needs no clock; it ends at sign-out, and an expired session can't open anything new and loses query access when its JWT lapses (at most an hour).
4. The UI calls the open mutation on **every** open, so the log shows every open in practice; the server guarantees at least one row per session per resident. Stated honestly: a modified client could re-subscribe within the same session without a new row; it would still be an active member inside a session that already logged that resident.

**Why sessions, not a time window.** "A row in the last N hours" needs `Date.now()` in a query (forbidden by the guidelines, and it breaks caching), and a client-sent time can't be trusted. The session is server-derived, bounded by the session rules (§9), and matches what an investigator asks: what did this login see?

**Document bytes** need no grant: the file route's mutation writes the row in the same transaction that authorises the read (§5.3).

### 6.3 `useResidentGrant` (UI, 10a)

One hook in `src/features/residents/api/` that every resident screen uses:
- calls the open mutation (`openList({ homeId })` or `openProfile({ residentId })`), and passes `"skip"` to the resident queries until it resolves;
- **runs again** when the home switcher changes the home, when a different resident opens, and after the idle lock is dismissed (the content remounts);
- on `FORBIDDEN` from a grant (e.g. a race with session refresh) re-opens once, then shows the error state.

### 6.4 What is logged

| Event | Kind | When |
|---|---|---|
| Opening a home's Residents list or register | `list` | once per session per home |
| Opening a profile (including after the idle lock) | `profile` | every open |
| Viewing a document | `document_view` | every fetch |
| Downloading a document | `document_download` | every fetch |
| Print record, register CSV | `export` | every time |

Not logged: reading the access log (`forOrg`, §5.5) and the Dash due-date count (§5.4), the two named exceptions.

### 6.5 Retention and outside access

- **Six years** (decision 12). The monthly purge is **Later**: no row can age out before Dec 2032 (as with the audit-retention cron). PLAN §12 gets a line.
- Convex dashboard data browsing and `npx convex export` are invisible to this log (research §5.2). The Convex team is Baba only; the runbook keeps a manual "prod access" note (§12).

---

## 7. Access, invariants, races, bounds

### 7.1 Access by role (decision 4)

| | Admin | Staff |
|---|---|---|
| Residents list of any active home in the org (switcher) | ✓ | ✓ current residents only |
| Registers (moved-out residents), active **and archived** homes | ✓ view, export | ✗ |
| Face sheet: names, age/DOB, room, home, DNR, allergies, diet, mobility | ✓ | ✓ read-only |
| Contacts: name, role, organisation, phones (tap to call) | ✓ | ✓ |
| Contact email and address | ✓ | ✗ |
| MHWIN ID, service type, insurance types, identity extras, stays | ✓ | ✗ |
| Documents | ✓ all; upload, replace, remove, "Staff can view" | only "Staff can view" ones (view only, no download; the DNR order by default) |
| Compliance due dates, record checklist, weights | ✓ | ✗ |
| Add, edit, move out, move in, move to another home, entered in error | ✓ | ✗ |
| Access log, exports, print record | ✓ | ✗ |

- Staff calling an admin function → `FORBIDDEN`; another org's ids → `NOT_FOUND`; staff reading a non-current resident, a resident at an archived home, or a hidden document → `NOT_FOUND`.
- Suspended org (`ORG_INACTIVE`): nothing is reachable; records kept.
- **Platform admins gain no access** to residents.

### 7.2 Invariants

1. **Every resident-scoped query returns data only to a live session with an access row for that resident (or that home's list)** (§6). Named exceptions: `residentAccess.forOrg` (who-looked-at-whom, admins) and `residents.dueDatesForHome` (dates without ids or names, admins).
2. No query returns a `storageId` or storage URL; resident files leave Convex only through `/resident-files`, after an access row is written and the magic bytes match.
3. A staff-reachable function's return validator contains only §7.1's staff fields (key allow-list tests).
4. A resident has exactly one open stay while `current` and none otherwise; stays never overlap; the open stay's home is `residents.homeId`.
5. A home with a current resident can't be archived.
6. Nothing resident-related is hard-deleted while the org is a customer (source scan, §13).
7. **No resident data in URLs, page titles, emails, notifications, audit `before`/`after`, error messages or logs** (§10).
8. Every read is bounded (§7.4).

### 7.3 Races (each serialised by a read inside the mutation)

| Race | What serialises it |
|---|---|
| Two admins add the same person | both read `by_orgId_and_dob` `eq(dob)`; the second retries, sees the first → duplicate `CONFLICT` |
| Move out vs move to another home vs move in | each reads and patches the resident doc and the open stay → one retries and fails its status check |
| `homes.archive` vs moving a resident in | archive reads `eq(home).eq("current")`; the move writes into that range → retry → `CONFLICT` |
| Replace "Wrong file" vs another void of the same document | both read and patch it → the second sees `voidedAt` → `CONFLICT` |
| `create` double submit with one `storageId` | `by_storageId` read → the second `CONFLICT` |
| A file fetch vs deactivating the member | the authorise mutation reads the member row → before (allowed, logged) or after (404) |
| A file fetch vs void | the mutation reads the document → after the void, 404 |
| Grant vs sign-out | the grant reads the session doc sign-out deletes → the query re-runs → `FORBIDDEN` (the UI is already leaving) |
| Staff viewing vs the resident moving out | staff's queries re-run, see `moved_out` → `NOT_FOUND`; the sheet closes ("This resident moved out.") |

### 7.4 Bounded reads (Precious AFC: 3 homes, ≤ 18 residents, ~40 staff)

| Read | Bound |
|---|---|
| `list` | ≤ 201 residents + 2 grant reads (session, row) |
| `register` | paged, 25 a page |
| `faceSheet` | 1 resident + 1 home + ≤ 20 contacts + staff-visible documents via their own index (≤ 50) + grant |
| `details` | ≤ 50 stays + ≤ 300 documents + 24 weights + 5 compliance reads + uploader names |
| `complianceInputs` / `dueDatesForHome` | ≤ 200 residents × 5 `.first()` |
| access log | paged, 50 a page; CSV ≤ 5,000 |
| duplicate check | `eq(org).eq(dob)`: a handful |

---

## 8. Operator exit (decision 14): designed now, built Later

Built when an operator gives notice, or before a second org signs up, whichever comes first (review). Until then, a leaving operator exports through the 10b/10c tools and deletion is a one-off reviewed by senior-architect. The design is kept here so nothing in Step 10 blocks it.

### 8.1 The flow

1. **The operator asks in writing.** Baba records it outside the app.
2. **Export while the org is still active**: per-document downloads (or the Later ZIP), print records, register CSV, access-log CSV, Step 9's timesheet exports. Baba confirms in writing that they have it (the operator keeps resident records two years after discharge and the register while licensed).
3. **Suspend** the org (`platform.suspendOrg`).
4. **Schedule:** `platform.scheduleOrgDeletion` (platformAdminMutation `{ orgId, typedSlug, note }`): org `suspended`; `typedSlug === org.slug`; no exit `scheduled`/`running`; insert an `orgExits` row (`status: "scheduled"`, `deleteAfter = now + 30 days`); `ctx.scheduler.runAt(deleteAfter, internal.orgExit.run, { exitId })` and **store the returned scheduled-function id** on the row; `platformAuditLog` `orgs.scheduleDeletion`.
5. **30-day grace:** `platform.cancelOrgDeletion` sets `cancelled` and **cancels the scheduled function** (`ctx.scheduler.cancel`). `platform.reinstateOrg` refuses while an exit is `scheduled` or `running`.
6. **Deletion:** `internal.orgExit.run({ exitId })` (§8.3).
7. **After:** Convex backups age out within 14 days; offsite copies made before the date are deleted (runbook). A restore within those 14 days brings the org back: the runbook says re-run the exit on the restored deployment.

### 8.2 What is deleted and what stays

- **An explicit keep-list**, everything else with an `orgId` is deleted:
  - `orgs` (the doc stays as a tombstone, `suspended`, name and slug: keeps `platformAuditLog.orgId` valid and the slug from reuse);
  - `orgExits` (the proof of deletion: counts, no data);
  - `platformAuditLog`;
  - component data (rate-limit keys, Resend send records): no PHI, ages out.
- **Deleted:** every row with that `orgId` in every other table (today: `members`, `homes`, `invites`, `shifts`, `shiftRequests`, `notifications`, `availability`, `timeOff`, `punches`, 8b `punchCorrections`, Step 9's `payrollSettings`, `timesheets`, `noClockInReviews`, `timesheetExports`, `auditLog`, and every resident table), and every stored file of `residentDocuments` (`ctx.storage.delete`).
- **`notifications` is a union table:** the test inspects **every union variant** and asserts each has `orgId` (today all do), so a future variant without one fails the build.
- **Orphan users (decision):** a `users` row is kept if the person has a membership in another org or is a platform admin. **A user left with no membership anywhere is deleted with their Convex Auth rows** (`authAccounts`, `authSessions`, `authRefreshTokens`, `authVerificationCodes`) (rec.): we keep no personal data we don't need, and they can sign up again. The tombstone's `orgs.createdBy` may then dangle; nothing reads it for a deleted org.
- **The one hard-delete exception** to PLAN §6 "soft delete only" and the never-deleted rules on punches, timesheets and audit rows. Allowed **only** in `convex/orgExit.ts`; the source-scan tests carve out exactly that file.

### 8.3 `internal.orgExit.run({ exitId })` (internal mutation, self-continuing)

1. Load the exit row; stop (no-op) unless `scheduled` or `running`, the org is `suspended` and `Date.now() ≥ deleteAfter`.
2. First call: `running`, `startedAt`.
3. Walk a fixed ordered list of `{ table, index }` (files first, children before parents, `members` and `homes` last): async iteration over `eq("orgId", orgId)`, **assert `doc.orgId === orgId`** before each delete, count, and after each write check `ctx.meta.getTransactionMetrics()`; at the reserve, save progress (`lastProgressAt`, counts) and `ctx.scheduler.runAfter(0, internal.orgExit.run, { exitId })`. **Arguments are only the stable `{ exitId }`**; progress lives on the row, so any re-run resumes.
4. **Resume a stuck run:** `platform.resumeOrgDeletion` (platform admin) re-schedules `run` for an exit `running` with no progress for an hour (a failed continuation). Idempotent: the walk restarts and finds only what's left.
5. Then orphan users (§8.2), then `deleted`, `finishedAt`, `deletedCounts`; `platformAuditLog` `orgs.deleted` with counts only.
- **Scheduled functions pointing at deleted docs** (shift-request expiry, time-off expiry, missed-clock-out checks) must no-op on a missing doc (a test per target).

### 8.4 Tests (with the Later build)

- **Every table with an `orgId` field has an `orgId`-leading index** (read from `schema.tables[name].export()`), and is either in `orgExit.ts`'s delete list or on the keep-list; the notifications variants are inspected individually.
- Org A deleted in small batches (forced low reserve) leaves org B untouched; tombstone and counts kept; cancel cancels the scheduled function; reinstate refused while scheduled; resume after an injected failure finishes the job; orphan users deleted, shared users kept.

---

## 9. Session and idle (decision 10, resolved)

### 9.1 Server: 12 hours unused

`convex/auth.ts`: `convexAuth({ ..., session: { inactiveDurationMs: 12 * 60 * 60 * 1000, totalDurationMs: 7 * 24 * 60 * 60 * 1000 } })`, in code so dev and prod can't drift. JWT stays 1 hour.

- **Why a client timer as well.** An open tab refreshes its token in the background whether anyone uses it or not, so on a house tablet left open the server's inactivity limit may never fire. The server limit covers closed tabs and lost devices; the client timer covers the open tablet; the **7-day total** caps everything.

### 9.2 Client: one idle tracker, two thresholds

`src/features/session/idle.ts` (pure reducer, tested) + an app-wide provider in the `[orgSlug]` layout:
- **Last input is stored in localStorage** (`home.lastInputAt.<userId>`, the per-device key pattern from `device-storage`), written on pointer, key and touch input (throttled to once per 30 s), so **all tabs share it**; a `storage` event, `visibilitychange` and a 30 s interval re-check. Never `setTimeout` alone (it sleeps with the device and ignores other tabs).
- **12 hours** since last input → `signOut()` (the existing session-ended redirect to `/auth`; `redirectTo` never carries a resident id, §10).
- **15 minutes** since last input → the Residents section locks (§9.3). Same clock, so input in any tab keeps both fresh.

### 9.3 `IdleGate` (reusable; Residents in 10a, Step 11 logs next)

- Wraps a section; at 15 minutes idle the content **unmounts** (subscriptions end, resident data leaves the DOM, Blob URLs are revoked, viewers close) and the gate shows: **"Are you Jane D.?"** · **Yes, continue** (primary) · **No, sign out**. At 375 px it fills the screen above the tab bar.
- "Yes, continue" remounts the content, and `useResidentGrant` opens again (new access rows).
- UX, not security (the server session is the control). A password on "Yes" → Later (Google users have none).

---

## 10. Privacy rules (the PHI channels)

| Channel | Rule | Enforced by |
|---|---|---|
| **URLs** | **No resident or document id in any app URL**, path or search params. The open profile, tabs, viewer and print view are component state in `/[orgSlug]/residents`. At 375 px, opening a profile pushes `?view=resident` (**no id**) so the phone's Back closes the sheet; refresh returns to the list. | A test: no dynamic route segment under `residents`, and the only search params used there come from an allow-list (`view=resident`); the file route takes ids in the POST body |
| **Page titles and metadata** | **No resident name in `document.title`, `<meta>`, Open Graph or the print view's title**: the tab, history, the PDF header and the default PDF filename all read "Residents · Home". | Review checklist; a UI test that the profile and print view don't change `document.title` |
| **Forms** | **`autoComplete="off"` on every resident form** (names, DOB, contacts), so a shared tablet's browser doesn't offer one resident's details while typing another's. | Review checklist; a render test on the resident forms |
| **Emails** | Nothing resident-related is emailed in Step 10. | `lib/email.ts` imports no resident module (source scan) |
| **Notifications** | No resident kinds in Step 10; later ones say "Something needs your attention" with no resident fields. | Schema review |
| **Audit rows** | ids, field names (`changed`), record statuses, document types, counts only. | `changedFields`; the sentinel test |
| **Error messages and error data** | Never a resident's name or field value, in the message or in `ConvexError.data` ("This resident already lives at Dixie"). | Review; the sentinel test checks both |
| **Logs** | No `console.*` of resident docs or fields; dev flags never print resident data. | The sentinel test spies on `console.*`; review |
| **Vercel / the Next server** | No server component, route handler, server action or proxy reads resident data (research §3.2: that keeps Vercel out of PHI, decision 3). | ESLint `no-restricted-imports` bans `convex/nextjs` and `convex/browser` in `src/`; a test that no file in `src/` contains `"use server"` and no `route.ts` exists outside an allow-list (empty today); `Cache-Control: no-store` (10c) |
| **Free text** | Caps (≤ 200) and "Only what staff need to know. Don't copy medical records here." on face-sheet fields; "Don't type medical details" on document titles. | Validators |
| **Files** | Only through `/resident-files`; no storage URLs; no original file names; Blobs built with an allow-listed type (§5.3). | §5.3, tests |

**Why no ids in URLs at all.** A Convex id alone isn't an identity, but the path would sit in Vercel's request logs next to the org slug and the requester's IP, and PLAN §12 notes a signed-out tab's path carries into the next sign-in as `redirectTo`. Keeping ids out costs only deep links, which no feature needs (no resident emails or notifications), and keeps decision 3's "no PHI on Vercel" free of a legal reading about opaque ids.

**The sentinel test (10a, extended in 10b).** Seed residents whose text fields hold unique markers (`"ZZSENTINEL-allergies"`, a marker DOB, a marker phone…), spy on `console.*`, run every resident mutation including error paths, then assert that no `auditLog`, `notifications` or `platformAuditLog` row, thrown error message, `ConvexError.data`, scheduled-function argument or console call contains a marker.

---

## 11. Edge cases

1. **Same person added twice** → duplicate `CONFLICT` with "Open their record" / "Move back in" / "Add anyway"; a true duplicate is marked entered in error while it has no records.
2. **Wrong person added** → "Entered in error" while nothing is attached; otherwise move them out.
3. **Readmission** → "Move back in": a new stay; both show in the register; forms restart for the new stay.
4. **Move between homes** → one record, two stays with the same date; the old home's register shows "→ Dixie"; the forms show missing for the new home unless inside their pre-admission windows.
5. **Same-day move out and back in:** allowed.
6. **Back-dated entry** of a long-time resident: allowed; forms older than a year show overdue until uploaded.
7. **Resident dies:** move out with reason "deceased" (More options); the register keeps them.
8. **Hospital stay:** not a move-out unless the home discharges; LOA comes with Step 11.
9. **Home time zones:** move dates use the target home's local date.
10. **Archiving a home with residents** → refused until they move or move out. **After archiving,** admins still open, view and export its register (⋯ → "Archived homes"); staff never see it.
11. **Member deactivated while viewing** → queries fail (`FORBIDDEN`), the access-ended screen; file fetches 404.
12. **Signed out with a profile open on a shared tablet** → the grant dies with the session; the next person signs in to the plain list.
13. **Idle lock with a PDF open in a new tab (phones)** → the gate closes in-app viewers and revokes Blob URLs, so a revoked Blob tab goes blank on reload; the hint "Close the document when you're done" shows when opening.
14. **Token expired between load and tap** → the file fetch refreshes and retries once.
15. **Upload abandoned** → the daily orphan cleanup deletes `_storage` files 2–48 hours old with no `residentDocuments.by_storageId` row (any future file-storing feature must be added to the check; comment in the cron).
16. **Wrong file / wrong resident uploaded** → Replace "Wrong file", or Remove with a reason; a true purge of misfiled PHI is a platform-assisted Later tool.
17. **Renamed or disguised file** (HTML saved as `.pdf` with a PDF content type) → the magic-byte check refuses it at serve time (415); the viewer never builds a non-allow-listed Blob.
18. **Huge or HEIC file** → "Use a PDF, JPG or PNG under 15 MB"; iOS Safari normally converts HEIC to JPEG for `accept="image/*"`. `Permissions-Policy: camera=()` doesn't affect the native file picker's camera (`capture`), only in-page camera access; check on a phone in 10b.
19. **DNR changes** → edit `dnrStatus`; `dnr` without a `dnrOrder` document → checklist ⚠ "Upload the DNR order".
20. **Allergies "none known" vs not recorded:** only `has_allergies` shows the amber badge; `not_recorded` shows "Allergies not recorded" to admins.
21. **Leap-day forms:** completed Feb 29, 2028 → due Feb 28, 2029.
22. **Weight month boundaries:** home-local months.
23. **Admins viewing their own access:** logged like anyone's.
24. **Two tabs, one idle and one active** → the shared localStorage clock keeps both unlocked and signed in.

---

## 12. Launch-readiness checklist, mapped

Kind: **Code** (built and reviewed in a part), **Ops** (Baba), **Legal** (lawyer or signed paper). Nothing with real residents happens before every "before data" item is done.

| # | Item | Kind | Where / who | Before data? |
|---|---|---|---|---|
| 1 | Lawyer: covered-entity status (decision 1), operator BAA template, privacy policy, terms, Mental Health Code §748 | Legal | lawyer | ✓ |
| 2 | Convex Professional + **Convex BAA signed** | Legal/Ops | Baba | ✓ |
| 3 | Vercel without the BAA add-on; the §10 "no PHI on Vercel" rules in PLAN §5 | Code + Docs | 10a lint/tests; PLAN by coordinator | ✓ |
| 4 | PLAN §3/§9 "Resend BAA" → "PHI never emailed (Resend can't sign a BAA)" | Docs | coordinator | ✓ |
| 5 | Written risk analysis and incident runbook (research §5.8), incl. the prod-access note and the post-restore exit re-run | Ops/Legal | Baba (+ lawyer review) | ✓ |
| 6 | Privacy policy and terms pages live, linked from sign-up | Code + Legal | 10c after 1 | ✓ |
| 7 | Domain, DNS, Resend subdomain (SPF, DKIM, DMARC), Resend verified; `SITE_URL` | Ops | Baba (decision 2) | ✓ |
| 8 | Convex prod env: `SITE_URL`, `RESEND_API_KEY`, `RESEND_TEST_MODE=false`, `EMAIL_FROM`, prod JWT keys, Google OAuth prod client + redirect; **`DEV_LOG_AUTH_LINKS` unset** | Ops | Baba | ✓ |
| 9 | **Google OAuth consent screen published "In production"** (not Testing, which caps users and expires tokens) | Ops | Baba | ✓ |
| 10 | Host env: prod `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOY_KEY`; previews point at dev only | Ops | Baba | ✓ |
| 11 | Platform admin granted on prod (CLI); no dev data imported | Ops | Baba | ✓ |
| 12 | Headers, `poweredByHeader: false`, `robots.ts`: **done**. Remaining: `Cache-Control: no-store`, the 10b CSP additions, **CSP enforcement** (nonces or a recorded `'unsafe-inline'` decision) | Code | 10b/10c | ✓ |
| 13 | Verify `/api/auth` error format on prod (PLAN §12) | Ops (test) | Baba after first deploy | ✓ |
| 14 | 12 h inactive session, 7-day total, client idle sign-out, 15-min gate | Code | 10a | ✓ |
| 15 | Daily backups with files; **restore drill into a throwaway deployment inside the same BAA-covered Convex team**, spot-check, then **delete the copy** (and any download) | Ops | Baba (`convex-backup` skill) | ✓ |
| 16 | Offsite backup procedure; laptop disk encryption | Ops | Baba | ✓ |
| 17 | Files only via the authenticated route with magic bytes; non-member → 404 test | Code | 10b | ✓ |
| 18 | Access log on list, profile, view, download, export; "Recent access" | Code | 10a/10b | ✓ |
| 19 | Cross-org, staff-vs-admin and projection allow-list tests for every resident function | Code | 10a/10b | ✓ |
| 20 | Sentinel test, URL/title/autocomplete checks, ESLint bans, no-`"use server"` test | Code | 10a/10b | ✓ |
| 21 | Convex team = Baba only; Vercel team reviewed; Vercel auto-approval of committers off | Ops | Baba | ✓ |
| 22 | `convex-authz` + `convex-launch-readiness`; senior-architect final review | Code | 10c | ✓ |
| 23 | Password requirements reviewed (NIST-style length) | Code | 10c | ✓ |
| 24 | Rate limits revisited (invites, schedule emails, `residentUpload`, `residentFileFetch`) | Code | 10c | — |
| 25 | Operator exit built and tested | Code | Later (on notice or before a second org) | — |
| 26 | Audit and access-log retention crons (6 years) | Code | Later (nothing ages out before 2032) | — |
| 27 | Admin MFA | Code | Later (within a year; decision 11) | — |
| 28 | **Prod click-through in a separate test org** (not Precious AFC's), as staff and admin, 375 px and desktop, with an invented resident; then suspend that org | Ops | Baba | go-live |
| 29 | Precious AFC admins type in current residents (decision 17); the house binder keeps printed face sheets and DNR orders | Ops | Precious AFC | go-live |

---

## 13. Tests to write

**Pure** (Vitest):
- `residentRules.test.ts`: `isCalendarDate`, `ageOn` (birthday today, Feb 29 birthdays), `validateDob`, `validateStayDates` (overlap, same-day move, discharge before admission, future), `telHref`, `changedFields`, `displayName`; **projection allow-lists**: `toStaffListRow` / `toStaffFaceSheet` keys equal §5.1's lists exactly given a resident with every admin field set (the test comments say these lists are the staff/admin boundary).
- `residentCompliance.test.ts` (10b): each annual kind with no document (missing; emergency +7/+30); the per-type windows (appraisal 89/91 days before admission; assessment plan and care agreement 29/31); `addYears` on Feb 29; due soon at 30 days; overdue the day after; transfer restarts the forms; weight across month ends in the home zone, the admission month, a missing previous month; moved-out → no states; `recordChecklist` complete and empty (incl. `dnr` without a `dnrOrder`).
- `idle.test.ts` (10a): input from another tab (storage event) resets; 15 min → lock; 12 h → sign out; a hidden tab still counts; clock jumps (device sleep) handled by comparing stored instants.

**Convex** (convex-test): `residents.test.ts`, `residentContacts.test.ts`, `residentAccess.test.ts`, `residentDocuments.test.ts`, `residentFiles.test.ts`, `residentWeights.test.ts`:
- **access by role and org** for every function: staff → `FORBIDDEN` on admin functions; another org's resident, contact, document, weight → `NOT_FOUND`; staff reading moved-out, entered-in-error or archived-home residents → `NOT_FOUND`.
- **projections:** `faceSheet` and `list` return exactly the allowed keys for staff and admins; `details`, `complianceInputs`, `dueDatesForHome`, `register`, `forOrg` → `FORBIDDEN` for staff; `dueDatesForHome` returns no id or name fields.
- **grants:** each grant-protected query without the open mutation → `FORBIDDEN`; after it → data; a row from another session doesn't count; another member's row in the same session id doesn't count; **a deleted session doc** (sign-out) → `FORBIDDEN`; `openList` dedupes per session and home; `openProfile` writes a row each call; admins can open archived homes' lists, staff can't.
- **create / moves / contacts / entered in error / archive guard:** as specified in §5.2 (duplicate `CONFLICT` without the name in message or data; dates in the target home's zone near midnight with `vi.setSystemTime`; the register lists a transferred resident at both homes; entered in error refused with documents, weights or two stays, allowed at any age otherwise; `homes.archive` refused with a current resident).
- **documents (10b):** upload with a stored blob; too large / wrong type → `VALIDATION`, no row (the orphan cleanup deletes the blob); double `create` → `CONFLICT`; `dnrOrder` defaults `staffCanView`, `advanceDirective` doesn't; Replace "newer" keeps the old one active and inherits `staffCanView`; "wrongFile" voids it; void hides it from staff; staff face sheet reads only staff-visible rows; **no function returns a `_storage` id or URL** (scan return validators).
- **file route (10b)** via `t.fetch("/resident-files", …)`: admin gets bytes with the right headers; staff get a `staffCanView` document and 404 for a hidden one; non-member, other org, voided, deactivated → 404; unauthenticated → 401; **bytes not matching the type (an HTML body stored as `application/pdf`) → 415**; rate limit → 429; bad JSON → 400; each success writes exactly one access row; OPTIONS returns CORS only for `SITE_URL` with `Allow-Methods: POST, OPTIONS`.
- **weights (10b):** range, dates, void; compliance reads follow.
- **access log:** `forResident` / `forOrg` paging and the member filter; `exportCsv` refuses over 5,000 rows.
- **exports (10c):** register CSV escaping (a name starting with `=`), archived home allowed for admins, filename without names, `export` row + audit row.
- **retention scan:** no `ctx.db.delete` on resident tables, `punches`, `timesheets`, `timesheetExports` or `auditLog` anywhere (the future `orgExit.ts` gets the only carve-out), commented as the soft-delete guard.
- **sentinel test** (§10) incl. `ConvexError.data` and `console.*`; **email scan**.
- **session config:** `auth.ts` passes `inactiveDurationMs` 12 h and `totalDurationMs` 7 days.

**UI and repo checks:** badge rules (DNR red, allergy amber, forms due from `formsDue`); upload pre-checks; download filename; the viewer's Blob type comes from the allow-list and images never render in a frame; no dynamic segment under `residents` and only allow-listed search params; `document.title` unchanged by the profile and print view; `autoComplete="off"` on resident forms; no `"use server"` in `src/`, no unexpected `route.ts`; ESLint fixtures for the `convex/nextjs` and `convex/browser` bans.

---

## 14. Simple-first design (PLAN §11 Dec 21 rule)

**Principle:** staff *look up*, admins *maintain*.

**Residents page** (`/<slug>/residents`, the switcher's home):
- Header "Residents · Merritt". Admins: tabs **Living here** | **Moved out** (the register); primary **Add resident**; ⋯: Access log, Download register (CSV), Archived homes (their registers).
- Rows by last name: "**Maggie** Jones · 82 · Room 3", badges only when needed: red **DNR**, amber **Allergies**, admins amber **2 forms due** (10b). Moved-out rows: "Moved out Mar 3, 2026 → Dixie".
- Empty: admins "Add your first resident"; staff "No residents at Merritt yet." No search (≤ 12 per home); search past 30 → Later.

**Add resident** (dialog, `autoComplete="off"`): first name, last name, date of birth, move-in date, home (prefilled). **More options:** preferred name, room, MHWIN ID, service type, "Emergency admission". Save → the profile opens with prompts ("Add DNR status", "Add allergies", "Add an emergency contact").

**Profile** (side panel on desktop; full-screen sheet at 375 px with `?view=resident` for Back):
- **Need to know:** name, age, room, home; **DNR** first, red ("DNR · See order" when a staff-visible order exists), "No DNR", or amber "DNR status not recorded" (admins); allergies; diet; mobility; admins "Edit".
- **Contacts:** emergency first, a large **Call** button (`tel:`) on phones; admins also see email/address and "Add contact".
- **Documents you can view** (staff, only when any).
- **Admin tabs** (segmented control at 375 px): **Details** (MHWIN ID, service type, insurance, More details, stays, weights with **Add weight**) · **Documents** (10b: by type, "Signed Dec 1, 2026 · Next due Dec 1, 2027", **Add document**; per item ⋯ Replace, Remove, Staff can view; More options: Show removed) · **Checklist** (10b) · **Access** (Recent access).
- ⋯ (admins): **Move out**, **Move to another home**, (moved out) **Move back in**, Print record (10c), More options: Entered in error.
- Free-text hint: "Only what staff need to know. Don't copy medical records here." Every state in words; nothing colour-only or hover-only.

**Add document** (sheet): type (7 plain choices) → "Date signed or completed" → **Take photo** / **Choose file** (`accept="application/pdf,image/jpeg,image/png"`, `capture` on phones), hint "Several pages? Use your phone's scanner to make one PDF." "Staff can view" behind More options (on for DNR order, with the reason). **Replace** first asks "Is this a newer version, or was the old one the wrong file?" After save: "Next due Dec 1, 2027".

**IdleGate:** "Are you Jane D.?" · **Yes, continue** · **No, sign out**.

**Dash (admin, 10b):** one card when anything is due at the current home: "3 forms due at Merritt → Review" (from `dueDatesForHome`). Nothing for staff.

**Desktop vs 375 px:** master/detail on desktop; on phones a full-width list, tap → full-screen sheet with Need to know and Contacts above the fold; the bottom tab bar is unchanged.

---

## 15. Resolved answers (every research default, pending Baba)

1. Treat Precious AFC as a covered entity and us as its business associate; confirm with the lawyer.
2. One owned domain; app at the root; email from `mail.<domain>`.
3. Vercel Pro without the BAA add-on; PHI kept off Vercel (§10).
4. Staff: all residents in the org (by home), face sheet and contacts, read-only; documents admin-only with per-document "Staff can view".
5. Convex Professional + BAA before any real resident.
6. No SSN, no insurance IDs; insurance type only.
7. No MAR in v1.
8. Minimal "Add weight" with a monthly due flag (admins).
9. No free-text resident notes (Step 11 is notes).
10. Server session ends after 12 h unused (7-day cap), plus client idle sign-out at 12 h; 15-minute gate on Residents (§9).
11. No app MFA in v1; Google 2-Step for admins; admin MFA within a year.
12. Log every list, profile open, document view and download; "Recent access"; 6 years.
13. Daily backups with files, restore drill before launch (inside the BAA team, copy deleted), monthly encrypted offsite copy.
14. Full export, 30-day grace, then permanent deletion (§8; built Later).
15. One record that moves between homes, history kept per home, admin only.
16. No inspector logins.
17. No bulk import; admins type in current residents after the BAA.

Accepted at review (senior-architect, Dec 22):
- **R1** Session = 12 h unused + client idle sign-out (shared localStorage clock), 7-day total; the 15-min gate on the same clock.
- **R2** Viewer builds allow-listed Blobs; images only in `<img>`; PDFs only in frames/tabs; magic bytes checked server-side; threat note corrected.
- **R3** CSP: Convex site in `connect-src`, `frame-src blob:` (10b); enforcement decided in 10c.
- **R4** Grants keyed by session and kind, member checked in code, live session required; `useResidentGrant`.
- **R5** Compliance computed at read time; no stored summary; overrides Later; per-type pre-admission windows.
- **R6** Operator exit and the ZIP deferred; design kept with an explicit keep-list, variant inspection, index test, resume, cancel, stable args, orphan-user deletion.
- **R7** `dnrOrder` (staff-visible by default) vs `advanceDirective` (admin-only); Replace asks newer vs wrong file and inherits visibility; entered in error without a time limit.
- **R8** Archived homes' registers for admins; no names in titles; `autoComplete="off"`; `?view=resident` without an id; access-log CSV capped at 5,000.

---

## 16. Open questions

Resolved by the review: a home move restarts the assessment plan and care agreement (the appraisal and weight carry over, 10b review M1); session = 12 h unused with client idle sign-out; DNR documents staff-visible only for the `dnrOrder` type.

1. **Pre-admission windows:** does an assessment plan or care agreement signed up to 30 days before move-in count for that admission (appraisal: 90 days by rule)? Ask Precious AFC's licensing consultant; the answer is one constant per form type.

2. **A move-in on the last day of a month:** today a Jan 31 move-in owes a January weight (overdue on Feb 1). Does the consultant expect the first weight in the admission month, or by the end of the next one? One rule change in `weightState`.

---

## 17. Glossary changes

Added under a new "Residents" section: **Resident**, **Face Sheet**, **DNR**, **Discharge**, **Resident Register**, **Compliance Due Date**, **Resident Document**, **Access Log**, **Operator Exit**.

## 18. Files to create or modify

**10a:**
- `convex/lib/residentRules.ts` (+ test), `convex/lib/residentAccess.ts`;
- `convex/residents.ts`, `convex/residentContacts.ts`, `convex/residentAccess.ts` (+ tests);
- `convex/schema.ts` (`residents`, `residentStays`, `residentContacts`, `residentAccessLog`), `convex/lib/validators.ts`, `convex/lib/audit.ts`, `convex/lib/errors.ts` (fields `duplicate`, `dob`, `admittedOn`, …);
- `convex/homes.ts` (archive guard), `convex/auth.ts` (session);
- `eslint.config.*` (ban `convex/nextjs`, `convex/browser` in `src/`), repo tests (no `"use server"`, no unexpected `route.ts`, residents URL check);
- `src/features/session/**` (idle tracker, `IdleGate`), `src/features/residents/**` (list, add dialog, profile, need-to-know card, contacts, details, access tab, move dialogs, `useResidentGrant`), `src/app/[orgSlug]/layout.tsx` (idle provider), `src/app/[orgSlug]/residents/page.tsx`;
- `src/lib/errors.ts` if needed.

**10b:**
- `convex/lib/residentCompliance.ts` (+ test);
- `convex/residentDocuments.ts`, `convex/residentFiles.ts` (authorise + orphan cleanup), `convex/residentWeights.ts` (+ tests); `convex/residents.ts` (`complianceInputs`, `dueDatesForHome`, compliance inputs in `details`);
- `convex/http.ts` (`/resident-files` POST + OPTIONS), `convex/crons.ts` (daily orphan cleanup), `convex/lib/rateLimits.ts` (`residentUpload`, `residentFileFetch`), `convex/schema.ts`, `eslint.config.*` (allow-list `residentFiles.ts`, `http.ts`, with comments);
- `next.config.ts` (Convex site origin in `connect-src`, `frame-src blob:`);
- `src/features/residents/**` (documents tab, upload sheet, replace, viewer, checklist, weights), `src/features/dash/**` (forms-due card).

**10c:**
- `next.config.ts` (`Cache-Control: no-store`; the enforced CSP) and possibly `src/proxy.ts` (nonces), privacy and terms pages;
- `convex/residents.ts` (`exportRegister`, `logExport`), `convex/residentAccess.ts` (`exportCsv`);
- `src/features/residents/**` (print view).

**Later:** `convex/orgExit.ts`, `convex/platform.ts` (`scheduleOrgDeletion`, `cancelOrgDeletion`, `resumeOrgDeletion`, `reinstateOrg` guard), `orgExits` table, `src/features/platform/**`, the ZIP download (`fflate`), due-date overrides, weights paging, retention crons.
