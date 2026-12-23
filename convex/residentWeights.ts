// Monthly weights (Step 10b, docs/step-10-phase0-domain-model.md §3.5,
// §5.4, R 400.691(1)(g)). Admins only. The monthly due state is computed at
// read time (residents.details / complianceInputs + lib/residentCompliance).
// Audit rows hold ids only, never a weight or a date (§10).
import { v } from "convex/values";
import { adminMutation, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { localDateString } from "./lib/localTime";
import { valueOf } from "./lib/residentAccess";
import { cleanPounds, validateMeasuredOn } from "./lib/residentDocumentRules";

// Records a current resident's weight: 50.0–700.0 lb (rounded to 0.1), on a
// date between their first move-in and today at their home.
export const add = adminMutation({
  args: { residentId: v.id("residents"), measuredOn: v.string(), pounds: v.number() },
  returns: v.object({ weightId: v.id("residentWeights") }),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    if (resident.status !== "current") throw appError("CONFLICT", "Only current residents can be weighed.");
    const home = await getOwned(ctx, "homes", resident.homeId);
    const first = await ctx.db
      .query("residentStays")
      .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", resident._id))
      .first();
    if (first === null) {
      // Unreachable while every resident has stay 1.
      throw appError("CONFLICT", "This resident's stay record is inconsistent. Contact support.");
    }
    const measuredOn = valueOf(
      validateMeasuredOn(args.measuredOn, first.admittedOn, localDateString(Date.now(), home.timezone)),
    );
    const pounds = valueOf(cleanPounds(args.pounds));
    const weightId = await ctx.db.insert("residentWeights", {
      orgId: ctx.orgId,
      residentId: resident._id,
      measuredOn,
      pounds,
      recordedBy: ctx.member._id,
    });
    await writeAudit(ctx, {
      action: "residentWeights.add",
      table: "residentWeights",
      docId: weightId,
      after: { residentId: resident._id, weightId },
    });
    return { weightId };
  },
});

// A mistyped weight is voided, not edited.
export const voidWeight = adminMutation({
  args: { weightId: v.id("residentWeights") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const weight = await getOwned(ctx, "residentWeights", args.weightId);
    if (weight.voidedAt !== undefined) throw appError("CONFLICT", "This weight was already removed.");
    await ctx.db.patch("residentWeights", weight._id, { voidedAt: Date.now(), voidedBy: ctx.member._id });
    await writeAudit(ctx, {
      action: "residentWeights.void",
      table: "residentWeights",
      docId: weight._id,
      after: { residentId: weight.residentId, weightId: weight._id },
    });
    return null;
  },
});
