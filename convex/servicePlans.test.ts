/// <reference types="vite/client" />
// Step 11a service plans (docs/step-11-phase0-domain-model.md §5.2, §12):
// access by role and org, the grant, the staff projection, the form
// default and "Save anyway" warnings, effective dates, versions, the Step
// 10 guards (entered in error, moveOut back-dating), audit shape and the
// PHI sentinel.
import type { FunctionArgs } from "convex/server";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addLocalDays, localDateString } from "./lib/localTime";
import type { PlanObjective } from "./lib/noteValidators";
import { captureConsole, captureError, expectNoSentinel, marker } from "./sentinel.helpers";
import * as servicePlansModule from "./servicePlans";
import {
  auditRows,
  type Client,
  expectCode,
  expectError,
  newTestWithComponents,
  seed,
  type SeededMember,
  type Test,
} from "./test.helpers";

const DET = "America/Detroit";
const today = () => localDateString(Date.now(), DET);
const tomorrow = () => addLocalDays(today(), 1);

type Org = { orgId: Id<"orgs">; homeId: Id<"homes">; admin: SeededMember };

const OBJECTIVES: PlanObjective[] = [
  { code: "C1", description: "Make breakfast", columns: ["AM"], typicalMinutes: 30 },
  { code: "P3", description: "Shower", columns: ["AM", "PM"] },
];

let seq = 0;
async function addResident(org: Org, fundingAgencyKey?: string) {
  seq += 1;
  const { residentId } = await org.admin.client.mutation(api.residents.create, {
    orgId: org.orgId,
    homeId: org.homeId,
    firstName: `Mary${seq}`,
    lastName: `Jones${seq}`,
    dob: `1944-05-${String(seq % 28 + 1).padStart(2, "0")}`,
    admittedOn: "2025-01-05",
    ...(fundingAgencyKey === undefined ? {} : { fundingAgencyKey }),
  });
  return residentId;
}

async function materialize(org: Org) {
  await org.admin.client.mutation(api.noteSettings.materialize, { orgId: org.orgId });
}

async function open(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await client.mutation(api.residents.openProfile, { orgId, residentId });
}

type CreateArgs = Partial<Omit<FunctionArgs<typeof api.servicePlans.create>, "orgId" | "residentId">>;

async function create(org: Org, residentId: Id<"residents">, extra: CreateArgs = {}) {
  return await org.admin.client.mutation(api.servicePlans.create, {
    orgId: org.orgId,
    residentId,
    program: "IDD",
    goals: ["Learn to cook"],
    authorized: [{ service: "CLS", minutesPerDay: 120 }],
    objectives: OBJECTIVES,
    ...extra,
  });
}

async function plans(t: Test, residentId: Id<"residents">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("servicePlans")
      .withIndex("by_residentId_and_status_and_effectiveFrom", (q) => q.eq("residentId", residentId))
      .take(100),
  );
}

async function setup() {
  const t = newTestWithComponents();
  const { orgA, orgB, staffA } = await seed(t);
  await materialize(orgA);
  await materialize(orgB);
  const residentId = await addResident(orgA);
  return { t, orgA, orgB, staffA, residentId };
}

type Ids = { residentId: Id<"residents">; planVersionId: Id<"servicePlans"> };
const MATRIX: Record<string, (c: Client, orgId: Id<"orgs">, ids: Ids) => Promise<unknown>> = {
  forResident: (c, orgId, i) => c.query(api.servicePlans.forResident, { orgId, residentId: i.residentId }),
  current: (c, orgId, i) => c.query(api.servicePlans.current, { orgId, residentId: i.residentId, date: tomorrow() }),
  create: (c, orgId, i) =>
    c.mutation(api.servicePlans.create, { orgId, residentId: i.residentId, goals: [], authorized: [], objectives: OBJECTIVES }),
  withdraw: (c, orgId, i) => c.mutation(api.servicePlans.withdraw, { orgId, planVersionId: i.planVersionId }),
  confirm: (c, orgId, i) => c.mutation(api.servicePlans.confirm, { orgId, residentId: i.residentId }),
  stopNotes: (c, orgId, i) => c.mutation(api.servicePlans.stopNotes, { orgId, residentId: i.residentId }),
  upgradeForm: (c, orgId, i) =>
    c.mutation(api.servicePlans.upgradeForm, {
      orgId,
      residentId: i.residentId,
      toForm: { source: "built_in", key: "generic_afc", version: 1 },
      effectiveFrom: addLocalDays(today(), 2),
    }),
};

describe("access", () => {
  test("the matrix covers every exported function", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(Object.keys(servicePlansModule).sort());
  });

  test("staff: FORBIDDEN on every admin function; signed out: UNAUTHENTICATED", async () => {
    const { t, orgA, staffA, residentId } = await setup();
    const { planVersionId } = await create(orgA, residentId);
    for (const [name, run] of Object.entries(MATRIX)) {
      if (name === "current") continue;
      await expectCode(run(staffA.client, orgA.orgId, { residentId, planVersionId }), "FORBIDDEN");
      await expectCode(run(t as unknown as Client, orgA.orgId, { residentId, planVersionId }), "UNAUTHENTICATED");
    }
  });

  test("another org: its admin gets NOT_FOUND for org A's resident and plan, FORBIDDEN in org A", async () => {
    const { orgA, orgB, residentId } = await setup();
    const { planVersionId } = await create(orgA, residentId);
    await open(orgA.admin.client, orgA.orgId, residentId);
    for (const run of Object.values(MATRIX)) {
      await expectCode(run(orgB.admin.client, orgB.orgId, { residentId, planVersionId }), "NOT_FOUND");
      await expectCode(run(orgB.admin.client, orgA.orgId, { residentId, planVersionId }), "FORBIDDEN");
    }
  });

  test("reads need the profile grant", async () => {
    const { orgA, staffA, residentId } = await setup();
    await expectCode(MATRIX.forResident(orgA.admin.client, orgA.orgId, { residentId } as Ids), "FORBIDDEN");
    await expectCode(MATRIX.current(staffA.client, orgA.orgId, { residentId } as Ids), "FORBIDDEN");
    await open(staffA.client, orgA.orgId, residentId);
    await MATRIX.current(staffA.client, orgA.orgId, { residentId } as Ids);
  });

  test("staff can't read a moved-out resident's plan", async () => {
    const { orgA, staffA, residentId } = await setup();
    await open(staffA.client, orgA.orgId, residentId);
    await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId, dischargedOn: today() });
    await expectCode(MATRIX.current(staffA.client, orgA.orgId, { residentId } as Ids), "NOT_FOUND");
  });
});

describe("create", () => {
  test("refused until noteSettings is materialised, and never materialises it", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    await expectCode(create(orgA, residentId), "CONFLICT");
    const row = await t.run(async (ctx) =>
      ctx.db.query("noteSettings").withIndex("by_orgId", (q) => q.eq("orgId", orgA.orgId)).unique(),
    );
    expect(row).toBeNull();
  });

  test("the form defaults from the funding agency (DWIHN → dwihn_licensed@1), from tomorrow", async () => {
    const { t, orgA, residentId } = await setup();
    await create(orgA, residentId, { effectiveFrom: undefined });
    await create(orgA, residentId, { effectiveFrom: addLocalDays(today(), 3) });
    const [first] = (await plans(t, residentId)).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    expect(first).toMatchObject({ form: { source: "built_in", key: "dwihn_licensed", version: 1 }, effectiveFrom: tomorrow(), status: "active" });
  });

  test("payer mismatch is a 'Save anyway' warning with kinds only; acknowledge saves", async () => {
    const { orgA, residentId } = await setup();
    const generic = {
      form: { source: "built_in" as const, key: "generic_afc", version: 1 },
      program: undefined,
      authorized: [],
      objectives: [{ code: "MEALS", description: "Breakfast", columns: ["AM" as const] }],
    };
    const error = await captureError(create(orgA, residentId, generic));
    expect((error as { data: unknown }).data).toEqual({
      code: "CONFLICT",
      message: "Check the warnings, then save anyway.",
      field: "warnings",
      warnings: [{ kind: "payer_mismatch" }],
    });
    await create(orgA, residentId, { ...generic, acknowledge: ["payer_mismatch"] });
  });

  test("not_specialized: the DWIHN form at a home marked not specialised; unset counts as yes", async () => {
    const { t, orgA, residentId } = await setup();
    await t.run(async (ctx) => ctx.db.patch("homes", orgA.homeId, { specializedResidential: false }));
    await expectError(create(orgA, residentId), "CONFLICT", "warnings");
    await create(orgA, residentId, { acknowledge: ["not_specialized"] });
  });

  test("residents with no CMHSP get the default agency's form and no payer warning", async () => {
    const { t, orgA } = await setup();
    const residentId = await addResident(orgA, "none");
    await create(orgA, residentId);
    expect((await plans(t, residentId))[0].form?.key).toBe("dwihn_licensed");
  });

  test("first plan may start back to move-in, not before; later versions start tomorrow or later", async () => {
    const { orgA, residentId } = await setup();
    await expectError(create(orgA, residentId, { effectiveFrom: "2025-01-04" }), "VALIDATION", "effectiveFrom");
    await create(orgA, residentId, { effectiveFrom: "2025-01-05" });
    await expectError(create(orgA, residentId, { effectiveFrom: today() }), "VALIDATION", "effectiveFrom");
    await create(orgA, residentId, { effectiveFrom: tomorrow() });
  });

  test("a same-date unused version is withdrawn; a used one is CONFLICT", async () => {
    const { t, orgA, residentId } = await setup();
    const { planVersionId: first } = await create(orgA, residentId);
    const { planVersionId: second } = await create(orgA, residentId);
    const rows = await plans(t, residentId);
    expect(rows.find((p) => p._id === first)?.status).toBe("withdrawn");
    expect(rows.find((p) => p._id === second)?.status).toBe("active");
    await t.run(async (ctx) => ctx.db.patch("servicePlans", second, { usedAt: Date.now() }));
    await expectError(create(orgA, residentId), "CONFLICT", "effectiveFrom");
  });

  test("fields are validated against the form; moved-out residents get no plan", async () => {
    const { orgA, residentId } = await setup();
    await expectError(create(orgA, residentId, { goals: ["a", "b", "c", "d", "e"] }), "VALIDATION", "goals");
    await expectError(create(orgA, residentId, { objectives: [] }), "VALIDATION", "objectives");
    await expectError(create(orgA, residentId, { form: { source: "built_in", key: "nope", version: 1 } }), "VALIDATION", "form");
    await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId, dischargedOn: today() });
    await expectCode(create(orgA, residentId), "CONFLICT");
  });
});

describe("versions", () => {
  test("withdraw only while unused", async () => {
    const { t, orgA, residentId } = await setup();
    const { planVersionId } = await create(orgA, residentId);
    await t.run(async (ctx) => ctx.db.patch("servicePlans", planVersionId, { usedAt: Date.now() }));
    await expectCode(orgA.admin.client.mutation(api.servicePlans.withdraw, { orgId: orgA.orgId, planVersionId }), "CONFLICT");
    const { planVersionId: next } = await create(orgA, residentId, { effectiveFrom: addLocalDays(today(), 5) });
    await orgA.admin.client.mutation(api.servicePlans.withdraw, { orgId: orgA.orgId, planVersionId: next });
    await expectCode(orgA.admin.client.mutation(api.servicePlans.withdraw, { orgId: orgA.orgId, planVersionId: next }), "CONFLICT");
  });

  test("confirm stamps the version in force today", async () => {
    const { t, orgA, residentId } = await setup();
    await expectCode(orgA.admin.client.mutation(api.servicePlans.confirm, { orgId: orgA.orgId, residentId }), "CONFLICT");
    const { planVersionId } = await create(orgA, residentId, { effectiveFrom: today() });
    await orgA.admin.client.mutation(api.servicePlans.confirm, { orgId: orgA.orgId, residentId });
    const row = (await plans(t, residentId)).find((p) => p._id === planVersionId)!;
    expect(row.confirmedBy).toBe(orgA.admin.memberId);
  });

  test("stopNotes: a notesOff version; current reads notesOff from that date", async () => {
    const { orgA, residentId } = await setup();
    await expectCode(orgA.admin.client.mutation(api.servicePlans.stopNotes, { orgId: orgA.orgId, residentId }), "CONFLICT");
    await create(orgA, residentId, { effectiveFrom: today() });
    const from = addLocalDays(today(), 2);
    await orgA.admin.client.mutation(api.servicePlans.stopNotes, { orgId: orgA.orgId, residentId, from });
    await open(orgA.admin.client, orgA.orgId, residentId);
    const on = (date: string) => orgA.admin.client.query(api.servicePlans.current, { orgId: orgA.orgId, residentId, date });
    expect((await on(today())).state).toBe("active");
    expect(await on(from)).toEqual({ state: "notesOff", form: null, goals: [], objectives: [], authorized: null });
    expect((await on("2024-01-01")).state).toBe("none");
  });

  test("upgradeForm: refused to the same form, with no plan, or when no objective carries over", async () => {
    const { t, orgA, residentId } = await setup();
    const upgrade = (key: string) =>
      orgA.admin.client.mutation(api.servicePlans.upgradeForm, {
        orgId: orgA.orgId,
        residentId,
        toForm: { source: "built_in", key, version: 1 },
      });
    await expectCode(upgrade("generic_afc"), "CONFLICT");
    await create(orgA, residentId, { effectiveFrom: today() });
    await expectError(upgrade("dwihn_licensed"), "VALIDATION", "form");
    // The two built-in forms share no objective codes (carryToForm's own
    // test covers the carry and the dropped codes).
    await expectError(upgrade("generic_afc"), "VALIDATION", "objectives");
    expect((await plans(t, residentId)).filter((p) => p.status === "active")).toHaveLength(1);
  });
});

describe("reads", () => {
  test("current: staff get the allow-listed shape, never program, CRSP or authorized minutes", async () => {
    const { orgA, staffA, residentId } = await setup();
    await create(orgA, residentId, { effectiveFrom: today(), crspName: "Acme", scCmName: "Pat" });
    await open(staffA.client, orgA.orgId, residentId);
    const plan = await staffA.client.query(api.servicePlans.current, { orgId: orgA.orgId, residentId, date: today() });
    expect(Object.keys(plan).sort()).toEqual(["authorized", "form", "goals", "objectives", "state"]);
    expect(plan.authorized).toBeNull();
    expect(JSON.stringify(plan)).not.toMatch(/Acme|Pat|IDD/);
    expect(plan.objectives[0]).toEqual({
      code: "C1",
      service: "CLS",
      label: "Meal preparation / kitchen skills",
      helper: null,
      description: "Make breakfast",
      columns: ["AM"],
      typicalMinutes: 30,
    });
    await open(orgA.admin.client, orgA.orgId, residentId);
    const admin = await orgA.admin.client.query(api.servicePlans.current, { orgId: orgA.orgId, residentId, date: today() });
    expect(admin.authorized).toEqual([{ service: "CLS", minutesPerDay: 120 }]);
  });

  test("forResident: newest first, names, wizard defaults", async () => {
    const { orgA, residentId } = await setup();
    await create(orgA, residentId, { effectiveFrom: today() });
    await create(orgA, residentId, { effectiveFrom: addLocalDays(today(), 4) });
    await open(orgA.admin.client, orgA.orgId, residentId);
    const result = await orgA.admin.client.query(api.servicePlans.forResident, { orgId: orgA.orgId, residentId });
    expect(result.versions.map((v) => v.effectiveFrom)).toEqual([addLocalDays(today(), 4), today()]);
    expect(result.versions[0]).toMatchObject({ createdByName: "AdminA", newerFormVersion: null, form: { key: "dwihn_licensed", version: 1 } });
    expect(result.wizard).toEqual({
      defaultForm: { key: "dwihn_licensed", version: 1 },
      agencyFormKey: "dwihn_licensed",
      agencyName: "DWIHN",
      program: null,
      firstPlan: false,
      admittedOn: "2025-01-05",
      specializedResidential: true,
      timezone: DET,
    });
  });
});

describe("Step 10 guards", () => {
  test("entered in error: allowed with only unused plans, refused once a plan is used", async () => {
    const { t, orgA } = await setup();
    const unused = await addResident(orgA);
    await create(orgA, unused);
    await orgA.admin.client.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: unused });
    const used = await addResident(orgA);
    const { planVersionId } = await create(orgA, used);
    await t.run(async (ctx) => ctx.db.patch("servicePlans", planVersionId, { usedAt: Date.now() }));
    await expectCode(orgA.admin.client.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: used }), "CONFLICT");
  });

  test("moveOut can't be back-dated before a used plan version", async () => {
    const { t, orgA, residentId } = await setup();
    const { planVersionId } = await create(orgA, residentId, { effectiveFrom: "2025-06-01" });
    await t.run(async (ctx) => ctx.db.patch("servicePlans", planVersionId, { usedAt: Date.now() }));
    const moveOut = (dischargedOn: string) =>
      orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId, dischargedOn });
    await expectError(moveOut("2025-05-31"), "CONFLICT", "dischargedOn");
    await moveOut("2025-06-01");
  });
});

describe("audit and privacy", () => {
  test("audit rows hold ids, statuses, form key@version and counts only; no marker leaks anywhere", async () => {
    const { t, orgA, residentId } = await setup();
    const output = captureConsole();
    const errors: unknown[] = [];
    try {
      const phi = {
        goals: [marker("goal")],
        crspName: marker("crsp"),
        scCmName: marker("sccm"),
        objectives: [{ code: "C1", description: marker("description"), columns: ["AM" as const] }],
      };
      await t.run(async (ctx) => ctx.db.patch("homes", orgA.homeId, { specializedResidential: false }));
      errors.push(await captureError(create(orgA, residentId, { ...phi, effectiveFrom: today() })));
      errors.push(await captureError(create(orgA, residentId, { ...phi, goals: [marker("g"), "b", "c", "d", "e"] })));
      await create(orgA, residentId, { ...phi, effectiveFrom: today(), acknowledge: ["not_specialized"] });
      const { planVersionId } = await create(orgA, residentId, { ...phi, effectiveFrom: addLocalDays(today(), 3), acknowledge: ["not_specialized"] });
      await orgA.admin.client.mutation(api.servicePlans.confirm, { orgId: orgA.orgId, residentId });
      await orgA.admin.client.mutation(api.servicePlans.withdraw, { orgId: orgA.orgId, planVersionId });
      errors.push(
        await captureError(
          orgA.admin.client.mutation(api.servicePlans.upgradeForm, {
            orgId: orgA.orgId,
            residentId,
            toForm: { source: "built_in", key: "generic_afc", version: 1 },
          }),
        ),
      );
      await orgA.admin.client.mutation(api.servicePlans.stopNotes, { orgId: orgA.orgId, residentId });
      await expectNoSentinel(t, { console: output, errors });
    } finally {
      output.restore();
    }
    const [created] = await auditRows(t, orgA.orgId, "servicePlans.create");
    expect(Object.keys(created.after).sort()).toEqual(
      ["acknowledged", "formKey", "formVersion", "goalCount", "objectiveCount", "planVersionId", "residentId", "status"].sort(),
    );
    for (const action of ["servicePlans.confirm", "servicePlans.withdraw", "servicePlans.stopNotes"]) {
      expect(await auditRows(t, orgA.orgId, action)).toHaveLength(1);
    }
  });
});
