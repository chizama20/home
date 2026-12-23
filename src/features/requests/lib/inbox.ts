import {
  requesterName,
  whoIs,
  whoName,
  whose,
  type PendingCount,
  type RequestKind,
  type Who,
} from "./request-copy";

// The admin Requests inbox (requests.inbox): shift requests grouped by
// shift, and time-off requests, as one list soonest first, plus the words
// for time off and its approve dialog. Times arrive formatted in their own
// zone (`when`), so nothing here formats a time-off range.

type ShiftRequestItem = {
  type: "shift";
  _id: string;
  kind: RequestKind;
  shiftId: string;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
};

type TimeOffItem = { type: "timeOff"; _id: string; startsAt: number; endsAt: number };

// A shift and its pending requests, in the server's order (soonest asked
// first within a shift).
export type ShiftGroup<S extends ShiftRequestItem> = {
  shiftId: S["shiftId"];
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
  requests: S[];
};

// One thing in the inbox. A discriminated union: every switch on `kind`
// ends in a `never` check so a new kind breaks the build until handled.
export type InboxItem<S extends ShiftRequestItem, T extends TimeOffItem> =
  | { kind: "shift"; key: string; startsAt: number; group: ShiftGroup<S> }
  | { kind: "timeOff"; key: string; startsAt: number; request: T };

// The server's flat list as inbox items: shift requests grouped by shift
// (the group sits where its first request was), time off one per item,
// soonest first.
export function inboxItems<I extends ShiftRequestItem | TimeOffItem>(
  items: readonly I[],
): InboxItem<Extract<I, { type: "shift" }>, Extract<I, { type: "timeOff" }>>[] {
  type S = Extract<I, { type: "shift" }>;
  type T = Extract<I, { type: "timeOff" }>;
  const out: InboxItem<S, T>[] = [];
  const groups = new Map<string, ShiftGroup<S>>();
  for (const item of items) {
    if (item.type === "timeOff") {
      out.push({ kind: "timeOff", key: `timeOff-${item._id}`, startsAt: item.startsAt, request: item as T });
      continue;
    }
    const request = item as S;
    const group = groups.get(request.shiftId);
    if (group !== undefined) {
      group.requests.push(request);
      continue;
    }
    const next: ShiftGroup<S> = {
      shiftId: request.shiftId,
      homeName: request.homeName,
      timezone: request.timezone,
      startsAt: request.startsAt,
      endsAt: request.endsAt,
      requests: [request],
    };
    groups.set(request.shiftId, next);
    out.push({ kind: "shift", key: `shift-${request.shiftId}`, startsAt: request.startsAt, group: next });
  }
  return out.sort((a, b) => a.startsAt - b.startsAt);
}

// The request ids an item answers, in display order.
export function itemRequestIds(item: InboxItem<ShiftRequestItem, TimeOffItem>): string[] {
  switch (item.kind) {
    case "shift":
      return item.group.requests.map((r) => r._id);
    case "timeOff":
      return [item.request._id];
    default: {
      const unhandled: never = item;
      return unhandled;
    }
  }
}

// The items the inbox still shows by the client clock: shift requests
// until their shift starts, time off until it ends (the server's rules).
export function liveInboxItems<I extends { type: "shift" | "timeOff"; startsAt: number; endsAt: number }>(
  items: readonly I[],
  clientNow: number,
): I[] {
  return items.filter((i) => (i.type === "shift" ? i.startsAt : i.endsAt) > clientNow);
}

// When each item leaves the list, for the subscription's clock
// (nextQueryNow): a shift request at its start, time off at its end.
export const inboxExpiries = (items: readonly { type: "shift" | "timeOff"; startsAt: number; endsAt: number }[]) =>
  items.map((i) => ({ startsAt: i.type === "shift" ? i.startsAt : i.endsAt }));

// Marks the admin's own requests (a shift request's requester, a time
// off's member), so the inbox says "You" / "your".
export function markSelf<
  I extends { type: "shift"; requesterId: string } | { type: "timeOff"; memberId: string },
>(items: readonly I[], memberId: string): (I & { isSelf: boolean })[] {
  return items.map((item) => ({
    ...item,
    isSelf: (item.type === "shift" ? item.requesterId : item.memberId) === memberId,
  }));
}

// How many requests the inbox holds (`more` when the server truncated).
export const inboxCount = (data: { items: readonly unknown[]; truncated: boolean }): PendingCount => ({
  count: data.items.length,
  more: data.truncated,
});

// ---- Time off ----

type TimeOffWho = Who & { when: string };

// A time-off item's heading, name first: "Jo Park · Time off",
// "You · Time off".
export const timeOffHeading = (who: Who) => `${whoName(who)} · Time off`;

// The server counts affected shifts to 21; 21 reads "20+".
const AFFECTED_CAP = 21;

// "No shifts affected", "Affects 1 shift", "Affects 20+ shifts".
export function affectedSummary(count: number): string {
  if (count === 0) return "No shifts affected";
  if (count >= AFFECTED_CAP) return "Affects 20+ shifts";
  return `Affects ${count} ${count === 1 ? "shift" : "shifts"}`;
}

// Under the heading: "Dec 24–26 · All day · Affects 2 shifts",
// "Thu, Dec 24, 6:00 PM – 10:00 PM · No shifts affected".
export const timeOffLine = (request: { when: string; allDay: boolean; affectedShiftCount: number }) =>
  [request.when, ...(request.allDay ? ["All day"] : []), affectedSummary(request.affectedShiftCount)].join(
    " · ",
  );

// Where a refusal belongs once its row has gone: "Jo Park · Time off ·
// Dec 24–26".
export const timeOffContext = (request: TimeOffWho) => `${timeOffHeading(request)} · ${request.when}`;

// The Approve / Deny buttons' accessible names for time off.
export const timeOffDecideLabel = (decision: "approve" | "deny", request: TimeOffWho) =>
  `${decision === "approve" ? "Approve" : "Deny"} ${whose(request)} time off ${request.when}`;

// The approve dialog's title: "Approve Jo Park's time off Dec 24–26?",
// "Approve your time off Dec 24–26?".
export const approveTimeOffTitle = (request: TimeOffWho) =>
  `Approve ${whose(request)} time off ${request.when}?`;

// Under the title, unless it's the admin's own: who hears about it.
export const approveTimeOffNote = (who: Who) =>
  who.isSelf ? null : `${requesterName(who.requesterName)} gets an email with your answer.`;

// Above the affected shifts: "These 2 shifts become open shifts.", or with
// "Keep them assigned": "These 2 shifts stay assigned to Jo Park.".
export function affectedShiftsLead(count: number, keep: boolean, who: Who): string {
  if (count === 0) {
    const has = who.isSelf ? "You have" : `${requesterName(who.requesterName)} has`;
    return `${has} no shifts then. Nothing on the schedule changes.`;
  }
  const these = count === 1 ? "This shift" : `These ${count} shifts`;
  const to = who.isSelf ? "you" : requesterName(who.requesterName);
  if (keep) return `${these} ${count === 1 ? "stays" : "stay"} assigned to ${to}.`;
  return count === 1 ? `${these} becomes an open shift.` : `${these} become open shifts.`;
}

// Above the shifts they've already clocked in to (Step 8a): these always
// stay theirs. "This shift stays assigned (clocked in).", "These 2 shifts
// stay assigned (clocked in)."
export const clockedInShiftsLead = (count: number) =>
  count === 1 ? "This shift stays assigned (clocked in)." : `These ${count} shifts stay assigned (clocked in).`;

// Under "Keep them assigned".
export const keepShiftsHint = (who: Who) =>
  `${who.isSelf ? "You stay" : `${requesterName(who.requesterName)} stays`} on these shifts. Find cover or change them yourself.`;

// A coverage gap: "Maple House would have no one on duty Sat, Dec 26,
// 7:00 AM – 3:00 PM."
export const gapText = (gap: { homeName: string; when: string }) =>
  `${gap.homeName} would have no one on duty ${gap.when}.`;

const countOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// The inbox's line after a time-off decision.
export function timeOffDecisionText(
  decision: "approve" | "deny",
  request: TimeOffWho,
  result: { openedShifts: number; keptShifts: number; cancelledClaims: number } | null,
): string {
  if (decision === "deny") return `Denied ${whose(request)} time off ${request.when}.`;
  const parts = [`Approved. ${whoIs(request)} off ${request.when}.`];
  if (result !== null && result.openedShifts > 0) {
    parts.push(`${countOf(result.openedShifts, "shift is", "shifts are")} now open.`);
  }
  if (result !== null && result.keptShifts > 0) {
    const them = request.isSelf ? "you" : "them";
    parts.push(`${countOf(result.keptShifts, "shift stays", "shifts stay")} assigned to ${them}.`);
  }
  if (result !== null && result.cancelledClaims > 0) {
    parts.push(
      `${countOf(result.cancelledClaims, "open shift request was", "open shift requests were")} withdrawn.`,
    );
  }
  return parts.join(" ");
}
