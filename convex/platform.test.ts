import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  createPendingOrg,
  expectCode,
  expectError,
  newTest,
  seed,
  signIn,
  signInPlatformAdmin,
  type Test,
} from "./test.helpers";

async function getOrgDoc(t: Test, orgId: Id<"orgs">) {
  return await t.run(async (ctx) => ctx.db.get("orgs", orgId));
}

async function setStatus(
  t: Test,
  orgId: Id<"orgs">,
  status: "pending" | "approved" | "rejected" | "suspended",
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("orgs", orgId, { status });
  });
}

describe("platform.grant", () => {
  test("inserts a platformAdmins row with a trimmed note", async () => {
    const t = newTest();
    const user = await signIn(t, "Baba");
    const id = await t.mutation(internal.platform.grant, {
      userId: user.userId,
      note: "  founder  ",
    });
    const row = await t.run(async (ctx) => ctx.db.get("platformAdmins", id));
    expect(row).toMatchObject({ userId: user.userId, grantedByNote: "founder" });
    expect(typeof row!.grantedAt).toBe("number");
  });

  test("granting the same user twice returns the same row, no duplicate", async () => {
    const t = newTest();
    const user = await signIn(t, "Baba");
    const first = await t.mutation(internal.platform.grant, { userId: user.userId });
    const second = await t.mutation(internal.platform.grant, { userId: user.userId });
    expect(second).toBe(first);
    const rows = await t.run(async (ctx) =>
      ctx.db
        .query("platformAdmins")
        .withIndex("by_userId", (q) => q.eq("userId", user.userId))
        .take(10),
    );
    expect(rows).toHaveLength(1);
  });

  test("a deleted user is NOT_FOUND", async () => {
    const t = newTest();
    const user = await signIn(t, "Ghost");
    await t.run(async (ctx) => {
      await ctx.db.delete("users", user.userId);
    });
    await expectCode(
      t.mutation(internal.platform.grant, { userId: user.userId }),
      "NOT_FOUND",
    );
  });

  test("grant is internal, not part of the public API", () => {
    // Compile-time proof: tsc fails if grant ever becomes a public mutation.
    // @ts-expect-error grant must only exist on `internal`
    expect(api.platform.grant).toBeDefined();
  });
});

describe("platform.listOrgs", () => {
  test("unauthenticated is UNAUTHENTICATED", async () => {
    const t = newTest();
    await expectCode(t.query(api.platform.listOrgs, {}), "UNAUTHENTICATED");
  });

  test("an org admin who isn't a platform admin is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectCode(
      orgA.admin.client.query(api.platform.listOrgs, {}),
      "FORBIDDEN",
    );
  });

  test("returns every org newest first with only the review fields", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    const pending = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");

    const orgs = await admin.client.query(api.platform.listOrgs, {});
    expect(orgs.map((o) => o._id)).toEqual([pending.orgId, orgB.orgId, orgA.orgId]);
    const created = (await getOrgDoc(t, pending.orgId))!._creationTime;
    expect(orgs[0]).toEqual({
      _id: pending.orgId,
      name: "Org C",
      slug: "org-c",
      status: "pending",
      createdAt: created,
      createdBy: { name: "AdminC", email: "adminc@example.com" },
    });
  });

  test("status filter returns only matching orgs", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const pending = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");

    const pendingOnly = await admin.client.query(api.platform.listOrgs, {
      status: "pending",
    });
    expect(pendingOnly.map((o) => o._id)).toEqual([pending.orgId]);

    await admin.client.mutation(api.platform.suspendOrg, {
      orgId: orgA.orgId,
      note: "Unpaid",
    });
    const suspended = await admin.client.query(api.platform.listOrgs, {
      status: "suspended",
    });
    expect(suspended).toEqual([
      expect.objectContaining({
        _id: orgA.orgId,
        status: "suspended",
        reviewNote: "Unpaid",
        reviewedAt: expect.any(Number),
      }),
    ]);
  });
});

describe("platform.approveOrg", () => {
  test("the org's own admin can't approve it: FORBIDDEN, still pending", async () => {
    const t = newTest();
    const { orgId, admin } = await createPendingOrg(t, "C");
    await expectCode(
      admin.client.mutation(api.platform.approveOrg, { orgId }),
      "FORBIDDEN",
    );
    expect((await getOrgDoc(t, orgId))!.status).toBe("pending");
  });

  test("approving a pending org sets status and review fields, opening the org", async () => {
    const t = newTest();
    const { orgId, admin: orgAdmin } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");

    await expectCode(
      orgAdmin.client.query(api.homes.list, { orgId }),
      "ORG_INACTIVE",
    );
    await admin.client.mutation(api.platform.approveOrg, { orgId });

    const org = await getOrgDoc(t, orgId);
    expect(org).toMatchObject({
      status: "approved",
      reviewedBy: admin.platformAdminId,
      reviewedAt: expect.any(Number),
    });
    expect(org!.reviewNote).toBeUndefined();
    expect(await orgAdmin.client.query(api.homes.list, { orgId })).toEqual([]);
  });

  test("re-approving a rejected org clears the rejection note", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.rejectOrg, { orgId, note: "Missing license" });
    await admin.client.mutation(api.platform.approveOrg, { orgId });
    const org = await getOrgDoc(t, orgId);
    expect(org!.status).toBe("approved");
    expect(org!.reviewNote).toBeUndefined();
  });

  test("approving an approved org is CONFLICT", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.approveOrg, { orgId: orgA.orgId }),
      "CONFLICT",
    );
  });

  test("approving a suspended org is CONFLICT", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await setStatus(t, orgA.orgId, "suspended");
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.approveOrg, { orgId: orgA.orgId }),
      "CONFLICT",
    );
    expect((await getOrgDoc(t, orgA.orgId))!.status).toBe("suspended");
  });

  test("an org that doesn't exist is NOT_FOUND", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    await t.run(async (ctx) => {
      await ctx.db.delete("orgs", orgId);
    });
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.approveOrg, { orgId }),
      "NOT_FOUND",
    );
  });
});

describe("platform.rejectOrg", () => {
  test("rejecting a pending org stores the trimmed note", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.rejectOrg, {
      orgId,
      note: "  Missing license  ",
    });
    expect(await getOrgDoc(t, orgId)).toMatchObject({
      status: "rejected",
      reviewedBy: admin.platformAdminId,
      reviewedAt: expect.any(Number),
      reviewNote: "Missing license",
    });
  });

  test.each([
    ["too long", "x".repeat(501)],
    ["blank", "   "],
  ])("a %s note is VALIDATION on field note and changes nothing", async (_label, note) => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectError(
      admin.client.mutation(api.platform.rejectOrg, { orgId, note }),
      "VALIDATION",
      "note",
    );
    expect((await getOrgDoc(t, orgId))!.status).toBe("pending");
  });

  test("a 500-char note is accepted", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.rejectOrg, {
      orgId,
      note: "x".repeat(500),
    });
    expect((await getOrgDoc(t, orgId))!.status).toBe("rejected");
  });

  test("rejecting a rejected org is CONFLICT", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.rejectOrg, { orgId, note: "No" });
    await expectCode(
      admin.client.mutation(api.platform.rejectOrg, { orgId, note: "No again" }),
      "CONFLICT",
    );
    expect((await getOrgDoc(t, orgId))!.reviewNote).toBe("No");
  });

  test("rejecting an approved org is CONFLICT", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.rejectOrg, { orgId: orgA.orgId, note: "No" }),
      "CONFLICT",
    );
  });

  test("a non-platform-admin is FORBIDDEN", async () => {
    const t = newTest();
    const { orgId, admin } = await createPendingOrg(t, "C");
    await expectCode(
      admin.client.mutation(api.platform.rejectOrg, { orgId, note: "No" }),
      "FORBIDDEN",
    );
  });
});

describe("platform.suspendOrg", () => {
  test("suspending an approved org locks its members out", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.suspendOrg, {
      orgId: orgA.orgId,
      note: "Unpaid",
    });
    expect(await getOrgDoc(t, orgA.orgId)).toMatchObject({
      status: "suspended",
      reviewedBy: admin.platformAdminId,
      reviewNote: "Unpaid",
    });
    await expectCode(
      staffA.client.query(api.homes.list, { orgId: orgA.orgId }),
      "ORG_INACTIVE",
    );
  });

  test("suspending a pending org is CONFLICT", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.suspendOrg, { orgId, note: "No" }),
      "CONFLICT",
    );
  });

  test.each([
    ["blank", ""],
    ["too long", "x".repeat(501)],
  ])("a %s note is VALIDATION on field note and changes nothing", async (_label, note) => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectError(
      admin.client.mutation(api.platform.suspendOrg, { orgId: orgA.orgId, note }),
      "VALIDATION",
      "note",
    );
    expect((await getOrgDoc(t, orgA.orgId))!.status).toBe("approved");
  });

  test("an org admin is FORBIDDEN, even on another org", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.platform.suspendOrg, {
        orgId: orgB.orgId,
        note: "Sabotage",
      }),
      "FORBIDDEN",
    );
    expect((await getOrgDoc(t, orgB.orgId))!.status).toBe("approved");
  });
});

describe("platform admin grants no org access", () => {
  test("a platform admin who isn't a member can't read an org's homes", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.query(api.homes.list, { orgId: orgA.orgId }),
      "FORBIDDEN",
    );
  });
});

async function platformAuditRows(t: Test, orgId: Id<"orgs">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("platformAuditLog")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .take(100),
  );
}

describe("platform mutations require sign-in", () => {
  test("approve/reject/suspend/reinstate unauthenticated are UNAUTHENTICATED", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    await expectCode(t.mutation(api.platform.approveOrg, { orgId }), "UNAUTHENTICATED");
    await expectCode(
      t.mutation(api.platform.rejectOrg, { orgId, note: "No" }),
      "UNAUTHENTICATED",
    );
    await expectCode(
      t.mutation(api.platform.suspendOrg, { orgId, note: "No" }),
      "UNAUTHENTICATED",
    );
    await expectCode(t.mutation(api.platform.reinstateOrg, { orgId }), "UNAUTHENTICATED");
    expect((await getOrgDoc(t, orgId))!.status).toBe("pending");
    expect(await platformAuditRows(t, orgId)).toEqual([]);
  });
});

describe("platform.reinstateOrg", () => {
  test("suspended -> approved clears the note and members regain access", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.suspendOrg, {
      orgId: orgA.orgId,
      note: "Unpaid",
    });
    await expectCode(
      staffA.client.query(api.homes.list, { orgId: orgA.orgId }),
      "ORG_INACTIVE",
    );

    await admin.client.mutation(api.platform.reinstateOrg, { orgId: orgA.orgId });

    const org = await getOrgDoc(t, orgA.orgId);
    expect(org).toMatchObject({
      status: "approved",
      reviewedBy: admin.platformAdminId,
      reviewedAt: expect.any(Number),
    });
    expect(org!.reviewNote).toBeUndefined();
    expect(
      await staffA.client.query(api.homes.list, { orgId: orgA.orgId }),
    ).toHaveLength(1);
    await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Detroit",
    });
  });

  test.each(["pending", "approved", "rejected"] as const)(
    "a %s org is CONFLICT and unchanged",
    async (status) => {
      const t = newTest();
      const { orgId } = await createPendingOrg(t, "C");
      await setStatus(t, orgId, status);
      const admin = await signInPlatformAdmin(t, "Baba");
      await expectCode(
        admin.client.mutation(api.platform.reinstateOrg, { orgId }),
        "CONFLICT",
      );
      expect((await getOrgDoc(t, orgId))!.status).toBe(status);
      expect(await platformAuditRows(t, orgId)).toEqual([]);
    },
  );

  test("a non-platform-admin is FORBIDDEN, even the org's own admin", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await setStatus(t, orgA.orgId, "suspended");
    for (const client of [orgA.admin.client, staffA.client]) {
      await expectCode(
        client.mutation(api.platform.reinstateOrg, { orgId: orgA.orgId }),
        "FORBIDDEN",
      );
    }
    expect((await getOrgDoc(t, orgA.orgId))!.status).toBe("suspended");
  });

  test("an org that doesn't exist is NOT_FOUND", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    await t.run(async (ctx) => {
      await ctx.db.delete("orgs", orgId);
    });
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.platform.reinstateOrg, { orgId }),
      "NOT_FOUND",
    );
  });
});

describe("platformAuditLog", () => {
  test("approve writes one row with actor, before and after", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.approveOrg, { orgId });
    const rows = await platformAuditRows(t, orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      orgId,
      actorId: admin.platformAdminId,
      action: "platform.approveOrg",
      before: { status: "pending" },
      after: { status: "approved" },
    });
  });

  test("reject, then approve, record the note going in and out", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.rejectOrg, { orgId, note: "Missing license" });
    await admin.client.mutation(api.platform.approveOrg, { orgId });
    const rows = await platformAuditRows(t, orgId);
    expect(rows.map((r) => [r.action, r.before, r.after])).toEqual([
      [
        "platform.rejectOrg",
        { status: "pending" },
        { status: "rejected", reviewNote: "Missing license" },
      ],
      [
        "platform.approveOrg",
        { status: "rejected", reviewNote: "Missing license" },
        { status: "approved" },
      ],
    ]);
    expect(rows.every((r) => r.actorId === admin.platformAdminId)).toBe(true);
  });

  test("suspend and reinstate each write a row", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.suspendOrg, {
      orgId: orgA.orgId,
      note: "Unpaid",
    });
    await admin.client.mutation(api.platform.reinstateOrg, { orgId: orgA.orgId });
    const rows = await platformAuditRows(t, orgA.orgId);
    expect(rows.map((r) => [r.actorId, r.action, r.before, r.after])).toEqual([
      [
        admin.platformAdminId,
        "platform.suspendOrg",
        { status: "approved" },
        { status: "suspended", reviewNote: "Unpaid" },
      ],
      [
        admin.platformAdminId,
        "platform.reinstateOrg",
        { status: "suspended", reviewNote: "Unpaid" },
        { status: "approved" },
      ],
    ]);
  });

  test("platform actions never appear in the org's own auditLog", async () => {
    const t = newTest();
    const { orgId } = await createPendingOrg(t, "C");
    const admin = await signInPlatformAdmin(t, "Baba");
    await admin.client.mutation(api.platform.approveOrg, { orgId });
    const orgRows = await t.run(async (ctx) =>
      ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .take(100),
    );
    expect(orgRows.map((r) => r.action)).toEqual(["orgs.create", "orgs.create"]);
  });
});

describe("platform.viewer", () => {
  test("true for a platform admin", async () => {
    const t = newTest();
    const admin = await signInPlatformAdmin(t, "Baba");
    expect(await admin.client.query(api.platform.viewer, {})).toEqual({
      isPlatformAdmin: true,
    });
  });

  test("false for org admins, staff and users with no org", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const loner = await signIn(t, "Loner");
    for (const client of [orgA.admin.client, staffA.client, loner.client]) {
      expect(await client.query(api.platform.viewer, {})).toEqual({
        isPlatformAdmin: false,
      });
    }
  });

  test("unauthenticated is UNAUTHENTICATED", async () => {
    const t = newTest();
    await expectCode(t.query(api.platform.viewer, {}), "UNAUTHENTICATED");
  });
});

describe("platform admin is not an org bypass", () => {
  test("a platform admin who admins a pending org still gets ORG_INACTIVE", async () => {
    const t = newTest();
    const { orgId, admin } = await createPendingOrg(t, "C");
    await t.mutation(internal.platform.grant, { userId: admin.userId });
    expect(await admin.client.query(api.platform.viewer, {})).toEqual({
      isPlatformAdmin: true,
    });
    await expectCode(
      admin.client.mutation(api.homes.create, {
        orgId,
        name: "Maple House",
        timezone: "America/Detroit",
      }),
      "ORG_INACTIVE",
    );
  });

  test("a non-member platform admin calling an org mutation is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const admin = await signInPlatformAdmin(t, "Baba");
    await expectCode(
      admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Intruder House",
        timezone: "America/Detroit",
      }),
      "FORBIDDEN",
    );
    await expectCode(
      admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
      }),
      "FORBIDDEN",
    );
  });
});
