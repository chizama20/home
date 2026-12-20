import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type {
  orgReviewStateValidator,
  platformAuditActionValidator,
} from "./validators";

export type PlatformAuditAction = Infer<typeof platformAuditActionValidator>;
export type OrgReviewState = Infer<typeof orgReviewStateValidator>;

// The only writer of platformAuditLog. Rows are append-only: nothing
// patches, replaces or deletes them.
export async function writePlatformAudit(
  ctx: Pick<MutationCtx, "db"> & { platformAdmin: { _id: Id<"platformAdmins"> } },
  entry: {
    orgId: Id<"orgs">;
    action: PlatformAuditAction;
    before: OrgReviewState;
    after: OrgReviewState;
  },
): Promise<void> {
  await ctx.db.insert("platformAuditLog", {
    orgId: entry.orgId,
    actorId: ctx.platformAdmin._id,
    action: entry.action,
    before: entry.before,
    after: entry.after,
  });
}
