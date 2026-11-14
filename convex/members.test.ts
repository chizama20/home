import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { auditRows, expectCode, newTest, seed, type Test } from "./test.helpers";

// t.run serializes an undefined return as null, so read the field off the
// returned doc instead of returning it directly.
async function primaryHomeOf(t: Test, memberId: Id<"members">) {
  const member = await t.run(async (ctx) => ctx.db.get("members", memberId));
  return member!.primaryHomeId;
}

describe("setPrimaryHome happy paths", () => {
  test("admin sets another member's primary home", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    expect(await primaryHomeOf(t, staffA.memberId)).toBe(orgA.homeId);
  });

  test("admin can set their own primary home", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
      homeId: orgA.homeId,
    });
    expect(await primaryHomeOf(t, orgA.admin.memberId)).toBe(orgA.homeId);
  });

  test("admin clears a member's primary home", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const args = { orgId: orgA.orgId, memberId: staffA.memberId };
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      ...args,
      homeId: orgA.homeId,
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      ...args,
      homeId: undefined,
    });
    expect(await primaryHomeOf(t, staffA.memberId)).toBeUndefined();
  });
});

describe("setPrimaryHome cross-org", () => {
  test("another org's member is NOT_FOUND", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: orgB.admin.memberId,
        homeId: orgA.homeId,
      }),
      "NOT_FOUND",
    );
    expect(await primaryHomeOf(t, orgB.admin.memberId)).toBeUndefined();
  });

  test("another org's home is NOT_FOUND", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgB.homeId,
      }),
      "NOT_FOUND",
    );
    expect(await primaryHomeOf(t, staffA.memberId)).toBeUndefined();
  });

  test("another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgB.orgId,
        memberId: orgB.admin.memberId,
        homeId: orgB.homeId,
      }),
      "FORBIDDEN",
    );
  });
});

describe("setPrimaryHome role checks", () => {
  test("staff setting another member's primary home is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        homeId: orgA.homeId,
      }),
      "FORBIDDEN",
    );
  });

  test("staff setting their own primary home is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
      }),
      "FORBIDDEN",
    );
  });
});

describe("setPrimaryHome guards", () => {
  test("an archived home is VALIDATION", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const oak = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Detroit",
    });
    await orgA.admin.client.mutation(api.homes.archive, {
      orgId: orgA.orgId,
      homeId: oak,
    });
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: oak,
      }),
      "VALIDATION",
    );
  });

  test("a deactivated member is VALIDATION", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("members", staffA.memberId, { status: "deactivated" });
    });
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
      }),
      "VALIDATION",
    );
  });
});

describe("setPrimaryHome audit log", () => {
  test("writes exactly one row with before and after", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    const rows = await auditRows(t, orgA.orgId, "members.setPrimaryHome");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "members",
      docId: staffA.memberId,
      before: {},
      after: { primaryHomeId: orgA.homeId },
    });
  });

  test("rejected calls write no rows", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgB.homeId,
      }),
      "NOT_FOUND",
    );
    expect(await auditRows(t, orgA.orgId, "members.setPrimaryHome")).toHaveLength(0);
  });
});
