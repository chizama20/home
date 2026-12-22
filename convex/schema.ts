import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server"
import { v } from "convex/values";
import {
    availabilityVersionValidator,
    inviteStatusValidator,
    memberRoleValidator,
    memberStatusValidator,
    orgReviewStateValidator,
    orgStatusValidator,
    platformAuditActionValidator,
    shiftRequestClosedBecauseValidator,
    shiftRequestKindValidator,
    shiftRequestOutcomeValidator,
    shiftRequestStatusValidator,
    shiftStatusValidator,
    timeOffClosedBecauseValidator,
    timeOffOutcomeValidator,
    timeOffStatusValidator,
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
        // The day the schedule week begins, 0 (Sunday) to 6 (Saturday).
        // Missing means Sunday (Step 6a; Step 9 pay periods reuse it).
        weekStartDay: v.optional(v.number()),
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
        .index("by_orgId_and_userId", ["orgId", "userId"])
        // The Team page's Active / Deactivated tabs (members.list).
        .index("by_orgId_and_status", ["orgId", "status"])
        // Counts an org's active admins (last-admin protection, Step 5.2).
        .index("by_orgId_and_role_and_status", ["orgId", "role", "status"]),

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

    // An admin's offer for one email address to join an org (Step 5.1).
    // Addressed to an email, not a user: accepted by a signed-in user whose
    // verified email equals `email`. "Expired" is never stored: a pending
    // invite past expiresAt is expired, decided by inviteLinks.accept (queries
    // can't read the clock). At most one pending invite per (orgId, email),
    // enforced in invites.create. The raw token is never stored, logged or
    // returned; only its hex SHA-256 is kept (lib/inviteToken.ts).
    invites: defineTable({
        orgId: v.id("orgs"),
        // Normalized (lib/emailAddress.ts).
        email: v.string(),
        role: memberRoleValidator,
        // Required for staff invites, optional for admin invites. Cleared at
        // accept if the home has been archived since.
        primaryHomeId: v.optional(v.id("homes")),
        // For the email greeting only.
        firstName: v.optional(v.string()),
        status: inviteStatusValidator,
        tokenHash: v.string(),
        // UTC ms; last send + 7 days.
        expiresAt: v.number(),
        // Members are never deleted, so this stays valid after the inviting
        // admin is deactivated (the invite belongs to the org).
        invitedBy: v.id("members"),
        lastSentAt: v.number(),
        // Part of the email idempotency key: invite:<id>:<sendCount>.
        sendCount: v.number(),
        acceptedAt: v.optional(v.number()),
        acceptedBy: v.optional(v.id("members")),
        revokedAt: v.optional(v.number()),
        revokedBy: v.optional(v.id("members")),
    })
        .index("by_orgId", ["orgId"])
        .index("by_tokenHash", ["tokenHash"])
        .index("by_orgId_and_status", ["orgId", "status"])
        .index("by_orgId_and_email_and_status", ["orgId", "email", "status"]),

    // A block of work at one home (Step 6). Covers [startsAt, endsAt) in UTC
    // ms and belongs to the home-local day of startsAt. Invariants, enforced
    // in every write (convex/shifts.ts, lib/shifts.ts):
    // - startsAt < endsAt <= the same wall time 4 local days after startsAt
    //   (latestShiftEnd, lib/shiftRules.ts);
    // - homeId and memberId belong to orgId;
    // - one member's shifts never overlap, across all homes (drafts too);
    // - archived homes and deactivated members have no shifts that haven't
    //   started (homes.archive is refused; members.deactivate opens them).
    shifts: defineTable({
        orgId: v.id("orgs"),
        homeId: v.id("homes"),
        // Unset = open shift (nobody assigned).
        memberId: v.optional(v.id("members")),
        startsAt: v.number(),
        endsAt: v.number(),
        status: shiftStatusValidator,
        // Set on publish (Step 6b).
        publishedAt: v.optional(v.number()),
        // Max 500 characters. No resident information (the form says so);
        // never copied into audit rows or emails.
        note: v.optional(v.string()),
        // Set by copyWeek when the copied wall time doesn't exist in the
        // target week (spring-forward gap). Such a shift is always an open
        // draft holding placeholder times: the start moved forward past the
        // gap, the source's duration kept. Any update clears it.
        needsNewTime: v.optional(v.boolean()),
        createdBy: v.id("members"),
        updatedAt: v.number(),
    })
        // Also serves by_orgId lookups (orgId is its first field).
        .index("by_orgId_and_startsAt", ["orgId", "startsAt"])
        // The week grid: one home, one half-open week range.
        .index("by_homeId_and_startsAt", ["homeId", "startsAt"])
        // "Does this home have a shift that hasn't ended?" in one read
        // (homes.archive). Shifts at one home may overlap, so no startsAt
        // range can answer it with a bounded scan.
        .index("by_homeId_and_endsAt", ["homeId", "endsAt"])
        // Overlap checks and a member's upcoming shifts. Open shifts
        // (memberId unset) sort together, outside every member's range.
        .index("by_memberId_and_startsAt", ["memberId", "startsAt"])
        // One org's upcoming published open shifts (shifts.openShifts, Step
        // 6c): eq("status", "published").eq("memberId", undefined).
        .index("by_orgId_and_status_and_memberId_and_startsAt", [
            "orgId",
            "status",
            "memberId",
            "startsAt",
        ]),

    // A member asking to take an open shift (claim) or give up their own
    // (drop), Step 6c. Written only via convex/shiftRequests.ts and
    // lib/shiftRequests.ts. Invariants, enforced in those writes:
    // - only published shifts that haven't started get new requests;
    // - at most one pending request per (shiftId, requesterId);
    // - a pending claim exists only while the shift is open, a pending drop
    //   only while the requester is on it: approving, direct assignment,
    //   edits of home or times, removal and deactivation resolve them.
    // homeId/startsAt/endsAt copy the shift at request time; any change to
    // those closes the request, so while pending they equal the shift's,
    // and a closed request still reads correctly after the shift is gone.
    // A request still pending at startsAt becomes "expired" (scheduled
    // shiftRequests.expire at insert); mutations also refuse a started
    // shift, covering the moment before that runs.
    shiftRequests: defineTable({
        orgId: v.id("orgs"),
        shiftId: v.id("shifts"),
        homeId: v.id("homes"),
        startsAt: v.number(),
        endsAt: v.number(),
        kind: shiftRequestKindValidator,
        requesterId: v.id("members"),
        status: shiftRequestStatusValidator,
        // Drops only, max 200 characters, shown to admins only. Never in
        // notifications, emails or audit rows (no resident information).
        reason: v.optional(v.string()),
        // Set when the request leaves "pending" (decidedAt always; decidedBy
        // unless it expired): who closed it (the admin who decided or
        // changed the shift, or the requester who cancelled).
        decidedBy: v.optional(v.id("members")),
        decidedAt: v.optional(v.number()),
        // Set when it was closed as a side effect rather than decided on
        // (lib/shiftRequests.ts explains each).
        closedBecause: v.optional(shiftRequestClosedBecauseValidator),
    })
        // The Requests inbox (requests.inbox, pendingCount): an org's pending
        // requests, soonest shift first.
        // Also serves by_orgId lookups (orgId is its first field).
        .index("by_orgId_and_status_and_startsAt", ["orgId", "status", "startsAt"])
        // A shift's pending requests (approve, shift edits and removal).
        .index("by_shiftId_and_status", ["shiftId", "status"])
        // A member's pending requests by shift start (duplicate check, cap,
        // deactivation, "My requests", My shifts' "Asked to drop").
        .index("by_requesterId_and_status_and_startsAt", ["requesterId", "status", "startsAt"])
        // A member's closed requests, most recently closed first ("My
        // requests"); pending ones (decidedAt unset) sort before them all.
        .index("by_requesterId_and_decidedAt", ["requesterId", "decidedAt"]),

    // A member's in-app notice (Step 6b). Inserted only via
    // lib/notifications.ts (notifications.markRead / markAllRead set readAt);
    // its text is rendered at read time
    // (lib/notificationText.ts). Holds ids, a local date and instants only:
    // never free text, never a shift note (no PHI, PLAN.md §11 Dec 20/21).
    // The shift kinds keep the shift's instants because a removed
    // shift is deleted and a reassigned one no longer belongs to the old
    // member, so neither can be rendered from the shift itself.
    notifications: defineTable(
        v.union(
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("shiftsPublished"),
                // The home-local week that was published.
                weekStartDate: v.string(),
                readAt: v.optional(v.number()),
            }),
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                // shiftAssigned: the member was put on the shift (from open
                // or from someone else). shiftChanged: their shift's home or
                // times changed. shiftRemoved: they no longer work it
                // (deleted, opened, or reassigned away from them).
                kind: v.union(
                    v.literal("shiftAssigned"),
                    v.literal("shiftChanged"),
                    v.literal("shiftRemoved"),
                ),
                startsAt: v.number(),
                endsAt: v.number(),
                readAt: v.optional(v.number()),
            }),
            // The member's shift request ended (Step 6c): answered, turned
            // down because someone else got the shift, unanswered by the
            // start (expired), or closed by an edit or removal of the shift.
            // Holds the request's shift instants, never its reason.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("requestDecided"),
                requestKind: shiftRequestKindValidator,
                outcome: shiftRequestOutcomeValidator,
                startsAt: v.number(),
                endsAt: v.number(),
                readAt: v.optional(v.number()),
            }),
            // To an admin: a member asked to drop a shift starting within 7
            // days (Step 6c). In-app only, never emailed. The requester's
            // name is read at read time.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("dropRequested"),
                requesterId: v.id("members"),
                startsAt: v.number(),
                endsAt: v.number(),
                readAt: v.optional(v.number()),
            }),
            // To an admin (Step 7b): a member asked for time off, or
            // cancelled approved time off. No homeId: time off belongs to
            // no home. The requester, dates and zone are read from the
            // timeOff row at read time (its dates never change after insert,
            // and time-off rows are never deleted); never its note.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                kind: v.union(v.literal("timeOffRequested"), v.literal("timeOffCancelled")),
                timeOffId: v.id("timeOff"),
                readAt: v.optional(v.number()),
            }),
            // To the requester (Step 7b): how their time-off request ended.
            // The counts say what approval did: shifts taken off their
            // schedule, shifts kept ("Keep assigned"), and their pending
            // claims it withdrew. Each is set only when above 0.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                kind: v.literal("timeOffDecided"),
                timeOffId: v.id("timeOff"),
                outcome: timeOffOutcomeValidator,
                openedShiftCount: v.optional(v.number()),
                keptShiftCount: v.optional(v.number()),
                cancelledClaimCount: v.optional(v.number()),
                readAt: v.optional(v.number()),
            }),
        ),
    )
        .index("by_orgId", ["orgId"])
        // A member's notifications, newest first (notifications.list).
        .index("by_memberId", ["memberId"])
        // eq("readAt", undefined) selects unread (badge, markAllRead).
        .index("by_memberId_and_readAt", ["memberId", "readAt"]),

    // A member's weekly Availability (Step 7a, docs/step-7-phase0-domain-
    // model.md §3.1). Written only via convex/availability.ts. Invariants,
    // enforced there:
    // - at most one document per member (set reads by_memberId, then
    //   inserts or replaces in the same mutation);
    // - 1–2 versions sorted by effectiveFrom; after a save at most one starts
    //   after the member's today (lib/availabilityRules.ts nextVersions);
    // - ranges stored normalised (sorted, validated: normalizeRanges);
    // - one zone for every version: memberZone at the last save, re-stamped
    //   on each save with the wall minutes kept.
    // No document = free at all times. A deactivated member's document is
    // kept but ignored by every warning.
    availability: defineTable({
        orgId: v.id("orgs"),
        memberId: v.id("members"),
        timezone: v.string(),
        versions: v.array(availabilityVersionValidator),
        // The member themselves or an admin.
        updatedBy: v.id("members"),
        updatedAt: v.number(),
    })
        // The org-wide reads (week markers, picker tags, publish preview).
        .index("by_orgId", ["orgId"])
        // The free check and the form: one document per member.
        .index("by_memberId", ["memberId"]),

    // A member asking not to work a span of time (Step 7b, docs/step-7-
    // phase0-domain-model.md §3.2). Written only via convex/timeOff.ts,
    // lib/timeOff.ts and members.deactivate. Invariants, enforced there:
    // - startsAt < endsAt, at most 60 local days; every overlap check
    //   compares these instants (UTC ms, half-open);
    // - a member's pending and approved requests never overlap each other;
    // - a member holds at most 20 not-ended pending plus approved requests;
    // - dates, zone and instants never change after insert, and rows are
    //   never deleted (notifications point here by id);
    // - a pending row still pending at endsAt becomes "expired" (scheduled
    //   timeOff.expire at insert).
    timeOff: defineTable({
        orgId: v.id("orgs"),
        // The person who is off.
        memberId: v.id("members"),
        status: timeOffStatusValidator,
        allDay: v.boolean(),
        // Local dates in `timezone`: all-day, the inclusive range picked;
        // specific hours, the local dates of startsAt and endsAt (display).
        startDate: v.string(),
        endDate: v.string(),
        // memberZone at request time.
        timezone: v.string(),
        startsAt: v.number(),
        endsAt: v.number(),
        // Max 200 characters, shown to admins and the requester only. Never
        // in notifications, emails or audit rows (hasNote only).
        note: v.optional(v.string()),
        // Set when it leaves "pending" (not for expiry) and when approved
        // time off is cancelled: who did it.
        decidedBy: v.optional(v.id("members")),
        decidedAt: v.optional(v.number()),
        closedBecause: v.optional(timeOffClosedBecauseValidator),
    })
        // The free check, overlap refusal, the size cap, "My time off" and
        // deactivation: one member's rows of one status by start.
        .index("by_memberId_and_status_and_startsAt", ["memberId", "status", "startsAt"])
        // A member's requests, newest first ("My time off" recent).
        .index("by_memberId", ["memberId"])
        // The inbox and the org-wide reads. Also serves by_orgId lookups
        // (orgId is its first field).
        .index("by_orgId_and_status_and_startsAt", ["orgId", "status", "startsAt"]),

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
