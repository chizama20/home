import { v } from "convex/values";
import { adminMutation, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";

// Sets or clears a member's primary home. Admin-only: primary home is an
// admin assignment, not a staff preference. The member must be active; the
// home must be active and in this org.
export const setPrimaryHome = adminMutation({
  args: {
    memberId: v.id("members"),
    homeId: v.optional(v.id("homes")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const target = await getOwned(ctx, "members", args.memberId);
    if (target.status !== "active") {
      throw appError(
        "VALIDATION",
        "Cannot set a primary home for a deactivated member",
      );
    }
    if (args.homeId !== undefined) {
      const home = await getOwned(ctx, "homes", args.homeId);
      if (home.archivedAt !== undefined) {
        throw appError("VALIDATION", "That home is archived");
      }
    }
    await ctx.db.patch("members", target._id, { primaryHomeId: args.homeId });
    await writeAudit(ctx, {
      action: "members.setPrimaryHome",
      table: "members",
      docId: target._id,
      before: { primaryHomeId: target.primaryHomeId },
      after: { primaryHomeId: args.homeId },
    });
    return null;
  },
});
