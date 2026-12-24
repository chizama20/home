// Compliance due dates (Step 10b, docs/step-10-phase0-domain-model.md
// §2.2), shared by the server and the UI. Free of server imports so the
// Next.js app can bundle it. Nothing is stored: queries return dates and
// the UI derives states with a `today` it computes in the resident's home
// zone (queries never read the clock).
//
// Every date is a "YYYY-MM-DD" calendar date, compared as a string.
import { appError } from "./errors";
import { addLocalDays, formatMonthDay, isLocalDate } from "./localTime";
import type { DocumentType } from "./residentDocumentRules";
import type { ContactRole, DnrStatus, InsuranceType, ResidentStatus } from "./residentRules";

export type ComplianceKind = "assessmentPlan" | "careAgreement" | "healthAppraisal" | "weight";
export type AnnualKind = Exclude<ComplianceKind, "weight">;

// Due one year after the form was completed.
export const ANNUAL_KINDS: readonly AnnualKind[] = ["assessmentPlan", "careAgreement", "healthAppraisal"];

// A form completed this many days or fewer before the current stay's
// admission counts for that stay. healthAppraisal: R 400.685(10) "within the
// 90-day period before admission". The other two are signed at admission;
// 30 days covers paperwork lead time (confirm with the consultant, §16).
export const PRE_ADMISSION_WINDOW_DAYS: Record<AnnualKind, number> = {
  assessmentPlan: 30,
  careAgreement: 30,
  healthAppraisal: 90,
};

// Extra days after an emergency admission (R 400.685(5), (10)).
export const EMERGENCY_GRACE_DAYS: Record<AnnualKind, number> = {
  assessmentPlan: 7,
  careAgreement: 0,
  healthAppraisal: 30,
};

// An annual form is due soon from this many days before its due date.
export const DUE_SOON_DAYS = 30;
// A month's weight is due soon in the month's last this-many days.
export const WEIGHT_DUE_SOON_DAYS = 7;

export type StayInput = { admittedOn: string; emergency: boolean };

// `stay`: the current stay, null for a resident who isn't current (no due
// dates). `firstAdmission`: the most recent move_in stay, which is `stay`
// itself unless they moved between homes since (transfer_in). `lastOn`:
// the newest non-voided document of the kind (or weight).
//
// PLAN §11: a move to another home restarts only the assessment plan and
// the care agreement (each home's own paperwork). The health care
// appraisal, its emergency grace and the monthly weight run from the
// admission (firstAdmission); a readmission is a new move_in, so all three
// restart.
export type ComplianceInput = { stay: StayInput | null; firstAdmission: StayInput | null; lastOn: string | null };

// The admission a clock runs from.
function anchorOf(kind: ComplianceKind, input: ComplianceInput & { stay: StayInput }): StayInput {
  return kind === "healthAppraisal" || kind === "weight" ? (input.firstAdmission ?? input.stay) : input.stay;
}

// "missing": nothing counts for the current stay yet (it becomes "overdue"
// once dueOn has passed). For weight, "ok" covers both "weighed this month"
// and the quiet "due by the month's end" before its last 7 days.
export type ComplianceState = {
  state: "ok" | "dueSoon" | "overdue" | "missing";
  dueOn: string;
  lastOn: string | null;
};

function requireDate(date: string): string {
  // Fixed text: never the value (a resident's dates are PHI, §10).
  if (!isLocalDate(date)) throw appError("VALIDATION", "Enter a valid date");
  return date;
}

// The same month and day `years` later; Feb 29 becomes Feb 28 when the
// target year isn't a leap year.
export function addYears(date: string, years: number): string {
  const year = String(Number(requireDate(date).slice(0, 4)) + years).padStart(4, "0");
  const same = `${year}${date.slice(4)}`;
  return isLocalDate(same) ? same : `${year}-02-28`;
}

function monthEnd(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

function previousMonth(month: string): string {
  return addLocalDays(`${month}-01`, -1).slice(0, 7);
}

function annualState(kind: AnnualKind, stay: StayInput, lastOn: string | null, today: string): ComplianceState {
  const windowStart = addLocalDays(stay.admittedOn, -PRE_ADMISSION_WINDOW_DAYS[kind]);
  if (lastOn !== null && lastOn >= windowStart) {
    const dueOn = addYears(lastOn, 1);
    const state = today > dueOn ? "overdue" : today >= addLocalDays(dueOn, -DUE_SOON_DAYS) ? "dueSoon" : "ok";
    return { state, dueOn, lastOn };
  }
  const dueOn = stay.emergency ? addLocalDays(stay.admittedOn, EMERGENCY_GRACE_DAYS[kind]) : stay.admittedOn;
  return { state: today > dueOn ? "overdue" : "missing", dueOn, lastOn };
}

// Calendar months from the month of admission: a weight this month is ok;
// a month since admission that ended without one is overdue; otherwise due
// by this month's end, due soon in its last 7 days.
function weightState(stay: StayInput, lastOn: string | null, today: string): ComplianceState {
  const month = today.slice(0, 7);
  const thisMonthEnd = monthEnd(month);
  if (lastOn !== null && lastOn.slice(0, 7) === month) return { state: "ok", dueOn: thisMonthEnd, lastOn };
  const previous = previousMonth(month);
  if (previous >= stay.admittedOn.slice(0, 7) && (lastOn === null || lastOn.slice(0, 7) < previous)) {
    return { state: "overdue", dueOn: monthEnd(previous), lastOn };
  }
  const dueSoonFrom = addLocalDays(thisMonthEnd, -(WEIGHT_DUE_SOON_DAYS - 1));
  return { state: today >= dueSoonFrom ? "dueSoon" : "ok", dueOn: thisMonthEnd, lastOn };
}

// The state of one clock for a resident on `today`; null when they aren't
// current (moved-out residents have no due dates). See ComplianceInput for
// which admission each clock runs from.
export function complianceState(kind: ComplianceKind, input: ComplianceInput, today: string): ComplianceState | null {
  requireDate(today);
  const { stay } = input;
  if (stay === null) return null;
  const anchor = anchorOf(kind, { ...input, stay });
  return kind === "weight" ? weightState(anchor, input.lastOn, today) : annualState(kind, anchor, input.lastOn, today);
}

// One resident's inputs as residents.complianceInputs returns them.
export type ResidentComplianceInputs = {
  stay: StayInput | null;
  firstAdmission: StayInput | null;
  assessmentPlanOn: string | null;
  careAgreementOn: string | null;
  healthAppraisalOn: string | null;
  lastWeighedOn: string | null;
};

const LAST_ON: Record<ComplianceKind, keyof Omit<ResidentComplianceInputs, "stay" | "firstAdmission">> = {
  assessmentPlan: "assessmentPlanOn",
  careAgreement: "careAgreementOn",
  healthAppraisal: "healthAppraisalOn",
  weight: "lastWeighedOn",
};

function stateOf(kind: ComplianceKind, resident: ResidentComplianceInputs, today: string): ComplianceState | null {
  return complianceState(
    kind,
    { stay: resident.stay, firstAdmission: resident.firstAdmission, lastOn: resident[LAST_ON[kind]] },
    today,
  );
}

// The count behind "2 forms due": clocks that are due soon, overdue or
// missing, over every resident given.
export function formsDue(inputs: readonly ResidentComplianceInputs[], today: string): number {
  let count = 0;
  for (const resident of inputs) {
    for (const kind of [...ANNUAL_KINDS, "weight"] as const) {
      const state = stateOf(kind, resident, today);
      if (state !== null && state.state !== "ok") count++;
    }
  }
  return count;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// "Due Mar 3" / "Overdue since Jan 12" / "Missing: due at move-in (Jan 5)";
// for weight "Weighed Dec 3" / "Due by Dec 31" / "No weight for November".
export function describeDue(kind: ComplianceKind, state: ComplianceState): string {
  if (kind === "weight") {
    if (state.state === "overdue") return `No weight for ${MONTH_NAMES[Number(state.dueOn.slice(5, 7)) - 1]}`;
    if (state.lastOn !== null && state.lastOn.slice(0, 7) === state.dueOn.slice(0, 7)) {
      return `Weighed ${formatMonthDay(state.lastOn)}`;
    }
    return `Due by ${formatMonthDay(state.dueOn)}`;
  }
  switch (state.state) {
    case "overdue":
      return `Overdue since ${formatMonthDay(state.dueOn)}`;
    case "missing":
      return `Missing: due at move-in (${formatMonthDay(state.dueOn)})`;
    default:
      return `Due ${formatMonthDay(state.dueOn)}`;
  }
}

// The record checklist (§4.3): what the licensing consultant looks for,
// derived from the face sheet, details and compliance inputs. Runs in the
// browser with today in the home's zone (queries can't read the clock).
export type ChecklistRecord = {
  status: ResidentStatus;
  contactRoles: readonly ContactRole[];
  insuranceTypes: readonly InsuranceType[];
  dnrStatus: DnrStatus;
  // Types of the resident's active (not voided) documents.
  documentTypes: readonly DocumentType[];
  compliance: ResidentComplianceInputs;
};

export type ChecklistItem =
  | "identity"
  | "representative"
  | "placingAgency"
  | "physician"
  | "hospital"
  | "insurance"
  | "dnr"
  | ComplianceKind
  | "dischargeNotice";

// ok ✓, warning ⚠, missing ✗. `detail`: what to do, or the due text.
export type ChecklistLine = { item: ChecklistItem; state: "ok" | "warning" | "missing"; detail: string | null };

const ok = (item: ChecklistItem): ChecklistLine => ({ item, state: "ok", detail: null });

export function recordChecklist(record: ChecklistRecord, today: string): ChecklistLine[] {
  const has = (...roles: ContactRole[]) => roles.some((role) => record.contactRoles.includes(role));
  const lines: ChecklistLine[] = [
    ok("identity"),
    has("guardian", "representative")
      ? ok("representative")
      : { item: "representative", state: "missing", detail: "Add a representative" },
    has("case_manager", "placing_agency")
      ? ok("placingAgency")
      : { item: "placingAgency", state: "warning", detail: "Add if the resident has one" },
    has("physician") ? ok("physician") : { item: "physician", state: "missing", detail: "Add a doctor" },
    has("hospital") ? ok("hospital") : { item: "hospital", state: "missing", detail: "Add a hospital" },
    record.insuranceTypes.length > 0
      ? ok("insurance")
      : { item: "insurance", state: "missing", detail: "Add the insurance type" },
    record.dnrStatus === "not_recorded"
      ? { item: "dnr", state: "missing", detail: "DNR status not recorded" }
      : record.dnrStatus === "dnr" && !record.documentTypes.includes("dnrOrder")
        ? { item: "dnr", state: "warning", detail: "Upload the DNR order" }
        : ok("dnr"),
  ];
  for (const kind of [...ANNUAL_KINDS, "weight"] as const) {
    const state = stateOf(kind, record.compliance, today);
    if (state === null) continue;
    lines.push({
      item: kind,
      state: state.state === "ok" ? "ok" : state.state === "dueSoon" ? "warning" : "missing",
      detail: describeDue(kind, state),
    });
  }
  if (record.status === "moved_out") {
    lines.push(
      record.documentTypes.includes("dischargeNotice")
        ? ok("dischargeNotice")
        : { item: "dischargeNotice", state: "warning", detail: "Keep the 30-day discharge notice" },
    );
  }
  return lines;
}
