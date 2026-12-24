// Built-in Note Forms (Step 11a, docs/step-11-phase0-domain-model.md §2.2,
// §3.2): printed document definitions as immutable code constants, keyed
// `key@version` with integer versions. A published version never changes
// (noteForms.test.ts pins each one's hash); a payer's revision is a new
// version. What a form decides is data (services, codes, rules, labels), so
// a new payer style is a new constant, never a schema change.
//
// Pure, no server imports: the plan wizard and the print views read the
// same constants.
import { presetHash } from "./settingsCore";

export type NoteColumn = "AM" | "PM" | "MN";
export const NOTE_COLUMNS: readonly NoteColumn[] = ["AM", "PM", "MN"];

// A task code's kind decides its behaviour (§2.2), so a new form needs no
// code change.
export type TaskKind = "service" | "refusal" | "elsewhere" | "absence";
export type ProgressRule = "required" | "optional" | "hidden";

export type NoteService = {
  code: string;
  label: string;
  // The billing code ("H2016"), or null.
  billingCode: string | null;
  // How the payer counts it ("day": per diem), or null.
  unit: "day" | null;
};

export type NoteObjective = { code: string; service: string; label: string; helper: string | null };
export type NoteTaskCode = { code: string; label: string; kind: TaskKind };
export type NoteProgressCode = { code: string; label: string };

export type NoteForm = {
  key: string;
  version: number;
  name: string;
  // The payer's own revision ("DWIHN rev. 10.2.2023"), display only.
  revisionLabel: string | null;
  services: NoteService[];
  objectives: NoteObjective[];
  taskCodes: NoteTaskCode[];
  progressCodes: NoteProgressCode[];
  // The progress code's rule per task kind.
  progress: Record<TaskKind, ProgressRule>;
  narrativeMax: number;
  // What the plan header carries.
  header: { program: boolean; mhwinId: boolean; crspScCm: boolean; authorized: boolean; maxGoals: number };
  supervisorReview: "required" | "optional";
  // Billable only at a certified specialised residential home (H2016/T1020):
  // the plan wizard warns when the home isn't one.
  requiresSpecializedHome: boolean;
  columnLabels: Record<NoteColumn, string>;
  attestation: string;
  reviewAttestation: string;
};

const DWIHN_LICENSED_V1: NoteForm = {
  key: "dwihn_licensed",
  version: 1,
  name: "DWIHN Daily Progress Note · Licensed settings (H2016 & T1020)",
  revisionLabel: "DWIHN rev. 10.2.2023",
  services: [
    { code: "CLS", label: "Community Living Supports", billingCode: "H2016", unit: "day" },
    { code: "PC", label: "Personal Care", billingCode: "T1020", unit: "day" },
  ],
  objectives: [
    { code: "C1", service: "CLS", label: "Meal preparation / kitchen skills", helper: null },
    { code: "C2", service: "CLS", label: "Laundry", helper: null },
    { code: "C3", service: "CLS", label: "Housekeeping skills", helper: null },
    { code: "C4", service: "CLS", label: "Behavioral interventions needed", helper: null },
    { code: "C5", service: "CLS", label: "Total shopping", helper: null },
    { code: "C6", service: "CLS", label: "Money management", helper: null },
    { code: "C7", service: "CLS", label: "Community / socialization skills", helper: null },
    { code: "C8", service: "CLS", label: "Attending medical appointments", helper: null },
    {
      code: "C9",
      service: "CLS",
      label: "Medication instruction skills",
      helper: "Reminding and watching = C9 (CLS). Hands-on help = P6 (PC).",
    },
    {
      code: "C10",
      service: "CLS",
      label: "Health and safety / medical complexity",
      helper: "Overnight checks go here if the plan calls for them",
    },
    { code: "C11", service: "CLS", label: "Symptoms / stress management skills", helper: null },
    { code: "P1", service: "PC", label: "Eating / feeding", helper: null },
    { code: "P2", service: "PC", label: "Toileting", helper: null },
    { code: "P3", service: "PC", label: "Showering / bathing / personal hygiene", helper: null },
    { code: "P4", service: "PC", label: "Dressing", helper: null },
    { code: "P5", service: "PC", label: "Mobility / transferring", helper: null },
    {
      code: "P6",
      service: "PC",
      label: "Medication knowledge / administration",
      helper: "Reminding and watching = C9 (CLS). Hands-on help = P6 (PC).",
    },
    { code: "P7", service: "PC", label: "Complex care", helper: null },
  ],
  taskCodes: [
    { code: "TC", label: "Total care", kind: "service" },
    { code: "M", label: "Monitoring", kind: "service" },
    { code: "PA", label: "Physical assist", kind: "service" },
    { code: "VP", label: "Verbal prompts", kind: "service" },
    { code: "HOH", label: "Hand over hand", kind: "service" },
    { code: "I", label: "Independent", kind: "service" },
    { code: "R", label: "Refusal", kind: "refusal" },
    { code: "ED", label: "Education / day program", kind: "elsewhere" },
    { code: "H", label: "Hospitalization", kind: "absence" },
    { code: "LOA", label: "Leave of absence", kind: "absence" },
  ],
  progressCodes: [
    { code: "IP", label: "Increased progress" },
    { code: "SP", label: "Same progress" },
    { code: "DP", label: "Decreased progress" },
  ],
  progress: { service: "required", refusal: "required", elsewhere: "hidden", absence: "hidden" },
  narrativeMax: 1000,
  header: { program: true, mhwinId: true, crspScCm: true, authorized: true, maxGoals: 4 },
  supervisorReview: "required",
  requiresSpecializedHome: true,
  columnLabels: { AM: "AM", PM: "PM", MN: "MN" },
  attestation: "I provided this service and this note is accurate.",
  reviewAttestation: "I reviewed this note and the totals.",
};

const GENERIC_AFC_V1: NoteForm = {
  key: "generic_afc",
  version: 1,
  name: "Daily care note (generic AFC)",
  revisionLabel: null,
  services: [{ code: "CARE", label: "Daily care", billingCode: null, unit: null }],
  objectives: [
    { code: "MEALS", service: "CARE", label: "Meals", helper: null },
    { code: "HYGIENE", service: "CARE", label: "Hygiene and dressing", helper: null },
    { code: "MEDS", service: "CARE", label: "Medication reminders", helper: null },
    { code: "ACTIVITY", service: "CARE", label: "Activities", helper: null },
    { code: "BEHAVIOR", service: "CARE", label: "Behaviour support", helper: null },
    { code: "SAFETY", service: "CARE", label: "Health and safety", helper: null },
    { code: "NIGHT", service: "CARE", label: "Overnight checks", helper: null },
    { code: "OUTING", service: "CARE", label: "Community outing", helper: null },
    { code: "OTHER", service: "CARE", label: "Other", helper: null },
  ],
  taskCodes: [
    { code: "IND", label: "Independent", kind: "service" },
    { code: "VP", label: "Verbal prompt", kind: "service" },
    { code: "PH", label: "Physical help", kind: "service" },
    { code: "HOH", label: "Hand over hand", kind: "service" },
    { code: "TC", label: "Total care", kind: "service" },
    { code: "W", label: "Watched", kind: "service" },
    { code: "R", label: "Refused", kind: "refusal" },
    { code: "AWAY", label: "Away", kind: "absence" },
  ],
  progressCodes: [
    { code: "B", label: "Better" },
    { code: "S", label: "Same" },
    { code: "W", label: "Worse" },
  ],
  progress: { service: "optional", refusal: "optional", elsewhere: "hidden", absence: "hidden" },
  narrativeMax: 1000,
  header: { program: false, mhwinId: false, crspScCm: false, authorized: false, maxGoals: 4 },
  supervisorReview: "optional",
  requiresSpecializedHome: false,
  columnLabels: { AM: "AM", PM: "PM", MN: "MN" },
  attestation: "I provided this service and this note is accurate.",
  reviewAttestation: "I reviewed this note.",
};

export const NOTE_FORMS: Readonly<Record<string, NoteForm>> = {
  "dwihn_licensed@1": DWIHN_LICENSED_V1,
  "generic_afc@1": GENERIC_AFC_V1,
};

export const formId = (ref: { key: string; version: number }): string => `${ref.key}@${ref.version}`;

// A built-in form by reference, or null.
export function getForm(ref: { key: string; version: number }): NoteForm | null {
  return NOTE_FORMS[formId(ref)] ?? null;
}

// The newest published version of a form key, or null.
export function latestVersion(key: string): number | null {
  const versions = Object.values(NOTE_FORMS)
    .filter((form) => form.key === key)
    .map((form) => form.version);
  return versions.length === 0 ? null : Math.max(...versions);
}

// The form key of a "key@version" reference (an agency's noteFormKey), or
// the string itself when it carries no version.
export const formKeyOf = (reference: string): string => reference.split("@")[0];

// Pins a published version (the hash test): FNV-1a over a key-sorted
// serialisation, the same function that pins presets.
export const formHash = (form: NoteForm): string =>
  presetHash({ key: form.key, version: form.version, label: form.name, values: form });

const CODE = /^[A-Z0-9]{1,8}$/;
const LABEL_MAX = 80;
const HELPER_MAX = 200;

// The bounds every form must meet (§2.2); the list of problems, empty when
// valid. Run by the test over every published form.
export function validateNoteForm(form: NoteForm): string[] {
  const problems: string[] = [];
  const count = (name: string, list: unknown[], min: number, max: number) => {
    if (list.length < min || list.length > max) problems.push(`${name}: ${min}–${max}`);
  };
  count("services", form.services, 1, 4);
  count("objectives", form.objectives, 1, 40);
  count("taskCodes", form.taskCodes, 1, 16);
  count("progressCodes", form.progressCodes, 0, 6);
  const codes = (name: string, list: { code: string; label: string }[]) => {
    const seen = new Set<string>();
    for (const item of list) {
      if (!CODE.test(item.code)) problems.push(`${name}: bad code ${item.code}`);
      if (seen.has(item.code)) problems.push(`${name}: duplicate ${item.code}`);
      seen.add(item.code);
      if (item.label.trim() === "" || item.label.length > LABEL_MAX) problems.push(`${name}: label ${item.code}`);
    }
  };
  codes("services", form.services);
  codes("objectives", form.objectives);
  codes("taskCodes", form.taskCodes);
  codes("progressCodes", form.progressCodes);
  const services = new Set(form.services.map((service) => service.code));
  for (const objective of form.objectives) {
    if (!services.has(objective.service)) problems.push(`objectives: ${objective.code} has no service`);
    if (objective.helper !== null && objective.helper.length > HELPER_MAX) problems.push(`objectives: helper ${objective.code}`);
  }
  if (form.narrativeMax < 200 || form.narrativeMax > 2000) problems.push("narrativeMax: 200–2000");
  if (form.header.maxGoals < 0 || form.header.maxGoals > 4) problems.push("maxGoals: 0–4");
  if (form.progressCodes.length === 0 && Object.values(form.progress).some((rule) => rule === "required")) {
    problems.push("progress: required with no codes");
  }
  return problems;
}
