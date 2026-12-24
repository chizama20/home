import { badgeText, relativeTime } from "@/features/notifications/lib/notification-copy";
import type { MyRequest } from "../api/use-my-requests";
import { localDateString } from "../../../../convex/lib/localTime";
import { formatClock, formatShiftRange, formatShortDate } from "../../../../convex/lib/shiftFormat";

// Words for shift requests: the staff controls ("Requested · Cancel"),
// "Your requests" outcomes, and the admin Requests inbox. Every time reads
// in the shift's own home zone. Always "pending request", never bare
// "pending" (GLOSSARY.md).

type ShiftAt = { startsAt: number; timezone: string; homeName: string };
type ShiftSpan = ShiftAt & { endsAt: number };

export type RequestKind = "claim" | "drop";

// "7 AM", "7:30 AM": a clock as it's said aloud.
const spokenClock = (ms: number, timeZone: string) => formatClock(ms, timeZone).replace(":00 ", " ");

// Names a shift for screen readers and confirmations:
// "Sat, Dec 27, 7 AM shift at Maple House".
export function spokenShift({ startsAt, timezone, homeName }: ShiftAt): string {
  const date = formatShortDate(localDateString(startsAt, timezone));
  return `${date}, ${spokenClock(startsAt, timezone)} shift at ${homeName}`;
}

// A shift read out of any schedule's context, with its date and home:
// "Sat, Dec 27 · 7:00 AM – 3:00 PM · Maple House".
export function shiftHeading({ startsAt, endsAt, timezone, homeName }: ShiftSpan): string {
  const date = formatShortDate(localDateString(startsAt, timezone));
  return `${date} · ${formatShiftRange(startsAt, endsAt, timezone)} · ${homeName}`;
}

// The state line of a pending request on its shift.
export const pendingLabel = (kind: RequestKind) => (kind === "claim" ? "Requested" : "Asked to drop");

// What kind of request it is, in a list of them.
export const kindLabel = (kind: RequestKind) =>
  kind === "claim" ? "Open shift request" : "Drop request";

export type OutcomeTone = "success" | "warning" | "muted";

export type Outcome = { label: string; detail: string | null; tone: OutcomeTone };

type ClosedRequest = Pick<MyRequest, "kind" | "status" | "closedBecause">;

// How a request ended, for "Your requests". Null for one still pending and
// for one the person cancelled themselves (they know). Green when it went
// their way; amber when they must still show up.
export function requestOutcome(request: ClosedRequest): Outcome | null {
  const claim = request.kind === "claim";
  switch (request.closedBecause) {
    case "shiftFilled":
      return { label: "Not approved", detail: "Someone else got this shift.", tone: "muted" };
    case "shiftChanged":
      return {
        label: "Closed",
        detail: "The shift changed. Ask again if you still need to.",
        tone: "muted",
      };
    case "shiftRemoved":
      return { label: "Closed", detail: "The shift was removed.", tone: "muted" };
    case "memberDeactivated":
      return { label: "Closed", detail: null, tone: "muted" };
    case "timeOffApproved":
      return { label: "Closed", detail: "Your time off then was approved.", tone: "muted" };
    case null:
      break;
    default: {
      const unhandled: never = request.closedBecause;
      return unhandled;
    }
  }
  switch (request.status) {
    case "approved":
      return {
        label: "Approved",
        detail: claim ? "You're on this shift." : "You're off this shift.",
        tone: "success",
      };
    case "denied":
      return claim
        ? { label: "Not approved", detail: null, tone: "muted" }
        : { label: "Not approved", detail: "You're still on this shift.", tone: "warning" };
    case "expired":
      return claim
        ? { label: "No answer", detail: "Nobody answered before it started.", tone: "muted" }
        : { label: "No answer", detail: "You stayed on this shift.", tone: "warning" };
    case "pending":
    case "cancelled":
      return null;
  }
}

// How someone is named in the inbox (auth names are optional).
export const requesterName = (name: string | null) => name ?? "Unnamed member";

// Who asked, as the inbox speaks of them. `isSelf`: the admin's own
// request (an org may have one admin), which reads "You" / "your".
export type Who = { requesterName: string | null; isSelf?: boolean };

// "Jo Park" / "You".
export const whoName = (who: Who) => (who.isSelf ? "You" : requesterName(who.requesterName));
// "Jo Park's" / "your".
export const whose = (who: Who) => (who.isSelf ? "your" : `${requesterName(who.requesterName)}'s`);
// "Jo Park is" / "You're".
export const whoIs = (who: Who) => (who.isSelf ? "You're" : `${requesterName(who.requesterName)} is`);

type ShiftWho = Who & { kind: RequestKind };

// One requester's line in the inbox: "Jo Park wants this shift",
// "Jo Park can't make it", "You want this shift".
export function requesterLine(request: ShiftWho): string {
  if (request.kind === "drop") return `${whoName(request)} can't make it`;
  return request.isSelf ? "You want this shift" : `${whoName(request)} wants this shift`;
}

// Where a refusal belongs once its row has gone: "Jo Park wants this
// shift · Sat, Dec 27 · 7:00 AM – 3:00 PM · Maple House".
export const requestContext = (request: ShiftWho, shift: ShiftSpan) =>
  `${requesterLine(request)} · ${shiftHeading(shift)}`;

// The Approve button's words: approving a drop opens the shift, so say so.
export const approveLabel = (kind: RequestKind) =>
  kind === "claim" ? "Approve" : "Approve: shift becomes open";

// The Approve / Deny buttons' accessible names, starting with their visible
// words: "Approve Jo Park's request for the Sat, Dec 27, 7 AM shift at
// Maple House", "Approve: shift becomes open. Jo Park can't make the …".
export function decideLabel(decision: "approve" | "deny", request: ShiftWho, shift: ShiftAt): string {
  const what = `the ${spokenShift(shift)}`;
  if (decision === "approve" && request.kind === "drop") {
    return `${approveLabel("drop")}. ${whoName(request)} can't make ${what}`;
  }
  return `${decision === "approve" ? "Approve" : "Deny"} ${whose(request)} request for ${what}`;
}

// Under a shift's heading in the inbox: "3 people asked", "1 person asked".
// Null for drops alone (each row already says it).
export function groupSummary(requests: readonly { kind: RequestKind }[]): string | null {
  const claims = requests.filter((r) => r.kind === "claim").length;
  if (claims === 0) return null;
  return `${claims} ${claims === 1 ? "person" : "people"} asked`;
}

// When a request came in: "Asked 2 hr ago", "Asked yesterday",
// "Asked Dec 3" (in the reader's own zone).
export function askedAgo(createdAt: number, now: number, timeZone: string): string {
  const ago = relativeTime(createdAt, now, timeZone);
  if (ago === "Just now" || ago === "Yesterday") return `Asked ${ago.toLowerCase()}`;
  return `Asked ${ago}`;
}

// The inbox's line after a decision. `otherClaims`: other people who asked
// for the same open shift (approving one denies them).
export function decisionText(
  decision: "approve" | "deny",
  request: ShiftWho,
  shift: ShiftAt,
  otherClaims: number,
): string {
  const what = `the ${spokenShift(shift)}`;
  if (decision === "deny") {
    return request.kind === "claim"
      ? `Denied ${whose(request)} request for ${what}.`
      : `Denied. ${whoIs(request)} still on ${what}.`;
  }
  if (request.kind === "drop") return `Approved. ${whoIs(request)} off ${what}. It's now an open shift.`;
  const others =
    otherClaims === 0
      ? ""
      : ` ${otherClaims} other ${otherClaims === 1 ? "request was" : "requests were"} denied.`;
  return `Approved. ${whoIs(request)} now on ${what}.${others}`;
}

// How many requests are pending; `more` when there are more than counted
// (requests.pendingCount, or the inbox's own list).
export type PendingCount = { count: number; more: boolean };

// "3", "100+".
const countText = ({ count, more }: PendingCount) => `${count}${more ? "+" : ""}`;

// "Requests (3)", "Requests (100+)", or just "Requests" with none.
export function inboxTitle(total: PendingCount): string {
  if (total.count === 0) return "Requests";
  return `Requests (${countText(total)})`;
}

// The Dash card's link to the full inbox: "See all 12 requests",
// "See all 100+ requests".
export const seeAllText = (total: PendingCount) => `See all ${countText(total)} requests`;

// The Dash rail item's badge for admins: "3" with "3 pending requests"
// for screen readers ("99+" past the cap). Null with none.
export function requestsBadge(total: PendingCount): { text: string; label: string } | null {
  const text = badgeText({ count: Math.min(total.count, 99), more: total.more || total.count > 99 });
  if (text === null) return null;
  return { text, label: `${text} pending ${total.count === 1 && !total.more ? "request" : "requests"}` };
}
