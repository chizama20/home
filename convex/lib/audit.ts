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
  | "timeOff.expire"
  | "punches.clockIn"
  | "punches.clockOut"
  | "punches.reportLeftAt"
  | "punches.flagMissedClockOut"
  | "punches.setClockOut"
  | "punches.confirm"
  | "punches.edit"
  | "punches.add"
  | "punches.void"
  | "punchCorrections.request"
  | "punchCorrections.cancel"
  | "punchCorrections.approve"
  | "punchCorrections.deny"
  | "punchCorrections.close"
  // Timesheets (Step 9a). Never a reopen note: hasNote instead.
  | "payroll.setPayPeriod"
  | "timesheets.approve"
  | "timesheets.reopen"
  | "timesheets.markDidntWork"
  | "timesheets.undoDidntWork"
  | "timesheets.export"
  // Residents (Step 10a). before/after hold ids, field names (`changed`)
  // and statuses only, never a resident's data (§10).
  | "residents.create"
  | "residents.updateFaceSheet"
  | "residents.updateDetails"
  | "residents.moveOut"
  | "residents.moveIn"
  | "residents.moveToHome"
  | "residents.markEnteredInError"
  | "residentContacts.add"
  | "residentContacts.update"
  | "residentContacts.remove"
  // Step 10b: document type, reason and ids only; never weights or dates.
  | "residentDocuments.create"
  | "residentDocuments.void"
  | "residentDocuments.setStaffCanView"
  | "residentWeights.add"
  | "residentWeights.void"
  // Sub-step F (shared with Steps 11 and 12). Settings rows: changed keys
  // always, values only for enums, booleans and numbers (lib/settings.ts).
  | "agencySettings.materialize"
  | "agencySettings.save"
  | "agencySettings.applyPreset"
  | "agencySettings.resetToPreset"
  | "members.setCredentials"
  | "homes.updateFacility"
  // Daily notes set-up (Step 11a). Settings rows as above; plan rows hold
  // ids, statuses, form key@version and counts, never goals, descriptions,
  // codes, minutes or names (docs/step-11-phase0-domain-model.md §4.7).
  | "noteSettings.materialize"
  | "noteSettings.save"
  | "noteSettings.applyPreset"
  | "noteSettings.resetToPreset"
  | "noteSettings.saveHome"
  | "servicePlans.create"
  | "servicePlans.withdraw"
  | "servicePlans.confirm"
  | "servicePlans.stopNotes"
  | "servicePlans.upgradeForm";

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
