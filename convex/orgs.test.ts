import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  addStaff,
  auditRows,
  createPendingOrg,
  expectCode,
  expectError,
  newTest,
  seed,
  signIn,
  signInPlatformAdmin,
  type Test,
} from "./test.helpers";

async function setStatus(
  t: Test,
  orgId: Id<"orgs">,
  status: "pending" | "approved" | "rejected" | "suspended",
) {
  await t.run(async (ctx) => {
    await ctx.db.patch("orgs", orgId, { status });
  });
}

describe("orgs.create", () => {
  test("a new org starts pending and its admin can't use org functions", async () => {
    const t = newTest();
    const { orgId, admin } = await createPendingOrg(t, "A");
    const org = await t.run(async (ctx) => ctx.db.get("orgs", orgId));
    expect(org!.status).toBe("pending");
    await expectCode(
      admin.client.mutation(api.homes.create, {
        orgId,
        name: "Maple House",
        timezone: "America/Detroit",
      }),
      "ORG_INACTIVE",
    );
  });

  test("a member of a pending org still can't create a second org", async () => {
    const t = newTest();
    const { admin } = await createPendingOrg(t, "A");
    await expectError(
      admin.client.mutation(api.orgs.create, { name: "Second", slug: "second" }),
      "CONFLICT",
      undefined,
    );
  });

  // Too short, or a control character (the name goes into invite emails).
  test.each([" x ", "Org\nName", "Org\rBcc: x", "Org\u0000A", "Org\u007fA"])(
    "invalid name %j is VALIDATION on field name",
    async (name) => {
      const t = newTest();
      const user = await signIn(t, "Founder");
      await expectError(
        user.client.mutation(api.orgs.create, { name, slug: "valid-slug" }),
        "VALIDATION",
        "name",
      );
    },
  );

  test.each(["ab", "Bad_Slug!", "-lead", "double--hyphen", "onboarding"])(
    "invalid or reserved slug %j is VALIDATION on field slug",
    async (slug) => {
      const t = newTest();
      const user = await signIn(t, "Founder");
      await expectError(
        user.client.mutation(api.orgs.create, { name: "Good Name", slug }),
        "VALIDATION",
        "slug",
      );
    },
  );

  test("a taken slug is CONFLICT on field slug", async () => {
    const t = newTest();
    const { slug } = await createPendingOrg(t, "A");
    const user = await signIn(t, "Founder");
    await expectError(
      user.client.mutation(api.orgs.create, { name: "Other Org", slug }),
      "CONFLICT",
      "slug",
    );
    const orgs = await t.run(async (ctx) =>
      ctx.db
        .query("orgs")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .take(5),
    );
    expect(orgs).toHaveLength(1);
  });
});

describe("orgs.resolveSlug", () => {
  test("pending org returns inactive with orgId, role, status and name, and nothing else", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "inactive",
      orgId,
      role: "admin",
      status: "pending",
      name: "Org A",
    });
  });

  test("rejected org shows the rejection note to its admin only", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    const staff = await addStaff(t, orgId, "StaffA");
    const platformAdmin = await signInPlatformAdmin(t, "Baba");
    await platformAdmin.client.mutation(api.platform.rejectOrg, {
      orgId,
      note: "Missing license",
    });
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "inactive",
      orgId,
      role: "admin",
      status: "rejected",
      name: "Org A",
      reviewNote: "Missing license",
    });
    expect(await staff.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "inactive",
      orgId,
      role: "staff",
      status: "rejected",
      name: "Org A",
    });
  });

  test("suspended org never shows the suspension note, to admin or staff", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    const staff = await addStaff(t, orgId, "StaffA");
    await setStatus(t, orgId, "approved");
    const platformAdmin = await signInPlatformAdmin(t, "Baba");
    await platformAdmin.client.mutation(api.platform.suspendOrg, {
      orgId,
      note: "Internal: unpaid invoices",
    });
    for (const [client, role] of [
      [admin.client, "admin"],
      [staff.client, "staff"],
    ] as const) {
      expect(await client.query(api.orgs.resolveSlug, { slug })).toEqual({
        kind: "inactive",
        orgId,
        role,
        status: "suspended",
        name: "Org A",
      });
    }
  });

  test("a pending org with a leftover note doesn't show it", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    await t.run(async (ctx) => {
      await ctx.db.patch("orgs", orgId, { reviewNote: "Old rejection" });
    });
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "inactive",
      orgId,
      role: "admin",
      status: "pending",
      name: "Org A",
    });
  });

  test("approved org returns active with orgId, name, role and memberId", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    await setStatus(t, orgId, "approved");
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "active",
      orgId,
      name: "Org A",
      role: "admin",
      memberId: admin.memberId,
      weekStartDay: 0,
    });
  });

  test("active result carries each caller's own memberId and primaryHomeId", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    expect(
      await staffA.client.query(api.orgs.resolveSlug, { slug: "org-a" }),
    ).toEqual({
      kind: "active",
      orgId: orgA.orgId,
      name: "Org A",
      role: "staff",
      memberId: staffA.memberId,
      weekStartDay: 0,
      primaryHomeId: orgA.homeId,
    });
    // The admin has no primary home: the field is absent, and staff's
    // membership doesn't bleed into the admin's result.
    const forAdmin = await orgA.admin.client.query(api.orgs.resolveSlug, {
      slug: "org-a",
    });
    expect(forAdmin).toEqual({
      kind: "active",
      orgId: orgA.orgId,
      name: "Org A",
      role: "admin",
      memberId: orgA.admin.memberId,
      weekStartDay: 0,
    });
    expect(forAdmin).not.toHaveProperty("primaryHomeId");
  });

  test("a primary home that was since archived is still returned", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const spare = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Spare House",
      timezone: "America/Detroit",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: spare,
    });
    await orgA.admin.client.mutation(api.homes.archive, {
      orgId: orgA.orgId,
      homeId: spare,
    });
    // The client falls back when the id isn't among homes.list.
    expect(
      await staffA.client.query(api.orgs.resolveSlug, { slug: "org-a" }),
    ).toMatchObject({ kind: "active", primaryHomeId: spare });
  });

  test.each(["pending", "rejected", "suspended"] as const)(
    "a %s org never reveals memberId or primaryHomeId",
    async (status) => {
      const t = newTest();
      const { orgA, staffA } = await seed(t);
      await orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
      });
      await setStatus(t, orgA.orgId, status);
      expect(
        await staffA.client.query(api.orgs.resolveSlug, { slug: "org-a" }),
      ).toEqual({
        kind: "inactive",
        orgId: orgA.orgId,
        role: "staff",
        status,
        name: "Org A",
      });
    },
  );

  test("staff of a suspended org get role staff, never the admin's", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const platformAdmin = await signInPlatformAdmin(t, "Baba");
    await platformAdmin.client.mutation(api.platform.suspendOrg, {
      orgId: orgA.orgId,
      note: "Unpaid",
    });
    expect(
      await staffA.client.query(api.orgs.resolveSlug, { slug: "org-a" }),
    ).toEqual({
      kind: "inactive",
      orgId: orgA.orgId,
      role: "staff",
      status: "suspended",
      name: "Org A",
    });
  });

  test.each(["pending", "rejected", "suspended"] as const)(
    "a non-member gets null for a %s org, even an admin of another org",
    async (status) => {
      const t = newTest();
      const { orgA, orgB } = await seed(t);
      await setStatus(t, orgA.orgId, status);
      const outsider = await signIn(t, "Outsider");
      for (const client of [outsider.client, orgB.admin.client]) {
        expect(
          await client.query(api.orgs.resolveSlug, { slug: "org-a" }),
        ).toBeNull();
      }
    },
  );

  test("a member of another org gets null, not org B's primary home", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await orgB.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgB.orgId,
      memberId: orgB.admin.memberId,
      homeId: orgB.homeId,
    });
    expect(
      await orgA.admin.client.query(api.orgs.resolveSlug, { slug: "org-b" }),
    ).toBeNull();
  });

  test("non-member gets null for a pending org (status not revealed)", async () => {
    const t = newTest();
    const { slug } = await createPendingOrg(t, "A");
    const outsider = await signIn(t, "Outsider");
    expect(await outsider.client.query(api.orgs.resolveSlug, { slug })).toBeNull();
  });

  test("non-member gets null for an approved org", async () => {
    const t = newTest();
    const { orgId, slug } = await createPendingOrg(t, "A");
    await setStatus(t, orgId, "approved");
    const outsider = await signIn(t, "Outsider");
    expect(await outsider.client.query(api.orgs.resolveSlug, { slug })).toBeNull();
  });

  test("deactivated member gets null, not the org's status", async () => {
    const t = newTest();
    const { slug, admin } = await createPendingOrg(t, "A");
    await t.run(async (ctx) => {
      await ctx.db.patch("members", admin.memberId, { status: "deactivated" });
    });
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toBeNull();
  });

  test("unknown slug returns null", async () => {
    const t = newTest();
    const user = await signIn(t, "Someone");
    expect(
      await user.client.query(api.orgs.resolveSlug, { slug: "nope" }),
    ).toBeNull();
  });

  test("unauthenticated is UNAUTHENTICATED", async () => {
    const t = newTest();
    const { slug } = await createPendingOrg(t, "A");
    await expectCode(t.query(api.orgs.resolveSlug, { slug }), "UNAUTHENTICATED");
  });
});

describe("orgs.myMemberships", () => {
  test("returns each org's status", async () => {
    const t = newTest();
    const { orgId, slug, admin } = await createPendingOrg(t, "A");
    expect(await admin.client.query(api.orgs.myMemberships, {})).toEqual([
      { orgId, name: "Org A", slug, role: "admin", status: "pending" },
    ]);
    await setStatus(t, orgId, "approved");
    const [membership] = await admin.client.query(api.orgs.myMemberships, {});
    expect(membership.status).toBe("approved");
  });

  // PLAN.md §12 Step 4: resolveSlug must never return null for an org
  // myMemberships lists, or `/` and `/[orgSlug]` redirect-loop.
  test.each(["pending", "approved", "rejected", "suspended"] as const)(
    "resolveSlug is non-null for every listed %s org",
    async (status) => {
      const t = newTest();
      const { orgId, admin } = await createPendingOrg(t, "A");
      await setStatus(t, orgId, status);
      const memberships = await admin.client.query(api.orgs.myMemberships, {});
      expect(memberships).toHaveLength(1);
      for (const m of memberships) {
        const resolved = await admin.client.query(api.orgs.resolveSlug, {
          slug: m.slug,
        });
        expect(resolved).not.toBeNull();
      }
    },
  );
});

describe("orgs.myMemberships excludes deactivated memberships", () => {
  test.each(["pending", "rejected", "suspended", "approved"] as const)(
    "a deactivated member of a %s org sees no membership",
    async (status) => {
      const t = newTest();
      const { orgId, admin } = await createPendingOrg(t, "A");
      await setStatus(t, orgId, status);
      await t.run(async (ctx) => {
        await ctx.db.patch("members", admin.memberId, { status: "deactivated" });
      });
      expect(await admin.client.query(api.orgs.myMemberships, {})).toEqual([]);
    },
  );
});

describe("orgs.myEndedMemberships", () => {
  test("returns only the caller's deactivated orgs, names only", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    // StaffA: deactivated in A, active in B. Another user deactivated in B.
    await t.run(async (ctx) => {
      await ctx.db.insert("members", {
        orgId: orgB.orgId,
        userId: staffA.userId,
        role: "staff",
        status: "active",
      });
    });
    const other = await addStaff(t, orgB.orgId, "OtherB");
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    await orgB.admin.client.mutation(api.members.deactivate, {
      orgId: orgB.orgId,
      memberId: other.memberId,
    });

    expect(await staffA.client.query(api.orgs.myEndedMemberships, {})).toEqual([
      { name: "Org A" },
    ]);
    expect(await other.client.query(api.orgs.myEndedMemberships, {})).toEqual([
      { name: "Org B" },
    ]);
    // Active memberships never appear; myMemberships is unchanged.
    expect(await orgA.admin.client.query(api.orgs.myEndedMemberships, {})).toEqual([]);
    expect(
      (await staffA.client.query(api.orgs.myMemberships, {})).map((m) => m.orgId),
    ).toEqual([orgB.orgId]);
  });

  test("a reactivated membership no longer appears", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    await orgA.admin.client.mutation(api.members.reactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    expect(await staffA.client.query(api.orgs.myEndedMemberships, {})).toEqual([]);
  });

  test("a signed-in user with no memberships gets []", async () => {
    const t = newTest();
    const user = await signIn(t, "Nobody");
    expect(await user.client.query(api.orgs.myEndedMemberships, {})).toEqual([]);
  });

  test("unauthenticated is UNAUTHENTICATED", async () => {
    const t = newTest();
    await expectCode(t.query(api.orgs.myEndedMemberships, {}), "UNAUTHENTICATED");
  });
});

describe("orgs.resubmit", () => {
  async function rejectedOrg(t: Test) {
    const org = await createPendingOrg(t, "A");
    const platformAdmin = await signInPlatformAdmin(t, "Baba");
    await platformAdmin.client.mutation(api.platform.rejectOrg, {
      orgId: org.orgId,
      note: "Missing license",
    });
    return { ...org, platformAdmin };
  }

  async function getOrgDoc(t: Test, orgId: Id<"orgs">) {
    return await t.run(async (ctx) => ctx.db.get("orgs", orgId));
  }

  test("unauthenticated is UNAUTHENTICATED", async () => {
    const t = newTest();
    const { orgId } = await rejectedOrg(t);
    await expectCode(t.mutation(api.orgs.resubmit, { orgId }), "UNAUTHENTICATED");
  });

  test("round trip: rejected -> pending (note kept) -> approved", async () => {
    const t = newTest();
    const { orgId, slug, admin, platformAdmin } = await rejectedOrg(t);

    await admin.client.mutation(api.orgs.resubmit, { orgId });
    expect(await getOrgDoc(t, orgId)).toMatchObject({
      status: "pending",
      name: "Org A",
      reviewNote: "Missing license",
    });
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "inactive",
      orgId,
      role: "admin",
      status: "pending",
      name: "Org A",
    });
    const [listed] = await platformAdmin.client.query(api.platform.listOrgs, {
      status: "pending",
    });
    expect(listed).toMatchObject({ _id: orgId, reviewNote: "Missing license" });

    await platformAdmin.client.mutation(api.platform.approveOrg, { orgId });
    expect(await admin.client.query(api.orgs.resolveSlug, { slug })).toEqual({
      kind: "active",
      orgId,
      name: "Org A",
      role: "admin",
      memberId: admin.memberId,
      weekStartDay: 0,
    });
  });

  test("writes one orgs.resubmit audit row with before/after status", async () => {
    const t = newTest();
    const { orgId, admin } = await rejectedOrg(t);
    await admin.client.mutation(api.orgs.resubmit, { orgId });
    const rows = await auditRows(t, orgId, "orgs.resubmit");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: admin.memberId,
      table: "orgs",
      docId: orgId,
      before: { status: "rejected" },
      after: { status: "pending" },
    });
  });

  test("a new name is trimmed, saved and audited", async () => {
    const t = newTest();
    const { orgId, admin } = await rejectedOrg(t);
    await admin.client.mutation(api.orgs.resubmit, {
      orgId,
      name: "  Precious AFC  ",
    });
    expect((await getOrgDoc(t, orgId))!.name).toBe("Precious AFC");
    const [row] = await auditRows(t, orgId, "orgs.resubmit");
    expect(row).toMatchObject({
      before: { status: "rejected", name: "Org A" },
      after: { status: "pending", name: "Precious AFC" },
    });
  });

  test.each([" x ", "Precious\tAFC"])("invalid name %j is VALIDATION and changes nothing", async (name) => {
    const t = newTest();
    const { orgId, admin } = await rejectedOrg(t);
    await expectError(
      admin.client.mutation(api.orgs.resubmit, { orgId, name }),
      "VALIDATION",
      "name",
    );
    expect(await getOrgDoc(t, orgId)).toMatchObject({
      status: "rejected",
      name: "Org A",
    });
    expect(await auditRows(t, orgId, "orgs.resubmit")).toEqual([]);
  });

  test("staff is FORBIDDEN", async () => {
    const t = newTest();
    const { orgId } = await rejectedOrg(t);
    const staff = await addStaff(t, orgId, "StaffA");
    await expectCode(
      staff.client.mutation(api.orgs.resubmit, { orgId }),
      "FORBIDDEN",
    );
    expect((await getOrgDoc(t, orgId))!.status).toBe("rejected");
  });

  test("a deactivated admin is FORBIDDEN", async () => {
    const t = newTest();
    const { orgId, admin } = await rejectedOrg(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("members", admin.memberId, { status: "deactivated" });
    });
    await expectCode(
      admin.client.mutation(api.orgs.resubmit, { orgId }),
      "FORBIDDEN",
    );
    expect((await getOrgDoc(t, orgId))!.status).toBe("rejected");
  });

  test("a non-member is FORBIDDEN, even the admin of another org", async () => {
    const t = newTest();
    const { orgId } = await rejectedOrg(t);
    const other = await createPendingOrg(t, "B");
    const outsider = await signIn(t, "Outsider");
    for (const client of [other.admin.client, outsider.client]) {
      await expectCode(
        client.mutation(api.orgs.resubmit, { orgId }),
        "FORBIDDEN",
      );
    }
    expect((await getOrgDoc(t, orgId))!.status).toBe("rejected");
  });

  test("the platform admin who rejected it is FORBIDDEN (not a member)", async () => {
    const t = newTest();
    const { orgId, platformAdmin } = await rejectedOrg(t);
    await expectCode(
      platformAdmin.client.mutation(api.orgs.resubmit, { orgId }),
      "FORBIDDEN",
    );
  });

  test.each(["pending", "approved", "suspended"] as const)(
    "a %s org is CONFLICT and unchanged",
    async (status) => {
      const t = newTest();
      const { orgId, admin } = await createPendingOrg(t, "A");
      await setStatus(t, orgId, status);
      await expectCode(
        admin.client.mutation(api.orgs.resubmit, { orgId }),
        "CONFLICT",
      );
      expect((await getOrgDoc(t, orgId))!.status).toBe(status);
      expect(await auditRows(t, orgId, "orgs.resubmit")).toEqual([]);
    },
  );
});
