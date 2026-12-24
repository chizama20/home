# Go-live checklist — what Baba must confirm before real use

> Living list. Everything needed to run "Home" with Precious AFC on real data, and to partner with the agencies involved.
> Sources: `docs/step-10-phase0-domain-model.md` §12 (launch readiness), and the Step 9, 10, 11 and 12 research docs.
> **Rule:** fake data only until every "Before real data" item is ticked. Not legal advice. Items marked **Lawyer** need a real lawyer.

Legend: ⬜ to do · ✅ done · **Who:** Baba / Lawyer / Precious AFC / Claude (code)

---

## 1. Agreements and sign-offs with partners (before real data)

| # | Item | Who | Why |
|---|---|---|---|
| 1.1 | ⬜ **Signed contract + Business Associate Agreement (BAA) between you (the software) and Precious AFC.** You are their business associate once you hold resident data | Lawyer → Precious AFC | HIPAA 45 CFR 164.502(e), 164.504(e) |
| 1.2 | ⬜ **Confirm Precious AFC is a HIPAA covered entity** (we build as if yes) and whether Michigan Mental Health Code §748 confidentiality applies | Lawyer | Decides the legal frame for everything below |
| 1.3 | ⬜ **Convex Professional plan + Convex BAA signed** (Convex holds all resident data) | Baba | Only vendor that stores PHI |
| 1.4 | ⬜ **Vercel: no BAA, PHI kept off Vercel** (built that way). Lawyer confirms a host that only passes sign-in tokens isn't a business associate; otherwise buy Vercel's $350/mo BAA add-on | Lawyer | Step 10 decision |
| 1.5 | ⬜ **Email (Resend) carries no resident data, ever** — Resend won't sign a BAA. Already enforced in code | ✅ code · Lawyer confirms | |
| 1.6 | ⬜ **DWIHN, in writing: are in-app electronic signatures accepted on Daily Progress Notes?** (DWIHN's own documents contradict each other). Until answered: print-and-sign fallback | Baba → DWIHN | Step 11 |
| 1.7 | ⬜ **DWIHN: get a copy of the current Incident Reporting Policy** and the current licensed Daily Progress Note form (rev. 10.2.2023 or newer) from your DWIHN contract or provider rep | Baba → DWIHN | Steps 11–12 (not public) |
| 1.8 | ⬜ **DWIHN: confirm our printed layouts are acceptable** (we mirror their forms rather than fill the exact PDF) | Baba → DWIHN | Steps 11–12 |
| 1.9 | ⬜ **DWIHN Office of Recipient Rights fax number** and the case-manager contact process (incident reports go to ORR within 24 h by fax) | Baba | Step 12 |
| 1.10 | ⬜ **Licensing consultant (LARA): electronic records OK as long as they get prompt access** — confirm how they want to review on inspection day (admin shows on screen / print) | Baba → consultant | Step 10 |
| 1.11 | ⬜ **Licensing consultant questions:** pre-admission form windows (does a form signed up to 30 days before move-in count?), whether a home-to-home move restarts forms, a Jan 31 move-in's first weight, whether they want incident copies routinely | Baba → consultant | Steps 10, 12 |
| 1.12 | ⬜ **Funding check:** are all residents DWIHN-funded? Any from Oakland County (Southfield) use Oakland Community Health Network and its own rights office | Baba | Steps 11–12 |
| 1.13 | ⬜ **Homes certified as specialized residential?** and each home's **LARA license number** | Baba | Steps 11–12 |
| 1.14 | ⬜ **Payroll provider name + a sample import file** (for the provider preset in 9b) and whether they handle sleep-time / live-in shifts and "8 and 80" | Baba → provider | Step 9b |

## 2. Legal documents (before real data)

| # | Item | Who |
|---|---|---|
| 2.1 | ⬜ Privacy policy and terms of service (checklist in `docs/step-10-phase0-research.md` §5.7), linked from sign-up | Lawyer + Claude |
| 2.2 | ⬜ BAA template for future operators (HHS sample provisions as a base) | Lawyer |
| 2.3 | ⬜ **Written HIPAA risk analysis** and a security incident / breach runbook (who to notify, timelines incl. Michigan's breach law) | Baba + lawyer review |
| 2.4 | ⬜ Record retention periods confirmed: daily notes 7 years (Medicaid), incident reports (2/6/10 years?), audit/access logs 6 years | Lawyer |
| 2.5 | ⬜ Incident sharing with ORR / LARA / APS allowed under HIPAA (45 CFR 164.512), and the notification log works as the "accounting of disclosures" | Lawyer |
| 2.6 | ⬜ In-app signatures valid for Michigan records (Uniform Electronic Transactions Act) | Lawyer |
| 2.6b | ⬜ Minimum necessary: may staff read daily-note narratives for every current resident in the org, or only at homes where they worked that week? (default today: all current residents, read-only) | Lawyer |
| 2.7 | ⬜ Workforce HIPAA basics for Precious AFC staff (short training, sign-in rules: no shared accounts) | Precious AFC |
| 2.8 | ⬜ OSHA 300 injury log kept by Precious AFC (not in the app yet) | Precious AFC |
| 2.9 | ⬜ Consider cyber-liability insurance for your company | Baba |

## 3. Accounts, domain and production setup (before real data)

| # | Item | Who |
|---|---|---|
| 3.1 | ⬜ **Domain name** bought; DNS set up | Baba |
| 3.2 | ⬜ Resend sending subdomain verified (SPF, DKIM, DMARC); `EMAIL_FROM` | Baba |
| 3.3 | ⬜ Convex **production** deployment env: `SITE_URL`, `RESEND_API_KEY`, `RESEND_TEST_MODE=false`, `EMAIL_FROM`, prod JWT keys, Google OAuth prod client + redirect; **`DEV_LOG_AUTH_LINKS` never set** | Baba |
| 3.4 | ⬜ **Google OAuth consent screen published "In production"** | Baba |
| 3.5 | ⬜ Vercel prod env: `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOY_KEY`; previews point at dev only | Baba |
| 3.6 | ⬜ Convex team = Baba only; Vercel team reviewed; laptop disk encryption on | Baba |
| 3.7 | ⬜ Platform admin granted on prod; no dev data imported | Baba |
| 3.7b | ⬜ Materialise settings rows on prod so legal settings never ride a code default: `internal.agencySettings.materialize`, `internal.noteSettings.materialize`, `internal.incidentSettings.materialize` | Baba (Claude runs the command with him) |
| 3.8 | ⬜ Daily backups with files on; **restore drill** into a throwaway deployment in the same BAA-covered team, then delete the copy; monthly encrypted offsite copy | Baba (Claude can guide) |
| 3.9 | ⬜ Verify sign-in error messages on prod (PLAN §12 item) | Baba after first deploy |

## 4. Code still to finish before launch (Claude)

| # | Item | Step |
|---|---|---|
| 4.1 | ⬜ Steps 9a, 10a, 10b click-throughs passed and committed | 9–10 |
| 4.2 | ⬜ Steps 11 (daily logs) and 12 (incident reports) built, reviewed, clicked through | 11–12 |
| 4.3 | ⬜ **CSP enforced** (nonce-based, in code Dec 24) and `Cache-Control: no-store` on app pages — tick after the 10c CSP click-through in PLAN.md Step 10 passes | 10c |
| 4.4 | ⬜ Rate-limit pass (incl. resident profile opens), password rules review | 10c |
| 4.5 | ⬜ Final security audits (`convex-authz`, launch readiness) + senior-architect final review | 10c |
| 4.6 | ⬜ Privacy policy / terms pages wired in | 10c |
| 4.7 | ⬜ Bind uploads to org/member before a **second** operator signs up; operator-exit tooling | Later |
| 4.8 | ⬜ Admin two-factor sign-in (within a year) | Later |

## 5. Go-live day

| # | Item | Who |
|---|---|---|
| 5.1 | ⬜ Prod click-through in a **separate test org** (staff + admin, phone + desktop, an invented resident), then suspend that org | Baba |
| 5.2 | ⬜ Pick the go-live date (a Sunday was suggested) and tell staff how to sign in | Baba |
| 5.3 | ⬜ Precious AFC admins type in current residents (no bulk import); paper binder keeps printed face sheets and DNR orders as backup | Precious AFC |
| 5.4 | ⬜ First pay period run side by side with the old method once | Precious AFC |
