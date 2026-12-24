// Serving and cleaning up resident files (Step 10b,
// docs/step-10-phase0-domain-model.md §5.3, §11.15). Internal only:
// `authorize` is called by POST /resident-files (convex/http.ts) with the
// caller's identity, and `cleanupOrphanUploads` by the daily cron.
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
// Raw builders: the org id arrives in an HTTP body, so the org wrappers
// can't apply (authorize runs requireMember itself), and the cleanup is a
// cron job with no caller.
// eslint-disable-next-line no-restricted-imports
import { internalMutation, type MutationCtx } from "./_generated/server";
import { requireMember } from "./lib/access";
import type { AppErrorCode } from "./lib/errors";
import { rateLimiter } from "./lib/rateLimits";
import { getVisibleResident, logAccess } from "./lib/residentAccess";
import { documentFilename } from "./lib/residentDocumentRules";
import { documentContentTypeValidator } from "./lib/residentValidators";

// Spends one fetch from the member's view or download bucket and from the
// org backstop (lib/rateLimits.ts). False when either is out. The org is
// checked first without spending, so a refused fetch costs neither bucket
// (authorize returns a refusal instead of throwing, so nothing rolls back).
async function spendFileLimits(
  ctx: MutationCtx,
  orgId: Id<"orgs">,
  memberId: Id<"members">,
  disposition: "inline" | "attachment",
): Promise<boolean> {
  if (!(await rateLimiter.check(ctx, "residentFileOrg", { key: orgId })).ok) return false;
  const memberLimit = disposition === "inline" ? "residentFileView" : "residentFileDownload";
  if (!(await rateLimiter.limit(ctx, memberLimit, { key: memberId })).ok) return false;
  await rateLimiter.limit(ctx, "residentFileOrg", { key: orgId });
  return true;
}

// Error codes → HTTP statuses, never detail. FORBIDDEN, NOT_FOUND and
// ORG_INACTIVE are all 404, so membership and existence can't be probed.
const STATUS: Partial<Record<AppErrorCode, 401 | 404 | 429>> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 404,
  NOT_FOUND: 404,
  ORG_INACTIVE: 404,
  RATE_LIMITED: 429,
};

const refusedValidator = v.object({ ok: v.literal(false), status: v.union(v.literal(401), v.literal(404), v.literal(429)) });

type Refused = Infer<typeof refusedValidator>;
const notFound: Refused = { ok: false, status: 404 };

// Authorizes one file fetch and writes its access row (document_view or
// document_download) before any byte leaves. Admins: any active document
// of the org, viewed or downloaded. Staff: view only (downloads are
// admin-only), staffCanView documents of current residents at active
// homes; anything else is the same 404 as a missing document, with no
// access row and no rate-limit token.
// Ids arrive as strings from the HTTP body and are normalized here.
export const authorize = internalMutation({
  args: {
    orgId: v.string(),
    documentId: v.string(),
    disposition: v.union(v.literal("inline"), v.literal("attachment")),
  },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      storageId: v.id("_storage"),
      contentType: documentContentTypeValidator,
      filename: v.string(),
    }),
    refusedValidator,
  ),
  handler: async (ctx, args) => {
    const orgId = ctx.db.normalizeId("orgs", args.orgId);
    const documentId = ctx.db.normalizeId("residentDocuments", args.documentId);
    if (orgId === null || documentId === null) return notFound;
    try {
      const { member } = await requireMember(ctx, orgId);
      const orgCtx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> } = { ...ctx, orgId, member };
      const document = await ctx.db.get("residentDocuments", documentId);
      if (document === null || document.orgId !== orgId || document.voidedAt !== undefined) return notFound;
      if (member.role !== "admin" && (!document.staffCanView || args.disposition === "attachment")) return notFound;
      const { resident } = await getVisibleResident(orgCtx, document.residentId);
      if (!(await spendFileLimits(ctx, orgId, member._id, args.disposition))) {
        return { ok: false as const, status: 429 as const };
      }
      await logAccess(orgCtx, {
        kind: args.disposition === "inline" ? "document_view" : "document_download",
        homeId: resident.homeId,
        residentId: resident._id,
        documentId: document._id,
      });
      return {
        ok: true as const,
        storageId: document.storageId,
        contentType: document.contentType,
        filename: documentFilename(document.type, document.completedOn, document.contentType),
      };
    } catch (error) {
      const code = error instanceof ConvexError ? (error.data as { code?: AppErrorCode }).code : undefined;
      const status = code === undefined ? undefined : STATUS[code];
      if (status === undefined) throw error;
      return { ok: false as const, status };
    }
  },
});

// Uploads with no document after this long were abandoned (or refused by
// residentDocuments.create); younger ones may still be on their way to
// create.
const ORPHAN_MIN_AGE_MS = 2 * 60 * 60 * 1000;
// The daily run looks back this far, so every file gets two chances.
const ORPHAN_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const ORPHAN_BATCH = 200;

// Deletes stored files 2–48 hours old that no residentDocuments row points
// to. Resident documents are the only feature that stores files today; any
// future one must add its table to this check, or its files get deleted.
// Pages through the window with a cursor, continuing itself while there is
// more (the window is fixed by the first run).
export const cleanupOrphanUploads = internalMutation({
  args: {
    window: v.optional(v.object({ after: v.number(), until: v.number(), cursor: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const after = args.window?.after ?? now - ORPHAN_MAX_AGE_MS;
    const until = args.window?.until ?? now - ORPHAN_MIN_AGE_MS;
    const page = await ctx.db.system
      .query("_storage")
      .withIndex("by_creation_time", (q) => q.gt("_creationTime", after).lt("_creationTime", until))
      .paginate({ numItems: ORPHAN_BATCH, cursor: args.window?.cursor ?? null });
    for (const file of page.page) {
      const owner = await ctx.db
        .query("residentDocuments")
        .withIndex("by_storageId", (q) => q.eq("storageId", file._id))
        .first();
      if (owner === null) await ctx.storage.delete(file._id);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.residentFiles.cleanupOrphanUploads, {
        window: { after, until, cursor: page.continueCursor },
      });
    }
    return null;
  },
});
