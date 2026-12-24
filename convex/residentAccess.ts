// Who viewed resident data (Step 10a, docs/step-10-phase0-domain-model.md
// §5.5). Admins only. Reading the log is not itself logged.
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import type { DocumentType } from "./lib/residentDocumentRules";
import { adminQuery, getOwned } from "./lib/access";
import { memberName, nameOfMember } from "./lib/members";
import { checkPageSize, requireResidentGrant } from "./lib/residentAccess";
import { listName } from "./lib/residentRules";
import { accessKindValidator, documentTypeValidator } from "./lib/residentValidators";
import { memberRoleValidator } from "./lib/validators";

// The document's type on a document_view / document_download row, else null.
async function documentTypeOf(ctx: QueryCtx, row: Doc<"residentAccessLog">): Promise<DocumentType | null> {
  return row.documentId === undefined ? null : ((await ctx.db.get("residentDocuments", row.documentId))?.type ?? null);
}

// "Recent access" on a profile, newest first; documentType for the document
// kinds ("Downloaded the care agreement"). Profile grant.
export const forResident = adminQuery({
  args: { residentId: v.id("residents"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      accessId: v.id("residentAccessLog"),
      at: v.number(),
      memberName: v.union(v.string(), v.null()),
      role: v.union(memberRoleValidator, v.null()),
      kind: accessKindValidator,
      documentType: v.union(documentTypeValidator, v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    checkPageSize(args.paginationOpts.numItems);
    const resident = await getOwned(ctx, "residents", args.residentId);
    await requireResidentGrant(ctx, resident._id);
    const result = await ctx.db
      .query("residentAccessLog")
      .withIndex("by_residentId", (q) => q.eq("residentId", resident._id))
      .order("desc")
      .paginate(args.paginationOpts);
    const page = [];
    for (const row of result.page) {
      const member = await ctx.db.get("members", row.memberId);
      page.push({
        accessId: row._id,
        at: row._creationTime,
        memberName: member === null ? null : await nameOfMember(ctx, member),
        role: member?.role ?? null,
        kind: row.kind,
        documentType: await documentTypeOf(ctx, row),
      });
    }
    return { ...result, page };
  },
});

// The org-wide log, newest first, optionally one person's; documentType for
// the document kinds. A named
// exception to the view grant (§7.2 invariant 1): resident names next to who
// looked, no face-sheet data, admins only.
export const forOrg = adminQuery({
  args: { paginationOpts: paginationOptsValidator, memberId: v.optional(v.id("members")) },
  returns: paginationResultValidator(
    v.object({
      accessId: v.id("residentAccessLog"),
      at: v.number(),
      memberName: v.union(v.string(), v.null()),
      kind: accessKindValidator,
      documentType: v.union(documentTypeValidator, v.null()),
      residentName: v.union(v.string(), v.null()),
      homeName: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    checkPageSize(args.paginationOpts.numItems);
    // getOwned: another org's member is NOT_FOUND, never an empty log.
    const member = args.memberId === undefined ? null : await getOwned(ctx, "members", args.memberId);
    const query =
      member === null
        ? ctx.db.query("residentAccessLog").withIndex("by_orgId", (q) => q.eq("orgId", ctx.orgId))
        : ctx.db.query("residentAccessLog").withIndex("by_memberId", (q) => q.eq("memberId", member._id));
    const result = await query.order("desc").paginate(args.paginationOpts);
    const page = [];
    for (const row of result.page) {
      const resident = row.residentId === undefined ? null : await ctx.db.get("residents", row.residentId);
      const home = row.homeId === undefined ? null : await ctx.db.get("homes", row.homeId);
      page.push({
        accessId: row._id,
        at: row._creationTime,
        memberName: await memberName(ctx, row.memberId),
        kind: row.kind,
        documentType: await documentTypeOf(ctx, row),
        residentName: resident === null ? null : listName(resident),
        homeName: home?.name ?? null,
      });
    }
    return { ...result, page };
  },
});
