import type { Member } from "../api/use-members";

type Role = Member["role"];

export type MemberChange =
  | { kind: "setRole"; role: Role }
  | { kind: "deactivate" }
  | { kind: "reactivate" };

// What the Team page does once a change has saved.
// - leaveOrg: the caller deactivated themselves; go to "/" (the access-ended
//   screen, or their next org).
// - staffDash: the caller made themselves staff; go to Dash.
// - promptPrimaryHome: the member is active with no usable primary home and
//   needs one (PLAN.md §11, Dec 20: demote without a home; reactivate with an
//   archived home).
// - none: confirm in words and stay.
export type FollowUp = "leaveOrg" | "staffDash" | "promptPrimaryHome" | "none";

// An archived primary home counts as none (readers treat it as unset, and
// reactivate clears it).
const hasActiveHome = (member: Pick<Member, "primaryHome">) =>
  member.primaryHome !== null && !member.primaryHome.archived;

// `member` is the row as it was before the change.
//
// Self changes navigate away instead of staying: the change reaches every
// open query in one update, in which resolveSlug drops the caller (null) or
// makes them staff, and the admin queries on this page start throwing
// FORBIDDEN. CurrentOrgProvider and AdminOnly unmount the Team page in that
// same render, before the throwing queries can reach [orgSlug]/error.tsx;
// this navigation is the explicit destination on top of that.
export function memberChangeFollowUp(
  member: Pick<Member, "isSelf" | "role" | "primaryHome">,
  change: MemberChange,
): FollowUp {
  switch (change.kind) {
    case "deactivate":
      return member.isSelf ? "leaveOrg" : "none";
    case "setRole":
      if (change.role === member.role || change.role === "admin") return "none";
      if (member.isSelf) return "staffDash";
      return hasActiveHome(member) ? "none" : "promptPrimaryHome";
    case "reactivate":
      // Staff need a home to work from; an admin only lost one that was set.
      if (hasActiveHome(member)) return "none";
      return member.role === "staff" || member.primaryHome !== null
        ? "promptPrimaryHome"
        : "none";
  }
}
