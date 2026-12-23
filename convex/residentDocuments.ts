// Resident documents (Step 10b, docs/step-10-phase0-domain-model.md §3.4,
// §4.2, §5.3). Admins only. Files are uploaded through a Convex upload URL
// and served only by POST /resident-files (convex/http.ts): no function here
// or anywhere returns a storageId or a storage URL. Audit rows hold ids,
// the document type and reasons, never titles or dates (§10).
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { adminMutation, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError, rateLimitedError } from "./lib/errors";
import { localDateString } from "./lib/localTime";
import { rateLimiter } from "./lib/rateLimits";
import { valueOf } from "./lib/residentAccess";
import {
  checkUpload,
  cleanTitle,
  defaultStaffCanView,
  MAX_DOCUMENTS,
  validateCompletedOn,
} from "./lib/residentDocumentRules";
import { documentTypeValidator, voidReasonValidator } from "./lib/residentValidators";

type AdminCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

// An upload must be recorded within this long of reaching storage.
const UPLOAD_MAX_AGE_MS = 60 * 60 * 1000;

// A resident documents can be added to: anyone but an entered-in-error record.
async function getDocumentableResident(ctx: AdminCtx, residentId: Id<"residents">): Promise<Doc<"residents">> {
  const resident = await getOwned(ctx, "residents", residentId);
  if (resident.status === "entered_in_error") throw appError("CONFLICT", "This record was entered in error.");
  return resident;
}

// An active (not voided) document of the org.
async function getActiveDocument(ctx: AdminCtx, documentId: Id<"residentDocuments">): Promise<Doc<"residentDocuments">> {
  const document = await getOwned(ctx, "residentDocuments", documentId);
  if (document.voidedAt !== undefined) throw appError("CONFLICT", "This document was already removed.");
  return document;
}

// Step 1 of an upload: a short-lived URL the browser POSTs the file to.
// Rate limited per member (residentUpload, 60 an hour).
export const generateUploadUrl = adminMutation({
  args: { residentId: v.id("residents") },
  returns: v.object({ uploadUrl: v.string() }),
  handler: async (ctx, args) => {
    await getDocumentableResident(ctx, args.residentId);
    const { ok, retryAfter } = await rateLimiter.limit(ctx, "residentUpload", { key: ctx.member._id });
    if (!ok) throw rateLimitedError("Too many uploads. Try again later.", retryAfter);
    return { uploadUrl: await ctx.storage.generateUploadUrl() };
  },
});

// Step 3: records the uploaded file as a document. A file that is too
// large, of the wrong type, or uploaded over an hour ago is refused
// (VALIDATION, field "file"); the refused blob is left for the daily
// orphan cleanup, because a throwing mutation rolls back its own
// ctx.storage.delete. `replaces` makes this a newer version of an active
// document of the same resident and type ("newer": the old one stays) or
// its correction ("wrongFile": the old one is voided wrong_file; the type
// may change); either way staffCanView is inherited and the argument is
// ignored. Otherwise staffCanView defaults per type (dnrOrder only).
export const create = adminMutation({
  args: {
    residentId: v.id("residents"),
    storageId: v.id("_storage"),
    type: documentTypeValidator,
    completedOn: v.string(),
    title: v.optional(v.string()),
    staffCanView: v.optional(v.boolean()),
    replaces: v.optional(
      v.object({
        documentId: v.id("residentDocuments"),
        how: v.union(v.literal("newer"), v.literal("wrongFile")),
      }),
    ),
  },
  returns: v.object({ documentId: v.id("residentDocuments") }),
  handler: async (ctx, args) => {
    const resident = await getDocumentableResident(ctx, args.residentId);
    const file = await ctx.db.system.get("_storage", args.storageId);
    // Fresh uploads only: a storage id isn't bound to an org or member, so
    // an old one can't be replayed (PLAN §12: an upload HTTP action binds
    // them before a second org signs up).
    if (file === null || file._creationTime < Date.now() - UPLOAD_MAX_AGE_MS) {
      throw appError("VALIDATION", "Upload the file again", "file");
    }
    const contentType = valueOf(checkUpload(file));
    const duplicate = await ctx.db
      .query("residentDocuments")
      .withIndex("by_storageId", (q) => q.eq("storageId", args.storageId))
      .first();
    if (duplicate !== null) throw appError("CONFLICT", "This file was already added.");

    const home = await getOwned(ctx, "homes", resident.homeId);
    const completedOn = valueOf(
      validateCompletedOn(args.completedOn, resident.dob, localDateString(Date.now(), home.timezone)),
    );
    const title = valueOf(cleanTitle(args.type, args.title));
    const existing = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_type_and_voidedAt_and_completedOn", (q) => q.eq("residentId", resident._id))
      .take(MAX_DOCUMENTS);
    if (existing.length >= MAX_DOCUMENTS) {
      throw appError("CONFLICT", "This resident has too many documents. Contact support.");
    }

    let staffCanView = args.staffCanView ?? defaultStaffCanView(args.type);
    let replaced: Doc<"residentDocuments"> | null = null;
    if (args.replaces !== undefined) {
      replaced = await getActiveDocument(ctx, args.replaces.documentId);
      if (replaced.residentId !== resident._id) throw appError("NOT_FOUND", "Not found");
      if (args.replaces.how === "newer" && replaced.type !== args.type) {
        throw appError("VALIDATION", "A newer version must be the same type", "documentType");
      }
      staffCanView = replaced.staffCanView;
    }

    const documentId = await ctx.db.insert("residentDocuments", {
      orgId: ctx.orgId,
      residentId: resident._id,
      homeId: resident.homeId,
      type: args.type,
      completedOn,
      storageId: args.storageId,
      contentType,
      size: file.size,
      staffCanView,
      uploadedBy: ctx.member._id,
      ...(title === undefined ? {} : { title }),
      ...(replaced === null ? {} : { replacesId: replaced._id }),
    });
    if (replaced !== null && args.replaces?.how === "wrongFile") {
      await ctx.db.patch("residentDocuments", replaced._id, {
        voidedAt: Date.now(),
        voidedBy: ctx.member._id,
        voidReason: "wrong_file",
      });
      await writeAudit(ctx, {
        action: "residentDocuments.void",
        table: "residentDocuments",
        docId: replaced._id,
        after: { residentId: resident._id, documentId: replaced._id, type: replaced.type, reason: "wrong_file" },
      });
    }
    await writeAudit(ctx, {
      action: "residentDocuments.create",
      table: "residentDocuments",
      docId: documentId,
      after: {
        residentId: resident._id,
        documentId,
        type: args.type,
        ...(replaced === null ? {} : { replacesId: replaced._id }),
      },
    });
    return { documentId };
  },
});

// "Remove": voids the document with a reason. Hidden from lists and staff;
// the file is kept (nothing is deleted while the org is a customer).
export const voidDocument = adminMutation({
  args: { documentId: v.id("residentDocuments"), reason: voidReasonValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    const document = await getActiveDocument(ctx, args.documentId);
    await ctx.db.patch("residentDocuments", document._id, {
      voidedAt: Date.now(),
      voidedBy: ctx.member._id,
      voidReason: args.reason,
    });
    await writeAudit(ctx, {
      action: "residentDocuments.void",
      table: "residentDocuments",
      docId: document._id,
      after: { residentId: document.residentId, documentId: document._id, type: document.type, reason: args.reason },
    });
    return null;
  },
});

// "Staff can view" on or off for an active document. No change → no write.
export const setStaffCanView = adminMutation({
  args: { documentId: v.id("residentDocuments"), staffCanView: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const document = await getActiveDocument(ctx, args.documentId);
    if (document.staffCanView === args.staffCanView) return null;
    await ctx.db.patch("residentDocuments", document._id, { staffCanView: args.staffCanView });
    await writeAudit(ctx, {
      action: "residentDocuments.setStaffCanView",
      table: "residentDocuments",
      docId: document._id,
      before: { staffCanView: document.staffCanView },
      after: { residentId: document.residentId, documentId: document._id, type: document.type, staffCanView: args.staffCanView },
    });
    return null;
  },
});
