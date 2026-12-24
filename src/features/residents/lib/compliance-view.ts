import {
  ANNUAL_KINDS,
  complianceState,
  describeDue,
  formsDue,
  recordChecklist,
  type ChecklistItem,
  type ChecklistRecord,
  type ComplianceKind,
  type ResidentComplianceInputs,
} from "../../../../convex/lib/residentCompliance";
import type { Tone } from "./resident-copy";

// The admin checklist and the Dash count (Step 10b, spec §2.2, §5.4). The
// states come from convex/lib/residentCompliance.ts, the same rules the
// server uses, run with today in the resident's home zone.

export const CHECKLIST_LABELS: Record<ComplianceKind, string> = {
  assessmentPlan: "Assessment plan",
  careAgreement: "Resident care agreement",
  healthAppraisal: "Health care appraisal",
  weight: "Monthly weight",
};

const LAST_ON: Record<ComplianceKind, keyof Omit<ResidentComplianceInputs, "stay" | "firstAdmission">> = {
  assessmentPlan: "assessmentPlanOn",
  careAgreement: "careAgreementOn",
  healthAppraisal: "healthAppraisalOn",
  weight: "lastWeighedOn",
};

export type ChecklistRow = {
  kind: ComplianceKind;
  label: string;
  // Always words, never colour alone.
  chip: { label: string; tone: Tone };
  // "Due Mar 3", "Overdue since Jan 12", "Weighed Dec 3".
  text: string;
};

// One row per clock; empty for a resident who isn't current (no due dates).
export function checklistRows(inputs: ResidentComplianceInputs, today: string): ChecklistRow[] {
  const rows: ChecklistRow[] = [];
  for (const kind of [...ANNUAL_KINDS, "weight"] as const) {
    const state = complianceState(
      kind,
      { stay: inputs.stay, firstAdmission: inputs.firstAdmission, lastOn: inputs[LAST_ON[kind]] },
      today,
    );
    if (state === null) continue;
    rows.push({ kind, label: CHECKLIST_LABELS[kind], chip: chipFor(kind, state), text: describeDue(kind, state) });
  }
  return rows;
}

function chipFor(kind: ComplianceKind, state: NonNullable<ReturnType<typeof complianceState>>): ChecklistRow["chip"] {
  switch (state.state) {
    case "overdue":
      return { label: "Overdue", tone: "destructive" };
    case "dueSoon":
      return { label: "Due soon", tone: "warning" };
    case "missing":
      return { label: "Missing", tone: "warning" };
    case "ok":
      if (kind === "weight" && (state.lastOn === null || state.lastOn.slice(0, 7) !== state.dueOn.slice(0, 7))) {
        return { label: "Due this month", tone: "neutral" };
      }
      return { label: "Done", tone: "neutral" };
  }
}

// The weight flag beside the weights list: the weight row's chip.
export function weightFlag(inputs: ResidentComplianceInputs, today: string): ChecklistRow | null {
  return checklistRows(inputs, today).find((row) => row.kind === "weight") ?? null;
}

// The Dash card: "3 forms due at Merritt", or null when nothing is due.
// Counts dates only: the query carries no ids or names.
export function formsDueText(inputs: readonly ResidentComplianceInputs[], today: string, homeName: string): string | null {
  const count = formsDue(inputs, today);
  if (count === 0) return null;
  return `${count} ${count === 1 ? "form" : "forms"} due at ${homeName}`;
}

const RECORD_LABELS: Record<Exclude<ChecklistItem, ComplianceKind>, string> = {
  identity: "Name and date of birth",
  representative: "Guardian or representative",
  placingAgency: "Case manager or placing agency",
  physician: "Doctor",
  hospital: "Hospital",
  insurance: "Insurance",
  dnr: "DNR status",
  dischargeNotice: "Discharge notice",
};

const isComplianceKind = (item: ChecklistItem): item is ComplianceKind =>
  item === "weight" || (ANNUAL_KINDS as readonly string[]).includes(item);

export type RecordRow = { item: ChecklistItem; label: string; chip: ChecklistRow["chip"]; text: string | null };

// The whole record checklist (recordChecklist, the server's rules): what
// the record still needs, then the due dates with their "Due soon" /
// "Overdue" chips from checklistRows.
export function recordRows(record: ChecklistRecord, today: string): RecordRow[] {
  const dated = new Map(checklistRows(record.compliance, today).map((row) => [row.kind, row]));
  return recordChecklist(record, today).map((line): RecordRow => {
    if (isComplianceKind(line.item)) {
      const row = dated.get(line.item);
      if (row) return { item: line.item, label: row.label, chip: row.chip, text: row.text };
    }
    const label = isComplianceKind(line.item) ? CHECKLIST_LABELS[line.item] : RECORD_LABELS[line.item];
    const chip: ChecklistRow["chip"] =
      line.state === "ok"
        ? { label: "Done", tone: "neutral" }
        : line.state === "warning"
          ? { label: "Check", tone: "warning" }
          : { label: "Missing", tone: "warning" };
    return { item: line.item, label, chip, text: line.detail };
  });
}

// The admin list's amber "2 forms due" badges: each current resident's
// count, by residentId, from the same formsDue rule as the Dash. Residents
// with nothing due are left out.
export function formsDueById(
  rows: readonly (ResidentComplianceInputs & { residentId: string })[],
  today: string,
): Map<string, number> {
  const due = new Map<string, number>();
  for (const row of rows) {
    const count = formsDue([row], today);
    if (count > 0) due.set(row.residentId, count);
  }
  return due;
}

export const formsDueBadge = (count: number) => (count === 1 ? "1 form due" : `${count} forms due`);
