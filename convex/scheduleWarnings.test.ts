// Step 7a: availability warnings. scheduleWarnings.assignmentCheck /
// pickerTags / weekMarkers, shifts.publishWeekPreview's warningCount, and
// shifts.create / update never refusing for availability.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { AvailabilityRange } from "./lib/availabilityRules";
import { zonedWallToUtc } from "./lib/localTime";
import { MAX_ROSTER } from "./lib/scheduleWarnings";
import { addStaff, expectCode, newTest, seed, type SeededMember, type Test } from "./test.helpers";

const TZ = "America/Detroit";

// Tue 2026-03-10, 11:00 AM in Detroit. The schedule week below is ahead.
const NOW = Date.parse("2026-03-10T15:00:00Z");

// A plain week (no DST): Sunday 2026-03-15 .. Saturday 2026-03-21.
const WEEK = "2026-03-15";
const SAT_BEFORE = "2026-03-14";
const MON = "2026-03-16";
const TUE = "2026-03-17";
const WED = "2026-03-18";
const THU = "2026-03-19";
const SAT = "2026-03-21";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function at(date: string, time: string): number {
  return zonedWallToUtc(date, time, TZ);
}

function r(weekday: number, startMin: number, endMin: number): AvailabilityRange {
  return { weekday, startMin, endMin, kind: "free" };
}

// Mondays 7:00 AM – 3:00 PM only.
const MONDAYS_7_TO_3 = [r(1, 420, 900)];

async function setup() {
  const t = newTest();
  const seeded = await seed(t);
  const { orgA, staffA } = seeded;
  await staffA.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: MONDAYS_7_TO_3 });
  const check = (memberId: Id<"members">, startsAt: number, endsAt: number) =>
    orgA.admin.client.query(api.scheduleWarnings.assignmentCheck, {
      orgId: orgA.orgId,
      memberId,
      startsAt,
      endsAt,
    });
  const add = (
    date: string,
    startTime: string,
    endTime: string,
    member?: SeededMember,
    homeId: Id<"homes"> = orgA.homeId,
  ) =>
    orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId,
      date,
      startTime,
      endTime,
      ...(member === undefined ? {} : { memberId: member.memberId }),
    });
  return { t, ...seeded, check, add };
}

describe("assignmentCheck", () => {
  const texts = (result: { warnings: { kind: string; text: string }[] }) =>
    result.warnings.map((w) => w.text);

  test("no availability saved: no warnings", async () => {
    const { orgA, check } = await setup();
    expect(await check(orgA.admin.memberId, at(MON, "06:00"), at(MON, "16:00"))).toEqual({ warnings: [] });
  });

  test("inside the free hours: none; outside: one warning per weekday, in words", async () => {
    const { staffA, check } = await setup();
    expect(await check(staffA.memberId, at(MON, "07:00"), at(MON, "15:00"))).toEqual({ warnings: [] });
    // Outside on both sides of Monday's hours: still one Monday warning.
    expect(await check(staffA.memberId, at(MON, "06:00"), at(MON, "16:00"))).toEqual({
      warnings: [{ kind: "outsideHours", text: "Outside StaffA's free hours. Mondays: 7:00 AM – 3:00 PM" }],
    });
    expect(texts(await check(staffA.memberId, at(TUE, "07:00"), at(TUE, "15:00")))).toEqual([
      "StaffA isn't free on Tuesdays",
    ]);
    // Mon 2 PM → Tue 2 AM: outside Monday's hours after 3 PM and all of Tuesday's part.
    expect(texts(await check(staffA.memberId, at(MON, "14:00"), at(TUE, "02:00")))).toEqual([
      "Outside StaffA's free hours. Mondays: 7:00 AM – 3:00 PM",
      "StaffA isn't free on Tuesdays",
    ]);
  });

  test("an overnight shift names only the day the outside hours fall on", async () => {
    const { t, orgA, check } = await setup();
    const jane = await addStaff(t, orgA.orgId, "Jane");
    // Thursday all day, Friday 9–5.
    await jane.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [r(4, 0, 1440), r(5, 540, 1020)],
    });
    expect(texts(await check(jane.memberId, at(THU, "23:00"), at("2026-03-20", "07:00")))).toEqual([
      "Outside Jane's free hours. Fridays: 9:00 AM – 5:00 PM",
    ]);
  });

  test("an upcoming version already answers for dates on or after it (no cron)", async () => {
    const { orgA, staffA, check } = await setup();
    // From Tue 2026-03-17: Tuesdays only.
    await staffA.client.mutation(api.availability.set, {
      orgId: orgA.orgId,
      ranges: [r(2, 420, 900)],
      startsOn: TUE,
    });
    expect(texts(await check(staffA.memberId, at(MON, "08:00"), at(MON, "14:00")))).toEqual([]);
    expect(texts(await check(staffA.memberId, at(TUE, "08:00"), at(TUE, "14:00")))).toEqual([]);
    expect(texts(await check(staffA.memberId, at("2026-03-23", "08:00"), at("2026-03-23", "14:00")))).toEqual([
      "StaffA isn't free on Mondays",
    ]);
  });

  test("a deactivated member's availability is ignored; reactivated, it counts again", async () => {
    const { orgA, staffA, check } = await setup();
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: staffA.memberId });
    expect(await check(staffA.memberId, at(TUE, "07:00"), at(TUE, "15:00"))).toEqual({ warnings: [] });
    await orgA.admin.client.mutation(api.members.reactivate, { orgId: orgA.orgId, memberId: staffA.memberId });
    expect(texts(await check(staffA.memberId, at(TUE, "07:00"), at(TUE, "15:00")))).toHaveLength(1);
  });

  test("access: staff FORBIDDEN, another org's member NOT_FOUND, bad window VALIDATION", async () => {
    const { orgA, orgB, staffA, check } = await setup();
    await expectCode(
      staffA.client.query(api.scheduleWarnings.assignmentCheck, {
        orgId: orgA.orgId,
        memberId: staffA.memberId,
        startsAt: at(MON, "06:00"),
        endsAt: at(MON, "16:00"),
      }),
      "FORBIDDEN",
    );
    await expectCode(
      orgB.admin.client.query(api.scheduleWarnings.assignmentCheck, {
        orgId: orgB.orgId,
        memberId: staffA.memberId,
        startsAt: at(MON, "06:00"),
        endsAt: at(MON, "16:00"),
      }),
      "NOT_FOUND",
    );
    await expectCode(check(staffA.memberId, at(MON, "16:00"), at(MON, "16:00")), "VALIDATION");
    await expectCode(check(staffA.memberId, at(MON, "16:00"), at("2026-03-22", "16:00")), "VALIDATION");
  });
});

describe("shifts.create / update never refuse for availability", () => {
  test("assigning outside free hours saves (\"Assign anyway\")", async () => {
    const { t, orgA, staffA, add } = await setup();
    const shiftId = await add(TUE, "07:00", "15:00", staffA);
    await orgA.admin.client.mutation(api.shifts.update, {
      orgId: orgA.orgId,
      shiftId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: WED,
      startTime: "22:00",
      endTime: "06:00",
    });
    const shift = await t.run(async (ctx) => ctx.db.get("shifts", shiftId));
    expect(shift).toMatchObject({ memberId: staffA.memberId, startsAt: at(WED, "22:00") });
  });
});

describe("pickerTags", () => {
  test("tags only active members of this org who aren't free then", async () => {
    const { t, orgA, orgB, staffA } = await setup();
    await addStaff(t, orgA.orgId, "Bea"); // no availability
    const carl = await addStaff(t, orgA.orgId, "Carl"); // free Tuesdays
    await carl.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [r(2, 0, 1440)] });
    const dee = await addStaff(t, orgA.orgId, "Dee"); // not free, but deactivated
    await dee.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [] });
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: dee.memberId });
    const otherOrg = await addStaff(t, orgB.orgId, "Olga");
    await otherOrg.client.mutation(api.availability.set, { orgId: orgB.orgId, ranges: [] });

    const tags = await orgA.admin.client.query(api.scheduleWarnings.pickerTags, {
      orgId: orgA.orgId,
      startsAt: at(TUE, "07:00"),
      endsAt: at(TUE, "15:00"),
    });
    expect(tags).toEqual({ members: [{ memberId: staffA.memberId, outsideHours: true, timeOff: null }], truncated: false });

    await expectCode(
      staffA.client.query(api.scheduleWarnings.pickerTags, {
        orgId: orgA.orgId,
        startsAt: at(TUE, "07:00"),
        endsAt: at(TUE, "15:00"),
      }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.query(api.scheduleWarnings.pickerTags, {
        orgId: orgA.orgId,
        startsAt: at(TUE, "15:00"),
        endsAt: at(TUE, "07:00"),
      }),
      "VALIDATION",
    );
  });
});

describe("weekMarkers", () => {
  test("free time per member for the week and the chips outside free hours", async () => {
    const { t, orgA, staffA, add } = await setup();
    const bea = await addStaff(t, orgA.orgId, "Bea"); // no availability
    const dee = await addStaff(t, orgA.orgId, "Dee");
    await dee.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [] });
    await orgA.admin.client.mutation(api.members.deactivate, { orgId: orgA.orgId, memberId: dee.memberId });
    const oakId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Oak House",
      timezone: TZ,
    });

    // Continuing into the week from Saturday night: Saturdays aren't free.
    const continuing = await add(SAT_BEFORE, "22:00", "06:00", staffA);
    await add(MON, "08:00", "14:00", staffA); // inside
    const outside = await add(TUE, "08:00", "14:00", staffA);
    await add(WED, "08:00", "14:00"); // open
    await add(THU, "08:00", "14:00", bea); // no availability
    await add(THU, "08:00", "14:00", staffA, oakId); // another home

    const markers = await orgA.admin.client.query(api.scheduleWarnings.weekMarkers, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: WED,
    });
    expect(markers).toEqual({
      weekStartDate: WEEK,
      timezone: TZ,
      // Every active member, in roster order; the deactivated Dee is left out.
      members: [
        { memberId: orgA.admin.memberId, free: null, timeOff: [] },
        {
          memberId: staffA.memberId,
          free: [{ startsAt: at(MON, "07:00"), endsAt: at(MON, "15:00") }],
          timeOff: [],
        },
        { memberId: bea.memberId, free: null, timeOff: [] },
      ],
      outsideHoursShiftIds: [continuing, outside],
      approvedTimeOffShiftIds: [],
      truncated: false,
    });
  });

  test("a DST week: free time is real instants (Sun 1–4 AM on 2026-11-01 is 4 hours)", async () => {
    const { t, orgA } = await setup();
    const sam = await addStaff(t, orgA.orgId, "Sam");
    await sam.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: [r(0, 60, 240)] });
    const markers = await orgA.admin.client.query(api.scheduleWarnings.weekMarkers, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: "2026-11-03",
    });
    expect(markers.weekStartDate).toBe("2026-11-01");
    const free = markers.members.find((m) => m.memberId === sam.memberId)?.free;
    // 1 AM is its first occurrence (EDT); 4 AM is EST, after the repeat.
    expect(free).toEqual([{ startsAt: at("2026-11-01", "01:00"), endsAt: at("2026-11-01", "04:00") }]);
    expect(free![0].endsAt - free![0].startsAt).toBe(4 * 60 * 60 * 1000);
  });

  test("a member whose availability is in another zone shows in this home's instants", async () => {
    const { t, orgA, add } = await setup();
    const lakeId = await orgA.admin.client.mutation(api.homes.create, {
      orgId: orgA.orgId,
      name: "Lake House",
      timezone: "America/Chicago",
    });
    const cy = await addStaff(t, orgA.orgId, "Cy");
    await orgA.admin.client.mutation(api.members.setPrimaryHome, {
      orgId: orgA.orgId,
      memberId: cy.memberId,
      homeId: lakeId,
    });
    // Mondays 7 AM – 3 PM Chicago = 8 AM – 4 PM Detroit.
    await cy.client.mutation(api.availability.set, { orgId: orgA.orgId, ranges: MONDAYS_7_TO_3 });
    await add(MON, "08:00", "16:00", cy); // inside, in Detroit terms
    const early = await add(TUE, "07:00", "08:00", cy);
    const markers = await orgA.admin.client.query(api.scheduleWarnings.weekMarkers, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: WED,
    });
    expect(markers.members.find((m) => m.memberId === cy.memberId)?.free).toEqual([
      { startsAt: at(MON, "08:00"), endsAt: at(MON, "16:00") },
    ]);
    expect(markers.outsideHoursShiftIds).toEqual([early]);
  });

  test("access: staff FORBIDDEN, another org's home NOT_FOUND, bad date VALIDATION", async () => {
    const { orgA, orgB, staffA } = await setup();
    await expectCode(
      staffA.client.query(api.scheduleWarnings.weekMarkers, { orgId: orgA.orgId, homeId: orgA.homeId, date: WED }),
      "FORBIDDEN",
    );
    await expectCode(
      orgA.admin.client.query(api.scheduleWarnings.weekMarkers, { orgId: orgA.orgId, homeId: orgB.homeId, date: WED }),
      "NOT_FOUND",
    );
    await expectCode(
      orgA.admin.client.query(api.scheduleWarnings.weekMarkers, { orgId: orgA.orgId, homeId: orgA.homeId, date: "soon" }),
      "VALIDATION",
    );
  });
});

describe("publishWeekPreview warningCount", () => {
  test("counts publishable assigned drafts outside free hours, including ones running past the week", async () => {
    const { t, orgA, staffA, add } = await setup();
    const bea = await addStaff(t, orgA.orgId, "Bea");
    await add(MON, "08:00", "14:00", staffA); // inside
    await add(TUE, "08:00", "14:00", staffA); // outside
    await add(SAT, "22:00", "06:00", staffA); // outside, ends next week
    await add(WED, "08:00", "14:00"); // open
    await add(WED, "08:00", "14:00", bea); // no availability
    const published = await add(THU, "08:00", "14:00", staffA); // outside, already published
    await t.run(async (ctx) => ctx.db.patch("shifts", published, { status: "published" }));

    const preview = await orgA.admin.client.query(api.shifts.publishWeekPreview, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: WEEK,
      now: NOW,
    });
    expect(preview).toMatchObject({ draftCount: 5, warningCount: 2 });
  });

  test("no availability saved anywhere: 0", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    await orgA.admin.client.mutation(api.shifts.create, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      memberId: staffA.memberId,
      date: TUE,
      startTime: "07:00",
      endTime: "15:00",
    });
    const preview = await orgA.admin.client.query(api.shifts.publishWeekPreview, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: WEEK,
      now: NOW,
    });
    expect(preview.warningCount).toBe(0);
  });
});

describe("bounded org-wide reads", () => {
  // Inserts `count` active staff members, each not free at all.
  async function addNotFreeStaff(t: Test, orgId: Id<"orgs">, count: number) {
    await t.run(async (ctx) => {
      for (let i = 0; i < count; i++) {
        const userId = await ctx.db.insert("users", { name: `Bulk ${i}` });
        const memberId = await ctx.db.insert("members", { orgId, userId, role: "staff", status: "active" });
        await ctx.db.insert("availability", {
          orgId,
          memberId,
          timezone: TZ,
          versions: [{ effectiveFrom: "2026-01-01", ranges: [] }],
          updatedBy: memberId,
          updatedAt: NOW,
        });
      }
    });
  }

  test(`past ${MAX_ROSTER} members, the reads stop at the cap and say truncated`, async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await addNotFreeStaff(t, orgA.orgId, MAX_ROSTER + 1);
    const tags = await orgA.admin.client.query(api.scheduleWarnings.pickerTags, {
      orgId: orgA.orgId,
      startsAt: at(TUE, "07:00"),
      endsAt: at(TUE, "15:00"),
    });
    expect(tags.truncated).toBe(true);
    expect(tags.members.length).toBeLessThanOrEqual(MAX_ROSTER);
    const markers = await orgA.admin.client.query(api.scheduleWarnings.weekMarkers, {
      orgId: orgA.orgId,
      homeId: orgA.homeId,
      date: WED,
    });
    expect(markers.truncated).toBe(true);
    expect(markers.members.length).toBeLessThanOrEqual(MAX_ROSTER);
  });
});
