/// <reference types="vite/client" />
// Step 10a residents: access by role and org, the view grant, staff
// projections, writes, moves, the register, contacts, the access log and
// the PHI sentinel (docs/step-10-phase0-domain-model.md §13).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import * as residentAccessModule from "./residentAccess";
import * as residentContactsModule from "./residentContacts";
import * as residentDocumentsModule from "./residentDocuments";
import * as residentWeightsModule from "./residentWeights";
import * as residentsModule from "./residents";
import type { Id } from "./_generated/dataModel";
import { addLocalDays, localDateString } from "./lib/localTime";
import { captureConsole, captureError, expectNoSentinel, marker, SENTINEL } from "./sentinel.helpers";
import {
  addStaff,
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

type Org = { orgId: Id<"orgs">; homeId: Id<"homes">; admin: SeededMember };

async function addResident(
  org: Org,
  fields: Partial<{ firstName: string; lastName: string; dob: string; admittedOn: string; homeId: Id<"homes"> }> = {},
) {
  const { residentId } = await org.admin.client.mutation(api.residents.create, {
    orgId: org.orgId,
    homeId: fields.homeId ?? org.homeId,
    firstName: fields.firstName ?? "Mary",
    lastName: fields.lastName ?? "Jones",
    dob: fields.dob ?? "1944-05-01",
    admittedOn: fields.admittedOn ?? "2025-01-05",
  });
  return residentId;
}

async function secondHome(org: Org, name = "Dixie") {
  return await org.admin.client.mutation(api.homes.create, { orgId: org.orgId, name, timezone: DET });
}

async function openProfile(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await client.mutation(api.residents.openProfile, { orgId, residentId });
}

async function faceSheet(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await openProfile(client, orgId, residentId);
  return await client.query(api.residents.faceSheet, { orgId, residentId });
}

async function accessRows(t: Test) {
  return await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(100));
}

const PAGE = { numItems: 25, cursor: null };

describe("staff projections (the staff/admin boundary)", () => {
  test("list and face sheet return exactly the staff keys, to staff and admins alike", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const residentId = await addResident(orgA);
    await orgA.admin.client.mutation(api.residentContacts.add, {
      orgId: orgA.orgId,
      residentId,
      role: "guardian",
      name: "Ann Jones",
      phone: "616-555-0100",
      email: "ann@example.com",
      address: "1 Main St",
    });
    await orgA.admin.client.mutation(api.residents.updateDetails, {
      orgId: orgA.orgId,
      residentId,
      mhwinId: "ADMIN-1",
      insuranceTypes: ["medicaid"],
    });
    await orgA.admin.client.mutation(api.residentDocuments.create, {
      orgId: orgA.orgId,
      residentId,
      storageId: await t.run(async (ctx) => ctx.storage.store(new Blob(["%PDF-1.7"], { type: "application/pdf" }))),
      type: "dnrOrder",
      completedOn: "2026-01-02",
    });

    for (const client of [staffA.client, orgA.admin.client]) {
      await client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: orgA.homeId });
      const { rows } = await client.query(api.residents.list, { orgId: orgA.orgId, homeId: orgA.homeId });
      expect(Object.keys(rows[0]).sort()).toEqual(
        ["allergyStatus", "dnrStatus", "dob", "firstName", "lastName", "preferredName", "residentId", "room"].sort(),
      );
      const sheet = await faceSheet(client, orgA.orgId, residentId);
      expect(Object.keys(sheet).sort()).toEqual(
        [
          "allergies",
          "allergyStatus",
          "contacts",
          "diet",
          "dnrStatus",
          "documents",
          "documentsTruncated",
          "dob",
          "firstName",
          "homeId",
          "homeName",
          "lastName",
          "mobility",
          "preferredName",
          "residentId",
          "room",
          "status",
        ].sort(),
      );
      expect(Object.keys(sheet.contacts[0]).sort()).toEqual(
        ["altPhone", "contactId", "isEmergency", "name", "organization", "phone", "role"].sort(),
      );
      expect(Object.keys(sheet.documents[0]).sort()).toEqual(
        ["completedOn", "contentType", "documentId", "title", "type"].sort(),
      );
      expect(JSON.stringify(sheet)).not.toMatch(/ADMIN-1|ann@example\.com|1 Main St|medicaid/);
    }

    const details = await orgA.admin.client.query(api.residents.details, { orgId: orgA.orgId, residentId });
    expect(details).toMatchObject({ mhwinId: "ADMIN-1", insuranceTypes: ["medicaid"] });
    expect(details.contacts[0]).toMatchObject({ email: "ann@example.com", address: "1 Main St" });
    expect(details.stays).toHaveLength(1);
  });
});

describe("the view grant", () => {
  test("queries refuse until the open mutation logs a view", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const residentId = await addResident(orgA);
    const args = { orgId: orgA.orgId, residentId };
    await expectCode(staffA.client.query(api.residents.faceSheet, args), "FORBIDDEN");
    await expectCode(staffA.client.query(api.residents.list, { orgId: orgA.orgId, homeId: orgA.homeId }), "FORBIDDEN");
    await expectCode(orgA.admin.client.query(api.residents.details, args), "FORBIDDEN");
    await expectCode(
      orgA.admin.client.query(api.residents.register, { orgId: orgA.orgId, homeId: orgA.homeId, paginationOpts: PAGE }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.query(api.residentAccess.forResident, { ...args, paginationOpts: PAGE }),
      "FORBIDDEN",
    );
    await openProfile(staffA.client, orgA.orgId, residentId);
    await expect(staffA.client.query(api.residents.faceSheet, args)).resolves.toMatchObject({ residentId });
  });

  test("openProfile logs every call; openList once per session and home", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const residentId = await addResident(orgA);
    await openProfile(staffA.client, orgA.orgId, residentId);
    await openProfile(staffA.client, orgA.orgId, residentId);
    await staffA.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: orgA.homeId });
    await staffA.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: orgA.homeId });
    const rows = await accessRows(t);
    expect(rows.filter((r) => r.kind === "profile")).toHaveLength(2);
    expect(rows.filter((r) => r.kind === "list")).toHaveLength(1);
    expect(rows.every((r) => r.memberId === staffA.memberId)).toBe(true);
  });

  test("another session's row, another member's row in this session, or a deleted session grant nothing", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const residentId = await addResident(orgA);
    const args = { orgId: orgA.orgId, residentId };
    await openProfile(staffA.client, orgA.orgId, residentId);

    // The same person in a second session.
    const otherSession = await t.run(async (ctx) =>
      ctx.db.insert("authSessions", { userId: staffA.userId, expirationTime: Date.now() + 3_600_000 }),
    );
    const secondTab = t.withIdentity({ subject: `${staffA.userId}|${otherSession}` });
    await expectCode(secondTab.query(api.residents.faceSheet, args), "FORBIDDEN");

    // Another member's row written under this session id.
    const bob = await addStaff(t, orgA.orgId, "Bob");
    const bobSession = (await t.run(async (ctx) =>
      ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", bob.userId))
        .first(),
    ))!._id;
    await t.run(async (ctx) =>
      ctx.db.insert("residentAccessLog", {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        sessionId: bobSession,
        kind: "profile",
        homeId: orgA.homeId,
        residentId,
      }),
    );
    await expectCode(bob.client.query(api.residents.faceSheet, args), "FORBIDDEN");

    // Signed out: the session doc is gone.
    const staffSession = (await accessRows(t)).find((r) => r.memberId === staffA.memberId && r.sessionId !== bobSession)!
      .sessionId;
    await t.run(async (ctx) => ctx.db.delete("authSessions", staffSession));
    await expectCode(staffA.client.query(api.residents.faceSheet, args), "FORBIDDEN");
    await expectCode(staffA.client.mutation(api.residents.openProfile, args), "UNAUTHENTICATED");
  });
});

// Every exported resident function, once each. `staff`: what a staff
// member of the same org gets ("allowed" ones are tested elsewhere).
// `run` calls it with org A's ids; the cross-org test runs it as org B's
// admin (org B's orgId, org A's ids), which must always be NOT_FOUND.
type Ids = {
  homeId: Id<"homes">;
  dixie: Id<"homes">;
  residentId: Id<"residents">;
  movedOut: Id<"residents">;
  contactId: Id<"residentContacts">;
  memberId: Id<"members">;
  documentId: Id<"residentDocuments">;
  weightId: Id<"residentWeights">;
  // A stored file no document uses yet.
  storageId: Id<"_storage">;
};
// `idFree`: takes no record ids, so "another org's ids" doesn't apply; its
// org scoping is tested on its own.
type Entry = {
  staff: "allowed" | "FORBIDDEN";
  idFree?: true;
  run: (c: Client, orgId: Id<"orgs">, ids: Ids) => Promise<unknown>;
};

const MATRIX: Record<string, Entry> = {
  "residents.openList": {
    staff: "allowed",
    run: (c, orgId, i) => c.mutation(api.residents.openList, { orgId, homeId: i.homeId }),
  },
  "residents.openProfile": {
    staff: "allowed",
    run: (c, orgId, i) => c.mutation(api.residents.openProfile, { orgId, residentId: i.residentId }),
  },
  "residents.list": { staff: "allowed", run: (c, orgId, i) => c.query(api.residents.list, { orgId, homeId: i.homeId }) },
  "residents.faceSheet": {
    staff: "allowed",
    run: (c, orgId, i) => c.query(api.residents.faceSheet, { orgId, residentId: i.residentId }),
  },
  "residents.register": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.query(api.residents.register, { orgId, homeId: i.homeId, paginationOpts: PAGE }),
  },
  "residents.details": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.query(api.residents.details, { orgId, residentId: i.residentId }),
  },
  "residents.create": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residents.create, {
        orgId,
        homeId: i.homeId,
        firstName: "A",
        lastName: "B",
        dob: "1950-01-01",
        admittedOn: "2025-01-01",
      }),
  },
  "residents.updateFaceSheet": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residents.updateFaceSheet, { orgId, residentId: i.residentId, room: "9" }),
  },
  "residents.updateDetails": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residents.updateDetails, { orgId, residentId: i.residentId, mhwinId: "X1" }),
  },
  "residents.moveOut": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residents.moveOut, { orgId, residentId: i.residentId, dischargedOn: "2026-01-01" }),
  },
  "residents.moveIn": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residents.moveIn, { orgId, residentId: i.movedOut, homeId: i.homeId, admittedOn: "2026-06-01" }),
  },
  "residents.moveToHome": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residents.moveToHome, { orgId, residentId: i.residentId, homeId: i.dixie, movedOn: "2026-01-01" }),
  },
  "residents.markEnteredInError": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residents.markEnteredInError, { orgId, residentId: i.residentId }),
  },
  "residentContacts.add": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentContacts.add, { orgId, residentId: i.residentId, role: "family", name: "X" }),
  },
  "residentContacts.update": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentContacts.update, { orgId, contactId: i.contactId, name: "Y" }),
  },
  "residentContacts.remove": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentContacts.remove, { orgId, contactId: i.contactId }),
  },
  "residentAccess.forResident": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.query(api.residentAccess.forResident, { orgId, residentId: i.residentId, paginationOpts: PAGE }),
  },
  "residentAccess.forOrg": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.query(api.residentAccess.forOrg, { orgId, paginationOpts: PAGE, memberId: i.memberId }),
  },
  "residents.complianceInputs": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.query(api.residents.complianceInputs, { orgId, homeId: i.homeId }),
  },
  "residents.dueDatesForHome": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.query(api.residents.dueDatesForHome, { orgId, homeId: i.homeId }),
  },
  "residentDocuments.generateUploadUrl": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentDocuments.generateUploadUrl, { orgId, residentId: i.residentId }),
  },
  "residentDocuments.create": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residentDocuments.create, {
        orgId,
        residentId: i.residentId,
        storageId: i.storageId,
        type: "careAgreement",
        completedOn: "2026-01-02",
        replaces: { documentId: i.documentId, how: "newer" },
      }),
  },
  "residentDocuments.voidDocument": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentDocuments.voidDocument, { orgId, documentId: i.documentId, reason: "other" }),
  },
  "residentDocuments.setStaffCanView": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residentDocuments.setStaffCanView, { orgId, documentId: i.documentId, staffCanView: true }),
  },
  "residentWeights.add": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) =>
      c.mutation(api.residentWeights.add, { orgId, residentId: i.residentId, measuredOn: "2026-01-02", pounds: 150 }),
  },
  "homes.listArchived": {
    staff: "FORBIDDEN",
    idFree: true,
    run: (c, orgId) => c.query(api.homes.listArchived, { orgId }),
  },
  "residentWeights.voidWeight": {
    staff: "FORBIDDEN",
    run: (c, orgId, i) => c.mutation(api.residentWeights.voidWeight, { orgId, weightId: i.weightId }),
  },
};

async function matrixFixture(t: Test) {
  const { orgA, orgB, staffA } = await seed(t);
  const dixie = await secondHome(orgA);
  const residentId = await addResident(orgA);
  const movedOut = await addResident(orgA, { firstName: "Moved" });
  await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId: movedOut, dischargedOn: "2026-02-01" });
  const { contactId } = await orgA.admin.client.mutation(api.residentContacts.add, {
    orgId: orgA.orgId,
    residentId,
    role: "family",
    name: "Ann",
  });
  const storeFile = () =>
    t.run(async (ctx) => ctx.storage.store(new Blob([new TextEncoder().encode("%PDF-1.7")], { type: "application/pdf" })));
  const { documentId } = await orgA.admin.client.mutation(api.residentDocuments.create, {
    orgId: orgA.orgId,
    residentId,
    storageId: await storeFile(),
    type: "careAgreement",
    completedOn: "2026-01-02",
  });
  const { weightId } = await orgA.admin.client.mutation(api.residentWeights.add, {
    orgId: orgA.orgId,
    residentId,
    measuredOn: "2026-01-02",
    pounds: 150,
  });
  const ids: Ids = {
    homeId: orgA.homeId,
    dixie,
    residentId,
    movedOut,
    contactId,
    memberId: orgA.admin.memberId,
    documentId,
    weightId,
    storageId: await storeFile(),
  };
  return { orgA, orgB, staffA, ids };
}

describe("access by org and role", () => {
  test("the matrix lists every exported resident function", () => {
    const exported = [
      ...Object.keys(residentsModule).map((name) => `residents.${name}`),
      ...Object.keys(residentContactsModule).map((name) => `residentContacts.${name}`),
      ...Object.keys(residentAccessModule).map((name) => `residentAccess.${name}`),
      ...Object.keys(residentDocumentsModule).map((name) => `residentDocuments.${name}`),
      ...Object.keys(residentWeightsModule).map((name) => `residentWeights.${name}`),
      // The Residents screen's archived-home picker.
      "homes.listArchived",
    ];
    expect(Object.keys(MATRIX).sort()).toEqual(exported.sort());
  });

  test.each(Object.entries(MATRIX).filter(([, e]) => e.staff === "FORBIDDEN"))(
    "staff → FORBIDDEN: %s",
    async (_name, entry) => {
      const t = newTestWithComponents();
      const { orgA, staffA, ids } = await matrixFixture(t);
      await expectCode(entry.run(staffA.client, orgA.orgId, ids), "FORBIDDEN");
    },
  );

  test.each(Object.entries(MATRIX).filter(([, e]) => e.idFree !== true))("another org's ids → NOT_FOUND: %s", async (_name, entry) => {
    const t = newTestWithComponents();
    const { orgB, ids } = await matrixFixture(t);
    await expectCode(entry.run(orgB.admin.client, orgB.orgId, ids), "NOT_FOUND");
  });

  test("moving into another org's home is NOT_FOUND (moveIn, moveToHome, create)", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB, ids } = await matrixFixture(t);
    const foreign = { ...ids, homeId: orgB.homeId, dixie: orgB.homeId };
    for (const name of ["residents.moveIn", "residents.moveToHome", "residents.create"]) {
      await expectCode(MATRIX[name].run(orgA.admin.client, orgA.orgId, foreign), "NOT_FOUND");
    }
  });

  test("homes.listArchived lists only this org's archived homes, newest first; admins can open their registers", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB, ids } = await matrixFixture(t);
    const admin = orgA.admin.client;
    const old = await secondHome(orgA, "Old");
    await admin.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: old });
    await admin.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId: ids.residentId, dischargedOn: today() });
    await admin.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: ids.dixie });
    const archivedB = await secondHome(orgB, "B-old");
    await orgB.admin.client.mutation(api.homes.archive, { orgId: orgB.orgId, homeId: archivedB });

    const rows = await admin.query(api.homes.listArchived, { orgId: orgA.orgId });
    expect(rows.map((r) => r._id)).toEqual([ids.dixie, old]);
    expect(Object.keys(rows[0]).sort()).toEqual(["_id", "archivedAt", "name", "timezone"]);
    expect(await orgB.admin.client.query(api.homes.listArchived, { orgId: orgB.orgId })).toHaveLength(1);
    await expectCode(orgB.admin.client.query(api.homes.listArchived, { orgId: orgA.orgId }), "FORBIDDEN");

    await admin.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: old });
    await expect(
      admin.query(api.residents.register, { orgId: orgA.orgId, homeId: old, paginationOpts: PAGE }),
    ).resolves.toMatchObject({ page: [] });
  });

  test("another org's orgId is FORBIDDEN (not a member)", async () => {
    const t = newTestWithComponents();
    const { orgA, orgB, ids } = await matrixFixture(t);
    await expectCode(MATRIX["residents.openProfile"].run(orgB.admin.client, orgA.orgId, ids), "FORBIDDEN");
  });

  test("a deactivated member loses access at once, grant or not", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA, ids } = await matrixFixture(t);
    await openProfile(staffA.client, orgA.orgId, ids.residentId);
    await t.run(async (ctx) => ctx.db.patch("members", staffA.memberId, { status: "deactivated" }));
    await expectCode(MATRIX["residents.faceSheet"].run(staffA.client, orgA.orgId, ids), "FORBIDDEN");
  });

  test("a staff grant ends when the resident moves out: faceSheet is NOT_FOUND", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA, ids } = await matrixFixture(t);
    await expect(faceSheet(staffA.client, orgA.orgId, ids.residentId)).resolves.toMatchObject({ residentId: ids.residentId });
    await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId: ids.residentId, dischargedOn: today() });
    await expectCode(
      staffA.client.query(api.residents.faceSheet, { orgId: orgA.orgId, residentId: ids.residentId }),
      "NOT_FOUND",
    );
  });

  test("staff see only current residents of active homes; admins see moved-out residents and archived registers", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const dixie = await secondHome(orgA);
    const residentId = await addResident(orgA, { homeId: dixie });
    await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId, dischargedOn: today() });
    await expectCode(staffA.client.mutation(api.residents.openProfile, { orgId: orgA.orgId, residentId }), "NOT_FOUND");
    await expect(faceSheet(orgA.admin.client, orgA.orgId, residentId)).resolves.toMatchObject({ status: "moved_out" });

    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: dixie });
    await expectCode(staffA.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: dixie }), "NOT_FOUND");
    await orgA.admin.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: dixie });
    const register = await orgA.admin.client.query(api.residents.register, {
      orgId: orgA.orgId,
      homeId: dixie,
      paginationOpts: PAGE,
    });
    expect(register.page).toHaveLength(1);
    expect(register.page[0]).toMatchObject({ residentId, status: "moved_out", discharge: "moved_out" });
  });
});

describe("create", () => {
  test("adds a current resident with stay 1 and an audit row of ids only", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    const [row] = await auditRows(t, orgA.orgId, "residents.create");
    expect(row.after).toEqual({ residentId, homeId: orgA.homeId });
    const resident = await t.run(async (ctx) => ctx.db.get("residents", residentId));
    expect(resident).toMatchObject({ status: "current", dnrStatus: "not_recorded", allergyStatus: "not_recorded" });
  });

  test("validates names and dates against the home's today", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const future = addLocalDays(today(), 1);
    await expectError(addResident(orgA, { firstName: " " }), "VALIDATION", "firstName");
    await expectError(addResident(orgA, { dob: future }), "VALIDATION", "dob");
    await expectError(addResident(orgA, { admittedOn: future }), "VALIDATION", "admittedOn");
    await expectError(addResident(orgA, { dob: "2025-02-01", admittedOn: "2025-01-01" }), "VALIDATION", "admittedOn");
  });

  test("a same-person match is a duplicate CONFLICT naming no one, unless allowDuplicate", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    const error = await captureError(addResident(orgA, { firstName: " mary ", lastName: "JONES" }));
    expect(error).toMatchObject({
      data: { code: "CONFLICT", field: "duplicate", duplicate: { residentId, status: "current", homeName: "Maple House" } },
    });
    expect(JSON.stringify((error as { data: unknown }).data)).not.toMatch(/mary|jones|1944/i);
    await expect(
      orgA.admin.client.mutation(api.residents.create, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        firstName: "Mary",
        lastName: "Jones",
        dob: "1944-05-01",
        admittedOn: "2025-01-05",
        allowDuplicate: true,
      }),
    ).resolves.toMatchObject({ residentId: expect.any(String) });
  });
});

test("re-adding after entered-in-error needs no allowDuplicate", async () => {
  const t = newTestWithComponents();
  const { orgA } = await seed(t);
  const wrong = await addResident(orgA);
  await orgA.admin.client.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: wrong });
  const again = await addResident(orgA);
  expect(again).not.toBe(wrong);
});

// The home's IANA zone decides "today" (§8 Time): at 00:30 in Detroit it is
// still yesterday in Honolulu, so Detroit's date is a future date there.
describe("move dates use the home's own today", () => {
  const DETROIT_DATE = "2027-01-15";
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2027, 0, 15, 5, 30)); // 00:30 EST, 19:30 HST the day before
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function fixture() {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const honolulu = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Aloha",
      timezone: "Pacific/Honolulu",
    });
    expect(localDateString(Date.now(), DET)).toBe(DETROIT_DATE);
    expect(localDateString(Date.now(), "Pacific/Honolulu")).toBe("2027-01-14");
    return { orgA, honolulu, admin: orgA.admin.client, orgId: orgA.orgId };
  }

  test("create", async () => {
    const { orgA, honolulu } = await fixture();
    await addResident(orgA, { admittedOn: DETROIT_DATE });
    await expectError(addResident(orgA, { firstName: "Ana", admittedOn: DETROIT_DATE, homeId: honolulu }), "VALIDATION", "admittedOn");
  });

  test("moveIn", async () => {
    const { orgA, honolulu, admin, orgId } = await fixture();
    const residentId = await addResident(orgA);
    await admin.mutation(api.residents.moveOut, { orgId, residentId, dischargedOn: "2026-12-01" });
    await expectError(
      admin.mutation(api.residents.moveIn, { orgId, residentId, homeId: honolulu, admittedOn: DETROIT_DATE }),
      "VALIDATION",
      "admittedOn",
    );
    await admin.mutation(api.residents.moveIn, { orgId, residentId, homeId: orgA.homeId, admittedOn: DETROIT_DATE });
  });

  test("moveOut", async () => {
    const { orgA, honolulu, admin, orgId } = await fixture();
    const atHonolulu = await addResident(orgA, { homeId: honolulu });
    const atDetroit = await addResident(orgA, { firstName: "Ana" });
    await expectError(
      admin.mutation(api.residents.moveOut, { orgId, residentId: atHonolulu, dischargedOn: DETROIT_DATE }),
      "VALIDATION",
      "dischargedOn",
    );
    await admin.mutation(api.residents.moveOut, { orgId, residentId: atDetroit, dischargedOn: DETROIT_DATE });
  });

  test("moveToHome", async () => {
    const { orgA, honolulu, admin, orgId } = await fixture();
    const residentId = await addResident(orgA);
    await expectError(
      admin.mutation(api.residents.moveToHome, { orgId, residentId, homeId: honolulu, movedOn: DETROIT_DATE }),
      "VALIDATION",
      "movedOn",
    );
    await admin.mutation(api.residents.moveToHome, { orgId, residentId, homeId: honolulu, movedOn: "2027-01-14" });
    await admin.mutation(api.residents.moveToHome, { orgId, residentId, homeId: orgA.homeId, movedOn: DETROIT_DATE });
  });
});

describe("face sheet and details edits", () => {
  test("audits changed field names only; no change writes nothing; allergies need text", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    const base = { orgId: orgA.orgId, residentId };
    await orgA.admin.client.mutation(api.residents.updateFaceSheet, {
      ...base,
      room: "3",
      dnrStatus: "dnr",
      allergyStatus: "has_allergies",
      allergies: "Penicillin",
    });
    await orgA.admin.client.mutation(api.residents.updateFaceSheet, { ...base, room: "3" });
    const rows = await auditRows(t, orgA.orgId, "residents.updateFaceSheet");
    expect(rows).toHaveLength(1);
    expect(rows[0].after).toEqual({ residentId, changed: ["room", "dnrStatus", "allergyStatus", "allergies"] });

    await expectError(
      orgA.admin.client.mutation(api.residents.updateFaceSheet, { ...base, allergies: null }),
      "VALIDATION",
      "allergies",
    );
    await orgA.admin.client.mutation(api.residents.updateFaceSheet, { ...base, allergyStatus: "none_known", room: null });
    const resident = await t.run(async (ctx) => ctx.db.get("residents", residentId));
    expect(resident?.allergies).toBeUndefined();
    expect(resident?.room).toBeUndefined();
    await expectError(
      orgA.admin.client.mutation(api.residents.updateFaceSheet, { ...base, dob: "2025-06-01" }),
      "VALIDATION",
      "dob",
    );
  });
});

describe("moves and the register", () => {
  test("move to another home: two stays on one date, listed at both homes with → the new home", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const dixie = await secondHome(orgA);
    const residentId = await addResident(orgA);
    await orgA.admin.client.mutation(api.residents.moveToHome, {
      orgId: orgA.orgId,
      residentId,
      homeId: dixie,
      movedOn: "2026-03-03",
    });
    const [audit] = await auditRows(t, orgA.orgId, "residents.moveToHome");
    expect(audit.after).toMatchObject({ residentId, fromHomeId: orgA.homeId, toHomeId: dixie });

    for (const homeId of [orgA.homeId, dixie]) {
      await orgA.admin.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId });
    }
    const maple = await orgA.admin.client.query(api.residents.register, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      paginationOpts: PAGE,
    });
    expect(maple.page[0]).toMatchObject({ discharge: "transfer_out", dischargedOn: "2026-03-03", toHomeName: "Dixie" });
    const dixieRegister = await orgA.admin.client.query(api.residents.register, {
      orgId: orgA.orgId,
      homeId: dixie,
      paginationOpts: PAGE,
    });
    expect(dixieRegister.page[0]).toMatchObject({ admission: "transfer_in", admittedOn: "2026-03-03", dischargedOn: null });
    const { rows } = await orgA.admin.client.query(api.residents.list, { orgId: orgA.orgId, homeId: dixie });
    expect(rows.map((r) => r.residentId)).toEqual([residentId]);

    await expectError(
      orgA.admin.client.mutation(api.residents.moveToHome, { orgId: orgA.orgId, residentId, homeId: dixie, movedOn: today() }),
      "VALIDATION",
      "homeId",
    );
    await expectError(
      orgA.admin.client.mutation(api.residents.moveToHome, {
        orgId: orgA.orgId,
        residentId,
        homeId: orgA.homeId,
        movedOn: "2026-03-02",
      }),
      "VALIDATION",
      "movedOn",
    );
  });

  test("move out, then move back in on or after the move-out", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    const base = { orgId: orgA.orgId, residentId };
    await orgA.admin.client.mutation(api.residents.moveOut, { ...base, dischargedOn: "2026-03-03", dischargeTo: "Family" });
    await expectCode(orgA.admin.client.mutation(api.residents.moveOut, { ...base, dischargedOn: today() }), "CONFLICT");
    await expectError(
      orgA.admin.client.mutation(api.residents.moveIn, { ...base, homeId: orgA.homeId, admittedOn: "2026-03-02" }),
      "VALIDATION",
      "admittedOn",
    );
    await orgA.admin.client.mutation(api.residents.moveIn, { ...base, homeId: orgA.homeId, admittedOn: "2026-03-03" });
    const resident = await t.run(async (ctx) => ctx.db.get("residents", residentId));
    expect(resident?.status).toBe("current");
    const [audit] = await auditRows(t, orgA.orgId, "residents.moveOut");
    expect(JSON.stringify(audit)).not.toContain("Family");
  });

  test("a home with a current resident can't be archived", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const dixie = await secondHome(orgA);
    const residentId = await addResident(orgA, { homeId: dixie });
    await expectCode(orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: dixie }), "CONFLICT");
    await orgA.admin.client.mutation(api.residents.moveOut, { orgId: orgA.orgId, residentId, dischargedOn: today() });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: dixie });
  });

  test("entered in error: allowed with one stay, refused with two; then hidden from lists and registers", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const dixie = await secondHome(orgA);
    const moved = await addResident(orgA, { firstName: "Moved" });
    await orgA.admin.client.mutation(api.residents.moveToHome, {
      orgId: orgA.orgId,
      residentId: moved,
      homeId: dixie,
      movedOn: today(),
    });
    await expectCode(
      orgA.admin.client.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: moved }),
      "CONFLICT",
    );
    const wrong = await addResident(orgA, { firstName: "Wrong" });
    await orgA.admin.client.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: wrong });
    await orgA.admin.client.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: orgA.homeId });
    const { rows } = await orgA.admin.client.query(api.residents.list, { orgId: orgA.orgId, homeId: orgA.homeId });
    expect(rows.map((r) => r.residentId)).not.toContain(wrong);
    const register = await orgA.admin.client.query(api.residents.register, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      paginationOpts: PAGE,
    });
    expect(register.page.map((r) => r.residentId)).not.toContain(wrong);
    await expectCode(
      orgA.admin.client.mutation(api.residents.updateFaceSheet, { orgId: orgA.orgId, residentId: wrong, room: "1" }),
      "CONFLICT",
    );
  });
});

describe("contacts", () => {
  test("add, update and remove; emergency first; audit names fields, not values", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const residentId = await addResident(orgA);
    const base = { orgId: orgA.orgId, residentId };
    const { contactId: doctor } = await orgA.admin.client.mutation(api.residentContacts.add, {
      ...base,
      role: "physician",
      name: "Dr. Lee",
    });
    const { contactId: daughter } = await orgA.admin.client.mutation(api.residentContacts.add, {
      ...base,
      role: "family",
      name: "Ann",
      isEmergency: true,
    });
    await expectError(
      orgA.admin.client.mutation(api.residentContacts.add, { ...base, role: "family", name: "X", phone: "call me" }),
      "VALIDATION",
      "phone",
    );
    await orgA.admin.client.mutation(api.residentContacts.update, { orgId: orgA.orgId, contactId: doctor, phone: "616-555-0100" });
    expect((await faceSheet(orgA.admin.client, orgA.orgId, residentId)).contacts.map((c) => c.contactId)).toEqual([
      daughter,
      doctor,
    ]);
    const [update] = await auditRows(t, orgA.orgId, "residentContacts.update");
    expect(update.after).toEqual({ residentId, contactId: doctor, role: "physician", changed: ["phone"] });
    await orgA.admin.client.mutation(api.residentContacts.remove, { orgId: orgA.orgId, contactId: doctor });
    expect((await faceSheet(orgA.admin.client, orgA.orgId, residentId)).contacts).toHaveLength(1);
    await expectCode(orgA.admin.client.mutation(api.residentContacts.remove, { orgId: orgA.orgId, contactId: doctor }), "NOT_FOUND");
  });
});

describe("access log", () => {
  test("recent access per resident and the org log, filtered by member", async () => {
    const t = newTestWithComponents();
    const { orgA, staffA } = await seed(t);
    const residentId = await addResident(orgA);
    await openProfile(staffA.client, orgA.orgId, residentId);
    await openProfile(orgA.admin.client, orgA.orgId, residentId);
    const recent = await orgA.admin.client.query(api.residentAccess.forResident, {
      orgId: orgA.orgId,
      residentId,
      paginationOpts: PAGE,
    });
    expect(recent.page.map((r) => [r.memberName, r.role, r.kind])).toEqual([
      ["AdminA", "admin", "profile"],
      ["StaffA", "staff", "profile"],
    ]);
    const all = await orgA.admin.client.query(api.residentAccess.forOrg, { orgId: orgA.orgId, paginationOpts: PAGE });
    expect(all.page[0]).toMatchObject({ residentName: "Mary Jones", homeName: "Maple House" });
    const staffOnly = await orgA.admin.client.query(api.residentAccess.forOrg, {
      orgId: orgA.orgId,
      paginationOpts: PAGE,
      memberId: staffA.memberId,
    });
    expect(staffOnly.page.map((r) => r.memberName)).toEqual(["StaffA"]);
    await expectCode(
      orgA.admin.client.query(api.residentAccess.forOrg, { orgId: orgA.orgId, paginationOpts: { numItems: 101, cursor: null } }),
      "VALIDATION",
    );
  });
});

// §10: resident values never reach audit rows, notifications, platform
// audit, scheduled functions, error messages, ConvexError.data or console.
describe("PHI sentinel", () => {
  test("no resident value leaks through any channel, error paths included", async () => {
    const t = newTestWithComponents();
    const { orgA } = await seed(t);
    const dixie = await secondHome(orgA);
    const DOB = "1931-03-17";
    const PHONE = "616-555-0199";
    const POUNDS = 187.3;
    const markers = [SENTINEL, DOB, PHONE, String(POUNDS)];
    const output = captureConsole();
    const errors: unknown[] = [];
    try {
      const residentId = await addResident(orgA, {
        firstName: marker("first"),
        lastName: marker("last"),
        dob: DOB,
      });
      const base = { orgId: orgA.orgId, residentId };
      const admin = orgA.admin.client;
      await admin.mutation(api.residents.updateFaceSheet, {
        ...base,
        preferredName: marker("preferred"),
        room: marker("room"),
        allergyStatus: "has_allergies",
        allergies: marker("allergies"),
        diet: marker("diet"),
        mobility: marker("mobility"),
        dnrStatus: "dnr",
      });
      await admin.mutation(api.residents.updateDetails, {
        ...base,
        mhwinId: "ZZSENTINEL-1",
        details: { formerAddress: marker("address"), funeralArrangements: marker("funeral") },
        fundingAgencyKey: "ochn",
      });
      const { contactId } = await admin.mutation(api.residentContacts.add, {
        ...base,
        role: "guardian",
        name: marker("contact"),
        organization: marker("org"),
        phone: PHONE,
        email: "zzsentinel@example.com",
        address: marker("contactAddress"),
      });
      await admin.mutation(api.residentContacts.update, { orgId: orgA.orgId, contactId, name: marker("contact2") });
      await admin.mutation(api.residents.moveToHome, { ...base, homeId: dixie, movedOn: "2026-03-03" });
      await admin.mutation(api.residents.moveOut, { ...base, dischargedOn: "2026-04-01", dischargeTo: marker("dischargeTo") });
      await admin.mutation(api.residents.moveIn, { ...base, homeId: orgA.homeId, admittedOn: "2026-04-02" });
      await openProfile(admin, orgA.orgId, residentId);
      await admin.query(api.residents.details, base);
      await admin.mutation(api.residents.openList, { orgId: orgA.orgId, homeId: orgA.homeId });
      await admin.query(api.residents.list, { orgId: orgA.orgId, homeId: orgA.homeId });
      await admin.mutation(api.residentContacts.remove, { orgId: orgA.orgId, contactId });
      const mistaken = await addResident(orgA, { firstName: marker("wrong"), lastName: marker("wrong"), dob: "1931-03-18" });
      await admin.mutation(api.residents.markEnteredInError, { orgId: orgA.orgId, residentId: mistaken });

      // Step 10b: documents, the file route, weights, compliance.
      await admin.mutation(api.residentDocuments.generateUploadUrl, base);
      const storeFile = () =>
        t.run(async (ctx) => ctx.storage.store(new Blob([new TextEncoder().encode("%PDF-1.7")], { type: "application/pdf" })));
      const { documentId } = await admin.mutation(api.residentDocuments.create, {
        ...base,
        storageId: await storeFile(),
        type: "other",
        title: marker("title"),
        completedOn: DOB,
      });
      await admin.mutation(api.residentDocuments.setStaffCanView, { orgId: orgA.orgId, documentId, staffCanView: true });
      const fetched = await admin.fetch("/resident-files", {
        method: "POST",
        body: JSON.stringify({ orgId: orgA.orgId, documentId, disposition: "attachment" }),
      });
      expect(fetched.status).toBe(200);
      expect(fetched.headers.get("content-disposition")).toBe(`attachment; filename="document-${DOB}.pdf"`);
      await admin.mutation(api.residentDocuments.create, {
        ...base,
        storageId: await storeFile(),
        type: "other",
        title: marker("title2"),
        completedOn: DOB,
        replaces: { documentId, how: "wrongFile" },
      });
      const { weightId } = await admin.mutation(api.residentWeights.add, { ...base, measuredOn: "2026-04-03", pounds: POUNDS });
      await admin.mutation(api.residentWeights.voidWeight, { orgId: orgA.orgId, weightId });
      await openProfile(admin, orgA.orgId, residentId);
      await admin.query(api.residents.details, base);
      await admin.query(api.residents.complianceInputs, { orgId: orgA.orgId, homeId: orgA.homeId });
      await admin.query(api.residents.dueDatesForHome, { orgId: orgA.orgId, homeId: orgA.homeId });
      // A damaged file: 415, with only an id logged.
      const { documentId: damaged } = await admin.mutation(api.residentDocuments.create, {
        ...base,
        storageId: await t.run(async (ctx) =>
          ctx.storage.store(new Blob([`<html>${marker("html")}</html>`], { type: "application/pdf" })),
        ),
        type: "careAgreement",
        completedOn: DOB,
      });
      const refused = await admin.fetch("/resident-files", {
        method: "POST",
        body: JSON.stringify({ orgId: orgA.orgId, documentId: damaged, disposition: "inline" }),
      });
      expect(refused.status).toBe(415);
      const [weightAudit] = await auditRows(t, orgA.orgId, "residentWeights.add");
      expect(weightAudit.after).toEqual({ residentId, weightId });

      // Error paths, each given marker values.
      errors.push(
        await captureError(addResident(orgA, { firstName: marker("first"), lastName: marker("last"), dob: DOB })),
        await captureError(admin.mutation(api.residents.updateFaceSheet, { ...base, room: `${marker("long")}${"x".repeat(30)}` })),
        await captureError(admin.mutation(api.residents.updateFaceSheet, { ...base, dob: "2031-03-17" })),
        await captureError(admin.mutation(api.residentContacts.add, { ...base, role: "family", name: marker("n"), phone: marker("p") })),
        await captureError(admin.mutation(api.residents.moveIn, { ...base, homeId: orgA.homeId, admittedOn: DOB })),
        await captureError(admin.mutation(api.residents.markEnteredInError, base)),
        await captureError(admin.mutation(api.residents.updateDetails, { ...base, mhwinId: `${marker("mhwin")} !` })),
        await captureError(admin.mutation(api.residents.updateDetails, { ...base, fundingAgencyKey: marker("agency") })),
        await captureError(admin.mutation(api.residentContacts.update, { orgId: orgA.orgId, contactId, phone: marker("phone") })),
        await captureError(admin.mutation(api.residents.moveToHome, { ...base, homeId: dixie, movedOn: DOB })),
        await captureError(
          admin.mutation(api.residents.moveOut, { ...base, dischargedOn: "2026-05-01", dischargeTo: `${marker("to")}${"x".repeat(250)}` }),
        ),
        await captureError(addResident(orgA, { firstName: `${marker("long")}${"x".repeat(60)}`, dob: "1931-03-19" })),
        await captureError(
          admin.mutation(api.residentDocuments.create, {
            ...base,
            storageId: await t.run(async (ctx) => ctx.storage.store(new Blob(["%PDF-"], { type: "application/pdf" }))),
            type: "other",
            title: `${marker("title")}${"x".repeat(80)}`,
            completedOn: DOB,
          }),
        ),
        await captureError(
          admin.mutation(api.residentDocuments.create, {
            ...base,
            storageId: await t.run(async (ctx) => ctx.storage.store(new Blob(["%PDF-"], { type: "application/pdf" }))),
            type: "careAgreement",
            completedOn: "2031-03-17",
          }),
        ),
        await captureError(admin.mutation(api.residentWeights.add, { ...base, measuredOn: DOB, pounds: 150 })),
        await captureError(admin.mutation(api.residentWeights.add, { ...base, measuredOn: "2026-04-03", pounds: 9999 })),
      );
      expect(errors.every((e) => e !== null)).toBe(true);
      await expectNoSentinel(t, { markers, console: output, errors });
    } finally {
      output.restore();
    }
  });
});
