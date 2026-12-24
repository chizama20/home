// requests.inbox's "Hours fixes" group (Step 8b): pending fixes oldest
// first in their own group, cut at 100 with `truncated`; the merged list
// is unchanged; staff are refused.
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { expectCode, newTest, seed } from "./test.helpers";

const HOUR = 60 * 60 * 1000;

describe("requests.inbox hoursFixes", () => {
  test("oldest first, 100 shown of 101 with truncated; pendingCount says more", async () => {
    const t = newTest();
    const { orgA, staffA } = await seed(t);
    const orgId = orgA.orgId;
    const now = Date.now();
    const ids: Id<"punchCorrections">[] = [];
    await t.run(async (ctx) => {
      for (let i = 0; i < 101; i++) {
        const clockInAt = now - (200 - i) * 24 * HOUR;
        const times = { clockInAt, clockOutAt: clockInAt + HOUR };
        const punchId = await ctx.db.insert("punches", {
          orgId,
          memberId: staffA.memberId,
          homeId: orgA.homeId,
          status: "closed",
          ...times,
          source: "clock",
          clockOutSource: "clock",
          edits: [],
        });
        ids.push(
          await ctx.db.insert("punchCorrections", {
            orgId,
            memberId: staffA.memberId,
            punchId,
            homeId: orgA.homeId,
            kind: "fix",
            status: "pending",
            punchBefore: times,
            requested: { ...times, clockInAt: clockInAt - 60 * 1000 },
            reason: "Badge reader was down",
          }),
        );
      }
    });
    const inbox = await orgA.admin.client.query(api.requests.inbox, { orgId, now });
    expect(inbox.hoursFixes.truncated).toBe(true);
    expect(inbox.hoursFixes.items.map((i) => i._id)).toEqual(ids.slice(0, 100));
    expect(inbox.hoursFixes.items[0]).toMatchObject({
      requesterName: "StaffA",
      active: true,
      homeName: "Maple House",
      reason: "Badge reader was down",
      scheduled: null,
    });
    expect(inbox.items).toEqual([]);
    expect(await orgA.admin.client.query(api.requests.pendingCount, { orgId })).toEqual({
      count: 100,
      more: true,
    });
    await expectCode(staffA.client.query(api.requests.inbox, { orgId, now }), "FORBIDDEN");
  });
});
