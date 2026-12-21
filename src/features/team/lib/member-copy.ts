import type { PendingInvite } from "@/features/invites/api/use-invites";
import { normalizeEmail } from "../../../../convex/lib/emailAddress";
import type { Member } from "../api/use-members";

// How a member is named in rows, dialogs and confirmations: their name, else
// their email (auth fields are optional).
export const memberName = (member: Pick<Member, "name" | "email">) =>
  member.name ?? member.email ?? "Unnamed member";

// What members.deactivate reports about the person's upcoming shifts.
export type OpenedShifts = { openedShifts: number; more: boolean };

// The confirmation after a deactivation: "Jo Park deactivated. 3 upcoming
// shifts are now open shifts." `more`: the rest are still being opened.
export const deactivatedNotice = (
  member: Pick<Member, "name" | "email">,
  { openedShifts, more }: OpenedShifts,
) => {
  const name = `${memberName(member)} deactivated.`;
  if (openedShifts === 0 && !more) return name;
  const count =
    openedShifts === 1
      ? "1 upcoming shift is now an open shift."
      : `${openedShifts} upcoming shifts are now open shifts.`;
  return more ? `${name} ${count} More are being opened.` : `${name} ${count}`;
};

// The pending invite (expired ones included) for a member's email, if any.
// Reactivating revokes it (members.reactivate). Emails on invites are stored
// normalized; the member's comes from their account as typed.
export const pendingInviteFor = (
  member: Pick<Member, "email">,
  invites: readonly PendingInvite[] | undefined,
): PendingInvite | undefined => {
  const email = normalizeEmail(member.email);
  if (email === "") return undefined;
  return invites?.find((invite) => invite.email === email);
};
