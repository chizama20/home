import { describe, expect, test } from "vitest";
import {
  type Agency,
  CUSTOM_AGENCY_KEY,
  MI_AGENCIES_V1,
  NO_AGENCY,
  agencyList,
  agencyProblem,
  effectiveAgency,
  newAgencyKey,
} from "./agencyPresets";

const values = MI_AGENCIES_V1.values;
const list = { agencies: agencyList(values), defaultAgencyKey: values.defaultAgencyKey };

describe("MI_AGENCIES_V1", () => {
  test("DWIHN verified with numbers; OCHN unverified with none; DWIHN is the default", () => {
    expect(values.defaultAgencyKey).toBe("dwihn");
    expect(values.agencies.dwihn).toMatchObject({ verified: true, hasOrr: true, hidden: false });
    expect(values.agencies.dwihn.orr?.phone).toBe("(888) 339-5595");
    expect(values.agencies.ochn).toMatchObject({ verified: false, hasOrr: true });
    expect(values.agencies.ochn.orr).toBeUndefined();
    expect(values.customAgencies).toEqual([]);
    for (const agency of agencyList(values)) expect(agencyProblem(agency)).toBeNull();
  });
});

describe("effectiveAgency", () => {
  test("unset → org default; 'none' → no agency; own key wins; unknown key → none", () => {
    expect(effectiveAgency({}, list)?.key).toBe("dwihn");
    expect(effectiveAgency({ fundingAgencyKey: "ochn" }, list)?.key).toBe("ochn");
    expect(effectiveAgency({ fundingAgencyKey: NO_AGENCY }, list)).toBeNull();
    expect(effectiveAgency({ fundingAgencyKey: "a_gone2345" }, list)).toBeNull();
    expect(effectiveAgency({}, { ...list, defaultAgencyKey: NO_AGENCY })).toBeNull();
  });
});

describe("agencyProblem", () => {
  const base: Agency = values.agencies.dwihn;
  test.each([
    [{ name: "  " }, "agencyName"],
    [{ shortName: "x".repeat(21) }, "shortName"],
    [{ caseNumberLabel: "x".repeat(31) }, "caseNumberLabel"],
    [{ orr: { phone: "call us" } }, "orrPhone"],
    [{ orr: { fax: "nope" } }, "orrFax"],
    [{ orr: { email: "not-an-email" } }, "orrEmail"],
    [{ orr: { hours: "x".repeat(61) } }, "orrHours"],
  ] as const)("%o → %s", (patch, field) => {
    expect(agencyProblem({ ...base, ...patch } as Agency)?.field).toBe(field);
  });

  test("a malformed form key has no field", () => {
    expect(agencyProblem({ ...base, incidentFormKey: "lara" })).toEqual({ message: "That form doesn't exist" });
  });
});

test("newAgencyKey matches the custom key pattern", () => {
  for (let i = 0; i < 20; i++) expect(newAgencyKey()).toMatch(CUSTOM_AGENCY_KEY);
});
