// Step 7a: lib/memberZone.ts (docs/step-7-phase0-domain-model.md §1.1).
import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { createPendingOrg, expectCode, newTest, seed, type Test } from "../test.helpers";
import { findMemberZone, memberZone } from "./memberZone";

async function zoneOf(t: Test, memberId: Id<"members">) {
  return await t.run(async (ctx) => {
    const member = await ctx.db.get("members", memberId);
    return await findMemberZone(ctx, member!);
  });
}

describe("memberZone", () => {
  test("the primary home's zone when it is active", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const chicagoId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Lake House",
      timezone: "America/Chicago",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: chicagoId,
    });
    expect(await zoneOf(t, staffA.memberId)).toBe("America/Chicago");
  });

  test("no primary home: the org's oldest active home", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Lake House",
      timezone: "America/Chicago",
    });
    // The seeded Detroit home is older.
    expect(await zoneOf(t, staffA.memberId)).toBe("America/Detroit");
  });

  test("an archived primary home falls back to the oldest active home", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const phoenixId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Desert House",
      timezone: "America/Phoenix",
    });
    await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Lake House",
      timezone: "America/Chicago",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: phoenixId,
    });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: phoenixId });
    expect(await zoneOf(t, staffA.memberId)).toBe("America/Detroit");
  });

  test("no active home: null, and memberZone throws CONFLICT", async () => {
    const t = newTest();
    const { admin } = await createPendingOrg(t, "C");
    expect(await zoneOf(t, admin.memberId)).toBeNull();
    await expectCode(
      t.run(async (ctx) => {
        const member = await ctx.db.get("members", admin.memberId);
        return await memberZone(ctx, member!);
      }),
      "CONFLICT",
    );
  });
});
