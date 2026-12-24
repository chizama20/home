/// <reference types="vite/client" />
import { expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { expectError, newTest, seed, type Test } from "../test.helpers";
import { ADMIN_TITLE, defaultSignerTitle, makeSignature, SIGNATURE_NAME_MAX, STAFF_TITLE } from "./signatures";

const sign = (t: Test, orgId: Id<"orgs">, memberId: Id<"members">, input: Parameters<typeof makeSignature>[1]) =>
  t.run(async (ctx) => {
    const member = await ctx.db.get("members", memberId);
    if (member === null) throw new Error("no member");
    return await makeSignature({ ...ctx, orgId, member }, input);
  });

test("defaultSignerTitle: credentials, else DCW for staff and Administrator for admins", () => {
  expect(defaultSignerTitle({ role: "staff" })).toBe(STAFF_TITLE);
  expect(defaultSignerTitle({ role: "admin" })).toBe(ADMIN_TITLE);
  expect(defaultSignerTitle({ role: "admin", credentials: "RN" })).toBe("RN");
});

test("makeSignature: server time, the display name now, the default or typed title", async () => {
  const t = newTest();
  const { orgA, staffA } = await seed(t);
  const before = Date.now();
  const staff = await sign(t, orgA.orgId, staffA.memberId, { method: "tap_confirm" });
  expect(staff).toMatchObject({ memberId: staffA.memberId, title: "DCW", method: "tap_confirm" });
  expect(staff.at).toBeGreaterThanOrEqual(before);
  expect(staff.at).toBeLessThanOrEqual(Date.now());
  expect(staff.name.length).toBeGreaterThan(0);
  const admin = await sign(t, orgA.orgId, orgA.admin.memberId, { title: "  Licensee Designee ", method: "typed_name" });
  expect(admin).toMatchObject({ title: "Licensee Designee", method: "typed_name" });
  expect((await sign(t, orgA.orgId, orgA.admin.memberId, { title: " ", method: "tap_confirm" })).title).toBe("Administrator");
});

test("makeSignature: a title over 60 is VALIDATION; a long name is cut; no name is VALIDATION", async () => {
  const t = newTest();
  const { orgA, staffA } = await seed(t);
  await expectError(sign(t, orgA.orgId, staffA.memberId, { title: "x".repeat(61), method: "tap_confirm" }), "VALIDATION", "title");
  const userId = await t.run(async (ctx) => (await ctx.db.get("members", staffA.memberId))!.userId);
  await t.run(async (ctx) => ctx.db.patch("users", userId, { name: "N".repeat(100) }));
  expect((await sign(t, orgA.orgId, staffA.memberId, { method: "tap_confirm" })).name).toHaveLength(SIGNATURE_NAME_MAX);
  await t.run(async (ctx) => ctx.db.patch("users", userId, { name: undefined }));
  await expectError(sign(t, orgA.orgId, staffA.memberId, { method: "tap_confirm" }), "VALIDATION", "name");
});
