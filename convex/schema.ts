import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server"
import { v } from "convex/values";
import {
    memberRoleValidator,
    memberStatusValidator,
    orgReviewStateValidator,
    orgStatusValidator,
    platformAuditActionValidator,
} from "./lib/validators";

const schema = defineSchema({
    ...authTables,
    // Extends Convex Auth's users table. The "email" and "phone" index names
    // are required by Convex Auth, so they must stay as they are.
    users: defineTable({
        name: v.optional(v.string()),
        firstName: v.optional(v.string()),
        lastName: v.optional(v.string()),
        image: v.optional(v.string()),
        email: v.optional(v.string()),
        emailVerificationTime: v.optional(v.number()),
        phone: v.optional(v.string()),
        phoneVerificationTime: v.optional(v.number()),
        isAnonymous: v.optional(v.boolean()),
    })
        .index("email", ["email"])
        .index("phone", ["phone"]),

    // An operator (e.g. Precious AFC Home). Slugs are normalized and unique,
    // enforced in orgs.create. Starts "pending" until a platform admin
    // reviews it; the review fields record only the latest review.
    orgs: defineTable({
        name: v.string(),
        slug: v.string(),
        status: orgStatusValidator,
        createdBy: v.id("users"),
        // A platformAdmins row; those are soft-deleted only, never removed.
        reviewedBy: v.optional(v.id("platformAdmins")),
        reviewedAt: v.optional(v.number()),
        reviewNote: v.optional(v.string()),
    })
        .index("by_slug", ["slug"])
        .index("by_status", ["status"]),

    // Operators of the platform itself (not org members). Granted only via
    // the internal platform.grant mutation from the CLI. Never hard-delete a
    // row: orgs.reviewedBy and platformAuditLog.actorId point here, so
    // revocation must be a soft delete (a future revokedAt field, §6).
    platformAdmins: defineTable({
        userId: v.id("users"),
        grantedAt: v.number(),
        grantedByNote: v.optional(v.string()),
    }).index("by_userId", ["userId"]),

    // A user's role in one org. Never deleted, only deactivated.
    // At most one row per (orgId, userId).
    members: defineTable({
        orgId: v.id("orgs"),
        userId: v.id("users"),
        role: memberRoleValidator,
        status: memberStatusValidator,
        // Not cleared when the home is archived; readers treat an archived
        // home as unset.
        primaryHomeId: v.optional(v.id("homes")),
    })
        .index("by_userId_and_status", ["userId", "status"])
        .index("by_orgId", ["orgId"])
        .index("by_orgId_and_userId", ["orgId", "userId"]),

    // A physical location in an org. Soft-deleted via archivedAt (UTC ms).
    // timezone is an IANA zone, validated in homes.create / homes.update.
    homes: defineTable({
        orgId: v.id("orgs"),
        name: v.string(),
        address: v.optional(v.string()),
        timezone: v.string(),
        archivedAt: v.optional(v.number()),
    })
        .index("by_orgId", ["orgId"])
        // eq("archivedAt", undefined) selects active homes.
        .index("by_orgId_and_archivedAt", ["orgId", "archivedAt"]),

    // Append-only record of org-data changes. Written only via lib/audit.ts;
    // no code path updates or deletes rows.
    auditLog: defineTable({
        orgId: v.id("orgs"),
        actorId: v.id("members"),
        action: v.string(),
        table: v.string(),
        docId: v.string(),
        before: v.optional(v.any()),
        after: v.optional(v.any()),
    })
        .index("by_orgId", ["orgId"])
        .index("by_orgId_and_table", ["orgId", "table"]),

    // Append-only record of platform review actions on orgs. Kept apart from
    // auditLog so actorId stays Id<"members"> there (ADR 0003) and platform
    // actions never show in an org's own audit. Written only via
    // lib/platformAudit.ts; no code path updates or deletes rows.
    platformAuditLog: defineTable({
        orgId: v.id("orgs"),
        actorId: v.id("platformAdmins"),
        action: platformAuditActionValidator,
        before: orgReviewStateValidator,
        after: orgReviewStateValidator,
    }).index("by_orgId", ["orgId"]),
});

export default schema;
