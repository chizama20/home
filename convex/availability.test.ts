// Step 7a: availability.mine / ofMember / set / removeUpcoming.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { AvailabilityRange } from "./lib/availabilityRules";
import {
  addStaff,
  auditRows,
  createPendingOrg,
  expectCode,
  expectError,
  newTest,
  seed,
  type Test,
} from "./test.helpers";

// Tue 2026-03-10, 11:00 AM in Detroit (EDT).
const NOW = Date.parse("2026-03-10T15:00:00Z");
const TODAY = "2026-03-10";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function r(weekday: number, startMin: number, endMin: number): AvailabilityRange {
  return { weekday, startMin, endMin, kind: "free" };
}

const WEEKDAYS_7_TO_3 = [1, 2, 3, 4, 5].map((d) => r(d, 420, 900));

async function availabilityRows(t: Test, memberId: Id<"members">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("availability")
      .withIndex("by_memberId", (q) => q.eq("memberId", memberId))
      .take(10),
  );
}

describe("access", () => {
  test("staff set and read their own; ranges are stored sorted; one audit row", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const unsorted = [r(5, 420, 900), r(1, 900, 1260), r(1, 420, 660)];
    expect(
      await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: unsorted }),
    ).toEqual({ effectiveFrom: TODAY, timezone: "America/Detroit" });

    const sorted = [r(1, 420, 660), r(1, 900, 1260), r(5, 420, 900)];
    expect(await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).toEqual({
      availability: {
        timezone: "America/Detroit",
        versions: [{ effectiveFrom: TODAY, ranges: sorted }],
      },
      saveTimezone: "America/Detroit",
    });
    const rows = await availabilityRows(t, staffA.memberId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orgId: orgA.orgId, updatedBy: staffA.memberId });

    const audit = await auditRows(t, orgA.orgId, "availability.set");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: staffA.memberId, table: "availability" });
    expect(audit[0].before).toBeUndefined();
    expect(audit[0].after).toEqual({
      memberId: staffA.memberId,
      timezone: "America/Detroit",
      versions: [{ effectiveFrom: TODAY, ranges: sorted }],
    });

    // Passing their own id is the same as omitting it.
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      ranges: WEEKDAYS_7_TO_3,
    });
    expect(await availabilityRows(t, staffA.memberId)).toHaveLength(1);
  });

  test("mine with nothing saved: availability null (free at all times)", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    expect(await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).toEqual({
      availability: null,
      saveTimezone: "America/Detroit",
    });
  });

  test("staff can't see or set anyone else's: NOT_FOUND / FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const bea = await addStaff(t, orgA.orgId, "Bea");
    await expectCode(
      staffA.client.mutation(api.availability.set, {
        orgId: orgA.orgId,
        memberId: bea.memberId,
        ranges: WEEKDAYS_7_TO_3,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      staffA.client.mutation(api.availability.removeUpcoming, {
        orgId: orgA.orgId,
        memberId: orgA.admin.memberId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      staffA.client.query(api.availability.ofMember, { orgId: orgA.orgId, memberId: bea.memberId }),
      "FORBIDDEN",
    );
    expect(await availabilityRows(t, bea.memberId)).toHaveLength(0);
  });

  test("admins set and read a staff member's; the audit actor is the admin", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      ranges: WEEKDAYS_7_TO_3,
    });
    expect(
      await orgA.admin.client.query(api.availability.ofMember, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
    ).toEqual({
      name: "StaffA",
      availability: {
        timezone: "America/Detroit",
        versions: [{ effectiveFrom: TODAY, ranges: WEEKDAYS_7_TO_3 }],
      },
      saveTimezone: "America/Detroit",
    });
    expect((await availabilityRows(t, staffA.memberId))[0].updatedBy).toBe(orgA.admin.memberId);
    expect((await auditRows(t, orgA.orgId, "availability.set"))[0].actorId).toBe(orgA.admin.memberId);
  });

  test("cross-org: another org's member is NOT_FOUND; another org's id is FORBIDDEN", async () => {
    const t = newTest();
    const { orgA, orgB, staffA } = await seed(t);
    await expectCode(
      orgB.admin.client.mutation(api.availability.set, {
        orgId: orgB.orgId,
        memberId: staffA.memberId,
        ranges: WEEKDAYS_7_TO_3,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.query(api.availability.ofMember, {
        orgId: orgB.orgId,
        memberId: staffA.memberId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.availability.removeUpcoming, {
        orgId: orgB.orgId,
        memberId: staffA.memberId,
      }),
      "NOT_FOUND",
    );
    await expectCode(
      orgB.admin.client.mutation(api.availability.set, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        ranges: WEEKDAYS_7_TO_3,
      }),
      "FORBIDDEN",
    );
    await expectCode(orgB.admin.client.query(api.availability.mine, { orgId: orgA.orgId }), "FORBIDDEN");
    expect(await availabilityRows(t, staffA.memberId)).toHaveLength(0);
  });

  test("a deactivated member: CONFLICT to edit, their document kept and viewable; reactivated, editable again", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: staffA.memberId });

    await expectError(
      orgA.admin.client.mutation(api.availability.set, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        ranges: [],
      }),
      "CONFLICT",
      undefined,
    );
    await expectCode(
      orgA.admin.client.mutation(api.availability.removeUpcoming, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
      }),
      "CONFLICT",
    );
    await expectCode(staffA.client.query(api.availability.mine, { orgId: orgA.orgId }), "FORBIDDEN");
    const viewed = await orgA.admin.client.query(api.availability.ofMember, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
    });
    expect(viewed.availability?.versions[0].ranges).toEqual(WEEKDAYS_7_TO_3);

    await orgA.admin.client.mutation(api.members.reactivate, { orgId: orgA.orgId, memberId: staffA.memberId });
    const mine = await staffA.client.query(api.availability.mine, { orgId: orgA.orgId });
    expect(mine.availability?.versions[0].ranges).toEqual(WEEKDAYS_7_TO_3);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [] });
  });
});

describe("validation", () => {
  test("bad ranges: VALIDATION on ranges with the rule's sentence", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const set = (ranges: AvailabilityRange[]) =>
      staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges });
    await expectError(set([r(1, 420, 720), r(1, 660, 900)]), "VALIDATION", "ranges");
    await expectError(set([r(1, 425, 900)]), "VALIDATION", "ranges");
    await expectError(set([r(1, 0, 1500)]), "VALIDATION", "ranges");
    await expectError(set([r(1, 60, 120), r(1, 180, 240), r(1, 300, 360), r(1, 420, 480)]), "VALIDATION", "ranges");
    await expectError(set([r(9, 60, 120)]), "VALIDATION", "ranges");
    expect(await availabilityRows(t, staffA.memberId)).toHaveLength(0);
  });

  test("startsOn: a real date, today or later, within a year", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const set = (startsOn: string) =>
      staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [], startsOn });
    await expectError(set("2026-02-30"), "VALIDATION", "startsOn");
    await expectError(set("next week"), "VALIDATION", "startsOn");
    await expectError(set("2026-03-09"), "VALIDATION", "startsOn");
    await expectError(set("2027-03-11"), "VALIDATION", "startsOn");
    expect(await set("2027-03-10")).toMatchObject({ effectiveFrom: "2027-03-10" });
  });

  test("no active home in the org: CONFLICT \"Add a home first\"", async () => {
    const t = newTest();
    const { orgId, admin } = await createPendingOrg(t, "C");
    await t.run(async (ctx) => ctx.db.patch("orgs", orgId, { status: "approved" }));
    const err = await admin.client
      .mutation(api.availability.set, { orgId, ranges: WEEKDAYS_7_TO_3 })
      .catch((e: { data: unknown }) => e.data);
    expect(err).toEqual({ code: "CONFLICT", message: "Add a home first" });
    expect(await admin.client.query(api.availability.mine, { orgId })).toEqual({
      availability: null,
      saveTimezone: null,
    });
  });
});

describe("versions", () => {
  test("Starts on creates an upcoming version, a second replaces it, now keeps it, remove drops it", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const set = (ranges: AvailabilityRange[], startsOn?: string) =>
      staffA.client.mutation(api.availability.set, {
        orgId: orgA.orgId,
        ranges,
        ...(startsOn === undefined ? {} : { startsOn }),
      });
    const versions = async () =>
      (await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).availability?.versions;
    const now = [r(1, 420, 900)];
    const later = [r(2, 420, 900)];
    const later2 = [r(3, 420, 900)];

    await set(now);
    expect(await set(later, "2026-04-06")).toMatchObject({ effectiveFrom: "2026-04-06" });
    expect(await versions()).toEqual([
      { effectiveFrom: TODAY, ranges: now },
      { effectiveFrom: "2026-04-06", ranges: later },
    ]);
    await set(later2, "2026-04-13");
    expect(await versions()).toEqual([
      { effectiveFrom: TODAY, ranges: now },
      { effectiveFrom: "2026-04-13", ranges: later2 },
    ]);
    // startsOn today is "now": the current is replaced, the upcoming kept.
    await set(later, TODAY);
    expect(await versions()).toEqual([
      { effectiveFrom: TODAY, ranges: later },
      { effectiveFrom: "2026-04-13", ranges: later2 },
    ]);

    await staffA.client.mutation(api.availability.removeUpcoming, { orgId: orgA.orgId });
    expect(await versions()).toEqual([{ effectiveFrom: TODAY, ranges: later }]);
    await expectError(
      staffA.client.mutation(api.availability.removeUpcoming, { orgId: orgA.orgId }),
      "CONFLICT",
      undefined,
    );
    expect(await auditRows(t, orgA.orgId, "availability.set")).toHaveLength(4);
    const removed = await auditRows(t, orgA.orgId, "availability.removeUpcoming");
    expect(removed).toHaveLength(1);
    expect(removed[0].before).toEqual({
      timezone: "America/Detroit",
      versions: [
        { effectiveFrom: TODAY, ranges: later },
        { effectiveFrom: "2026-04-13", ranges: later2 },
      ],
    });
  });

  test("the upcoming version takes over on its date with no cron; the next save drops the old one", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [r(1, 420, 900)] });
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [r(2, 420, 900)],
      startsOn: "2026-03-16",
    });

    // Time passes the upcoming date with no write at all.
    vi.setSystemTime(Date.parse("2026-03-20T15:00:00Z"));
    expect(
      (await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).availability?.versions,
    ).toHaveLength(2);
    // Its date has arrived, so it is no longer "upcoming".
    await expectCode(
      staffA.client.mutation(api.availability.removeUpcoming, { orgId: orgA.orgId }),
      "CONFLICT",
    );
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [r(4, 420, 900)],
      startsOn: "2026-04-01",
    });
    expect(
      (await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).availability?.versions,
    ).toEqual([
      { effectiveFrom: "2026-03-16", ranges: [r(2, 420, 900)] },
      { effectiveFrom: "2026-04-01", ranges: [r(4, 420, 900)] },
    ]);
  });

  test("removing the only (upcoming) version deletes the document: free at all times again", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [],
      startsOn: "2026-04-01",
    });
    await staffA.client.mutation(api.availability.removeUpcoming, { orgId: orgA.orgId });
    expect(await availabilityRows(t, staffA.memberId)).toHaveLength(0);
    expect((await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).availability).toBeNull();
    const removed = await auditRows(t, orgA.orgId, "availability.removeUpcoming");
    expect(removed[0].after).toEqual({ memberId: staffA.memberId, removed: true });
  });

  test("saving the same thing again writes nothing", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    expect(await auditRows(t, orgA.orgId, "availability.set")).toHaveLength(1);
  });

  test("the same save 10 days later keeps the current version: no write, no audit row", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    const before = (await availabilityRows(t, staffA.memberId))[0];
    vi.setSystemTime(NOW + 10 * 24 * 60 * 60 * 1000);
    expect(
      await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 }),
    ).toEqual({ effectiveFrom: TODAY, timezone: "America/Detroit" });
    expect(await auditRows(t, orgA.orgId, "availability.set")).toHaveLength(1);
    const after = (await availabilityRows(t, staffA.memberId))[0];
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(after.versions[0].effectiveFrom).toBe(TODAY);
  });

  test("the same ranges after a zone change still write: the re-stamp alone", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    const lakeId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Lake House",
      timezone: "America/Chicago",
    });
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: lakeId,
    });
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: WEEKDAYS_7_TO_3 });
    expect(await auditRows(t, orgA.orgId, "availability.set")).toHaveLength(2);
    expect((await availabilityRows(t, staffA.memberId))[0]).toMatchObject({
      timezone: "America/Chicago",
      versions: [{ effectiveFrom: TODAY, ranges: WEEKDAYS_7_TO_3 }],
    });
  });

  test("a save after a primary-home zone change re-stamps the zone for both versions", async () => {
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
    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [r(1, 420, 900)] });
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [r(2, 420, 900)],
      startsOn: "2026-04-01",
    });
    expect((await availabilityRows(t, staffA.memberId))[0].timezone).toBe("America/Chicago");

    // Moved to the Detroit home: the document keeps its zone until a save.
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: staffA.memberId,
      homeId: orgA.homeId,
    });
    expect(await staffA.client.query(api.availability.mine, { orgId: orgA.orgId })).toMatchObject({
      availability: { timezone: "America/Chicago" },
      saveTimezone: "America/Detroit",
    });

    await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [r(1, 480, 960)] });
    const doc = (await availabilityRows(t, staffA.memberId))[0];
    expect(doc.timezone).toBe("America/Detroit");
    // Wall minutes kept as entered; the upcoming version moves zones too.
    expect(doc.versions).toEqual([
      { effectiveFrom: TODAY, ranges: [r(1, 480, 960)] },
      { effectiveFrom: "2026-04-01", ranges: [r(2, 420, 900)] },
    ]);
  });
});
