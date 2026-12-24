import { describe, expect, it } from "vitest";

import { MI_AGENCIES_V1, type Agency } from "../../../../convex/lib/agencyPresets";
import { presetDiff, resolveLayers, type Overrides } from "../../../../convex/lib/settingsCore";
import {
  agencyFormOf,
  assignedTo,
  defaultChangeText,
  resetBlocker,
  residentsOn,
  type AgencySettings,
  agencyFormProblem,
  agencyFromForm,
  changeLabels,
  orrSummary,
  overridesFor,
  planSave,
  withAgency,
} from "./agency-settings";

const preset = MI_AGENCIES_V1;
const base = preset.values;
const dwihn = base.agencies.dwihn;
const ochn = base.agencies.ochn;

const resolve = (overrides: ReturnType<typeof overridesFor>) =>
  resolveLayers(base, overrides as Overrides<typeof base>);

describe("overridesFor", () => {
  it("is empty when nothing differs", () => {
    expect(overridesFor(base, structuredClone(base))).toEqual({});
  });

  it("patches only changed fields, and round-trips through the server's merge", () => {
    const desired = withAgency(base, { ...ochn, orr: { phone: "(248) 555-0100" }, verified: true });
    const overrides = overridesFor(base, desired);
    expect(overrides).toEqual({ agencies: { ochn: { orr: { phone: "(248) 555-0100" }, verified: true } } });
    expect(presetDiff(resolve(overrides), desired)).toEqual([]);
  });

  it("clears a preset number with null, and all numbers with orr: null", () => {
    const noFax = withAgency(base, { ...dwihn, orr: { phone: dwihn.orr!.phone, hours: dwihn.orr!.hours } });
    expect(overridesFor(base, noFax)).toEqual({ agencies: { dwihn: { orr: { fax: null } } } });
    expect(presetDiff(resolve(overridesFor(base, noFax)), noFax)).toEqual([]);

    const none = withAgency(base, { ...dwihn, orr: undefined });
    expect(overridesFor(base, none)).toEqual({ agencies: { dwihn: { orr: null } } });
    expect(presetDiff(resolve(overridesFor(base, none)), none)).toEqual([]);
  });

  it("adds the org's own agencies and a new default", () => {
    const own: Agency = { key: "a_abcdefgh", name: "Wayne Center", shortName: "WC", hasOrr: true, verified: false, hidden: false };
    const desired = { ...withAgency(base, own), defaultAgencyKey: "a_abcdefgh" };
    expect(overridesFor(base, desired)).toEqual({ customAgencies: [own], defaultAgencyKey: "a_abcdefgh" });
  });
});

describe("planSave", () => {
  it("counts the changes the server will check", () => {
    const current = structuredClone(base);
    const desired = { ...withAgency(current, { ...ochn, hidden: true }), defaultAgencyKey: "dwihn" };
    expect(planSave(preset, current, desired).confirmDiffCount).toBe(1);
    expect(planSave(preset, current, structuredClone(current)).confirmDiffCount).toBe(0);
  });
});

describe("changeLabels", () => {
  it("names each change in words", () => {
    const own: Agency = { key: "a_abcdefgh", name: "Wayne Center", shortName: "WC", hasOrr: true, verified: false, hidden: false };
    const current = {
      ...withAgency(withAgency(base, { ...dwihn, orr: { ...dwihn.orr, phone: "(313) 555-0100" } }), own),
      defaultAgencyKey: "ochn",
    };
    expect(changeLabels(presetDiff(base, current), current, base)).toEqual([
      "DWIHN: rights office phone",
      "Added WC",
      "Default agency",
    ]);
  });
});

describe("the agency form", () => {
  it("keeps what the form doesn't show and drops blanks", () => {
    const form = { ...agencyFormOf(dwihn), fax: "  ", name: " Detroit Wayne " };
    const agency = agencyFromForm(form, dwihn);
    expect(agency.key).toBe("dwihn");
    expect(agency.name).toBe("Detroit Wayne");
    expect(agency.orr).toEqual({ phone: dwihn.orr!.phone, hours: dwihn.orr!.hours });
    expect(agency.incidentFormKey).toBe(dwihn.incidentFormKey);
  });

  it("makes a new key when adding", () => {
    expect(agencyFromForm(agencyFormOf(null), null).key).toMatch(/^a_[a-z2-7]{8}$/);
  });

  it("maps the shared check to the form's fields", () => {
    expect(agencyFormProblem(agencyFromForm({ ...agencyFormOf(dwihn), name: "" }, dwihn))?.field).toBe("name");
    expect(agencyFormProblem(agencyFromForm({ ...agencyFormOf(dwihn), phone: "call us" }, dwihn))?.field).toBe("phone");
    expect(agencyFormProblem(agencyFromForm(agencyFormOf(dwihn), dwihn))).toBeNull();
  });
});

describe("orrSummary", () => {
  it("lists the numbers, or null", () => {
    expect(orrSummary(dwihn)).toBe("Phone (888) 339-5595 · Fax (313) 833-2043");
    expect(orrSummary(ochn)).toBeNull();
  });
});

describe("usage, reset and default", () => {
  const own: Agency = { key: "a_abcdefgh", name: "Wayne Center", shortName: "WC", hasOrr: true, verified: false, hidden: false };
  const settings = (usage: { agencyKey: string; residents: number }[], unsetResidents: number) =>
    ({ defaultAgencyKey: "dwihn", usage, unsetResidents }) as unknown as AgencySettings;

  it("counts residents with none chosen toward the default only", () => {
    const s = settings([{ agencyKey: "dwihn", residents: 2 }, { agencyKey: "ochn", residents: 1 }], 5);
    expect(residentsOn(s, "dwihn")).toBe(7);
    expect(residentsOn(s, "ochn")).toBe(1);
    expect(assignedTo(s, "dwihn")).toBe(2);
  });

  it("blocks a reset while residents are on an agency the org added", () => {
    const current = withAgency(base, own);
    expect(resetBlocker(settings([], 0), current)).toBeNull();
    expect(resetBlocker(settings([{ agencyKey: own.key, residents: 3 }], 0), current)).toBe(
      "Move the 3 residents on WC to another agency first.",
    );
  });

  it("says who a new default moves, or nothing", () => {
    expect(defaultChangeText(settings([], 0), "OCHN")).toBeNull();
    expect(defaultChangeText(settings([], 12), "OCHN")).toBe("12 residents with no agency chosen will use OCHN.");
  });
});
