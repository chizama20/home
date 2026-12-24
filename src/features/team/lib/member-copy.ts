import type { PendingInvite } from "@/features/invites/api/use-invites";
import { normalizeEmail } from "../../../../convex/lib/emailAddress";
import { localDateString } from "../../../../convex/lib/localTime";
import { formatPunchClock } from "../../../../convex/lib/punchRules";
import { formatShortDate } from "../../../../convex/lib/shiftFormat";
import type { Member } from "../api/use-members";
import type { MemberOpenPunch } from "../api/use-open-punch";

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

// An open clock-in (punches.openOf), the parts the warning reads.
export type OpenPunch = Pick<NonNullable<MemberOpenPunch>, "homeName" | "clockInAt" | "timezone">;

// The deactivate dialog's warning when the person is clocked in (Step 8
// §6.1): "Jo Park is clocked in at Maple House since 6:58 AM. Deactivating
// flags this for you to close. Any shift they're clocked in to stays
// theirs." The date is added when they clocked in
// before today (in the home's zone). The caller deactivating themselves
// reads "You're clocked in …" and leaves it for another admin.
export function clockedInWarning(
  member: Pick<Member, "name" | "email" | "isSelf">,
  punch: OpenPunch,
  now: number,
): string {
  const tz = punch.timezone;
  const day = localDateString(punch.clockInAt, tz);
  const time = formatPunchClock(punch.clockInAt, tz);
  const since = day === localDateString(now, tz) ? time : `${formatShortDate(day)}, ${time}`;
  return member.isSelf
    ? `You're clocked in at ${punch.homeName} since ${since}. Deactivating flags this for another admin to close. Any shift you're clocked in to stays yours.`
    : `${memberName(member)} is clocked in at ${punch.homeName} since ${since}. Deactivating flags this for you to close. Any shift they're clocked in to stays theirs.`;
}
