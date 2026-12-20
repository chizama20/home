import type { OrgStatus } from "./api/use-platform-orgs";

export type ConfirmAction = "approve" | "reinstate";
export type NoteAction = "reject" | "suspend";
export type ReviewAction = ConfirmAction | NoteAction;

interface ReviewActionCopy {
  label: string;
  pendingLabel: string;
  title: (name: string) => string;
  description: string;
  done: (name: string) => string;
  // Positive actions are the row's primary button.
  tone: "positive" | "negative";
}

export const REVIEW_ACTIONS: Record<ReviewAction, ReviewActionCopy> = {
  approve: {
    label: "Approve",
    pendingLabel: "Approving…",
    title: (name) => `Approve ${name}?`,
    description:
      "Its admin gets access right away and is asked to add their first home.",
    done: (name) => `${name} approved.`,
    tone: "positive",
  },
  reject: {
    label: "Reject",
    pendingLabel: "Rejecting…",
    title: (name) => `Reject ${name}?`,
    description:
      "The organization's admin sees this note and can change the name and resubmit.",
    done: (name) => `${name} rejected.`,
    tone: "negative",
  },
  suspend: {
    label: "Suspend",
    pendingLabel: "Suspending…",
    title: (name) => `Suspend ${name}?`,
    description:
      "Everyone in the organization loses access until you reinstate it. Only platform admins see this note.",
    done: (name) => `${name} suspended.`,
    tone: "negative",
  },
  reinstate: {
    label: "Reinstate",
    pendingLabel: "Reinstating…",
    title: (name) => `Reinstate ${name}?`,
    description:
      "Everyone in the organization gets access again. The suspension note is cleared.",
    done: (name) => `${name} reinstated.`,
    tone: "positive",
  },
};

// What a platform admin can do from each status (PLAN.md §11 status machine).
// rejected -> pending is the org admin's resubmit, not a platform action.
export const ACTIONS_BY_STATUS: Record<OrgStatus, readonly ReviewAction[]> = {
  pending: ["approve", "reject"],
  rejected: ["approve"],
  approved: ["suspend"],
  suspended: ["reinstate"],
};

export const isNoteAction = (action: ReviewAction): action is NoteAction =>
  action === "reject" || action === "suspend";

// Tab order on /admin/orgs: the work queue first.
export const STATUS_TABS: readonly { status: OrgStatus; label: string }[] = [
  { status: "pending", label: "Pending" },
  { status: "rejected", label: "Rejected" },
  { status: "approved", label: "Approved" },
  { status: "suspended", label: "Suspended" },
];
