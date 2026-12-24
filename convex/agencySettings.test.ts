/// <reference types="vite/client" />
// Sub-step F (docs/step-12-phase0-domain-model.md §21): funding agencies on
// the shared settings layer, the resident's fundingAgencyKey, member
// credentials and home facility details. Access by role and org, the
// confirmDiffCount guard, the audit values rule, effective dating, and the
// staff projections that must never carry the new admin fields.
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import * as agencySettingsModule from "./agencySettings";
import { agencyFeature, getAgencies } from "./lib/agencies";
import { AGENCY_PRESETS, type Agency, type AgencyValues } from "./lib/agencyPresets";
import type { AgencyOverrides } from "./lib/agencyValidators";
import { defineSettingsFeature, STALE_SETTINGS } from "./lib/settings";
import {
  auditRows,
  type Client,
  expectCode,
  expectError,
  newTest,
  newTestWithComponents,
  seed,
  type SeededOrg,
  type Test,
} from "./test.helpers";

afterEach(() => {
  vi.useRealTimers();
});

const CUSTOM: Agency = {
  key: "a_abcdefgh",
  name: "Lakeshore Regional",
  shortName: "LRE",
  hasOrr: false,
  verified: false,
  hidden: false,
};

let nextResident = 0;

async function addResident(org: SeededOrg, fundingAgencyKey?: string) {
  const { residentId } = await org.admin.client.mutation(api.residents.create, {
    orgId: org.orgId,
    homeId: org.homeId,
    firstName: `Mary${"abcdefghij"[nextResident++ % 10]}`,
    lastName: "Jones",
    dob: "1944-05-01",
    admittedOn: "2025-01-05",
    ...(fundingAgencyKey === undefined ? {} : { fundingAgencyKey }),
  });
  return residentId;
}

// The row's rev as the screen reads it.
async function revOf(org: SeededOrg) {
  return (await org.admin.client.query(api.agencySettings.get, { orgId: org.orgId })).rev;
}

async function save(org: SeededOrg, overrides: AgencyOverrides, confirmDiffCount: number, expectedRev?: number) {
  await org.admin.client.mutation(api.agencySettings.save, {
    orgId: org.orgId,
    overrides,
    expectedRev: expectedRev ?? (await revOf(org)),
    confirmDiffCount,
  });
}

async function revisions(t: Test, orgId: Id<"orgs">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("settingsRevisions")
      .withIndex("by_orgId_and_feature_and_effectiveFrom", (q) => q.eq("orgId", orgId).eq("feature", "agency"))
      .take(100),
  );
}

type Ids = { homeId: Id<"homes">; memberId: Id<"members"> };
type Entry = { staff: "FORBIDDEN"; idFree?: true; run: (c: Client, orgId: Id<"orgs">, ids: Ids) => Promise<unknown> };

const MATRIX: Record<string, Entry> = {
  "agencySettings.get": { staff: "FORBIDDEN", idFree: true, run: (c, orgId) => c.query(api.agencySettings.get, { orgId }) },
  "agencySettings.options": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) => c.query(api.agencySettings.options, { orgId }),
  },
  "agencySettings.materialize": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) => c.mutation(api.agencySettings.materialize, { orgId, confirm: true }),
  },
  "agencySettings.save": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) => c.mutation(api.agencySettings.save, { orgId, overrides: {}, expectedRev: 0, confirmDiffCount: 0 }),
  },
  "agencySettings.applyPreset": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) =>
      c.mutation(api.agencySettings.applyPreset, {
        orgId,
        presetKey: "mi_agencies",
        presetVersion: 1,
        expectedRev: 0,
        confirmDiffCount: 0,
      }),
  },
  "agencySettings.resetToPreset": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) => c.mutation(api.agencySettings.resetToPreset, { orgId, expectedRev: 0, confirmDiffCount: 0 }),
  },
  "members.setCredentials": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.members.setCredentials, { orgId, memberId: i.memberId, credentials: "RN" }),
  },
  "homes.facility": { staff: "FORBIDDEN", run: (c, orgId, i) => c.query(api.homes.facility, { orgId, homeId: i.homeId }) },
  "homes.updateFacility": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.homes.updateFacility, { orgId, homeId: i.homeId, licensedCapacity: 6 }),
  },
};

describe("access by org and role", () => {
  test("the matrix lists every public F function", () => {
    const exported = Object.keys(agencySettingsModule)
      .filter((name) => name !== "materializeForOrg")
      .map((name) => `agencySettings.${name}`);
    expect(Object.keys(MATRIX).sort()).toEqual(
      [...exported, "members.setCredentials", "homes.facility", "homes.updateFacility"].sort(),
    );
  });

  test.each(Object.entries(MATRIX))("staff → FORBIDDEN: %s", async (_name, entry) => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(entry.run(staffA.client, orgA.orgId, { homeId: orgA.homeId, memberId: staffA.memberId }), "FORBIDDEN");
  });

  test.each(Object.entries(MATRIX))("another org's admin naming org A → FORBIDDEN: %s", async (_name, entry) => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(entry.run(orgB.admin.client, orgA.orgId, { homeId: orgA.homeId, memberId: staffA.memberId }), "FORBIDDEN");
  });

  test.each(Object.entries(MATRIX).filter(([, e]) => e.idFree !== true))(
    "another org's ids → NOT_FOUND: %s",
    async (_name, entry) => {
      const t = newTest();
      const { orgA, orgB, staffA } = await seed(t);
      await expectCode(entry.run(orgB.admin.client, orgB.orgId, { homeId: orgA.homeId, memberId: staffA.memberId }), "NOT_FOUND");
    },
  );

  test("each org's agency settings are its own", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await save(orgA, { customAgencies: [CUSTOM] }, 1);
    const b = await orgB.admin.client.query(api.agencySettings.get, { orgId: orgB.orgId });
    expect(b.materialized).toBe(false);
    expect(b.agencies.map((a) => a.key)).toEqual(["dwihn", "ochn"]);
  });
});

describe("agencySettings", () => {
  test("before the row exists: the preset, unmaterialised; materialize writes it once", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = orgA.admin.client;
    const before = await admin.query(api.agencySettings.get, { orgId: orgA.orgId });
    expect(before).toMatchObject({
      defaultAgencyKey: "dwihn",
      materialized: false,
      presetKey: "mi_agencies",
      presetVersion: 1,
      rev: 0,
      overrides: {},
      presets: [{ key: "mi_agencies", version: 1, label: expect.any(String) }],
      newerVersion: null,
      usage: [],
      unsetResidents: 0,
    });
    expect(before.agencies.map((a) => a.key)).toEqual(["dwihn", "ochn"]);

    await admin.mutation(api.agencySettings.materialize, { orgId: orgA.orgId, confirm: true });
    await admin.mutation(api.agencySettings.materialize, { orgId: orgA.orgId, confirm: true });
    const after = await admin.query(api.agencySettings.get, { orgId: orgA.orgId });
    expect(after).toMatchObject({ materialized: true, rev: 1 });
    expect(after.agencies).toEqual(before.agencies);
    expect(await revisions(t, orgA.orgId)).toHaveLength(1);
    const audit = await auditRows(t, orgA.orgId, "agencySettings.materialize");
    expect(audit).toHaveLength(1);
    expect(audit[0].after).toEqual({ feature: "agency", presetKey: "mi_agencies", presetVersion: 1, rev: 1, changed: [] });
  });

  test("save: a stale confirmDiffCount is CONFLICT and writes nothing", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expect(save(orgA, { customAgencies: [CUSTOM] }, 0)).rejects.toMatchObject({
      data: { code: "CONFLICT", message: STALE_SETTINGS },
    });
    expect(await revisions(t, orgA.orgId)).toHaveLength(0);
    await save(orgA, { customAgencies: [CUSTOM] }, 1);
    const got = await orgA.admin.client.query(api.agencySettings.get, { orgId: orgA.orgId });
    expect(got.agencies.map((a) => a.key)).toEqual(["dwihn", "ochn", CUSTOM.key]);
    expect(got).toMatchObject({ materialized: true, rev: 1, overrides: { customAgencies: [CUSTOM] } });
  });

  test("audit: changed paths always; values only for booleans, numbers and enum strings", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await save(
      orgA,
      { agencies: { ochn: { hidden: true }, dwihn: { orr: { phone: "(313) 555-0100" } } }, customAgencies: [CUSTOM], defaultAgencyKey: CUSTOM.key },
      4,
    );
    const [row] = await auditRows(t, orgA.orgId, "agencySettings.save");
    expect(row.after).toEqual({
      feature: "agency",
      presetKey: "mi_agencies",
      presetVersion: 1,
      rev: 1,
      changed: [`customAgencies[${CUSTOM.key}]`, "agencies.dwihn.orr.phone", "agencies.ochn.hidden", "defaultAgencyKey"].sort(),
      values: { "agencies.ochn.hidden": true, defaultAgencyKey: CUSTOM.key },
    });
    expect(JSON.stringify(row)).not.toMatch(/555-0100|Lakeshore/);
  });

  test("validation: default must be listed and visible; field errors carry the field", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(save(orgA, { defaultAgencyKey: "none" }, 1), "VALIDATION", "defaultAgencyKey");
    await expectError(save(orgA, { defaultAgencyKey: "a_zzzzzzzz" }, 1), "VALIDATION", "defaultAgencyKey");
    await expectError(save(orgA, { agencies: { dwihn: { hidden: true } } }, 1), "VALIDATION", "defaultAgencyKey");
    await expectError(save(orgA, { agencies: { dwihn: { orr: { phone: "call" } } } }, 1), "VALIDATION", "orrPhone");
    await expectError(save(orgA, { customAgencies: [{ ...CUSTOM, key: "dwihn" }] }, 1), "VALIDATION", undefined);
    await expectError(save(orgA, { customAgencies: [{ ...CUSTOM, name: " " }] }, 1), "VALIDATION", "agencyName");
    await expectError(save(orgA, { agencies: { nope: { hidden: true } } }, 1), "VALIDATION", undefined);
  });

  test("an agency residents use can be hidden but not removed", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    await save(orgA, { customAgencies: [CUSTOM] }, 1);
    await addResident(orgA, CUSTOM.key);
    await expect(save(orgA, {}, 1)).rejects.toMatchObject({
      data: { code: "CONFLICT", message: "1 resident uses this agency. Hide it instead." },
    });
    await save(orgA, { customAgencies: [{ ...CUSTOM, hidden: true }] }, 1);
    const got = await orgA.admin.client.query(api.agencySettings.get, { orgId: orgA.orgId });
    expect(got.usage).toEqual([{ agencyKey: CUSTOM.key, residents: 1 }]);
    expect(got.unsetResidents).toBe(0);
    await addResident(orgA);
    expect((await orgA.admin.client.query(api.agencySettings.get, { orgId: orgA.orgId })).unsetResidents).toBe(1);
    // The Details field's list: every agency (hidden flagged) and the default.
    const options = await orgA.admin.client.query(api.agencySettings.options, { orgId: orgA.orgId });
    expect(options.defaultAgencyKey).toBe("dwihn");
    expect(options.agencies.map((a) => [a.key, a.hidden])).toEqual([
      ["dwihn", false],
      ["ochn", false],
      [CUSTOM.key, true],
    ]);
  });

  test("resetToPreset clears overrides; applyPreset pins key@version; both check the count", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = orgA.admin.client;
    await save(orgA, { customAgencies: [CUSTOM], agencies: { ochn: { hidden: true } } }, 2);
    await expectCode(
      admin.mutation(api.agencySettings.resetToPreset, { orgId: orgA.orgId, expectedRev: 1, confirmDiffCount: 1 }),
      "CONFLICT",
    );
    await expectCode(
      admin.mutation(api.agencySettings.resetToPreset, { orgId: orgA.orgId, expectedRev: 0, confirmDiffCount: 2 }),
      "CONFLICT",
    );
    await admin.mutation(api.agencySettings.resetToPreset, { orgId: orgA.orgId, expectedRev: 1, confirmDiffCount: 2 });
    expect(await admin.query(api.agencySettings.get, { orgId: orgA.orgId })).toMatchObject({ overrides: {}, rev: 2 });
    await expectCode(
      admin.mutation(api.agencySettings.applyPreset, {
        orgId: orgA.orgId,
        presetKey: "mi_agencies",
        presetVersion: 9,
        expectedRev: 2,
        confirmDiffCount: 0,
      }),
      "VALIDATION",
    );
    await admin.mutation(api.agencySettings.applyPreset, {
      orgId: orgA.orgId,
      presetKey: "mi_agencies",
      presetVersion: 1,
      expectedRev: 2,
      confirmDiffCount: 0,
    });
    expect((await revisions(t, orgA.orgId)).map((r) => r.rev)).toEqual([1, 2, 3]);
    expect(await auditRows(t, orgA.orgId, "agencySettings.resetToPreset")).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "agencySettings.applyPreset")).toHaveLength(1);
  });

  test("effective dating: a report's anchor instant sees the form and ORR rule in force then; numbers are live", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.agencySettings.materialize, { orgId: orgA.orgId, confirm: true });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
    await save(orgA, { agencies: { dwihn: { hasOrr: false, orr: { phone: "(313) 555-0100" } } } }, 2);

    const at = (iso: string) => t.run(async (ctx) => getAgencies({ ...ctx, orgId: orgA.orgId }, { at: Date.parse(iso) }));
    const march = (await at("2026-03-15T00:00:00Z")).agencies.find((a) => a.key === "dwihn");
    expect(march).toMatchObject({ hasOrr: true, orr: { phone: "(313) 555-0100" } });
    const april = (await at("2026-04-15T00:00:00Z")).agencies.find((a) => a.key === "dwihn");
    expect(april).toMatchObject({ hasOrr: false });
  });

  test("a stale expectedRev is CONFLICT; VALIDATION wins over a stale count; a no-op save writes nothing", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await save(orgA, { customAgencies: [CUSTOM] }, 1);
    await expect(save(orgA, { customAgencies: [] }, 1, 0)).rejects.toMatchObject({
      data: { code: "CONFLICT", message: STALE_SETTINGS },
    });
    await expectError(save(orgA, { defaultAgencyKey: "none" }, 7), "VALIDATION", "defaultAgencyKey");
    await save(orgA, { customAgencies: [CUSTOM] }, 0);
    expect(await revisions(t, orgA.orgId)).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "agencySettings.save")).toHaveLength(1);
  });

  test("effective dating: cleared after `at` is put back, added after `at` is removed, before the first save reads the oldest", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.agencySettings.materialize, { orgId: orgA.orgId, confirm: true });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
    await save(
      orgA,
      { agencies: { dwihn: { incidentFormKey: null, hasOrr: false }, ochn: { incidentFormKey: "ochn_starter@1" } } },
      3,
    );
    const agenciesAt = async (iso: string) =>
      (await t.run(async (ctx) => getAgencies({ ...ctx, orgId: orgA.orgId }, { at: Date.parse(iso) }))).agencies;
    const march = await agenciesAt("2026-03-15T00:00:00Z");
    expect(march.find((a) => a.key === "dwihn")).toMatchObject({ incidentFormKey: "lara_dwihn@1", hasOrr: true });
    expect(march.find((a) => a.key === "ochn")?.incidentFormKey).toBeUndefined();
    const february = await agenciesAt("2026-02-01T00:00:00Z");
    expect(february.find((a) => a.key === "dwihn")).toMatchObject({ incidentFormKey: "lara_dwihn@1", hasOrr: true });
    const april = await agenciesAt("2026-04-15T00:00:00Z");
    expect(april.find((a) => a.key === "dwihn")?.incidentFormKey).toBeUndefined();
    expect(april.find((a) => a.key === "ochn")?.incidentFormKey).toBe("ochn_starter@1");
  });

  test("an agency form must be a published form", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(save(orgA, { agencies: { ochn: { incidentFormKey: "made_up@1" } } }, 1), "VALIDATION", undefined);
    await expectError(save(orgA, { agencies: { ochn: { noteFormKey: "made_up@1" } } }, 1), "VALIDATION", undefined);
    await save(orgA, { agencies: { ochn: { noteFormKey: "generic_afc@1" } } }, 1);
  });

  test("requireMaterialized refuses until the row exists", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const check = () => t.run(async (ctx) => agencyFeature.requireMaterialized({ ...ctx, orgId: orgA.orgId }));
    await expectError(check(), "CONFLICT", undefined);
    await orgA.admin.client.mutation(api.agencySettings.materialize, { orgId: orgA.orgId, confirm: true });
    await check();
  });

  test("carry: applyPreset keeps the carried overrides in one commit, revision and audit row", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await save(orgA, { customAgencies: [CUSTOM], agencies: { ochn: { hidden: true } } }, 2);
    const carrying = defineSettingsFeature<AgencyValues, "agency", AgencyOverrides>({
      feature: "agency",
      presets: AGENCY_PRESETS,
      defaultKey: "mi_agencies",
      effectiveDated: [],
      auditEnumPaths: [],
      validate: async () => {},
      carry: ({ overrides }) => ({ customAgencies: overrides.customAgencies }),
    });
    await t.run(async (ctx) => {
      const member = await ctx.db.get("members", orgA.admin.memberId);
      if (member === null) throw new Error("no admin");
      const admin = { ...ctx, orgId: orgA.orgId, member };
      await expectCode(carrying.applyPreset(admin, "mi_agencies", 1, { expectedRev: 1, confirmDiffCount: 2 }), "CONFLICT");
      await carrying.applyPreset(admin, "mi_agencies", 1, { expectedRev: 1, confirmDiffCount: 1 });
    });
    const got = await orgA.admin.client.query(api.agencySettings.get, { orgId: orgA.orgId });
    expect(got).toMatchObject({ rev: 2, overrides: { customAgencies: [CUSTOM] } });
    expect(await revisions(t, orgA.orgId)).toHaveLength(2);
    const [audit] = await auditRows(t, orgA.orgId, "agencySettings.applyPreset");
    expect(audit.after).toMatchObject({ rev: 2, changed: ["agencies.ochn.hidden"] });
  });

  test("materializeForOrg: names an active admin of that org; a no-op when the row exists", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      t.mutation(internal.agencySettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: staffA.memberId }),
      "FORBIDDEN",
    );
    await expectCode(
      t.mutation(internal.agencySettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: orgB.admin.memberId }),
      "FORBIDDEN",
    );
    await t.mutation(internal.agencySettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: orgA.admin.memberId });
    await t.mutation(internal.agencySettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: orgA.admin.memberId });
    expect(await revisions(t, orgA.orgId)).toHaveLength(1);
    expect(await revisions(t, orgB.orgId)).toHaveLength(0);
    const [row] = await auditRows(t, orgA.orgId, "agencySettings.materialize");
    expect(row.actorId).toBe(orgA.admin.memberId);
  });
});

describe("residents.fundingAgencyKey", () => {
  test("create and updateDetails: listed, 'none', or null (back to default); hidden only if already theirs", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const admin = orgA.admin.client;
    const details = async (residentId: Id<"residents">) => {
      await admin.mutation(api.residents.openProfile, { orgId: orgA.orgId, residentId });
      return (await admin.query(api.residents.details, { orgId: orgA.orgId, residentId })).fundingAgencyKey;
    };

    const unset = await addResident(orgA);
    expect(await details(unset)).toBeNull();
    const none = await addResident(orgA, "none");
    expect(await details(none)).toBe("none");
    await expectError(addResident(orgA, "a_zzzzzzzz"), "VALIDATION", "fundingAgencyKey");

    await admin.mutation(api.residents.updateDetails, { orgId: orgA.orgId, residentId: unset, fundingAgencyKey: "ochn" });
    expect(await details(unset)).toBe("ochn");
    await save(orgA, { agencies: { ochn: { hidden: true } } }, 1);
    // Already theirs: still accepted (no change); a new pick of a hidden agency is refused.
    await admin.mutation(api.residents.updateDetails, { orgId: orgA.orgId, residentId: unset, fundingAgencyKey: "ochn" });
    await expectError(
      admin.mutation(api.residents.updateDetails, { orgId: orgA.orgId, residentId: none, fundingAgencyKey: "ochn" }),
      "VALIDATION",
      "fundingAgencyKey",
    );
    await admin.mutation(api.residents.updateDetails, { orgId: orgA.orgId, residentId: unset, fundingAgencyKey: null });
    expect(await details(unset)).toBeNull();
    const audit = await auditRows(t, orgA.orgId, "residents.updateDetails");
    expect(JSON.stringify(audit)).not.toMatch(/ochn/);
  });
});

describe("members.setCredentials", () => {
  test("trims, caps at 20, blank resets to DCW; no change writes nothing; audit names the field only", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const admin = orgA.admin.client;
    const row = async () => {
      const found = (await admin.query(api.members.list, { orgId: orgA.orgId, status: "active" })).members.find(
        (m) => m._id === staffA.memberId,
      );
      return { credentials: found?.credentials, signerTitle: found?.signerTitle };
    };
    const set = (value: string | null) =>
      admin.mutation(api.members.setCredentials, { orgId: orgA.orgId, memberId: staffA.memberId, credentials: value });

    expect(await row()).toEqual({ credentials: null, signerTitle: "DCW" });
    await set("  RN ");
    expect(await row()).toEqual({ credentials: "RN", signerTitle: "RN" });
    await set("RN");
    await expectError(set("x".repeat(21)), "VALIDATION", "credentials");
    await set(" ");
    expect(await row()).toEqual({ credentials: null, signerTitle: "DCW" });
    const audit = await auditRows(t, orgA.orgId, "members.setCredentials");
    expect(audit).toHaveLength(2);
    expect(audit[0].after).toEqual({ memberId: staffA.memberId, changed: ["credentials"] });
    expect(JSON.stringify(audit)).not.toMatch(/RN/);
  });
});

describe("home facility details", () => {
  test("updateFacility sets and clears; facility reads them; audit values only for the boolean and number", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = orgA.admin.client;
    const args = { orgId: orgA.orgId, homeId: orgA.homeId };
    expect(await admin.query(api.homes.facility, args)).toEqual({
      specializedResidential: null,
      licenseNumber: null,
      phone: null,
      licensedCapacity: null,
      licenseeName: null,
      localPolicePhone: null,
    });
    await admin.mutation(api.homes.updateFacility, {
      ...args,
      specializedResidential: false,
      licenseNumber: " AL820012345 ",
      phone: "(313) 555-0101",
      licensedCapacity: 6,
      licenseeName: "Maple Care LLC",
      localPolicePhone: "313-555-0199",
    });
    expect(await admin.query(api.homes.facility, args)).toEqual({
      specializedResidential: false,
      licenseNumber: "AL820012345",
      phone: "(313) 555-0101",
      licensedCapacity: 6,
      licenseeName: "Maple Care LLC",
      localPolicePhone: "313-555-0199",
    });
    const [first] = await auditRows(t, orgA.orgId, "homes.updateFacility");
    expect(first.after).toEqual({
      homeId: orgA.homeId,
      changed: ["specializedResidential", "licenseNumber", "phone", "licensedCapacity", "licenseeName", "localPolicePhone"],
      values: { specializedResidential: false, licensedCapacity: 6 },
    });
    expect(JSON.stringify(first)).not.toMatch(/AL820012345|555-01|Maple Care/);

    // Omitted fields stay; null and blank clear; no change → no write.
    await admin.mutation(api.homes.updateFacility, { ...args, licenseNumber: null, phone: "  " });
    await admin.mutation(api.homes.updateFacility, { ...args, licensedCapacity: 6 });
    expect(await admin.query(api.homes.facility, args)).toMatchObject({ licenseNumber: null, phone: null, licensedCapacity: 6 });
    expect(await auditRows(t, orgA.orgId, "homes.updateFacility")).toHaveLength(2);
  });

  test("validation carries the field", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const update = (fields: Record<string, unknown>) =>
      orgA.admin.client.mutation(api.homes.updateFacility, { orgId: orgA.orgId, homeId: orgA.homeId, ...fields });
    await expectError(update({ licensedCapacity: 0 }), "VALIDATION", "licensedCapacity");
    await expectError(update({ licensedCapacity: 21 }), "VALIDATION", "licensedCapacity");
    await expectError(update({ licensedCapacity: 2.5 }), "VALIDATION", "licensedCapacity");
    await expectError(update({ phone: "call the office" }), "VALIDATION", "phone");
    await expectError(update({ localPolicePhone: "911!" }), "VALIDATION", "localPolicePhone");
    await expectError(update({ licenseNumber: "x".repeat(31) }), "VALIDATION", "licenseNumber");
    await expectError(update({ licenseeName: "x".repeat(81) }), "VALIDATION", "licenseeName");
  });

  test("archived homes refuse; staff projections (homes.list, homes.get) never carry facility fields", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const admin = orgA.admin.client;
    await admin.mutation(api.homes.updateFacility, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      licenseNumber: "AL1",
      licensedCapacity: 6,
      specializedResidential: true,
    });
    for (const client of [staffA.client, admin]) {
      const [row] = await client.query(api.homes.list, { orgId: orgA.orgId });
      expect(Object.keys(row).sort()).toEqual(["_id", "name", "timezone"]);
      const home = await client.query(api.homes.get, { orgId: orgA.orgId, homeId: orgA.homeId });
      expect(Object.keys(home).sort()).toEqual(["_id", "name", "timezone"]);
    }
    const other = await admin.mutation(api.homes.create, { orgId: orgA.orgId, name: "Old", timezone: "America/Detroit" });
    await admin.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: other });
    await expectCode(
      admin.mutation(api.homes.updateFacility, { orgId: orgA.orgId, homeId: other, licensedCapacity: 4 }),
      "NOT_FOUND",
    );
  });
});
