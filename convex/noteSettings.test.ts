/// <reference types="vite/client" />
// Step 11a note settings and home shift layouts
// (docs/step-11-phase0-domain-model.md §5.1, §12): access by role and org,
// explicit materialisation, confirmDiffCount and expectedRev, sparse
// overrides, the audit values rule, filed layout history, preset switches
// that carry filed layouts, and saveHome.
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addLocalDays, localDateString } from "./lib/localTime";
import { DEFAULT_SHIFT_LAYOUT, QUICK_LAYOUTS } from "./lib/noteDay";
import * as noteSettingsModule from "./noteSettings";
import { auditRows, type Client, expectCode, expectError, newTest, seed, type SeededMember, type Test } from "./test.helpers";

const DET = "America/Detroit";
const today = () => localDateString(Date.now(), DET);
const twelve = QUICK_LAYOUTS.find((q) => q.key === "two_12h")!.layout;

type Org = { orgId: Id<"orgs">; homeId: Id<"homes">; admin: SeededMember };

async function adminView(org: Org) {
  const view = await org.admin.client.query(api.noteSettings.get, { orgId: org.orgId });
  if (view.role !== "admin") throw new Error("expected the admin view");
  return view;
}

async function materialize(org: Org) {
  await org.admin.client.mutation(api.noteSettings.materialize, { orgId: org.orgId });
}

async function row(t: Test, orgId: Id<"orgs">) {
  return await t.run(async (ctx) => ctx.db.query("noteSettings").withIndex("by_orgId", (q) => q.eq("orgId", orgId)).unique());
}

type Ids = { homeId: Id<"homes"> };
// `staff`: what a staff member gets (the read is allowed for staff).
const MATRIX: Record<string, { staff: "FORBIDDEN" | "ok"; run: (c: Client, orgId: Id<"orgs">, ids: Ids) => Promise<unknown> }> = {
  get: { staff: "ok", run: (c, orgId) => c.query(api.noteSettings.get, { orgId }) },
  materialize: { staff: "FORBIDDEN", run: (c, orgId) => c.mutation(api.noteSettings.materialize, { orgId }) },
  save: {
    staff: "FORBIDDEN",
    run: (c, orgId) => c.mutation(api.noteSettings.save, { orgId, overrides: {}, expectedRev: 1, confirmDiffCount: 0 }),
  },
  applyPreset: {
    staff: "FORBIDDEN",
    run: (c, orgId) =>
      c.mutation(api.noteSettings.applyPreset, { orgId, presetKey: "mi_afc_dwihn", presetVersion: 1, expectedRev: 1, confirmDiffCount: 0 }),
  },
  resetToPreset: {
    staff: "FORBIDDEN",
    run: (c, orgId) => c.mutation(api.noteSettings.resetToPreset, { orgId, expectedRev: 1, confirmDiffCount: 0 }),
  },
  presetPreview: {
    staff: "FORBIDDEN",
    run: (c, orgId) => c.query(api.noteSettings.presetPreview, { orgId, presetKey: "mi_afc_dwihn", presetVersion: 1, now: Date.now() }),
  },
  homeShifts: { staff: "ok", run: (c, orgId, i) => c.query(api.noteSettings.homeShifts, { orgId, homeId: i.homeId, date: today() }) },
  saveHome: {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.noteSettings.saveHome, { orgId, homeId: i.homeId, layout: "inherit" }),
  },
  materializeForOrg: { staff: "FORBIDDEN", run: async () => null },
};

describe("access", () => {
  test("the matrix covers every exported function", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(Object.keys(noteSettingsModule).sort());
  });

  test("staff: FORBIDDEN on admin functions; another org's admin: FORBIDDEN in org A; signed out: UNAUTHENTICATED", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await materialize(orgA);
    for (const [name, entry] of Object.entries(MATRIX)) {
      if (name === "materializeForOrg") continue;
      const ids = { homeId: orgA.homeId };
      if (entry.staff === "FORBIDDEN") await expectCode(entry.run(staffA.client, orgA.orgId, ids), "FORBIDDEN");
      else await entry.run(staffA.client, orgA.orgId, ids);
      await expectCode(entry.run(orgB.admin.client, orgA.orgId, ids), "FORBIDDEN");
      await expectCode(entry.run(t as unknown as Client, orgA.orgId, ids), "UNAUTHENTICATED");
    }
  });

  test("another org's home is NOT_FOUND; staff can't see an archived home's shifts", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(MATRIX.homeShifts.run(orgB.admin.client, orgB.orgId, { homeId: orgA.homeId }), "NOT_FOUND");
    await expectCode(MATRIX.saveHome.run(orgB.admin.client, orgB.orgId, { homeId: orgA.homeId }), "NOT_FOUND");
    await t.run(async (ctx) => ctx.db.patch("homes", orgA.homeId, { archivedAt: Date.now() }));
    await expectCode(MATRIX.homeShifts.run(staffA.client, orgA.orgId, { homeId: orgA.homeId }), "NOT_FOUND");
    await expectCode(MATRIX.saveHome.run(orgA.admin.client, orgA.orgId, { homeId: orgA.homeId }), "NOT_FOUND");
  });

  test("staff get only the behaviour subset", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const view = await staffA.client.query(api.noteSettings.get, { orgId: orgA.orgId });
    expect(Object.keys(view).sort()).toEqual(
      [
        "role",
        "signatureMode",
        "awayReasons",
        "awaySetBy",
        "clockMismatch",
        "clockOutReminder",
        "staffSeeAuthorized",
        "staffReadDays",
        "staffBackdateDays",
        "lateEntry",
        "lateEntryHours",
        "staffEditWindow",
        "staffEditHours",
      ].sort(),
    );
  });
});

describe("materialise and save", () => {
  test("no row: the preset, live; writes refused until materialised; materialise is idempotent", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const before = await adminView(orgA);
    expect(before).toMatchObject({ stored: false, presetKey: "mi_afc_dwihn", presetVersion: 1, rev: 0, changedPaths: [], presetUpdateAvailable: null });
    await expectCode(
      orgA.admin.client.mutation(api.noteSettings.save, { orgId: orgA.orgId, overrides: { clockMismatch: "off" }, expectedRev: 0, confirmDiffCount: 1 }),
      "CONFLICT",
    );
    await expectCode(MATRIX.applyPreset.run(orgA.admin.client, orgA.orgId, { homeId: orgA.homeId }), "CONFLICT");
    expect(await row(t, orgA.orgId)).toBeNull();
    await materialize(orgA);
    await materialize(orgA);
    expect((await row(t, orgA.orgId))?.rev).toBe(1);
    expect(await auditRows(t, orgA.orgId, "noteSettings.materialize")).toHaveLength(1);
  });

  test("materializeForOrg checks the named member is an active admin of the org", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(t.mutation(internal.noteSettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: staffA.memberId }), "FORBIDDEN");
    await expectCode(t.mutation(internal.noteSettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: orgB.admin.memberId }), "FORBIDDEN");
    await t.mutation(internal.noteSettings.materializeForOrg, { orgId: orgA.orgId, byMemberId: orgA.admin.memberId });
    expect((await row(t, orgA.orgId))?.presetKey).toBe("mi_afc_dwihn");
  });

  test("save: stale count or rev → CONFLICT; sparse; audit values only for enums, booleans and numbers", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await materialize(orgA);
    const overrides = {
      lateEntry: "hours" as const,
      staffReadDays: 7,
      awayReasons: { hospital: { label: "ER visit" } },
      clockOutReminder: false,
    };
    const save = (confirmDiffCount: number, expectedRev: number) =>
      orgA.admin.client.mutation(api.noteSettings.save, { orgId: orgA.orgId, overrides, expectedRev, confirmDiffCount });
    await expectCode(save(2, 1), "CONFLICT");
    await expectCode(save(3, 0), "CONFLICT");
    await save(3, 1);
    expect((await row(t, orgA.orgId))?.overrides).toEqual({
      lateEntry: "hours",
      awayReasons: { hospital: { label: "ER visit" } },
      clockOutReminder: false,
    });
    const view = await adminView(orgA);
    expect(view.changedPaths).toEqual(["awayReasons.hospital.label", "clockOutReminder", "lateEntry"]);
    const [audit] = await auditRows(t, orgA.orgId, "noteSettings.save");
    expect(audit.after.changed).toEqual(["awayReasons.hospital.label", "clockOutReminder", "lateEntry"]);
    expect(audit.after.values).toEqual({ clockOutReminder: false, lateEntry: "hours" });
  });

  test("save validates bounds", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await materialize(orgA);
    const save = (overrides: object) =>
      orgA.admin.client.mutation(api.noteSettings.save, { orgId: orgA.orgId, overrides, expectedRev: 1, confirmDiffCount: 1 });
    await expectError(save({ staffReadDays: 40 }), "VALIDATION", "staffReadDays");
    await expectError(save({ staffEditHours: 0 }), "VALIDATION", "staffEditHours");
    await expectError(save({ awayReasons: { hospital: { printCode: "h!" } } }), "VALIDATION", "awayReasons");
    await expectError(save({ awayReasons: { "Bad Key": { label: "X", printCode: "X" } } }), "VALIDATION", "awayReasons");
  });

  test("org shift layouts: a change from today is fine; a past date is refused", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await materialize(orgA);
    const save = (effectiveFrom: string) =>
      orgA.admin.client.mutation(api.noteSettings.save, {
        orgId: orgA.orgId,
        overrides: { shiftLayouts: [{ effectiveFrom, ...twelve }] },
        expectedRev: 1,
        confirmDiffCount: 1,
      });
    await expectError(save(addLocalDays(today(), -1)), "CONFLICT", "shiftLayouts");
    await save(today());
    const shifts = await orgA.admin.client.query(api.noteSettings.homeShifts, { orgId: orgA.orgId, homeId: orgA.homeId, date: today() });
    expect(shifts.current).toEqual({ layout: twelve, source: "org", effectiveFrom: today() });
  });
});

describe("preset switches", () => {
  test("applyPreset: the preview count is what the mutation accepts; overrides cleared; preset pinned", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await materialize(orgA);
    await orgA.admin.client.mutation(api.noteSettings.save, {
      orgId: orgA.orgId,
      overrides: { clockMismatch: "off" },
      expectedRev: 1,
      confirmDiffCount: 1,
    });
    const preview = await orgA.admin.client.query(api.noteSettings.presetPreview, {
      orgId: orgA.orgId,
      presetKey: "generic_afc",
      presetVersion: 1,
      now: Date.now(),
    });
    expect(preview).toEqual({ changedPaths: ["clockMismatch", "lateEntry", "unplannedResidents"], confirmDiffCount: 3, expectedRev: 2 });
    const apply = (confirmDiffCount: number) =>
      orgA.admin.client.mutation(api.noteSettings.applyPreset, {
        orgId: orgA.orgId,
        presetKey: "generic_afc",
        presetVersion: 1,
        expectedRev: preview.expectedRev,
        confirmDiffCount,
      });
    await expectCode(apply(1), "CONFLICT");
    await apply(preview.confirmDiffCount);
    expect(await row(t, orgA.orgId)).toMatchObject({ presetKey: "generic_afc", presetVersion: 1, overrides: {}, rev: 3 });
  });

  test("resetToPreset keeps a filed custom layout and starts the preset's layout after today", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await materialize(orgA);
    await orgA.admin.client.mutation(api.noteSettings.save, {
      orgId: orgA.orgId,
      overrides: { shiftLayouts: [{ effectiveFrom: today(), ...twelve }], selfReview: "another_admin" },
      expectedRev: 1,
      confirmDiffCount: 2,
    });
    const preview = await orgA.admin.client.query(api.noteSettings.presetPreview, {
      orgId: orgA.orgId,
      presetKey: "mi_afc_dwihn",
      presetVersion: 1,
      now: Date.now(),
    });
    await orgA.admin.client.mutation(api.noteSettings.resetToPreset, {
      orgId: orgA.orgId,
      expectedRev: preview.expectedRev,
      confirmDiffCount: preview.confirmDiffCount,
    });
    const saved = await row(t, orgA.orgId);
    expect(saved?.overrides.selfReview).toBeUndefined();
    const layouts = saved?.overrides.shiftLayouts ?? [];
    expect(layouts.find((v) => v.effectiveFrom === today())).toMatchObject(twelve);
    expect(layouts.at(-1)).toMatchObject(DEFAULT_SHIFT_LAYOUT);
    expect(layouts.at(-1)!.effectiveFrom > today()).toBe(true);
    const shifts = await orgA.admin.client.query(api.noteSettings.homeShifts, { orgId: orgA.orgId, homeId: orgA.homeId, date: today() });
    expect(shifts.current.layout).toEqual(twelve);
    expect(shifts.upcoming?.layout).toEqual(DEFAULT_SHIFT_LAYOUT);
  });
});

describe("saveHome", () => {
  test("defaults to tomorrow, replaces a same-date version, can inherit; audit holds no labels", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const tomorrow = addLocalDays(today(), 1);
    const saveHome = (layout: typeof twelve | "inherit", effectiveFrom?: string) =>
      orgA.admin.client.mutation(api.noteSettings.saveHome, { orgId: orgA.orgId, homeId: orgA.homeId, layout, effectiveFrom });
    await expectError(saveHome(twelve, addLocalDays(today(), -1)), "VALIDATION", "effectiveFrom");
    await expectError(saveHome({ noteDay: "calendar", shifts: [] }), "VALIDATION", "shiftLayouts");
    await saveHome(twelve);
    const shifts = (date: string) => orgA.admin.client.query(api.noteSettings.homeShifts, { orgId: orgA.orgId, homeId: orgA.homeId, date });
    expect(await shifts(today())).toEqual({
      current: { layout: DEFAULT_SHIFT_LAYOUT, source: "org", effectiveFrom: "2000-01-01" },
      upcoming: { layout: twelve, source: "home", effectiveFrom: tomorrow },
      timezone: DET,
    });
    await saveHome({ ...DEFAULT_SHIFT_LAYOUT, noteDay: "from_first_shift" });
    expect((await shifts(tomorrow)).current.layout.noteDay).toBe("from_first_shift");
    await saveHome("inherit", addLocalDays(today(), 5));
    expect((await shifts(addLocalDays(today(), 5))).current.source).toBe("org");
    const homeRow = await t.run(async (ctx) =>
      ctx.db.query("noteHomeSettings").withIndex("by_homeId", (q) => q.eq("homeId", orgA.homeId)).unique(),
    );
    expect(homeRow?.shiftLayouts).toHaveLength(2);
    const audits = await auditRows(t, orgA.orgId, "noteSettings.saveHome");
    expect(audits.map((a) => a.after.values)).toEqual([
      { inherit: false, noteDay: "calendar", shiftCount: 2 },
      { inherit: false, noteDay: "from_first_shift", shiftCount: 3 },
      { inherit: true },
    ]);
    expect(JSON.stringify(audits)).not.toMatch(/Nights|Days/);
  });

  test("a home change can start today", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.noteSettings.saveHome, { orgId: orgA.orgId, homeId: orgA.homeId, layout: twelve, effectiveFrom: today() });
    const shifts = await orgA.admin.client.query(api.noteSettings.homeShifts, { orgId: orgA.orgId, homeId: orgA.homeId, date: today() });
    expect(shifts.current).toEqual({ layout: twelve, source: "home", effectiveFrom: today() });
  });
});
