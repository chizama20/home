import { describe, expect, test } from "vitest";
import {
  addYears,
  ANNUAL_KINDS,
  complianceState,
  describeDue,
  formsDue,
  type ChecklistRecord,
  recordChecklist,
  type ResidentComplianceInputs,
  type StayInput,
} from "./residentCompliance";

const STAY: StayInput = { admittedOn: "2026-12-01", emergency: false };

// firstAdmission defaults to the stay itself (no home move since).
function state(
  kind: Parameters<typeof complianceState>[0],
  lastOn: string | null,
  today: string,
  stay: StayInput | null = STAY,
  firstAdmission: StayInput | null = stay,
) {
  return complianceState(kind, { stay, firstAdmission, lastOn }, today);
}

describe("addYears", () => {
  test("same month and day; Feb 29 becomes Feb 28", () => {
    expect(addYears("2027-03-01", 1)).toBe("2028-03-01");
    expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
    expect(addYears("2028-02-29", 4)).toBe("2032-02-29");
  });
});

describe("annual forms", () => {
  test.each(ANNUAL_KINDS)("%s with no document: missing on move-in day, overdue the day after", (kind) => {
    expect(state(kind, null, "2026-12-01")).toEqual({ state: "missing", dueOn: "2026-12-01", lastOn: null });
    expect(state(kind, null, "2026-12-02")?.state).toBe("overdue");
  });

  test("an emergency admission adds the grace days: +7 assessment plan, +30 appraisal, +0 care agreement", () => {
    const emergency = { admittedOn: "2026-12-01", emergency: true };
    expect(state("assessmentPlan", null, "2026-12-08", emergency)).toMatchObject({ state: "missing", dueOn: "2026-12-08" });
    expect(state("assessmentPlan", null, "2026-12-09", emergency)?.state).toBe("overdue");
    expect(state("healthAppraisal", null, "2026-12-20", emergency)).toMatchObject({ state: "missing", dueOn: "2026-12-31" });
    expect(state("careAgreement", null, "2026-12-01", emergency)).toMatchObject({ dueOn: "2026-12-01" });
  });

  test("per-type pre-admission windows: appraisal 90 days, the others 30", () => {
    // 2026-12-01 minus 89 / 90 / 91 days.
    expect(state("healthAppraisal", "2026-09-03", "2026-12-01")).toMatchObject({ state: "ok", dueOn: "2027-09-03" });
    expect(state("healthAppraisal", "2026-09-02", "2026-12-01")?.state).toBe("ok");
    expect(state("healthAppraisal", "2026-09-01", "2026-12-01")?.state).toBe("missing");
    // 29 / 30 / 31 days.
    expect(state("assessmentPlan", "2026-11-02", "2026-12-01")?.state).toBe("ok");
    expect(state("careAgreement", "2026-11-01", "2026-12-01")?.state).toBe("ok");
    expect(state("careAgreement", "2026-10-31", "2026-12-01")?.state).toBe("missing");
  });

  test("due soon from 30 days before the due date; overdue the day after it", () => {
    const stay = { admittedOn: "2025-06-01", emergency: false };
    expect(state("careAgreement", "2026-01-10", "2026-12-10", stay)).toEqual({ state: "ok", dueOn: "2027-01-10", lastOn: "2026-01-10" });
    expect(state("careAgreement", "2026-01-10", "2026-12-11", stay)?.state).toBe("dueSoon");
    expect(state("careAgreement", "2026-01-10", "2027-01-10", stay)?.state).toBe("dueSoon");
    expect(state("careAgreement", "2026-01-10", "2027-01-11", stay)?.state).toBe("overdue");
  });

  test("a leap-day form is due Feb 28 the next year", () => {
    const stay = { admittedOn: "2028-02-01", emergency: false };
    expect(state("assessmentPlan", "2028-02-29", "2028-03-01", stay)?.dueOn).toBe("2029-02-28");
  });

  test("a move to another home restarts the assessment plan and care agreement, not the appraisal (PLAN §11)", () => {
    const admitted = { admittedOn: "2026-05-01", emergency: false };
    const newHome = { admittedOn: "2026-12-01", emergency: false };
    for (const kind of ["assessmentPlan", "careAgreement"] as const) {
      expect(state(kind, "2026-06-01", "2026-12-01", newHome, admitted)).toEqual({
        state: "missing",
        dueOn: "2026-12-01",
        lastOn: "2026-06-01",
      });
    }
    // A 6-month-old appraisal from the first home still counts.
    expect(state("healthAppraisal", "2026-06-01", "2026-12-01", newHome, admitted)).toEqual({
      state: "ok",
      dueOn: "2027-06-01",
      lastOn: "2026-06-01",
    });
  });

  test("a readmission (a new move_in) restarts all three", () => {
    const readmitted = { admittedOn: "2026-12-01", emergency: false };
    for (const kind of ANNUAL_KINDS) {
      expect(state(kind, "2026-06-01", "2026-12-01", readmitted, readmitted)?.state).toBe("missing");
    }
  });

  test("the appraisal's emergency grace comes from the admission, not the transfer", () => {
    const admitted = { admittedOn: "2026-11-20", emergency: true };
    const newHome = { admittedOn: "2026-11-25", emergency: false };
    expect(state("healthAppraisal", null, "2026-12-10", newHome, admitted)).toMatchObject({
      state: "missing",
      dueOn: "2026-12-20",
    });
  });

  test("residents who aren't current have no due dates", () => {
    expect(state("healthAppraisal", null, "2026-12-22", null)).toBeNull();
    expect(state("weight", null, "2026-12-22", null)).toBeNull();
  });
});

describe("weight (calendar months from the admission month)", () => {
  const stay = { admittedOn: "2026-11-10", emergency: false };

  test("the admission month: due by its end, due soon in its last 7 days", () => {
    expect(state("weight", null, "2026-11-23", stay)).toEqual({ state: "ok", dueOn: "2026-11-30", lastOn: null });
    expect(state("weight", null, "2026-11-24", stay)?.state).toBe("dueSoon");
    expect(state("weight", null, "2026-12-01", { admittedOn: "2026-12-01", emergency: false })?.state).toBe("ok");
  });

  test("a month that ended without a weight is overdue", () => {
    expect(state("weight", null, "2026-12-05", stay)).toEqual({ state: "overdue", dueOn: "2026-11-30", lastOn: null });
    expect(state("weight", "2026-10-15", "2026-12-05", stay)?.state).toBe("overdue");
  });

  test("weighed last month: this month is due by its end; weighed this month: ok", () => {
    expect(state("weight", "2026-11-28", "2026-12-05", stay)).toEqual({ state: "ok", dueOn: "2026-12-31", lastOn: "2026-11-28" });
    expect(state("weight", "2026-12-03", "2026-12-28", stay)).toEqual({ state: "ok", dueOn: "2026-12-31", lastOn: "2026-12-03" });
  });

  test("a home move doesn't restart the weight clock: a month missed at the old home is overdue", () => {
    const admitted = { admittedOn: "2026-10-05", emergency: false };
    const newHome = { admittedOn: "2026-12-02", emergency: false };
    expect(state("weight", "2026-10-20", "2026-12-05", newHome, admitted)).toEqual({
      state: "overdue",
      dueOn: "2026-11-30",
      lastOn: "2026-10-20",
    });
  });

  // Current rule: the admission month counts even when it's one day long.
  // Whether a Jan 31 move-in owes a January weight is open (spec §16).
  test("admission on the last day of a month: that month is owed", () => {
    const lastDay = { admittedOn: "2027-01-31", emergency: false };
    expect(state("weight", null, "2027-01-31", lastDay)).toMatchObject({ state: "dueSoon", dueOn: "2027-01-31" });
    expect(state("weight", null, "2027-02-01", lastDay)).toMatchObject({ state: "overdue", dueOn: "2027-01-31" });
  });

  test("month ends across a year and in February", () => {
    expect(state("weight", "2026-12-15", "2027-01-03", stay)?.state).toBe("ok");
    expect(state("weight", "2026-11-15", "2027-01-03", stay)).toMatchObject({ state: "overdue", dueOn: "2026-12-31" });
    expect(state("weight", "2027-01-20", "2027-02-21", stay)?.state).toBe("ok");
    expect(state("weight", "2027-01-20", "2027-02-22", stay)).toMatchObject({ state: "dueSoon", dueOn: "2027-02-28" });
  });
});

describe("formsDue", () => {
  test("counts due soon, overdue and missing clocks across residents; skips moved-out", () => {
    const newResident = {
      stay: { admittedOn: "2026-12-20", emergency: false },
      firstAdmission: { admittedOn: "2026-12-20", emergency: false },
      assessmentPlanOn: null,
      careAgreementOn: null,
      healthAppraisalOn: null,
      lastWeighedOn: null,
    };
    const upToDate = {
      stay: { admittedOn: "2025-06-01", emergency: false },
      firstAdmission: { admittedOn: "2025-06-01", emergency: false },
      assessmentPlanOn: "2026-06-01",
      careAgreementOn: "2026-06-01",
      healthAppraisalOn: "2026-06-01",
      lastWeighedOn: "2026-12-02",
    };
    const movedOut = { ...newResident, stay: null, firstAdmission: null };
    expect(formsDue([newResident, upToDate, movedOut], "2026-12-22")).toBe(3);
    expect(formsDue([newResident], "2026-12-25")).toBe(4);
  });
});

describe("describeDue", () => {
  test("annual forms", () => {
    expect(describeDue("careAgreement", { state: "ok", dueOn: "2027-03-03", lastOn: "2026-03-03" })).toBe("Due Mar 3");
    expect(describeDue("careAgreement", { state: "dueSoon", dueOn: "2027-03-03", lastOn: "2026-03-03" })).toBe("Due Mar 3");
    expect(describeDue("careAgreement", { state: "overdue", dueOn: "2027-01-12", lastOn: null })).toBe("Overdue since Jan 12");
    expect(describeDue("healthAppraisal", { state: "missing", dueOn: "2027-01-05", lastOn: null })).toBe(
      "Missing: due at move-in (Jan 5)",
    );
  });

  test("weight", () => {
    expect(describeDue("weight", { state: "ok", dueOn: "2026-12-31", lastOn: "2026-12-03" })).toBe("Weighed Dec 3");
    expect(describeDue("weight", { state: "ok", dueOn: "2026-12-31", lastOn: "2026-11-28" })).toBe("Due by Dec 31");
    expect(describeDue("weight", { state: "dueSoon", dueOn: "2026-12-31", lastOn: null })).toBe("Due by Dec 31");
    expect(describeDue("weight", { state: "overdue", dueOn: "2026-11-30", lastOn: null })).toBe("No weight for November");
  });
});

describe("recordChecklist", () => {
  const upToDate: ResidentComplianceInputs = {
    stay: { admittedOn: "2025-06-01", emergency: false },
    firstAdmission: { admittedOn: "2025-06-01", emergency: false },
    assessmentPlanOn: "2026-06-01",
    careAgreementOn: "2026-06-01",
    healthAppraisalOn: "2026-06-01",
    lastWeighedOn: "2026-12-02",
  };
  const complete: ChecklistRecord = {
    status: "current",
    contactRoles: ["guardian", "case_manager", "physician", "hospital"],
    insuranceTypes: ["medicaid"],
    dnrStatus: "dnr",
    documentTypes: ["dnrOrder", "assessmentPlan", "careAgreement", "healthAppraisal"],
    compliance: upToDate,
  };
  const states = (record: ChecklistRecord) =>
    Object.fromEntries(recordChecklist(record, "2026-12-22").map((line) => [line.item, [line.state, line.detail]]));

  test("a complete record: every line ok, the clocks with their due text", () => {
    const lines = recordChecklist(complete, "2026-12-22");
    expect(lines.every((line) => line.state === "ok")).toBe(true);
    expect(lines.map((line) => line.item)).toEqual([
      "identity",
      "representative",
      "placingAgency",
      "physician",
      "hospital",
      "insurance",
      "dnr",
      "assessmentPlan",
      "careAgreement",
      "healthAppraisal",
      "weight",
    ]);
    expect(states(complete).weight).toEqual(["ok", "Weighed Dec 2"]);
  });

  test("an empty record: missing and warning lines, and dnr without the order", () => {
    const empty: ChecklistRecord = {
      ...complete,
      contactRoles: [],
      insuranceTypes: [],
      documentTypes: [],
      compliance: {
        ...upToDate,
        stay: { admittedOn: "2026-12-20", emergency: false },
        firstAdmission: { admittedOn: "2026-12-20", emergency: false },
        assessmentPlanOn: null,
        careAgreementOn: null,
        healthAppraisalOn: null,
        lastWeighedOn: null,
      },
    };
    expect(states(empty)).toMatchObject({
      representative: ["missing", "Add a representative"],
      placingAgency: ["warning", "Add if the resident has one"],
      physician: ["missing", "Add a doctor"],
      hospital: ["missing", "Add a hospital"],
      insurance: ["missing", "Add the insurance type"],
      dnr: ["warning", "Upload the DNR order"],
      assessmentPlan: ["missing", "Overdue since Dec 20"],
      weight: ["ok", "Due by Dec 31"],
    });
    expect(states({ ...empty, dnrStatus: "not_recorded" }).dnr).toEqual(["missing", "DNR status not recorded"]);
  });

  test("moved out: no clocks; the discharge notice line", () => {
    const movedOut: ChecklistRecord = {
      ...complete,
      status: "moved_out",
      compliance: { ...upToDate, stay: null, firstAdmission: null },
    };
    const lines = recordChecklist(movedOut, "2026-12-22");
    expect(lines.map((line) => line.item)).not.toContain("weight");
    expect(states(movedOut).dischargeNotice).toEqual(["warning", "Keep the 30-day discharge notice"]);
    expect(states({ ...movedOut, documentTypes: ["dischargeNotice"] }).dischargeNotice).toEqual(["ok", null]);
  });
});
