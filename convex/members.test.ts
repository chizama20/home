import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  addStaff,
  auditRows,
  expectCode,
  expectError,
  newTest,
  seed,
  type Test,
} from "./test.helpers";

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
  test("an archived home is VALIDATION on field primaryHomeId", async () => {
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
    await expectError(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: oak,
      }),
      "VALIDATION",
      "primaryHomeId",
    );
  });

  test("a deactivated member is CONFLICT", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("members", staffA.memberId, { status: "deactivated" });
    });
    await expectError(
      orgA.admin.client.mutation(api.members.setPrimaryHome, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        homeId: orgA.homeId,
      }),
      "CONFLICT",
      undefined,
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

  test("an unchanged home writes no row, set or unset", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const args = { orgId: orgA.orgId, memberId: staffA.memberId };
    // Clearing an already unset home.
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      ...args,
      homeId: undefined,
    });
    expect(await auditRows(t, orgA.orgId, "members.setPrimaryHome")).toHaveLength(0);

    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      ...args,
      homeId: orgA.homeId,
    });
    // Setting the same home again.
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      ...args,
      homeId: orgA.homeId,
    });
    expect(await auditRows(t, orgA.orgId, "members.setPrimaryHome")).toHaveLength(1);
    expect(await primaryHomeOf(t, staffA.memberId)).toBe(orgA.homeId);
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

// ---------------------------------------------------------------------------
// Step 5.2 team management: list, setRole, deactivate, reactivate.

// A second active admin in the org, inserted directly.
async function addAdmin(t: Test, orgId: Id<"orgs">, name: string) {
  const staff = await addStaff(t, orgId, name);
  await t.run(async (ctx) => {
    await ctx.db.patch("members", staff.memberId, { role: "admin" });
  });
  return staff;
}

async function memberRow(t: Test, memberId: Id<"members">) {
  const member = await t.run(async (ctx) => ctx.db.get("members", memberId));
  return member!;
}

async function activeAdminCount(t: Test, orgId: Id<"orgs">) {
  const admins = await t.run(async (ctx) =>
    ctx.db
      .query("members")
      .withIndex("by_orgId_and_role_and_status", (q) =>
        q.eq("orgId", orgId).eq("role", "admin").eq("status", "active"),
      )
      .take(10),
  );
  return admins.length;
}

// Inserts a pending invite directly (the email path is covered in
// invites.test.ts; reactivate only reads and revokes rows).
async function insertPendingInvite(
  t: Test,
  orgId: Id<"orgs">,
  invitedBy: Id<"members">,
  email: string,
) {
  return await t.run(async (ctx) =>
    ctx.db.insert("invites", {
      orgId,
      email,
      role: "staff",
      status: "pending",
      tokenHash: `hash-${orgId}-${email}`,
      expiresAt: Date.now() + 60_000,
      invitedBy,
      lastSentAt: Date.now(),
      sendCount: 1,
    }),
  );
}

async function deactivate(t: Test, memberId: Id<"members">) {
  await t.run(async (ctx) => {
    await ctx.db.patch("members", memberId, { status: "deactivated" });
  });
}

describe("members.list", () => {
  test("active tab: exact shape, isSelf, primary home, sorted by name, own org only", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    const { members, truncated } = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "active",
    });
    expect(truncated).toBe(false);
    expect(members).toEqual([
      {
        _id: orgA.admin.memberId,
        name: "AdminA",
        email: "admina@example.com",
        role: "admin",
        status: "active",
        primaryHome: null,
        isSelf: true,
        credentials: null,
        signerTitle: "Administrator",
      },
      {
        _id: staffA.memberId,
        name: "StaffA",
        email: "staffa@example.com",
        role: "staff",
        status: "active",
        primaryHome: { _id: orgA.homeId, name: "Maple House", archived: false },
        isSelf: false,
        credentials: null,
        signerTitle: "DCW",
      },
    ]);
  });

  test("filters by status", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    const active = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "active",
    });
    expect(active.members.map((m) => m._id)).toEqual([orgA.admin.memberId]);
    const ended = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "deactivated",
    });
    expect(ended.members.map((m) => [m._id, m.status])).toEqual([
      [staffA.memberId, "deactivated"],
    ]);
  });

  test("an archived primary home is flagged archived", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const oak = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Detroit",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: oak,
    });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: oak });
    const { members } = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "active",
    });
    expect(members.find((m) => m._id === staffA.memberId)!.primaryHome).toEqual({
      _id: oak,
      name: "Oak House",
      archived: true,
    });
  });

  test("name and email are null when the user doc is gone", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.delete("users", staffA.userId);
    });
    const { members } = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "active",
    });
    expect(members.find((m) => m._id === staffA.memberId)).toMatchObject({
      name: null,
      email: null,
    });
  });

  test("caps at 500 with truncated", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const insertDeactivated = (count: number) =>
      t.run(async (ctx) => {
        for (let i = 0; i < count; i++) {
          const userId = await ctx.db.insert("users", { name: `User ${i}` });
          await ctx.db.insert("members", {
            orgId: orgA.orgId,
            userId,
            role: "staff",
            status: "deactivated",
          });
        }
      });
    await insertDeactivated(500);
    const exact = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "deactivated",
    });
    expect(exact.members).toHaveLength(500);
    expect(exact.truncated).toBe(false);

    await insertDeactivated(1);
    const over = await orgA.admin.client.query(api.members.list, {
      orgId: orgA.orgId,
      status: "deactivated",
    });
    expect(over.members).toHaveLength(500);
    expect(over.truncated).toBe(true);
  });

  test("staff is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.query(api.members.list, { orgId: orgA.orgId, status: "active" }),
      "FORBIDDEN",
    );
  });

  test("another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.query(api.members.list, { orgId: orgB.orgId, status: "active" }),
      "FORBIDDEN",
    );
  });
});

describe("members.setRole", () => {
  test("promotes staff to admin and audits before/after", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      role: "admin",
    });
    expect((await memberRow(t, staffA.memberId)).role).toBe("admin");
    const rows = await auditRows(t, orgA.orgId, "members.setRole");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "members",
      docId: staffA.memberId,
      before: { role: "staff" },
      after: { role: "admin" },
    });
  });

  test("the last admin can't demote themselves", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        role: "staff",
      }),
      "CONFLICT",
      undefined,
    );
    expect((await memberRow(t, orgA.admin.memberId)).role).toBe("admin");
    expect(await auditRows(t, orgA.orgId, "members.setRole")).toHaveLength(0);
  });

  // The Team page shows this text; keep it a full sentence with the fix.
  test("the last-admin CONFLICT carries the full message", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expect(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        role: "staff",
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        (err as { data?: { message?: string } }).data?.message ===
        "An organization needs at least one admin. Make someone else an admin first.",
    );
  });

  test("a deactivated second admin doesn't count", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await deactivate(t, second.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        role: "staff",
      }),
      "CONFLICT",
    );
  });

  test("with two admins, an admin can demote themselves", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await addAdmin(t, orgA.orgId, "Second");
    await orgA.admin.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
      role: "staff",
    });
    expect((await memberRow(t, orgA.admin.memberId)).role).toBe("staff");
    // Now staff: admin functions are refused at once.
    await expectCode(
      orgA.admin.client.query(api.members.list, { orgId: orgA.orgId, status: "active" }),
      "FORBIDDEN",
    );
  });

  test("with two admins, either can demote the other, then the survivor is protected", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await second.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
      role: "staff",
    });
    await expectCode(
      second.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: second.memberId,
        role: "staff",
      }),
      "CONFLICT",
    );
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);
  });

  test("an unchanged role writes nothing", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      role: "staff",
    });
    // The last admin "setting" admin is a no-op, not a last-admin CONFLICT.
    await orgA.admin.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
      role: "admin",
    });
    expect(await auditRows(t, orgA.orgId, "members.setRole")).toHaveLength(0);
  });

  test("a deactivated member is CONFLICT", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await deactivate(t, staffA.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        role: "admin",
      }),
      "CONFLICT",
    );
    expect((await memberRow(t, staffA.memberId)).role).toBe("staff");
  });

  test("staff can't promote themselves (FORBIDDEN)", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        role: "admin",
      }),
      "FORBIDDEN",
    );
    expect((await memberRow(t, staffA.memberId)).role).toBe("staff");
  });

  test("a deactivated admin is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await deactivate(t, second.memberId);
    await expectCode(
      second.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        role: "admin",
      }),
      "FORBIDDEN",
    );
  });

  test("another org's member is NOT_FOUND; another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgB.admin.memberId,
        role: "staff",
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgB.orgId,
        memberId: orgB.admin.memberId,
        role: "staff",
      }),
      "FORBIDDEN",
    );
    expect((await memberRow(t, orgB.admin.memberId)).role).toBe("admin");
    expect(await auditRows(t, orgB.orgId, "members.setRole")).toHaveLength(0);
  });
});

describe("members.deactivate", () => {
  test("staff loses access immediately; role and home kept; audited", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    // Works before.
    await staffA.client.query(api.homes.list, { orgId: orgA.orgId });

    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });

    await expectCode(staffA.client.query(api.homes.list, { orgId: orgA.orgId }), "FORBIDDEN");
    expect(await memberRow(t, staffA.memberId)).toMatchObject({
      role: "staff",
      status: "deactivated",
      primaryHomeId: orgA.homeId,
    });
    const rows = await auditRows(t, orgA.orgId, "members.deactivate");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "members",
      docId: staffA.memberId,
      before: { role: "staff", status: "active" },
      after: { role: "staff", status: "deactivated" },
    });
  });

  test("the last admin can't deactivate themselves", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await expectError(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
      }),
      "CONFLICT",
      undefined,
    );
    expect((await memberRow(t, orgA.admin.memberId)).status).toBe("active");
    expect(await auditRows(t, orgA.orgId, "members.deactivate")).toHaveLength(0);
  });

  test("with two admins, an admin can deactivate themselves and is locked out", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await second.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: second.memberId,
    });
    await expectCode(second.client.query(api.homes.list, { orgId: orgA.orgId }), "FORBIDDEN");
    // The remaining admin is now the last one.
    await expectCode(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
      }),
      "CONFLICT",
    );
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);
  });

  test("with two admins, either can deactivate the other", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await second.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
    });
    expect((await memberRow(t, orgA.admin.memberId)).status).toBe("deactivated");
  });

  test("an already deactivated member is CONFLICT", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await deactivate(t, staffA.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
      "CONFLICT",
    );
  });

  test("staff is FORBIDDEN, even on themselves", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      staffA.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staffA.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
      "FORBIDDEN",
    );
  });

  test("another org's member is NOT_FOUND; another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: orgB.admin.memberId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgB.orgId,
        memberId: orgB.admin.memberId,
      }),
      "FORBIDDEN",
    );
    expect((await memberRow(t, orgB.admin.memberId)).status).toBe("active");
  });
});

describe("members.reactivate", () => {
  test("restores role and primary home in place, regains access, audited", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await t.run(async (ctx) => {
      await ctx.db.patch("members", second.memberId, {
        status: "deactivated",
        primaryHomeId: orgA.homeId,
      });
    });

    await orgA.admin.client.mutation(api.members.reactivate, {
      orgId: orgA.orgId,
      memberId: second.memberId,
    });

    const rows = await t.run(async (ctx) =>
      ctx.db
        .query("members")
        .withIndex("by_orgId_and_userId", (q) =>
          q.eq("orgId", orgA.orgId).eq("userId", second.userId),
        )
        .take(10),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      _id: second.memberId,
      role: "admin",
      status: "active",
      primaryHomeId: orgA.homeId,
    });
    // Admin access is back.
    await second.client.query(api.members.list, { orgId: orgA.orgId, status: "active" });

    const audit = await auditRows(t, orgA.orgId, "members.reactivate");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "members",
      docId: second.memberId,
      before: { role: "admin", status: "deactivated", primaryHomeId: orgA.homeId },
      after: { role: "admin", status: "active", primaryHomeId: orgA.homeId },
    });
  });

  test("clears a primary home archived since deactivation", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const oak = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: "America/Detroit",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: oak,
    });
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    await orgA.admin.client.mutation(api.homes.archive, { orgId: orgA.orgId, homeId: oak });

    await orgA.admin.client.mutation(api.members.reactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });

    const member = await memberRow(t, staffA.memberId);
    expect(member.status).toBe("active");
    expect(member.primaryHomeId).toBeUndefined();
    const [row] = await auditRows(t, orgA.orgId, "members.reactivate");
    expect(row.before).toMatchObject({ primaryHomeId: oak });
    expect((row.after as Record<string, unknown>).primaryHomeId).toBeUndefined();
  });

  test("revokes this email's pending invites in this org only, audited with the admin as actor", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    // Stored email differs in case: matching uses the normalized form.
    await t.run(async (ctx) => {
      await ctx.db.patch("users", staffA.userId, { email: " StaffA@Example.com " });
    });
    await deactivate(t, staffA.memberId);
    const mine = await insertPendingInvite(t, orgA.orgId, orgA.admin.memberId, "staffa@example.com");
    const otherEmail = await insertPendingInvite(t, orgA.orgId, orgA.admin.memberId, "else@example.com");
    const otherOrg = await insertPendingInvite(t, orgB.orgId, orgB.admin.memberId, "staffa@example.com");

    await orgA.admin.client.mutation(api.members.reactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });

    const [a, b, c] = await t.run(async (ctx) =>
      Promise.all([
        ctx.db.get("invites", mine),
        ctx.db.get("invites", otherEmail),
        ctx.db.get("invites", otherOrg),
      ]),
    );
    expect(a).toMatchObject({ status: "revoked", revokedBy: orgA.admin.memberId });
    expect(b!.status).toBe("pending");
    expect(c!.status).toBe("pending");

    const revokes = await auditRows(t, orgA.orgId, "invites.revoke");
    expect(revokes).toHaveLength(1);
    expect(revokes[0]).toMatchObject({
      actorId: orgA.admin.memberId,
      table: "invites",
      docId: mine,
      before: { status: "pending" },
      after: {
        status: "revoked",
        revokedBy: orgA.admin.memberId,
        reactivatedMemberId: staffA.memberId,
      },
    });
    expect(await auditRows(t, orgB.orgId, "invites.revoke")).toHaveLength(0);
  });

  test("with no pending invite, writes no invites.revoke row", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await deactivate(t, staffA.memberId);
    await orgA.admin.client.mutation(api.members.reactivate, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    expect(await auditRows(t, orgA.orgId, "members.reactivate")).toHaveLength(1);
    expect(await auditRows(t, orgA.orgId, "invites.revoke")).toHaveLength(0);
  });

  test("an active member is CONFLICT", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await expectCode(
      orgA.admin.client.mutation(api.members.reactivate, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
      "CONFLICT",
    );
    expect(await auditRows(t, orgA.orgId, "members.reactivate")).toHaveLength(0);
  });

  test("staff is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const other = await addStaff(t, orgA.orgId, "Other");
    await deactivate(t, other.memberId);
    await expectCode(
      staffA.client.mutation(api.members.reactivate, {
        orgId: orgA.orgId,
        memberId: other.memberId,
      }),
      "FORBIDDEN",
    );
    expect((await memberRow(t, other.memberId)).status).toBe("deactivated");
  });

  test("a deactivated member can't reactivate themselves", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    await deactivate(t, second.memberId);
    await expectCode(
      second.client.mutation(api.members.reactivate, {
        orgId: orgA.orgId,
        memberId: second.memberId,
      }),
      "FORBIDDEN",
    );
  });

  test("another org's member is NOT_FOUND; another org's orgId is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB } = await seed(t);
    const bStaff = await addStaff(t, orgB.orgId, "StaffB");
    await deactivate(t, bStaff.memberId);
    await expectCode(
      orgA.admin.client.mutation(api.members.reactivate, {
        orgId: orgA.orgId,
        memberId: bStaff.memberId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgA.admin.client.mutation(api.members.reactivate, {
        orgId: orgB.orgId,
        memberId: bStaff.memberId,
      }),
      "FORBIDDEN",
    );
    expect((await memberRow(t, bStaff.memberId)).status).toBe("deactivated");
  });
});

// convex-test runs top-level mutations one at a time, so these tests fire
// both calls together but prove only the serial outcome. In production the
// same guarantee comes from OCC: see the comment on assertNotLastAdmin in
// members.ts.
describe("last-admin protection: mutual removal (serial; OCC argument in members.ts)", () => {
  const cases = [
    ["setRole", "setRole"],
    ["deactivate", "deactivate"],
    ["setRole", "deactivate"],
  ] as const;

  test.each(cases)("two admins %s / %s each other: exactly one succeeds, one active admin left", async (first, second) => {
    const t = newTest();
    const { orgA } = await seed(t);
    const other = await addAdmin(t, orgA.orgId, "Second");
    const call = (
      kind: "setRole" | "deactivate",
      client: typeof other.client,
      memberId: Id<"members">,
    ) =>
      kind === "setRole"
        ? client.mutation(api.members.setRole, { orgId: orgA.orgId, memberId, role: "staff" })
        : client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId });

    const results = await Promise.allSettled([
      call(first, orgA.admin.client, other.memberId),
      call(second, other.client, orgA.admin.memberId),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    // CONFLICT (last admin) or FORBIDDEN (the caller already lost admin);
    // either way the second change was refused.
    expect(["CONFLICT", "FORBIDDEN"]).toContain(
      (rejected.reason as { data?: { code?: string } }).data?.code,
    );
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);
  });

  test("two admins each removing themselves: the second gets CONFLICT, one active admin left", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const other = await addAdmin(t, orgA.orgId, "Second");
    const results = await Promise.allSettled([
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        role: "staff",
      }),
      other.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: other.memberId,
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((rejected.reason as { data?: { code?: string } }).data?.code).toBe("CONFLICT");
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);
  });
});

// The guard reads at most two rows of [orgId, "admin", "active"]. A third
// admin sits outside that window; removing it must still be allowed while
// two remain, and the guard must still stop the last one.
describe("last-admin protection: three admins (take(2) window)", () => {
  test("remove the newest admin, then one at a time until the last gets CONFLICT", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    const second = await addAdmin(t, orgA.orgId, "Second");
    const third = await addAdmin(t, orgA.orgId, "Third");

    // Third is newest: not among the first two index rows the guard reads.
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: third.memberId,
    });
    expect(await activeAdminCount(t, orgA.orgId)).toBe(2);

    await orgA.admin.client.mutation(api.members.setRole, {
      orgId: orgA.orgId,
      memberId: second.memberId,
      role: "staff",
    });
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);

    await expectError(
      orgA.admin.client.mutation(api.members.deactivate, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
      }),
      "CONFLICT",
      undefined,
    );
    await expectCode(
      orgA.admin.client.mutation(api.members.setRole, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
        role: "staff",
      }),
      "CONFLICT",
    );
    expect(await activeAdminCount(t, orgA.orgId)).toBe(1);
  });

  test("with three admins, the oldest (inside the window) can remove themselves", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await addAdmin(t, orgA.orgId, "Second");
    await addAdmin(t, orgA.orgId, "Third");
    await orgA.admin.client.mutation(api.members.deactivate, {
      orgId: orgA.orgId,
      memberId: orgA.admin.memberId,
    });
    expect(await activeAdminCount(t, orgA.orgId)).toBe(2);
  });
});
