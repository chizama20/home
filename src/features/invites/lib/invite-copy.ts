import type { Doc } from "../../../../convex/_generated/dataModel";

type Role = Doc<"members">["role"];

// "Staff" / "Admin": a role on its own (lists, the role picker).
export const ROLE_LABELS: Record<Role, string> = { staff: "Staff", admin: "Admin" };

// "a staff member" / "an admin": after "join as", matching the invite email
// (convex/lib/email.ts).
export const ROLE_PHRASES: Record<Role, string> = {
  staff: "a staff member",
  admin: "an admin",
};

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateWithYearFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

// "Dec 27", or "Jan 3, 2027" outside the current year, in the viewer's time
// zone.
export const formatInviteDate = (ms: number, now: number) =>
  new Date(ms).getFullYear() === new Date(now).getFullYear()
    ? dateFormat.format(ms)
    : dateWithYearFormat.format(ms);
