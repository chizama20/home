import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server"
import { v } from "convex/values";
import {
    availabilityVersionValidator,
    clockOutSourceValidator,
    inviteStatusValidator,
    memberRoleValidator,
    memberStatusValidator,
    orgReviewStateValidator,
    orgStatusValidator,
    platformAuditActionValidator,
    correctionStatusValidator,
    fixTimesValidator,
    punchEditValidator,
    punchStatusValidator,
    shiftRequestClosedBecauseValidator,
    shiftRequestKindValidator,
    shiftRequestOutcomeValidator,
    shiftRequestStatusValidator,
    shiftStatusValidator,
    timeOffClosedBecauseValidator,
    timeOffOutcomeValidator,
    timeOffStatusValidator,
} from "./lib/validators";
import { agencyOverridesValidator } from "./lib/agencyValidators";
import {
    formRefValidator,
    homeLayoutVersionValidator,
    noteOverridesValidator,
    planAuthorizedValidator,
    planObjectiveValidator,
    planStatusValidator,
} from "./lib/noteValidators";
import {
    accessKindValidator,
    admissionKindValidator,
    allergyStatusValidator,
    contactRoleValidator,
    dischargeKindValidator,
    dischargeReasonValidator,
    dnrStatusValidator,
    documentContentTypeValidator,
    documentTypeValidator,
    insuranceTypeValidator,
    residentDetailsValidator,
    residentStatusValidator,
    serviceTypeValidator,
    voidReasonValidator,
} from "./lib/residentValidators";
import {
    exportFormatValidator,
    exportLayoutValidator,
    periodRuleValidator,
    snapshotValidator,
    timesheetStatusValidator,
    workweekRuleValidator,
} from "./lib/timesheetValidators";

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
        // The day the schedule grid's week begins, 0 (Sunday) to 6
        // (Saturday). Missing means Sunday (Step 6a). Overtime reads
        // payrollSettings.workweeks instead (Step 9), whose last version's
        // startDay equals it.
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
        // Admin-set title (≤ 20), the default signature title (Steps 11/12);
        // unset reads as "DCW" for staff, "Administrator" for admins
        // (lib/signatures.ts defaultSignerTitle).
        credentials: v.optional(v.string()),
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
        // Facility facts (Steps 11/12, docs/step-12-phase0-domain-model.md
        // §3.2): admin-only, never in the staff projections of homes.list /
        // homes.get; edited through homes.updateFacility.
        // Certified specialised residential program; unset = yes.
        specializedResidential: v.optional(v.boolean()),
        licenseNumber: v.optional(v.string()),
        phone: v.optional(v.string()),
        // 1–20.
        licensedCapacity: v.optional(v.number()),
        // Unset → the org name.
        licenseeName: v.optional(v.string()),
        // The local police non-emergency number (the call-now card).
        localPolicePhone: v.optional(v.string()),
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
    // - archived homes have no shifts that haven't ended (homes.archive is
    //   refused); a deactivated member keeps no shift that hasn't started
    //   except ones they clocked in to (hasPunches), which
    //   members.deactivate skips; a shift with hasPunches is never deleted,
    //   reassigned, opened or moved to another home, and its times always
    //   overlap one of its punches (Step 8a).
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
        // Step 8a: set when a non-voided punch is tied to this shift
        // (convex/punches.ts clockIn). Never cleared in 8a (only a void or
        // unlink can, Step 8b). Not part of shiftSnapshot; doesn't bump
        // updatedAt. Every schedule guard reads it from the shift in hand.
        hasPunches: v.optional(v.literal(true)),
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
            // To the person (Step 8a, emailed): their punch is still open
            // past its due. Keeps the punch's clock-in instant so an old
            // notice keeps saying what it said.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("missedClockOut"),
                punchId: v.id("punches"),
                clockInAt: v.number(),
                readAt: v.optional(v.number()),
            }),
            // To admins other than the person (Step 8a, in-app only): who
            // is still clocked in. `subjectId` is that member (name read at
            // read time); `shiftEndsAt` the tied shift's end when flagged.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("missedClockOutAlert"),
                punchId: v.id("punches"),
                subjectId: v.id("members"),
                clockInAt: v.number(),
                shiftEndsAt: v.optional(v.number()),
                readAt: v.optional(v.number()),
            }),
            // To the person (Step 8b, in-app only): an admin changed,
            // added, removed or checked their hours. The punch's instants
            // after the change (for voided: as it was). Never the note.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("punchEdited"),
                punchId: v.id("punches"),
                action: v.union(
                    v.literal("edited"),
                    v.literal("added"),
                    v.literal("voided"),
                    v.literal("checked"),
                ),
                clockInAt: v.number(),
                clockOutAt: v.optional(v.number()),
                readAt: v.optional(v.number()),
            }),
            // To admins other than the person (Step 8b, in-app only): a fix
            // request. `subjectId` is the requester. Never the reason.
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("correctionRequested"),
                correctionId: v.id("punchCorrections"),
                subjectId: v.id("members"),
                clockInAt: v.number(),
                readAt: v.optional(v.number()),
            }),
            // To the requester (Step 8b, in-app only): how their fix
            // ended, with the punch's times after it (approved/changed).
            v.object({
                orgId: v.id("orgs"),
                memberId: v.id("members"),
                homeId: v.id("homes"),
                kind: v.literal("correctionDecided"),
                correctionId: v.id("punchCorrections"),
                outcome: v.union(
                    v.literal("approved"),
                    v.literal("changed"),
                    v.literal("denied"),
                    v.literal("closed"),
                ),
                clockInAt: v.number(),
                clockOutAt: v.optional(v.number()),
                readAt: v.optional(v.number()),
            }),
        ),
    )
        .index("by_orgId", ["orgId"])
        // A member's notifications, newest first (notifications.list).
        .index("by_memberId", ["memberId"])
        // eq("readAt", undefined) selects unread (badge, markAllRead).
        .index("by_memberId_and_readAt", ["memberId", "readAt"]),

    // Punches (Step 8a, docs/step-8-phase0-domain-model.md §3.1): one
    // stretch of work at one home. Written only via convex/punches.ts,
    // lib/punches.ts and members.deactivate (the flag). Never deleted
    // (kept ≥ 3 years: FLSA 29 CFR 516, MCL 408.479, R 408.702); 8b voids
    // instead. Invariants, enforced in those writes:
    // - status "open" ⇔ clockOutAt unset; at most one open punch per member
    //   (clockIn reads by_memberId_and_status);
    // - a member's non-voided punches never overlap (an open one reaches
    //   to infinity);
    // - clockInAt ≤ now; when closed clockInAt < clockOutAt ≤ now, at most
    //   MAX_PUNCH_MS (lib/punchRules.ts) long;
    // - shiftId, when set, names a published shift of the same org, member
    //   and home, overlapping the punch (with the early window) at link
    //   time, and that shift has hasPunches;
    // - no code path sets clockOutAt without a person: the member (Clock
    //   out, a reported time) or an admin with a note;
    // - reviewNeeded is set by the missed clock-out flag, deactivation and a
    //   reported time, and cleared only by an admin action with a note;
    //   missedClockOutAt is never cleared.
    // edits[] (≤ MAX_PUNCH_EDITS) and its notes are admins only.
    punches: defineTable({
        orgId: v.id("orgs"),
        memberId: v.id("members"),
        homeId: v.id("homes"),
        // Unset = Unscheduled.
        shiftId: v.optional(v.id("shifts")),
        status: punchStatusValidator,
        clockInAt: v.number(),
        clockOutAt: v.optional(v.number()),
        // How it was created: the person clocked in, or (8b) an admin.
        source: v.union(v.literal("clock"), v.literal("admin")),
        clockOutSource: v.optional(clockOutSourceValidator),
        missedClockOutAt: v.optional(v.number()),
        reviewNeeded: v.optional(v.literal(true)),
        edits: v.array(punchEditValidator),
        // Set by void (8b), which also unlinks the shift (edits keep it).
        voidedAt: v.optional(v.number()),
        voidedBy: v.optional(v.id("members")),
    })
        // The member's one open punch: eq(memberId).eq("open").first().
        .index("by_memberId_and_status", ["memberId", "status"])
        // Overlap checks and "My hours".
        .index("by_memberId_and_clockInAt", ["memberId", "clockInAt"])
        // Who's on now at a home; archive refusal.
        .index("by_homeId_and_status", ["homeId", "status"])
        // The org's open punches (past due, not yet flagged), and Step 9's
        // period page: eq("closed") over the window, eq("open") before its
        // end (S2). Also serves by_orgId lookups.
        .index("by_orgId_and_status_and_clockInAt", ["orgId", "status", "clockInAt"])
        // "Clock-outs to check", oldest clock-in first.
        .index("by_orgId_and_reviewNeeded_and_clockInAt", ["orgId", "reviewNeeded", "clockInAt"])
        // Step 9's pay period.
        .index("by_orgId_and_clockInAt", ["orgId", "clockInAt"])
        // The admin punch list: one home, one week.
        .index("by_homeId_and_clockInAt", ["homeId", "clockInAt"])
        // A shift's punches: Late, and the time-edit overlap rule.
        .index("by_shiftId_and_status", ["shiftId", "status"]),

    // Staff fix requests on a closed punch (Step 8b, docs/step-8-phase0-
    // domain-model.md §3.3). Written only via convex/punchCorrections.ts
    // and lib/punchEdits.ts (closed when an admin edits or voids the
    // punch). Never deleted, never expire. Invariants: at most one pending
    // per punch (by_punchId_and_status), at most MAX_PENDING_FIXES_PER_
    // MEMBER pending per member; never on a punch waiting for review.
    // `reason` is admins only: never audited, notified or emailed, and not
    // returned to staff.
    punchCorrections: defineTable({
        orgId: v.id("orgs"),
        // Whose punch it is; always the requester.
        memberId: v.id("members"),
        punchId: v.id("punches"),
        // The punch's home when asked (display).
        homeId: v.id("homes"),
        kind: v.literal("fix"),
        status: correctionStatusValidator,
        punchBefore: fixTimesValidator,
        requested: fixTimesValidator,
        // Set on approval when the admin's times differ ("changed").
        applied: v.optional(fixTimesValidator),
        reason: v.optional(v.string()),
        decidedBy: v.optional(v.id("members")),
        decidedAt: v.optional(v.number()),
        closedBecause: v.optional(v.union(v.literal("punchEdited"), v.literal("punchVoided"))),
    })
        // "Hours fixes", oldest first. Also serves by_orgId lookups.
        .index("by_orgId_and_status", ["orgId", "status"])
        // At most one pending fix per punch.
        .index("by_punchId_and_status", ["punchId", "status"])
        // The per-member cap.
        .index("by_memberId_and_status", ["memberId", "status"])
        // "Your requests", newest first.
        .index("by_memberId", ["memberId"]),

    // An org's pay rules (Step 9, docs/step-9-phase0-domain-model.md §3.1).
    // Written only via convex/payroll.ts, orgs.setWeekStartDay and
    // timesheets.approve (which materialises the defaults it used). At most
    // one per org (writers read by_orgId .unique(), then insert or patch).
    // No document = the defaults: twice a month, the org's weekStartDay,
    // the oldest active home's zone. periods / workweeks: 1–24 versions,
    // sorted by effectiveFrom, the first at EPOCH_DATE; versions change
    // only after the latest approved periodEndAt. Never deleted.
    payrollSettings: defineTable({
        orgId: v.id("orgs"),
        // The payroll zone: days, workweeks and pay periods begin in it.
        timezone: v.string(),
        periods: v.array(periodRuleValidator),
        workweeks: v.array(workweekRuleValidator),
        updatedBy: v.id("members"),
        updatedAt: v.number(),
    }).index("by_orgId", ["orgId"]),

    // One approval of one member's pay period (Step 9 §3.2). Written only
    // via convex/timesheets.ts. Invariants: at most one "approved" row per
    // (member, periodStart); version 1, 2, … ≤ MAX_TIMESHEET_VERSIONS;
    // snapshot written once at insert, never patched (only status and the
    // reopen fields change). [windowStartAt, periodEndAt) is what the lock
    // compares (lib/timesheetLock.ts). reopenNote is admins only: never
    // audited, notified, emailed or returned to staff. Never deleted (kept
    // ≥ 3 years: MCL 408.479(3), R 408.702(4), 29 CFR 516.5).
    timesheets: defineTable({
        orgId: v.id("orgs"),
        memberId: v.id("members"),
        // Local dates in the snapshot's zone; periodEnd inclusive.
        periodStart: v.string(),
        periodEnd: v.string(),
        version: v.number(),
        status: timesheetStatusValidator,
        windowStartAt: v.number(),
        periodEndAt: v.number(),
        snapshot: snapshotValidator,
        approvedBy: v.id("members"),
        approvedAt: v.number(),
        reopenedBy: v.optional(v.id("members")),
        reopenedAt: v.optional(v.number()),
        reopenNote: v.optional(v.string()),
    })
        // The period page's approvals; "has this org approved anything?";
        // the latest approval (S11). Also serves by_orgId lookups.
        .index("by_orgId_and_periodStart_and_status", ["orgId", "periodStart", "status"])
        // The lock: eq(member).eq("approved").gt("periodEndAt", from).
        .index("by_memberId_and_status_and_periodEndAt", ["memberId", "status", "periodEndAt"])
        // "Already approved?" and a member's versions for one period.
        .index("by_memberId_and_periodStart_and_status", ["memberId", "periodStart", "status"]),

    // "Didn't work" on a published, assigned, ended shift nobody clocked in
    // to (Step 9 §3.3). Written only via convex/timesheets.ts. At most one
    // per shift. Counts only while the shift is unpunched and its startsAt
    // and memberId still equal shiftStartsAt / memberId. Deleted only by
    // undoDidntWork (audited) while the hours are unlocked. Never a note.
    noClockInReviews: defineTable({
        orgId: v.id("orgs"),
        memberId: v.id("members"),
        shiftId: v.id("shifts"),
        shiftStartsAt: v.number(),
        decidedBy: v.id("members"),
    })
        .index("by_orgId_and_shiftStartsAt", ["orgId", "shiftStartsAt"])
        .index("by_shiftId", ["shiftId"]),

    // Who downloaded which payroll file (Step 9 §3.4); _creationTime is
    // when. Written only via timesheets.exportCsv. Append-only, never
    // deleted.
    timesheetExports: defineTable({
        orgId: v.id("orgs"),
        periodStart: v.string(),
        periodEnd: v.string(),
        format: exportFormatValidator,
        layout: exportLayoutValidator,
        draft: v.boolean(),
        memberCount: v.number(),
        exportedBy: v.id("members"),
    }).index("by_orgId_and_periodStart", ["orgId", "periodStart"]),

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

    // A person living in one of the org's homes (Step 10a,
    // docs/step-10-phase0-domain-model.md §3.1). PHI: fake data only until
    // the Convex BAA is signed (PLAN.md §6). Written only via
    // convex/residents.ts. Never deleted; entered_in_error is terminal.
    // Admin-only fields (mhwinId, serviceType, insuranceTypes, details)
    // never reach staff (lib/residentRules.ts projections). No SSN,
    // insurance numbers, photos, medications or free-text notes, on purpose.
    residents: defineTable({
        orgId: v.id("orgs"),
        // The current home; for a moved-out resident, the last one.
        homeId: v.id("homes"),
        status: residentStatusValidator,
        firstName: v.string(),
        lastName: v.string(),
        preferredName: v.optional(v.string()),
        // Calendar date "YYYY-MM-DD".
        dob: v.string(),
        room: v.optional(v.string()),
        dnrStatus: dnrStatusValidator,
        allergyStatus: allergyStatusValidator,
        // Set only with allergyStatus "has_allergies".
        allergies: v.optional(v.string()),
        diet: v.optional(v.string()),
        mobility: v.optional(v.string()),
        mhwinId: v.optional(v.string()),
        serviceType: v.optional(serviceTypeValidator),
        insuranceTypes: v.optional(v.array(insuranceTypeValidator)),
        details: v.optional(residentDetailsValidator),
        // Sub-step F: unset = the org's default agency; "none" = no
        // community mental health funding. Admin-only.
        fundingAgencyKey: v.optional(v.string()),
        createdBy: v.id("members"),
        updatedAt: v.number(),
    })
        // One home's list by last name; homes.archive's "any current
        // resident?" (.first()).
        .index("by_homeId_and_status_and_lastName", ["homeId", "status", "lastName"])
        // The org cap. Also serves by_orgId lookups.
        .index("by_orgId_and_status", ["orgId", "status"])
        // The duplicate check on create.
        .index("by_orgId_and_dob", ["orgId", "dob"]),

    // One stay of a resident at a home: the per-home Register (§3.2).
    // Invariants (convex/residents.ts): stays never overlap; exactly one
    // open stay (no dischargedOn) while the resident is current, none
    // otherwise; the open stay's homeId equals residents.homeId.
    residentStays: defineTable({
        orgId: v.id("orgs"),
        residentId: v.id("residents"),
        homeId: v.id("homes"),
        admittedOn: v.string(),
        admission: admissionKindValidator,
        emergency: v.optional(v.literal(true)),
        dischargedOn: v.optional(v.string()),
        discharge: v.optional(dischargeKindValidator),
        // transfer_out only: the home they moved to (the register's "→").
        toHomeId: v.optional(v.id("homes")),
        // "Where to, if known" (R 400.615). Admin only.
        dischargeTo: v.optional(v.string()),
        dischargeReason: v.optional(dischargeReasonValidator),
        createdBy: v.id("members"),
        closedBy: v.optional(v.id("members")),
    })
        // A resident's history; the open stay is the last.
        .index("by_residentId_and_admittedOn", ["residentId", "admittedOn"])
        // A home's register, newest admission first.
        .index("by_homeId_and_admittedOn", ["homeId", "admittedOn"])
        .index("by_orgId", ["orgId"]),

    // Who to call for a resident (§3.3). Soft-removed (removedAt): audit
    // rows can't hold the values, so a hard delete would lose them.
    // email and address are admin only.
    residentContacts: defineTable({
        orgId: v.id("orgs"),
        residentId: v.id("residents"),
        role: contactRoleValidator,
        name: v.string(),
        organization: v.optional(v.string()),
        phone: v.optional(v.string()),
        altPhone: v.optional(v.string()),
        email: v.optional(v.string()),
        address: v.optional(v.string()),
        isEmergency: v.boolean(),
        sortOrder: v.number(),
        removedAt: v.optional(v.number()),
        removedBy: v.optional(v.id("members")),
    })
        // eq("removedAt", undefined): the current contacts.
        .index("by_residentId_and_removedAt", ["residentId", "removedAt"])
        .index("by_orgId", ["orgId"]),

    // Who viewed resident data (§3.6), and the view grant (§6): resident
    // queries return data only to a session with a row here. Append-only;
    // nothing patches or deletes rows (retention purge and operator exit
    // are Later). _creationTime is "when".
    residentAccessLog: defineTable({
        orgId: v.id("orgs"),
        memberId: v.id("members"),
        sessionId: v.id("authSessions"),
        kind: accessKindValidator,
        // The list's home, or the resident's home at the time.
        homeId: v.optional(v.id("homes")),
        // Unset for list rows.
        residentId: v.optional(v.id("residents")),
        // The document kinds only (Step 10b).
        documentId: v.optional(v.id("residentDocuments")),
    })
        // The profile grant: eq(session).eq("profile").eq(resident).
        .index("by_sessionId_and_kind_and_residentId", ["sessionId", "kind", "residentId"])
        // The list grant: eq(session).eq("list").eq(home).
        .index("by_sessionId_and_kind_and_homeId", ["sessionId", "kind", "homeId"])
        // "Recent access" on a profile, newest first.
        .index("by_residentId", ["residentId"])
        // The org-wide log, newest first.
        .index("by_orgId", ["orgId"])
        // The org-wide log filtered to one person.
        .index("by_memberId", ["memberId"]),

    // A scanned form for a resident (Step 10b, §3.4). The file is served
    // only through POST /resident-files (convex/http.ts); storageId never
    // leaves the server. The original file name isn't stored. Voided, never
    // deleted.
    residentDocuments: defineTable({
        orgId: v.id("orgs"),
        residentId: v.id("residents"),
        // The resident's home at upload.
        homeId: v.id("homes"),
        type: documentTypeValidator,
        title: v.optional(v.string()),
        completedOn: v.string(),
        storageId: v.id("_storage"),
        contentType: documentContentTypeValidator,
        size: v.number(),
        staffCanView: v.boolean(),
        // The document this one replaced as a newer version or a wrong file.
        replacesId: v.optional(v.id("residentDocuments")),
        uploadedBy: v.id("members"),
        voidedAt: v.optional(v.number()),
        voidedBy: v.optional(v.id("members")),
        voidReason: v.optional(voidReasonValidator),
    })
        // The newest active document per type: read-time compliance. Its
        // residentId prefix also serves the Documents tab (≤ 300).
        .index("by_residentId_and_type_and_voidedAt_and_completedOn", ["residentId", "type", "voidedAt", "completedOn"])
        // The staff face sheet: eq(true).eq(undefined), no admin-only rows read.
        .index("by_residentId_and_staffCanView_and_voidedAt", ["residentId", "staffCanView", "voidedAt"])
        // Orphan-upload cleanup and the double-submit check.
        .index("by_storageId", ["storageId"])
        .index("by_orgId", ["orgId"]),

    // Funding agencies (sub-step F, shared by Steps 11 and 12): one row per
    // org on the settings layer (lib/settings.ts), materialised at go-live.
    agencySettings: defineTable({
        orgId: v.id("orgs"),
        presetKey: v.string(),
        presetVersion: v.number(),
        overrides: agencyOverridesValidator,
        // Bumped on every save; effectiveFrom is the save time.
        rev: v.number(),
        effectiveFrom: v.number(),
        updatedBy: v.id("members"),
        updatedAt: v.number(),
    }).index("by_orgId", ["orgId"]),

    // Every save of a feature settings row, for effective-dated keys
    // (docs/step-12-phase0-domain-model.md §2.4): a record resolves them
    // from the revision in force at its anchor instant. Append-only.
    settingsRevisions: defineTable({
        orgId: v.id("orgs"),
        // Steps 11 and 12 add "note" and "incident" with their tables.
        feature: v.union(v.literal("agency"), v.literal("note")),
        rev: v.number(),
        effectiveFrom: v.number(),
        presetKey: v.string(),
        presetVersion: v.number(),
        // The feature's overrides validator (a union once others join).
        overrides: v.union(agencyOverridesValidator, noteOverridesValidator),
        savedBy: v.id("members"),
    })
        // The revision in force at an instant (effective-dated keys).
        .index("by_orgId_and_feature_and_effectiveFrom", ["orgId", "feature", "effectiveFrom"])
        // A record's pinned revision (Step 12 incidentReports.settingsRev).
        .index("by_orgId_and_feature_and_rev", ["orgId", "feature", "rev"]),

    // Daily notes settings (Step 11a, docs/step-11-phase0-domain-model.md
    // §4.1): one row per org on the settings layer (lib/settings.ts),
    // written only by an explicit materialize (noteSettings.materialize /
    // materializeForOrg), never as a side effect. No row = the current
    // version of mi_afc_dwihn, live; servicePlans.create, save and
    // applyPreset refuse until it exists. Never deleted (§9).
    noteSettings: defineTable({
        orgId: v.id("orgs"),
        presetKey: v.string(),
        presetVersion: v.number(),
        overrides: noteOverridesValidator,
        rev: v.number(),
        effectiveFrom: v.number(),
        updatedBy: v.id("members"),
        updatedAt: v.number(),
    }).index("by_orgId", ["orgId"]),

    // One sparse document per home (§4.2): a missing field inherits the
    // org's. shiftLayouts are effective-dated versions (≤ 10), filed
    // history never rewritten. Never deleted (§9).
    noteHomeSettings: defineTable({
        orgId: v.id("orgs"),
        homeId: v.id("homes"),
        shiftLayouts: v.optional(v.array(homeLayoutVersionValidator)),
        updatedBy: v.id("members"),
        updatedAt: v.number(),
    })
        // At most one per home (.unique()).
        .index("by_homeId", ["homeId"])
        .index("by_orgId", ["orgId"]),

    // One row per version of a resident's service plan (§4.3). PHI (goals,
    // descriptions, CRSP and SC/CM names): fake data only until the BAA.
    // At most one active version per (resident, effectiveFrom). Patched only
    // for status (withdraw), confirmedAt/By and usedAt; immutable and not
    // withdrawable once usedAt is set. Never deleted (§9).
    servicePlans: defineTable({
        orgId: v.id("orgs"),
        residentId: v.id("residents"),
        status: planStatusValidator,
        // Home-local "YYYY-MM-DD" (the resident's home at creation).
        effectiveFrom: v.string(),
        // "No notes from this date": form unset, the lists empty.
        notesOff: v.optional(v.literal(true)),
        form: v.optional(formRefValidator),
        program: v.optional(serviceTypeValidator),
        crspName: v.optional(v.string()),
        scCmName: v.optional(v.string()),
        goals: v.array(v.string()),
        authorized: v.array(planAuthorizedValidator),
        objectives: v.array(planObjectiveValidator),
        confirmedAt: v.optional(v.number()),
        confirmedBy: v.optional(v.id("members")),
        // Set when a note first binds this version (Step 11b).
        usedAt: v.optional(v.number()),
        createdBy: v.id("members"),
    })
        // The version for a date (.lte(date).order("desc").first()) and
        // history (.take(100)).
        .index("by_residentId_and_status_and_effectiveFrom", ["residentId", "status", "effectiveFrom"])
        // markEnteredInError: .gt("usedAt", 0).first().
        .index("by_residentId_and_usedAt", ["residentId", "usedAt"])
        .index("by_orgId", ["orgId"]),

    // A monthly weight (Step 10b, §3.5, R 400.691(1)(g)). A mistyped weight
    // is voided, not edited.
    residentWeights: defineTable({
        orgId: v.id("orgs"),
        residentId: v.id("residents"),
        measuredOn: v.string(),
        pounds: v.number(),
        recordedBy: v.id("members"),
        voidedAt: v.optional(v.number()),
        voidedBy: v.optional(v.id("members")),
    })
        // The latest 24 in details; the last weight for compliance.
        .index("by_residentId_and_voidedAt_and_measuredOn", ["residentId", "voidedAt", "measuredOn"])
        .index("by_orgId", ["orgId"]),
});

export default schema;
