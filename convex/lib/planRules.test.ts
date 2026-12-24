// Service plan field rules (Step 11a, docs/step-11-phase0-domain-model.md
// §4.3, §5.2) and the upgradeForm carry-over.
import { describe, expect, test } from "vitest";
import { NOTE_FORMS } from "./noteForms";
import { carryToForm, checkPlanFields, type PlanFieldsInput } from "./planRules";

const dwihn = NOTE_FORMS["dwihn_licensed@1"];
const generic = NOTE_FORMS["generic_afc@1"];
const ok: PlanFieldsInput = {
  program: "IDD",
  crspName: "  Acme CRSP ",
  scCmName: "",
  goals: [" Cook a meal "],
  authorized: [{ service: "CLS", minutesPerDay: 120 }],
  objectives: [{ code: "C1", description: " Make breakfast ", columns: ["PM", "AM"], typicalMinutes: 30 }],
};

const fieldOf = (run: () => unknown) => {
  try {
    run();
    return null;
  } catch (error) {
    return (error as { data: { field?: string } }).data.field ?? "(none)";
  }
};

describe("checkPlanFields", () => {
  test("cleans text, drops an empty name, orders columns AM → MN", () => {
    expect(checkPlanFields(dwihn, ok)).toEqual({
      program: "IDD",
      crspName: "Acme CRSP",
      goals: ["Cook a meal"],
      authorized: [{ service: "CLS", minutesPerDay: 120 }],
      objectives: [{ code: "C1", description: "Make breakfast", columns: ["AM", "PM"], typicalMinutes: 30 }],
    });
  });

  test.each<[string, Partial<PlanFieldsInput>, string]>([
    ["five goals", { goals: ["a", "b", "c", "d", "e"] }, "goals"],
    ["a blank goal", { goals: [" "] }, "goals"],
    ["an unknown service", { authorized: [{ service: "CARE", minutesPerDay: 1 }] }, "authorized"],
    ["a service twice", { authorized: [{ service: "CLS", minutesPerDay: 1 }, { service: "CLS", minutesPerDay: 2 }] }, "authorized"],
    ["over a day of minutes", { authorized: [{ service: "PC", minutesPerDay: 1441 }] }, "authorized"],
    ["no objectives", { objectives: [] }, "objectives"],
    ["an objective not on the form", { objectives: [{ code: "MEALS", description: "x", columns: ["AM"] }] }, "objectives"],
    ["no columns", { objectives: [{ code: "C1", description: "x", columns: [] }] }, "objectives"],
    ["a column twice", { objectives: [{ code: "C1", description: "x", columns: ["AM", "AM"] }] }, "objectives"],
    ["typical minutes too low", { objectives: [{ code: "C1", description: "x", columns: ["AM"], typicalMinutes: 4 }] }, "objectives"],
    ["a long description", { objectives: [{ code: "C1", description: "x".repeat(201), columns: ["AM"] }] }, "objectives"],
    ["a long CRSP name", { crspName: "x".repeat(81) }, "crspName"],
  ])("refuses %s", (_name, patch, field) => {
    expect(fieldOf(() => checkPlanFields(dwihn, { ...ok, ...patch }))).toBe(field);
  });

  test("refuses header fields the form doesn't print", () => {
    const base = { goals: [], authorized: [], objectives: [{ code: "MEALS", description: "x", columns: ["AM" as const] }] };
    expect(fieldOf(() => checkPlanFields(generic, base))).toBeNull();
    expect(fieldOf(() => checkPlanFields(generic, { ...base, program: "IDD" }))).toBe("program");
    expect(fieldOf(() => checkPlanFields(generic, { ...base, scCmName: "Pat" }))).toBe("scCmName");
    expect(fieldOf(() => checkPlanFields(generic, { ...base, authorized: [{ service: "CARE", minutesPerDay: 5 }] }))).toBe("authorized");
  });
});

describe("carryToForm", () => {
  test("objectives carry by code; the rest are reported; header fields the form lacks drop", () => {
    const fields = checkPlanFields(dwihn, ok);
    const { input, droppedCodes } = carryToForm(generic, fields);
    expect(droppedCodes).toEqual(["C1"]);
    expect(input).toEqual({ goals: ["Cook a meal"], authorized: [], objectives: [] });
    expect(carryToForm(dwihn, fields)).toEqual({ input: fields, droppedCodes: [] });
  });
});
