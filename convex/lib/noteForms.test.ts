// Built-in Note Forms (Step 11a, docs/step-11-phase0-domain-model.md §2.2):
// each published key@version is pinned by hash, and every form meets the
// bounds.
import { describe, expect, test } from "vitest";
import { formHash, formKeyOf, getForm, latestVersion, NOTE_FORMS, validateNoteForm } from "./noteForms";

// A published form never changes: a fix is a new version. Never edit a
// hash here; add a new form version instead.
const PINNED: Record<string, string> = {
  "dwihn_licensed@1": "33581817",
  "generic_afc@1": "e893eb11",
};

describe("NOTE_FORMS", () => {
  test("every published version is pinned and keyed by its own key@version", () => {
    expect(Object.keys(NOTE_FORMS).sort()).toEqual(Object.keys(PINNED).sort());
    for (const [id, form] of Object.entries(NOTE_FORMS)) {
      expect(`${form.key}@${form.version}`).toBe(id);
      expect(formHash(form), id).toBe(PINNED[id]);
    }
  });

  test("every form meets the bounds", () => {
    for (const form of Object.values(NOTE_FORMS)) expect(validateNoteForm(form), form.key).toEqual([]);
  });

  test("DWIHN: CLS H2016 + PC T1020, C1–C11 and P1–P7, progress required for services, hidden for ED/H/LOA", () => {
    const form = getForm({ key: "dwihn_licensed", version: 1 })!;
    expect(form.services.map((s) => [s.code, s.billingCode])).toEqual([["CLS", "H2016"], ["PC", "T1020"]]);
    expect(form.objectives.filter((o) => o.service === "CLS")).toHaveLength(11);
    expect(form.objectives.filter((o) => o.service === "PC")).toHaveLength(7);
    expect(form.progress).toEqual({ service: "required", refusal: "required", elsewhere: "hidden", absence: "hidden" });
    expect(form.taskCodes.find((t) => t.code === "ED")?.kind).toBe("elsewhere");
    expect(form.header).toMatchObject({ program: true, crspScCm: true, authorized: true, maxGoals: 4 });
    expect(form.requiresSpecializedHome).toBe(true);
  });

  test("generic: one service, optional progress, goals only in the header", () => {
    const form = getForm({ key: "generic_afc", version: 1 })!;
    expect(form.services).toHaveLength(1);
    expect(form.progress.service).toBe("optional");
    expect(form.header).toMatchObject({ program: false, crspScCm: false, authorized: false, maxGoals: 4 });
    expect(form.requiresSpecializedHome).toBe(false);
  });

  test("lookups", () => {
    expect(getForm({ key: "dwihn_licensed", version: 9 })).toBeNull();
    expect(latestVersion("dwihn_licensed")).toBe(1);
    expect(latestVersion("nope")).toBeNull();
    expect(formKeyOf("dwihn_licensed@1")).toBe("dwihn_licensed");
  });
});

describe("validateNoteForm", () => {
  test("catches bad codes, duplicates, orphan objectives and the narrative bounds", () => {
    const form = structuredClone(NOTE_FORMS["generic_afc@1"]);
    form.objectives.push({ code: "MEALS", service: "NOPE", label: "x", helper: null });
    form.taskCodes.push({ code: "toolongcode", label: "x", kind: "service" });
    form.narrativeMax = 50;
    const problems = validateNoteForm(form);
    expect(problems).toEqual(
      expect.arrayContaining([
        "objectives: duplicate MEALS",
        "objectives: MEALS has no service",
        "taskCodes: bad code toolongcode",
        "narrativeMax: 200–2000",
      ]),
    );
  });
});
