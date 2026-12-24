/// <reference types="vite/client" />
// Step 10b: documents, the file route, weights, read-time compliance and
// the orphan-upload cleanup (docs/step-10-phase0-domain-model.md §13).
// The role/cross-org matrix for these functions lives in residents.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { localDateString } from "./lib/localTime";
import { rateLimiter } from "./lib/rateLimits";
import { MAX_FILE_BYTES } from "./lib/residentDocumentRules";
import {
  addStaff,
  auditRows,
  type Client,
  expectCode,
  expectError,
  newTestWithComponents,
  seed,
  signIn,
  type Test,
} from "./test.helpers";

const SITE_URL = "http://localhost:3000";
const DET = "America/Detroit";
const today = () => localDateString(Date.now(), DET);
const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\nfake form");
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

let savedSiteUrl: string | undefined;
beforeEach(() => {
  savedSiteUrl = process.env.SITE_URL;
  process.env.SITE_URL = SITE_URL;
});
afterEach(() => {
  if (savedSiteUrl === undefined) delete process.env.SITE_URL;
  else process.env.SITE_URL = savedSiteUrl;
});

async function setup() {
  const t = newTestWithComponents();
  const { orgA, orgB, staffA } = await seed(t);
  const admin = orgA.admin.client;
  const orgId = orgA.orgId;
  const { residentId } = await admin.mutation(api.residents.create, {
    orgId,
    homeId: orgA.homeId,
    firstName: "Mary",
    lastName: "Jones",
    dob: "1944-05-01",
    admittedOn: "2025-01-05",
  });
  return { t, orgA, orgB, staffA, admin, orgId, residentId };
}

async function stored(t: Test, bytes: Uint8Array<ArrayBuffer> | string, type: string): Promise<Id<"_storage">> {
  return await t.run(async (ctx) => ctx.storage.store(new Blob([bytes], { type })));
}

type DocumentArgs = {
  type?: "assessmentPlan" | "careAgreement" | "healthAppraisal" | "dnrOrder" | "advanceDirective" | "other";
  completedOn?: string;
  title?: string;
  staffCanView?: boolean;
  replaces?: { documentId: Id<"residentDocuments">; how: "newer" | "wrongFile" };
  bytes?: Uint8Array<ArrayBuffer> | string;
  contentType?: string;
};

async function addDocument(
  t: Test,
  client: Client,
  orgId: Id<"orgs">,
  residentId: Id<"residents">,
  args: DocumentArgs = {},
): Promise<Id<"residentDocuments">> {
  const storageId = await stored(t, args.bytes ?? PDF_BYTES, args.contentType ?? "application/pdf");
  const { documentId } = await client.mutation(api.residentDocuments.create, {
    orgId,
    residentId,
    storageId,
    type: args.type ?? "careAgreement",
    completedOn: args.completedOn ?? "2026-01-02",
    ...(args.title === undefined ? {} : { title: args.title }),
    ...(args.staffCanView === undefined ? {} : { staffCanView: args.staffCanView }),
    ...(args.replaces === undefined ? {} : { replaces: args.replaces }),
  });
  return documentId;
}

async function open(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await client.mutation(api.residents.openProfile, { orgId, residentId });
}

async function staffDocuments(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await open(client, orgId, residentId);
  return (await client.query(api.residents.faceSheet, { orgId, residentId })).documents;
}

async function adminDetails(client: Client, orgId: Id<"orgs">, residentId: Id<"residents">) {
  await open(client, orgId, residentId);
  return await client.query(api.residents.details, { orgId, residentId });
}

function fetchFile(
  client: Pick<Client, "fetch">,
  body: unknown,
  init: { origin?: string; raw?: string } = {},
): Promise<Response> {
  return client.fetch("/resident-files", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(init.origin === undefined ? {} : { Origin: init.origin }) },
    body: init.raw ?? JSON.stringify(body),
  });
}

describe("documents", () => {
  test("dnrOrder is staff-visible by default, advanceDirective isn't; staff see only staff-visible rows", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    const directive = await addDocument(t, admin, orgId, residentId, { type: "advanceDirective" });
    expect(await staffDocuments(staffA.client, orgId, residentId)).toEqual([
      { documentId: dnr, type: "dnrOrder", title: null, completedOn: "2026-01-02", contentType: "application/pdf" },
    ]);
    const details = await adminDetails(admin, orgId, residentId);
    expect(details.documents.map((d) => [d.documentId, d.staffCanView, d.uploaderName])).toEqual(
      expect.arrayContaining([
        [dnr, true, "AdminA"],
        [directive, false, "AdminA"],
      ]),
    );
    expect(JSON.stringify(details)).not.toMatch(/storage/i);
    const [audit] = await auditRows(t, orgId, "residentDocuments.create");
    expect(audit.after).toEqual({ residentId, documentId: dnr, type: "dnrOrder" });
  });

  test("a file too large or of the wrong type is refused on field file, with no row", async () => {
    const { t, admin, orgId, residentId } = await setup();
    await expectError(
      addDocument(t, admin, orgId, residentId, { bytes: new Uint8Array(MAX_FILE_BYTES + 1), contentType: "application/pdf" }),
      "VALIDATION",
      "file",
    );
    await expectError(addDocument(t, admin, orgId, residentId, { bytes: "<html>", contentType: "text/html" }), "VALIDATION", "file");
    const rows = await t.run(async (ctx) => ctx.db.query("residentDocuments").take(10));
    expect(rows).toHaveLength(0);
  });

  test("double create with one file is CONFLICT; title and date are validated", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const storageId = await stored(t, PDF_BYTES, "application/pdf");
    const args = { orgId, residentId, storageId, type: "careAgreement" as const, completedOn: "2026-01-02" };
    await admin.mutation(api.residentDocuments.create, args);
    await expectCode(admin.mutation(api.residentDocuments.create, args), "CONFLICT");
    await expectError(addDocument(t, admin, orgId, residentId, { type: "other" }), "VALIDATION", "title");
    await expectError(addDocument(t, admin, orgId, residentId, { title: "x".repeat(81) }), "VALIDATION", "title");
    await expectError(addDocument(t, admin, orgId, residentId, { completedOn: "2099-01-01" }), "VALIDATION", "completedOn");
    await expectError(addDocument(t, admin, orgId, residentId, { completedOn: "1940-01-01" }), "VALIDATION", "completedOn");
  });

  test("Replace: newer keeps the old one and inherits staffCanView; wrongFile voids the old one", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const first = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    const newer = await addDocument(t, admin, orgId, residentId, {
      type: "dnrOrder",
      staffCanView: false,
      replaces: { documentId: first, how: "newer" },
    });
    expect((await staffDocuments(staffA.client, orgId, residentId)).map((d) => d.documentId).sort()).toEqual(
      [first, newer].sort(),
    );
    const fixed = await addDocument(t, admin, orgId, residentId, {
      type: "dnrOrder",
      replaces: { documentId: newer, how: "wrongFile" },
    });
    const details = await adminDetails(admin, orgId, residentId);
    const byId = new Map(details.documents.map((d) => [d.documentId, d]));
    expect(byId.get(newer)).toMatchObject({ voidReason: "wrong_file", voidedAt: expect.any(Number) });
    expect(byId.get(fixed)).toMatchObject({ replacesId: newer, staffCanView: true, voidedAt: null });
    await expectCode(
      addDocument(t, admin, orgId, residentId, { type: "dnrOrder", replaces: { documentId: newer, how: "newer" } }),
      "CONFLICT",
    );
    await expectError(
      addDocument(t, admin, orgId, residentId, { type: "careAgreement", replaces: { documentId: fixed, how: "newer" } }),
      "VALIDATION",
      "documentType",
    );
    const retyped = await addDocument(t, admin, orgId, residentId, {
      type: "advanceDirective",
      replaces: { documentId: fixed, how: "wrongFile" },
    });
    expect(retyped).toBeDefined();
    const { residentId: other } = await admin.mutation(api.residents.create, {
      orgId,
      homeId: details.stays[0].homeId,
      firstName: "Ann",
      lastName: "Lee",
      dob: "1950-02-02",
      admittedOn: "2025-01-05",
    });
    await expectCode(
      addDocument(t, admin, orgId, other, { type: "advanceDirective", replaces: { documentId: retyped, how: "newer" } }),
      "NOT_FOUND",
    );
  });

  test("an upload recorded more than an hour after it reached storage is refused", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 1, 12));
      const { t, admin, orgId, residentId } = await setup();
      const storageId = await stored(t, PDF_BYTES, "application/pdf");
      vi.setSystemTime(Date.now() + 61 * 60 * 1000);
      await expectError(
        admin.mutation(api.residentDocuments.create, {
          orgId,
          residentId,
          storageId,
          type: "careAgreement",
          completedOn: "2026-01-02",
        }),
        "VALIDATION",
        "file",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test("the staff face sheet shows the newest 50 staff documents and says when there are more", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const ids = [];
    for (let i = 0; i < 51; i++) ids.push(await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" }));
    await open(staffA.client, orgId, residentId);
    const sheet = await staffA.client.query(api.residents.faceSheet, { orgId, residentId });
    expect(sheet.documentsTruncated).toBe(true);
    expect(sheet.documents).toHaveLength(50);
    expect(sheet.documents.map((d) => d.documentId)).not.toContain(ids[0]);
  });

  test("the newest DNR order stays on the face sheet past the 50-document cut", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder", completedOn: "2026-03-01" });
    await addDocument(t, admin, orgId, residentId, { type: "dnrOrder", completedOn: "2025-03-01" });
    for (let i = 0; i < 50; i++) {
      await addDocument(t, admin, orgId, residentId, { type: "assessmentPlan", staffCanView: true });
    }
    await open(staffA.client, orgId, residentId);
    const sheet = await staffA.client.query(api.residents.faceSheet, { orgId, residentId });
    expect(sheet.documents).toHaveLength(50);
    expect(sheet.documentsTruncated).toBe(true);
    expect(sheet.documents.map((d) => d.documentId)).toContain(dnr);
  });

  test("void hides a document from staff; setStaffCanView toggles it and audits", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const plan = await addDocument(t, admin, orgId, residentId, { type: "assessmentPlan" });
    await admin.mutation(api.residentDocuments.setStaffCanView, { orgId, documentId: plan, staffCanView: true });
    await admin.mutation(api.residentDocuments.setStaffCanView, { orgId, documentId: plan, staffCanView: true });
    expect(await auditRows(t, orgId, "residentDocuments.setStaffCanView")).toHaveLength(1);
    expect(await staffDocuments(staffA.client, orgId, residentId)).toHaveLength(1);
    await admin.mutation(api.residentDocuments.voidDocument, { orgId, documentId: plan, reason: "duplicate" });
    expect(await staffDocuments(staffA.client, orgId, residentId)).toHaveLength(0);
    await expectCode(admin.mutation(api.residentDocuments.voidDocument, { orgId, documentId: plan, reason: "other" }), "CONFLICT");
    const [audit] = await auditRows(t, orgId, "residentDocuments.void");
    expect(audit.after).toEqual({ residentId, documentId: plan, type: "assessmentPlan", reason: "duplicate" });
  });

  test("entered in error is refused once a document or a weight is attached", async () => {
    const { t, admin, orgId, residentId, orgA } = await setup();
    await addDocument(t, admin, orgId, residentId);
    await expectCode(admin.mutation(api.residents.markEnteredInError, { orgId, residentId }), "CONFLICT");
    const { residentId: weighed } = await admin.mutation(api.residents.create, {
      orgId,
      homeId: orgA.homeId,
      firstName: "Ann",
      lastName: "Lee",
      dob: "1950-02-02",
      admittedOn: "2025-01-05",
    });
    const { weightId } = await admin.mutation(api.residentWeights.add, {
      orgId,
      residentId: weighed,
      measuredOn: today(),
      pounds: 150,
    });
    await admin.mutation(api.residentWeights.voidWeight, { orgId, weightId });
    await expectCode(admin.mutation(api.residents.markEnteredInError, { orgId, residentId: weighed }), "CONFLICT");
  });
});

describe("POST /resident-files", () => {
  test("an admin gets the bytes with safe headers, and each fetch writes one access row", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId, { type: "careAgreement", completedOn: "2026-12-01" });
    const response = await fetchFile(admin, { orgId, documentId, disposition: "attachment" }, { origin: SITE_URL });
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF_BYTES);
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    expect(headers).toMatchObject({
      "content-type": "application/pdf",
      "content-disposition": 'attachment; filename="care-agreement-2026-12-01.pdf"',
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "referrer-policy": "no-referrer",
      "access-control-allow-origin": SITE_URL,
    });
    expect((await fetchFile(admin, { orgId, documentId, disposition: "inline" })).status).toBe(200);
    const rows = await t.run(async (ctx) =>
      ctx.db.query("residentAccessLog").withIndex("by_residentId", (q) => q.eq("residentId", residentId)).take(10),
    );
    expect(rows.map((r) => [r.kind, r.documentId])).toEqual([
      ["document_download", documentId],
      ["document_view", documentId],
    ]);
    await open(admin, orgId, residentId);
    const recent = await admin.query(api.residentAccess.forResident, {
      orgId,
      residentId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(recent.page.map((r) => [r.kind, r.documentType])).toEqual([
      ["profile", null],
      ["document_view", "careAgreement"],
      ["document_download", "careAgreement"],
    ]);
    const all = await admin.query(api.residentAccess.forOrg, { orgId, paginationOpts: { numItems: 10, cursor: null } });
    expect(all.page.map((r) => [r.kind, r.documentType])).toEqual([
      ["profile", null],
      ["document_view", "careAgreement"],
      ["document_download", "careAgreement"],
    ]);
  });

  test("staff get staff-visible documents of current residents; everything else is 404", async () => {
    const { t, orgB, staffA, admin, orgId, residentId } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder", bytes: PNG_BYTES, contentType: "image/png" });
    const hidden = await addDocument(t, admin, orgId, residentId, { type: "advanceDirective" });
    const voided = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    await admin.mutation(api.residentDocuments.voidDocument, { orgId, documentId: voided, reason: "duplicate" });
    const body = (documentId: Id<"residentDocuments">) => ({ orgId, documentId, disposition: "inline" });

    const ok = await fetchFile(staffA.client, body(dnr));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect((await fetchFile(staffA.client, body(hidden))).status).toBe(404);
    expect((await fetchFile(staffA.client, body(voided))).status).toBe(404);
    expect((await fetchFile(admin, body(voided))).status).toBe(404);
    // Another org's admin, with org A's ids or their own org id.
    expect((await fetchFile(orgB.admin.client, body(dnr))).status).toBe(404);
    expect((await fetchFile(orgB.admin.client, { ...body(dnr), orgId: orgB.orgId })).status).toBe(404);
    const stranger = await signIn(t, "Stranger");
    expect((await fetchFile(stranger.client, body(dnr))).status).toBe(404);
    expect((await fetchFile(admin, { ...body(dnr), documentId: "not-an-id" })).status).toBe(404);

    await admin.mutation(api.residents.moveOut, { orgId, residentId, dischargedOn: today() });
    expect((await fetchFile(staffA.client, body(dnr))).status).toBe(404);
    expect((await fetchFile(admin, body(dnr))).status).toBe(200);
  });

  test("a deactivated member gets 404; no identity 401; a bad body 400", async () => {
    const { t, orgId, residentId, admin, orgA } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    const ann = await addStaff(t, orgId, "Ann");
    await t.run(async (ctx) => ctx.db.patch("members", ann.memberId, { status: "deactivated" }));
    const body = { orgId: orgA.orgId, documentId: dnr, disposition: "inline" };
    expect((await fetchFile(ann.client, body)).status).toBe(404);
    expect((await fetchFile(t, body)).status).toBe(401);
    expect((await fetchFile(admin, null, { raw: "{not json" })).status).toBe(400);
    expect((await fetchFile(admin, { ...body, disposition: "open" })).status).toBe(400);
    const rows = await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(10));
    expect(rows).toHaveLength(0);
  });

  test("bytes that don't match their type (HTML stored as a PDF) are 415", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId, {
      bytes: "<html><script>alert(1)</script></html>",
      contentType: "application/pdf",
    });
    const response = await fetchFile(admin, { orgId, documentId, disposition: "inline" });
    expect(response.status).toBe(415);
    expect(await response.text()).toBe("");
    // Authorized and logged before the bytes were checked: one row, no bytes.
    const rows = await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(10));
    expect(rows.map((r) => r.kind)).toEqual(["document_view"]);
  });

  test("a suspended org is 404; a signed-out session is 401", async () => {
    const { t, admin, orgId, residentId, orgA } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId);
    const body = { orgId, documentId, disposition: "inline" };
    await t.run(async (ctx) => ctx.db.patch("orgs", orgId, { status: "suspended" }));
    expect((await fetchFile(admin, body)).status).toBe(404);
    await t.run(async (ctx) => ctx.db.patch("orgs", orgId, { status: "approved" }));
    await t.run(async (ctx) => {
      const sessions = await ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", orgA.admin.userId))
        .take(5);
      for (const session of sessions) await ctx.db.delete("authSessions", session._id);
    });
    expect((await fetchFile(admin, body)).status).toBe(401);
  });

  test("a staff 404 writes no access row and spends no rate-limit token", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    const hidden = await addDocument(t, admin, orgId, residentId, { type: "advanceDirective" });
    await t.run(async (ctx) => {
      await rateLimiter.limit(ctx, "residentFileView", { key: staffA.memberId, count: 59 });
    });
    expect((await fetchFile(staffA.client, { orgId, documentId: hidden, disposition: "inline" })).status).toBe(404);
    expect(await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(10))).toHaveLength(0);
    // The last token is still there.
    expect((await fetchFile(staffA.client, { orgId, documentId: dnr, disposition: "inline" })).status).toBe(200);
    expect((await fetchFile(staffA.client, { orgId, documentId: dnr, disposition: "inline" })).status).toBe(429);
  });

  test("downloads are admin-only: a staff attachment is 404 with no access row and no token", async () => {
    const { t, staffA, admin, orgId, residentId } = await setup();
    const dnr = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    await t.run(async (ctx) => {
      await rateLimiter.limit(ctx, "residentFileView", { key: staffA.memberId, count: 59 });
    });
    const download = await fetchFile(staffA.client, { orgId, documentId: dnr, disposition: "attachment" });
    expect(download.status).toBe(404);
    expect(await download.text()).toBe("");
    expect(await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(10))).toHaveLength(0);
    // The last token is still there for a view.
    expect((await fetchFile(staffA.client, { orgId, documentId: dnr, disposition: "inline" })).status).toBe(200);
    expect((await fetchFile(admin, { orgId, documentId: dnr, disposition: "attachment" })).status).toBe(200);
  });

  test("a disallowed Origin is 403 before anything is read: no CORS, no access row", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId);
    const response = await fetchFile(admin, { orgId, documentId, disposition: "inline" }, { origin: "https://evil.example" });
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(await response.text()).toBe("");
    expect(await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(10))).toHaveLength(0);
    // SITE_URL with a trailing slash still matches the app's origin.
    process.env.SITE_URL = `${SITE_URL}/`;
    const ok = await fetchFile(admin, { orgId, documentId, disposition: "inline" }, { origin: SITE_URL });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("access-control-allow-origin")).toBe(SITE_URL);
  });

  // Exhausting a bucket spends `count` tokens directly; the clock is real,
  // and these rates refill well under one token in a test's run time.
  async function spend(t: Test, name: "residentFileView" | "residentFileDownload" | "residentFileOrg", key: string, count: number) {
    await t.run(async (ctx) => {
      expect((await rateLimiter.limit(ctx, name, { key, count })).ok).toBe(true);
    });
  }

  async function accessRowCount(t: Test) {
    return (await t.run(async (ctx) => ctx.db.query("residentAccessLog").take(100))).length;
  }

  test("views: 60 pass, the 61st is 429 with no access row", async () => {
    const { t, admin, orgId, residentId, orgA } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId);
    await spend(t, "residentFileView", orgA.admin.memberId, 59);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "inline" })).status).toBe(200);
    expect(await accessRowCount(t)).toBe(1);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "inline" })).status).toBe(429);
    expect(await accessRowCount(t)).toBe(1);
    // Downloads have their own bucket.
    expect((await fetchFile(admin, { orgId, documentId, disposition: "attachment" })).status).toBe(200);
  });

  test("downloads: 20 pass, the 21st is 429 with no access row; views still work", async () => {
    const { t, admin, orgId, residentId, orgA } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId);
    await spend(t, "residentFileDownload", orgA.admin.memberId, 19);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "attachment" })).status).toBe(200);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "attachment" })).status).toBe(429);
    expect(await accessRowCount(t)).toBe(1);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "inline" })).status).toBe(200);
  });

  test("the org backstop: 2000 fetches an org pass, then every member is 429 and spends no member token", async () => {
    const { t, admin, orgId, residentId, staffA, orgB } = await setup();
    const documentId = await addDocument(t, admin, orgId, residentId, { type: "dnrOrder" });
    await spend(t, "residentFileOrg", orgId, 1999);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "inline" })).status).toBe(200);
    expect((await fetchFile(staffA.client, { orgId, documentId, disposition: "inline" })).status).toBe(429);
    expect((await fetchFile(admin, { orgId, documentId, disposition: "attachment" })).status).toBe(429);
    expect(await accessRowCount(t)).toBe(1);
    // The refused fetch didn't spend the staff member's own bucket.
    await t.run(async (ctx) => {
      expect((await rateLimiter.check(ctx, "residentFileView", { key: staffA.memberId, count: 60 })).ok).toBe(true);
    });
    // Another org's backstop is separate.
    const { residentId: otherResident } = await orgB.admin.client.mutation(api.residents.create, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
      firstName: "Ann",
      lastName: "Lee",
      dob: "1950-02-02",
      admittedOn: "2025-01-05",
    });
    const otherDocument = await addDocument(t, orgB.admin.client, orgB.orgId, otherResident);
    expect((await fetchFile(orgB.admin.client, { orgId: orgB.orgId, documentId: otherDocument, disposition: "inline" })).status).toBe(200);
  });

  test("OPTIONS allows only SITE_URL, with POST", async () => {
    const t = newTestWithComponents();
    const allowed = await t.fetch("/resident-files", { method: "OPTIONS", headers: { Origin: SITE_URL } });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(SITE_URL);
    expect(allowed.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    const refused = await t.fetch("/resident-files", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    const noOrigin = await t.fetch("/resident-files", { method: "OPTIONS" });
    expect(noOrigin.status).toBe(403);
    expect(noOrigin.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("weights", () => {
  test("range, dates, rounding and void; details and compliance follow", async () => {
    const { admin, orgId, residentId } = await setup();
    const add = (measuredOn: string, pounds: number) =>
      admin.mutation(api.residentWeights.add, { orgId, residentId, measuredOn, pounds });
    await expectError(add(today(), 49.9), "VALIDATION", "pounds");
    await expectError(add(today(), 700.1), "VALIDATION", "pounds");
    await expectError(add("2099-01-01", 150), "VALIDATION", "measuredOn");
    await expectError(add("2025-01-04", 150), "VALIDATION", "measuredOn");
    await add("2025-02-01", 151.26);
    const { weightId } = await add(today(), 160);
    let details = await adminDetails(admin, orgId, residentId);
    expect(details.weights.map((w) => w.pounds)).toEqual([160, 151.3]);
    expect(details.compliance.lastWeighedOn).toBe(today());
    await admin.mutation(api.residentWeights.voidWeight, { orgId, weightId });
    await expectCode(admin.mutation(api.residentWeights.voidWeight, { orgId, weightId }), "CONFLICT");
    details = await admin.query(api.residents.details, { orgId, residentId });
    expect(details.compliance.lastWeighedOn).toBe("2025-02-01");
    await admin.mutation(api.residents.moveOut, { orgId, residentId, dischargedOn: today() });
    await expectCode(add(today(), 150), "CONFLICT");
  });
});

describe("compliance inputs", () => {
  test("the newest active document per type and the open stay; complianceInputs needs the list grant", async () => {
    const { t, admin, orgId, residentId, orgA } = await setup();
    await addDocument(t, admin, orgId, residentId, { type: "healthAppraisal", completedOn: "2025-01-01" });
    const newest = await addDocument(t, admin, orgId, residentId, { type: "healthAppraisal", completedOn: "2026-01-01" });
    await admin.mutation(api.residentDocuments.voidDocument, { orgId, documentId: newest, reason: "wrong_file" });
    await addDocument(t, admin, orgId, residentId, { type: "careAgreement", completedOn: "2025-01-05" });
    const args = { orgId, homeId: orgA.homeId };
    await expectCode(admin.query(api.residents.complianceInputs, args), "FORBIDDEN");
    await admin.mutation(api.residents.openList, args);
    expect(await admin.query(api.residents.complianceInputs, args)).toEqual([
      {
        residentId,
        stay: { admittedOn: "2025-01-05", emergency: false },
        firstAdmission: { admittedOn: "2025-01-05", emergency: false },
        assessmentPlanOn: null,
        careAgreementOn: "2025-01-05",
        healthAppraisalOn: "2025-01-01",
        lastWeighedOn: null,
      },
    ]);
  });

  test("after a home move: stay is the transfer, firstAdmission the move-in; a readmission resets both", async () => {
    const { admin, orgId, residentId, orgA } = await setup();
    const dixie = await admin.mutation(api.homes.create, { orgId, name: "Dixie", timezone: DET });
    await admin.mutation(api.residents.moveToHome, { orgId, residentId, homeId: dixie, movedOn: "2026-03-01" });
    await admin.mutation(api.residents.moveToHome, { orgId, residentId, homeId: orgA.homeId, movedOn: "2026-06-01" });
    let { compliance } = await adminDetails(admin, orgId, residentId);
    expect(compliance).toMatchObject({
      stay: { admittedOn: "2026-06-01", emergency: false },
      firstAdmission: { admittedOn: "2025-01-05", emergency: false },
    });
    await admin.mutation(api.residents.moveOut, { orgId, residentId, dischargedOn: "2026-07-01" });
    ({ compliance } = await admin.query(api.residents.details, { orgId, residentId }));
    expect(compliance).toMatchObject({ stay: null, firstAdmission: null });
    await admin.mutation(api.residents.moveIn, { orgId, residentId, homeId: dixie, admittedOn: "2026-08-01", emergency: true });
    ({ compliance } = await admin.query(api.residents.details, { orgId, residentId }));
    expect(compliance).toMatchObject({
      stay: { admittedOn: "2026-08-01", emergency: true },
      firstAdmission: { admittedOn: "2026-08-01", emergency: true },
    });
  });

  test("dueDatesForHome needs no grant and carries no id or name", async () => {
    const { admin, orgId, orgA } = await setup();
    const rows = await admin.query(api.residents.dueDatesForHome, { orgId, homeId: orgA.homeId });
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["stay", "firstAdmission", "assessmentPlanOn", "careAgreementOn", "healthAppraisalOn", "lastWeighedOn"].sort(),
    );
    expect(JSON.stringify(rows)).not.toMatch(/Mary|Jones|residentId/);
  });
});

describe("orphan-upload cleanup", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 1, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("deletes files 2–48 hours old with no document; keeps attached and younger ones", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const orphan = await stored(t, PDF_BYTES, "application/pdf");
    const attached = await addDocument(t, admin, orgId, residentId);
    vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    const young = await stored(t, PDF_BYTES, "application/pdf");
    await t.mutation(internal.residentFiles.cleanupOrphanUploads, {});
    const left = await t.run(async (ctx) => {
      const document = await ctx.db.get("residentDocuments", attached);
      return {
        orphan: await ctx.db.system.get("_storage", orphan),
        attached: document === null ? null : await ctx.db.system.get("_storage", document.storageId),
        young: await ctx.db.system.get("_storage", young),
      };
    });
    expect(left.orphan).toBeNull();
    expect(left.attached).not.toBeNull();
    expect(left.young).not.toBeNull();
  });

  test("a refused upload has no row, so the cleanup deletes its blob", async () => {
    const { t, admin, orgId, residentId } = await setup();
    const storageId = await stored(t, "<html>", "text/html");
    await expectError(
      admin.mutation(api.residentDocuments.create, { orgId, residentId, storageId, type: "careAgreement", completedOn: "2026-01-02" }),
      "VALIDATION",
      "file",
    );
    expect(await t.run(async (ctx) => ctx.db.system.get("_storage", storageId))).not.toBeNull();
    vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    await t.mutation(internal.residentFiles.cleanupOrphanUploads, {});
    expect(await t.run(async (ctx) => ctx.db.system.get("_storage", storageId))).toBeNull();
  });

  test("past one batch of 200 files, the cleanup continues itself", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 1, 12));
    const t = newTestWithComponents();
    await t.run(async (ctx) => {
      for (let i = 0; i < 205; i++) await ctx.storage.store(new Blob([PDF_BYTES], { type: "application/pdf" }));
    });
    vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    await t.mutation(internal.residentFiles.cleanupOrphanUploads, {});
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").take(300))).toHaveLength(5);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").take(300))).toHaveLength(0);
  });
});
