import type { Doc } from "../../../../convex/_generated/dataModel";

export type InactiveOrgStatus = Exclude<Doc<"orgs">["status"], "approved">;

// What an org that isn't approved is called wherever its status shows (the
// org picker's badges, the inactive org screen). Approved orgs carry no label.
export const ORG_STATUS_LABELS: Record<InactiveOrgStatus, string> = {
  pending: "Pending review",
  rejected: "Not approved",
  suspended: "Suspended",
};
