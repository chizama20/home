import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { HOME_ADDRESS_MAX, HOME_NAME_MAX } from "./lib/homeRules";
import {
  auditRows,
  expectCode,
  expectError,
  newTest,
  seed,
  signIn,
} from "./test.helpers";

const TZ = "America/Detroit";

describe("homes happy paths", () => {
  test("list returns only active homes, sorted by name", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const client = orgA.admin.client;
    const orgId = orgA.orgId;
    await client.mutation(api.homes.create, { orgId, name: "Cedar House", timezone: TZ });
    const aspen = await client.mutation(api.homes.create, { orgId, name: "aspen house", timezone: TZ });
    await client.mutation(api.homes.create, { orgId, name: "Birch House", timezone: TZ });
    await client.mutation(api.homes.archive, { orgId, homeId: aspen });

    const homes = await client.query(api.homes.list, { orgId });
    expect(homes.map((h) => h.name)).toEqual([
      "Birch House",
      "Cedar House",
      "Maple House",
    ]);
  });

  test("create then list includes the new home", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const { client } = orgA.admin;
    const homeId = await client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Chicago",
      address: "  1 Oak St  ",
    });
    const homes = await client.query(api.homes.list, { orgId: orgA.orgId });
    expect(homes).toContainEqual({
      _id: homeId,
      name: "Oak House",
      timezone: "America/Chicago",
      address: "1 Oak St",
    });
  });

  test("create then get returns name and timezone", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const { client } = orgA.admin;
    const homeId = await client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "  Oak House ",
      timezone: "America/Chicago",
    });
    const home = await client.query(api.homes.get, { orgId: orgA.orgId, homeId });
    expect(home).toEqual({
      _id: homeId,
      name: "Oak House",
      timezone: "America/Chicago",
    });
  });

  test("staff can list and get homes", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const homes = await staffA.client.query(api.homes.list, { orgId: orgA.orgId });
    expect(homes.map((h) => h._id)).toEqual([orgA.homeId]);
    const home = await staffA.client.query(api.homes.get, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
    });
    expect(home.name).toBe("Maple House");
  });

  test("update changes name and timezone, and clears a removed address", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const { client } = orgA.admin;
    const args = { orgId: orgA.orgId, homeId: orgA.homeId };
    await client.mutation(api.homes.update, {
      ...args,
      name: "Maple Cottage",
      timezone: "America/New_York",
      address: "2 Maple Ave",
    });
    expect(await client.query(api.homes.get, args)).toEqual({
      _id: orgA.homeId,
      name: "Maple Cottage",
      timezone: "America/New_York",
      address: "2 Maple Ave",
    });
    await client.mutation(api.homes.update, {
      ...args,
      name: "Maple Cottage",
      timezone: "America/New_York",
    });
    expect(await client.query(api.homes.get, args)).toEqual({
      _id: orgA.homeId,
      name: "Maple Cottage",
      timezone: "America/New_York",
    });
  });

  test("archive removes the home from list and get", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const { client } = orgA.admin;
    const orgId = orgA.orgId;
    const oak = await client.mutation(api.homes.create, { orgId, name: "Oak House", timezone: TZ });
    await client.mutation(api.homes.archive, { orgId, homeId: oak });

    const homes = await client.query(api.homes.list, { orgId });
    expect(homes.map((h) => h._id)).toEqual([orgA.homeId]);
    await expectCode(client.query(api.homes.get, { orgId, homeId: oak }), "NOT_FOUND");
  });
});

describe("homes cross-org isolation", () => {
  test("list with another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.query(api.homes.list, { orgId: orgB.orgId }),
      "FORBIDDEN",
    );
  });

  test("get of another org's home is NOT_FOUND", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.query(api.homes.get, { orgId: orgA.orgId, homeId: orgB.homeId }),
      "NOT_FOUND",
    );
  });

  test("get with another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.query(api.homes.get, { orgId: orgB.orgId, homeId: orgB.homeId }),
      "FORBIDDEN",
    );
  });

  test("create in another org is FORBIDDEN and writes nothing", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgB.orgId,
        name: "Intruder House",
        timezone: TZ,
      }),
      "FORBIDDEN",
    );
    const homesB = await orgB.admin.client.query(api.homes.list, { orgId: orgB.orgId });
    expect(homesB.map((h) => h._id)).toEqual([orgB.homeId]);
  });

  test("update of another org's home is NOT_FOUND and leaves it unchanged", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgB.homeId,
        name: "Hijacked",
        timezone: TZ,
      }),
      "NOT_FOUND",
    );
    const home = await orgB.admin.client.query(api.homes.get, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
    });
    expect(home.name).toBe("Birch House");
  });

  test("archive of another org's home is NOT_FOUND", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    // Give org B a second home so only the ownership check can stop this.
    await orgB.admin.client.mutation(api.homes.create, {
      orgId: orgB.orgId,
      name: "Elm House",
      timezone: TZ,
    });
    await expectCode(
      orgA.admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgB.homeId,
      }),
      "NOT_FOUND",
    );
    const home = await orgB.admin.client.query(api.homes.get, {
      orgId: orgB.orgId,
      homeId: orgB.homeId,
    });
    expect(home._id).toBe(orgB.homeId);
  });
});

describe("homes role checks", () => {
  test("staff cannot create", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Staff House",
        timezone: TZ,
      }),
      "FORBIDDEN",
    );
  });

  test("staff cannot update", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        name: "Renamed",
        timezone: TZ,
      }),
      "FORBIDDEN",
    );
  });

  test("staff cannot archive", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });
    await expectCode(
      staffA.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
      }),
      "FORBIDDEN",
    );
  });
});

describe("homes auth and status", () => {
  test("unauthenticated list is UNAUTHENTICATED", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectCode(t.query(api.homes.list, { orgId: orgA.orgId }), "UNAUTHENTICATED");
  });

  test("signed-in non-member is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const outsider = await signIn(t, "Outsider");
    await expectCode(
      outsider.client.query(api.homes.list, { orgId: orgA.orgId }),
      "FORBIDDEN",
    );
  });

  test("active member of a pending org is ORG_INACTIVE", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("orgs", orgA.orgId, { status: "pending" });
    });
    await expectCode(
      orgA.admin.client.query(api.homes.list, { orgId: orgA.orgId }),
      "ORG_INACTIVE",
    );
  });

  test("active admin of a suspended org cannot create", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("orgs", orgA.orgId, { status: "suspended" });
    });
    await expectCode(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Oak House",
        timezone: TZ,
      }),
      "ORG_INACTIVE",
    );
  });

  test("deactivated member is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("members", staffA.memberId, { status: "deactivated" });
    });
    await expectCode(
      staffA.client.query(api.homes.list, { orgId: orgA.orgId }),
      "FORBIDDEN",
    );
  });

  test("deactivated admin cannot create", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("members", orgA.admin.memberId, { status: "deactivated" });
    });
    await expectCode(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Oak House",
        timezone: TZ,
      }),
      "FORBIDDEN",
    );
  });
});

describe("archived home guards", () => {
  async function seedWithArchivedHome() {
    const t = newTest();
    const seeded = await seed(t);
    const { orgA } = seeded;
    const archivedId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });
    await orgA.admin.client.mutation(api.homes.archive, {
      orgId: orgA.orgId,
      homeId: archivedId,
    });
    return { t, ...seeded, archivedId };
  }

  test("get on an archived home is NOT_FOUND", async () => {
    const { orgA, archivedId } = await seedWithArchivedHome();
    await expectCode(
      orgA.admin.client.query(api.homes.get, { orgId: orgA.orgId, homeId: archivedId }),
      "NOT_FOUND",
    );
  });

  test("update on an archived home is NOT_FOUND", async () => {
    const { orgA, archivedId } = await seedWithArchivedHome();
    await expectCode(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: archivedId,
        name: "Oak Cottage",
        timezone: TZ,
      }),
      "NOT_FOUND",
    );
  });

  test("archive on an already-archived home is CONFLICT", async () => {
    const { orgA, archivedId } = await seedWithArchivedHome();
    await expectCode(
      orgA.admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: archivedId,
      }),
      "CONFLICT",
    );
  });

  test("an archived home's name can be reused", async () => {
    const { orgA } = await seedWithArchivedHome();
    const homeId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "oak house",
      timezone: TZ,
    });
    expect(homeId).toBeDefined();
  });
});

describe("last-active-home protection", () => {
  test("archiving the only active home is CONFLICT with no field", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
      }),
      "CONFLICT",
      undefined,
    );
    const homes = await orgA.admin.client.query(api.homes.list, { orgId: orgA.orgId });
    expect(homes.map((h) => h._id)).toEqual([orgA.homeId]);
  });

  test("archiving one of two active homes succeeds, then the last is protected", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const { client } = orgA.admin;
    const orgId = orgA.orgId;
    const oak = await client.mutation(api.homes.create, { orgId, name: "Oak House", timezone: TZ });
    await client.mutation(api.homes.archive, { orgId, homeId: orgA.homeId });
    const homes = await client.query(api.homes.list, { orgId });
    expect(homes.map((h) => h._id)).toEqual([oak]);
    await expectCode(client.mutation(api.homes.archive, { orgId, homeId: oak }), "CONFLICT");
  });

  test("another org's homes don't count toward the last-home check", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await orgB.admin.client.mutation(api.homes.create, {
      orgId: orgB.orgId,
      name: "Elm House",
      timezone: TZ,
    });
    await expectCode(
      orgA.admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
      }),
      "CONFLICT",
    );
  });
});

describe("homes business rules", () => {
  test("duplicate name on create is CONFLICT on field name, case-insensitively", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: " MAPLE house ",
        timezone: TZ,
      }),
      "CONFLICT",
      "name",
    );
  });

  test("the same name in another org is allowed", async () => {
    const t = newTest();
    const { orgB } = await seed(t);
    const homeId = await orgB.admin.client.mutation(api.homes.create, {
      orgId: orgB.orgId,
      name: "Maple House",
      timezone: TZ,
    });
    expect(homeId).toBeDefined();
  });

  test("duplicate name on update is CONFLICT on field name, case-insensitively", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const oak = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });
    await expectError(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: oak,
        name: "maple HOUSE",
        timezone: TZ,
      }),
      "CONFLICT",
      "name",
    );
  });

  test("updating a home to its own name succeeds", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const args = { orgId: orgA.orgId, homeId: orgA.homeId };
    await orgA.admin.client.mutation(api.homes.update, {
      ...args,
      name: "MAPLE HOUSE",
      timezone: "America/Los_Angeles",
    });
    const home = await orgA.admin.client.query(api.homes.get, args);
    expect(home.name).toBe("MAPLE HOUSE");
    expect(home.timezone).toBe("America/Los_Angeles");
  });

  test.each(["Not/A_Zone", "EST", "US/Eastern", "america/detroit", ""])(
    "invalid timezone %j is VALIDATION on field timezone",
    async (timezone) => {
      const t = newTest();
      const { orgA } = await seed(t);
      await expectError(
        orgA.admin.client.mutation(api.homes.create, {
          orgId: orgA.orgId,
          name: "Oak House",
          timezone,
        }),
        "VALIDATION",
        "timezone",
      );
    },
  );

  test("invalid timezone on update is VALIDATION on field timezone", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        name: "Maple House",
        timezone: "Mars/Olympus_Mons",
      }),
      "VALIDATION",
      "timezone",
    );
  });

  test("too-short name is VALIDATION on field name", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: " a ",
        timezone: TZ,
      }),
      "VALIDATION",
      "name",
    );
  });

  test("too-long name on update is VALIDATION on field name", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        name: "x".repeat(HOME_NAME_MAX + 1),
        timezone: TZ,
      }),
      "VALIDATION",
      "name",
    );
  });

  test("too-long address is VALIDATION on field address, on create and update", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const address = "x".repeat(HOME_ADDRESS_MAX + 1);
    await expectError(
      orgA.admin.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Oak House",
        timezone: TZ,
        address,
      }),
      "VALIDATION",
      "address",
    );
    await expectError(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
        name: "Maple House",
        timezone: TZ,
        address,
      }),
      "VALIDATION",
      "address",
    );
  });
});

describe("homes audit log", () => {
  test("create writes one row with the actor and new fields", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const homeId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });
    const rows = (await auditRows(t, orgA.orgId, "homes.create")).filter(
      (row) => row.docId === homeId,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      orgId: orgA.orgId,
      actorId: orgA.admin.memberId,
      action: "homes.create",
      table: "homes",
      docId: homeId,
      after: { name: "Oak House", timezone: TZ },
    });
    expect(rows[0].before).toBeUndefined();
  });

  test("update writes one row with before and after snapshots", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await orgA.admin.client.mutation(api.homes.update, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      name: "Maple Cottage",
      timezone: "America/New_York",
    });
    const rows = await auditRows(t, orgA.orgId, "homes.update");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "homes",
      docId: orgA.homeId,
      before: { name: "Maple House", timezone: TZ },
      after: { name: "Maple Cottage", timezone: "America/New_York" },
    });
  });

  test("archive writes one row", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const oak = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });
    await orgA.admin.client.mutation(api.homes.archive, {
      orgId: orgA.orgId,
      homeId: oak,
    });
    const rows = await auditRows(t, orgA.orgId, "homes.archive");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "homes",
      docId: oak,
      before: { name: "Oak House", timezone: TZ },
    });
  });

  test("rejected mutations write no audit rows", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.homes.create, {
        orgId: orgA.orgId,
        name: "Oak House",
        timezone: TZ,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.mutation(api.homes.archive, {
        orgId: orgA.orgId,
        homeId: orgA.homeId,
      }),
      "CONFLICT",
    );
    await expectCode(
      orgA.admin.client.mutation(api.homes.update, {
        orgId: orgA.orgId,
        homeId: orgB.homeId,
        name: "Hijacked",
        timezone: TZ,
      }),
      "NOT_FOUND",
    );
    // Only the seed's own homes.create row exists in each org.
    expect(await auditRows(t, orgA.orgId, "homes.create")).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "homes.archive")).toHaveLength(0);
    expect(await auditRows(t, orgA.orgId, "homes.update")).toHaveLength(0);
    expect(await auditRows(t, orgB.orgId, "homes.update")).toHaveLength(0);
  });
});

describe("orgs.create audit log", () => {
  test("writes exactly two rows: one for orgs, one for members", async () => {
    const t = newTest();
    const founder = await signIn(t, "Founder");
    await founder.client.mutation(api.orgs.create, {
      name: "Precious AFC",
      slug: "precious-afc",
    });
    const { orgId, memberId, rows } = await t.run(async (ctx) => {
      const org = await ctx.db
        .query("orgs")
        .withIndex("by_slug", (q) => q.eq("slug", "precious-afc"))
        .unique();
      const member = await ctx.db
        .query("members")
        .withIndex("by_orgId_and_userId", (q) =>
          q.eq("orgId", org!._id).eq("userId", founder.userId),
        )
        .unique();
      const rows = await ctx.db
        .query("auditLog")
        .withIndex("by_orgId", (q) => q.eq("orgId", org!._id))
        .take(10);
      return { orgId: org!._id, memberId: member!._id, rows };
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.action === "orgs.create")).toBe(true);
    expect(rows.every((r) => r.actorId === memberId)).toBe(true);
    const byTable = Object.fromEntries(rows.map((r) => [r.table, r]));
    expect(Object.keys(byTable).sort()).toEqual(["members", "orgs"]);
    expect(byTable.orgs).toMatchObject({
      docId: orgId,
      after: { name: "Precious AFC", slug: "precious-afc", status: "pending" },
    });
    expect(byTable.members).toMatchObject({
      docId: memberId,
      after: { role: "admin", status: "active" },
    });
  });
});
