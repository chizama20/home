// Service plan field rules (Step 11a, docs/step-11-phase0-domain-model.md
// §4.3, §5.2). Pure, shared with the plan wizard. Messages are fixed text:
// never a goal, description or name.
import { appError } from "./errors";
import { NOTE_COLUMNS, type NoteForm } from "./noteForms";
import type { PlanAuthorized, PlanObjective } from "./noteValidators";

export const PLAN_TEXT_MAX = 200;
export const PLAN_NAME_MAX = 80;
export const TYPICAL_MIN = 5;
export const TYPICAL_MAX = 480;
export const MINUTES_PER_DAY_MAX = 1440;
// The versions servicePlans.forResident lists, and the cap on creating more.
export const MAX_PLAN_VERSIONS = 100;

export type PlanFieldsInput = {
  program?: "IDD" | "AMI";
  crspName?: string;
  scCmName?: string;
  goals: string[];
  authorized: PlanAuthorized[];
  objectives: PlanObjective[];
};

export type PlanFields = {
  program?: "IDD" | "AMI";
  crspName?: string;
  scCmName?: string;
  goals: string[];
  authorized: PlanAuthorized[];
  objectives: PlanObjective[];
};

const text = (value: string, max: number): string | null => {
  const trimmed = value.trim();
  return trimmed === "" || trimmed.length > max ? null : trimmed;
};

// The fields cleaned and checked against the form (§4.3), or VALIDATION.
// Header fields the form doesn't carry are refused, so nothing is stored
// that its print can't show.
export function checkPlanFields(form: NoteForm, input: PlanFieldsInput): PlanFields {
  const out: PlanFields = { goals: [], authorized: [], objectives: [] };
  if (input.program !== undefined) {
    if (!form.header.program) throw appError("VALIDATION", "This form has no program", "program");
    out.program = input.program;
  }
  for (const field of ["crspName", "scCmName"] as const) {
    const value = input[field];
    if (value === undefined || value.trim() === "") continue;
    if (!form.header.crspScCm) throw appError("VALIDATION", "This form has no CRSP or SC/CM", field);
    const clean = text(value, PLAN_NAME_MAX);
    if (clean === null) throw appError("VALIDATION", `Keep it to ${PLAN_NAME_MAX} characters or fewer`, field);
    out[field] = clean;
  }
  if (input.goals.length > form.header.maxGoals) {
    throw appError("VALIDATION", `Add at most ${form.header.maxGoals} goals`, "goals");
  }
  for (const goal of input.goals) {
    const clean = text(goal, PLAN_TEXT_MAX);
    if (clean === null) throw appError("VALIDATION", `Write each goal in ${PLAN_TEXT_MAX} characters or fewer`, "goals");
    out.goals.push(clean);
  }
  if (input.authorized.length > 0 && !form.header.authorized) {
    throw appError("VALIDATION", "This form has no authorized hours", "authorized");
  }
  const services = new Set(form.services.map((service) => service.code));
  const seenServices = new Set<string>();
  for (const row of input.authorized) {
    if (!services.has(row.service) || seenServices.has(row.service)) {
      throw appError("VALIDATION", "Pick each service once", "authorized");
    }
    if (!Number.isInteger(row.minutesPerDay) || row.minutesPerDay < 0 || row.minutesPerDay > MINUTES_PER_DAY_MAX) {
      throw appError("VALIDATION", "Enter 0 to 1,440 minutes a day", "authorized");
    }
    seenServices.add(row.service);
    out.authorized.push({ service: row.service, minutesPerDay: row.minutesPerDay });
  }
  if (input.objectives.length === 0) throw appError("VALIDATION", "Pick at least one objective", "objectives");
  const codes = new Set(form.objectives.map((objective) => objective.code));
  const seenCodes = new Set<string>();
  for (const objective of input.objectives) {
    if (!codes.has(objective.code) || seenCodes.has(objective.code)) {
      throw appError("VALIDATION", "Pick each objective once", "objectives");
    }
    seenCodes.add(objective.code);
    const description = text(objective.description, PLAN_TEXT_MAX);
    if (description === null) {
      throw appError("VALIDATION", `Describe each objective in ${PLAN_TEXT_MAX} characters or fewer`, "objectives");
    }
    const columns = NOTE_COLUMNS.filter((column) => objective.columns.includes(column));
    if (columns.length === 0 || columns.length !== objective.columns.length) {
      throw appError("VALIDATION", "Pick the shifts for each objective", "objectives");
    }
    const typical = objective.typicalMinutes;
    if (typical !== undefined && (!Number.isInteger(typical) || typical < TYPICAL_MIN || typical > TYPICAL_MAX)) {
      throw appError("VALIDATION", `Typical minutes are ${TYPICAL_MIN} to ${TYPICAL_MAX}`, "objectives");
    }
    out.objectives.push({ code: objective.code, description, columns, ...(typical === undefined ? {} : { typicalMinutes: typical }) });
  }
  return out;
}

// A version's fields moved to another form (upgradeForm, §5.2): objectives
// and authorized services carry over by code; header fields the new form
// lacks are dropped. Returns the dropped objective codes.
export function carryToForm(form: NoteForm, fields: PlanFields): { input: PlanFieldsInput; droppedCodes: string[] } {
  const codes = new Set(form.objectives.map((objective) => objective.code));
  const services = new Set(form.services.map((service) => service.code));
  return {
    input: {
      ...(form.header.program && fields.program !== undefined ? { program: fields.program } : {}),
      ...(form.header.crspScCm && fields.crspName !== undefined ? { crspName: fields.crspName } : {}),
      ...(form.header.crspScCm && fields.scCmName !== undefined ? { scCmName: fields.scCmName } : {}),
      goals: fields.goals,
      authorized: form.header.authorized ? fields.authorized.filter((row) => services.has(row.service)) : [],
      objectives: fields.objectives.filter((objective) => codes.has(objective.code)),
    },
    droppedCodes: fields.objectives.filter((objective) => !codes.has(objective.code)).map((objective) => objective.code),
  };
}
