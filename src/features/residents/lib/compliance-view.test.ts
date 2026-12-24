import { describe, expect, it } from "vitest";

import { checklistRows, formsDueBadge, formsDueById, formsDueText, recordRows, weightFlag } from "./compliance-view";

const base = {
  stay: { admittedOn: "2026-01-05", emergency: false },
  firstAdmission: { admittedOn: "2026-01-05", emergency: false },
  assessmentPlanOn: "2026-01-05",
  careAgreementOn: "2025-12-20",
  healthAppraisalOn: null,
  lastWeighedOn: "2026-12-03",
};

describe("the checklist", () => {
  it("states each clock in words with a chip", () => {
    const rows = checklistRows(base, "2026-12-15");
    expect(rows.map((r) => [r.label, r.chip.label, r.text])).toEqual([
      ["Assessment plan", "Due soon", "Due Jan 5"],
      ["Resident care agreement", "Due soon", "Due Dec 20"],
      ["Health care appraisal", "Overdue", "Overdue since Jan 5"],
      ["Monthly weight", "Done", "Weighed Dec 3"],
    ]);
    expect(rows[2].chip.tone).toBe("destructive");
  });

  it("flags this month's weight until it's recorded", () => {
    expect(weightFlag({ ...base, lastWeighedOn: "2026-11-20" }, "2026-12-10")?.chip).toEqual({
      label: "Due this month",
      tone: "neutral",
    });
    expect(weightFlag({ ...base, lastWeighedOn: "2026-11-20" }, "2026-12-28")?.chip.label).toBe("Due soon");
    expect(weightFlag({ ...base, lastWeighedOn: "2026-10-20" }, "2026-12-02")?.chip.label).toBe("Overdue");
  });

  it("has nothing for a resident who moved out", () => {
    expect(checklistRows({ ...base, stay: null, firstAdmission: null }, "2026-12-15")).toEqual([]);
  });

  it("runs the health appraisal from the first admission after a home move", () => {
    const moved = { ...base, stay: { admittedOn: "2026-11-01", emergency: false }, healthAppraisalOn: "2025-12-20" };
    expect(checklistRows(moved, "2026-11-25").find((r) => r.kind === "healthAppraisal")?.chip.label).toBe("Due soon");
  });
});

describe("the Dash count", () => {
  it("counts due clocks across residents, dates only", () => {
    expect(formsDueText([base], "2026-12-15", "Merritt")).toBe("3 forms due at Merritt");
    expect(
      formsDueText(
        [{ ...base, assessmentPlanOn: "2026-06-01", careAgreementOn: "2026-06-01", healthAppraisalOn: "2026-06-01" }],
        "2026-12-15",
        "Merritt",
      ),
    ).toBeNull();
  });
});

describe("the list badges", () => {
  it("counts each resident's due forms by id and leaves out the up-to-date", () => {
    const upToDate = { ...base, assessmentPlanOn: "2026-06-01", careAgreementOn: "2026-06-01", healthAppraisalOn: "2026-06-01" };
    const due = formsDueById(
      [
        { residentId: "r1", ...base },
        { residentId: "r2", ...upToDate },
      ],
      "2026-12-15",
    );
    expect(due.get("r1")).toBe(3);
    expect(due.has("r2")).toBe(false);
    expect(formsDueBadge(1)).toBe("1 form due");
    expect(formsDueBadge(3)).toBe("3 forms due");
  });
});

describe("the record checklist", () => {
  it("lists what the record needs, then the due dates with their chips", () => {
    const rows = recordRows(
      {
        status: "current",
        contactRoles: ["guardian", "physician"],
        insuranceTypes: [],
        dnrStatus: "dnr",
        documentTypes: [],
        compliance: base,
      },
      "2026-12-15",
    );
    const by = Object.fromEntries(rows.map((r) => [r.item, [r.chip.label, r.text]]));
    expect(by.representative).toEqual(["Done", null]);
    expect(by.hospital).toEqual(["Missing", "Add a hospital"]);
    expect(by.dnr).toEqual(["Check", "Upload the DNR order"]);
    expect(by.healthAppraisal).toEqual(["Overdue", "Overdue since Jan 5"]);
    expect(by.weight).toEqual(["Done", "Weighed Dec 3"]);
  });
});
