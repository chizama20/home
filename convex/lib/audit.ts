import type { Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type AuditAction =
  | "orgs.create"
  | "orgs.resubmit"
  | "orgs.setWeekStartDay"
  | "homes.create"
  | "homes.update"
  | "homes.archive"
  | "members.setPrimaryHome"
  | "members.setRole"
  | "members.deactivate"
  | "members.reactivate"
  | "invites.create"
  | "invites.resend"
  | "invites.revoke"
  | "invites.accept"
  | "shifts.create"
  | "shifts.update"
  | "shifts.remove"
  | "shifts.copyWeek"
  | "shifts.publishWeek"
  | "shiftRequests.claim"
  | "shiftRequests.drop"
  | "shiftRequests.cancel"
  | "shiftRequests.approve"
  | "shiftRequests.deny"
  | "shiftRequests.expire"
  | "availability.set"
  | "availability.removeUpcoming"
  | "timeOff.request"
  | "timeOff.cancel"
  | "timeOff.approve"
  | "timeOff.deny"
  | "timeOff.expire";

// The only writer of auditLog (PLAN.md §6). Rows are append-only: nothing
// patches, replaces or deletes them. Never pass passwords, tokens or token
// hashes in before/after.
// ctx needs only db plus the acting membership, so orgs.create can audit
// before a wrapper ctx exists. docId is tied to table by T.
export async function writeAudit<T extends TableNames>(
  ctx: Pick<MutationCtx, "db"> & {
    orgId: Id<"orgs">;
    member: { _id: Id<"members"> };
  },
  entry: {
    action: AuditAction;
    table: T;
    docId: Id<T>;
    before?: unknown;
    after?: unknown;
  },
): Promise<void> {
  await ctx.db.insert("auditLog", {
    orgId: ctx.orgId,
    actorId: ctx.member._id,
    action: entry.action,
    table: entry.table,
    docId: entry.docId,
    ...(entry.before === undefined ? {} : { before: entry.before }),
    ...(entry.after === undefined ? {} : { after: entry.after }),
  });
}
