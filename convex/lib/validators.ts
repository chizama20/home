import { v } from "convex/values";

// Shared by schema.ts and function return validators so they can't drift.
export const memberRoleValidator = v.union(
  v.literal("admin"),
  v.literal("staff"),
);

export const memberStatusValidator = v.union(
  v.literal("active"),
  v.literal("deactivated"),
);

// "Expired" is not a stored status: it is a pending invite past expiresAt.
export const inviteStatusValidator = v.union(
  v.literal("pending"),
  v.literal("accepted"),
  v.literal("revoked"),
);

export const orgStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
  v.literal("suspended"),
);

export const platformAuditActionValidator = v.union(
  v.literal("platform.approveOrg"),
  v.literal("platform.rejectOrg"),
  v.literal("platform.suspendOrg"),
  v.literal("platform.reinstateOrg"),
);

// An org's review state before or after a platform action.
export const orgReviewStateValidator = v.object({
  status: orgStatusValidator,
  reviewNote: v.optional(v.string()),
});

// "draft" until published (Step 6b); staff never see drafts.
export const shiftStatusValidator = v.union(
  v.literal("draft"),
  v.literal("published"),
);

// Shift requests (Step 6c). "swap" may come later.
export const shiftRequestKindValidator = v.union(
  v.literal("claim"),
  v.literal("drop"),
);

// "expired": still pending when the shift started (closed by the scheduled
// shiftRequests.expire).
export const shiftRequestStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("denied"),
  v.literal("cancelled"),
  v.literal("expired"),
);

// How a request ended, for the requestDecided notification: an admin's
// answer, no answer by the shift's start, or closed by an admin's edit or
// removal of the shift.
export const shiftRequestOutcomeValidator = v.union(
  v.literal("approved"),
  v.literal("denied"),
  v.literal("expired"),
  v.literal("shiftChanged"),
  v.literal("shiftRemoved"),
);

// Why a request was closed without being decided on directly
// (lib/shiftRequests.ts).
export const shiftRequestClosedBecauseValidator = v.union(
  v.literal("shiftFilled"),
  v.literal("shiftChanged"),
  v.literal("shiftRemoved"),
  v.literal("memberDeactivated"),
);
