// The words of every schedule notice, in-app and email alike, built from a
// notification's kind, ids and instants at read/send time. Free of server
// imports. Prints only the home name, dates and times: never a shift note,
// never anything about residents (PLAN.md §11, Dec 20 and Dec 21).
import { localDateString } from "./localTime";
import { formatMonthDay, formatShiftWhen } from "./shiftFormat";

export type ShiftNoticeKind = "shiftAssigned" | "shiftChanged" | "shiftRemoved";

// How a member's shift request ended (Step 6c).
export type RequestDecidedFields = {
  kind: "requestDecided";
  requestKind: "claim" | "drop";
  outcome: "approved" | "denied" | "expired" | "shiftChanged" | "shiftRemoved";
  startsAt: number;
  endsAt: number;
};

// Notices about one shift's instants that may be emailed.
export type ShiftNotice =
  | { kind: ShiftNoticeKind; startsAt: number; endsAt: number }
  | RequestDecidedFields;

// To an admin: a member asked to drop a shift (Step 6c). In-app only. The
// name is the requester's, read at read time.
export type DropRequestedFields = {
  kind: "dropRequested";
  requesterName: string | null;
  startsAt: number;
  endsAt: number;
};

export type NoticeFields =
  | { kind: "shiftsPublished"; weekStartDate: string }
  | ShiftNotice
  | DropRequestedFields;

export type NoticeHome = { name: string; timezone: string };

// "Your schedule for the week of Dec 21 at Maple House is posted"
export function schedulePostedSentence(weekStartDate: string, homeName: string): string {
  return `Your schedule for the week of ${formatMonthDay(weekStartDate)} at ${homeName} is posted`;
}

// A notice's title and one-line body.
export function noticeText(
  notice: NoticeFields,
  home: NoticeHome,
): { title: string; body: string } {
  if (notice.kind === "shiftsPublished") {
    return {
      title: "Schedule posted",
      body: `${schedulePostedSentence(notice.weekStartDate, home.name)}.`,
    };
  }
  const when = formatShiftWhen(notice.startsAt, notice.endsAt, home.timezone);
  if (notice.kind === "requestDecided") return requestDecidedText(notice, when, home.name);
  if (notice.kind === "dropRequested") {
    return {
      title: "Drop request",
      body: `${notice.requesterName ?? "Someone"} can't make ${when} at ${home.name}.`,
    };
  }
  if (notice.kind === "shiftAssigned") {
    return { title: "New shift", body: `You're scheduled to work ${when} at ${home.name}.` };
  }
  if (notice.kind === "shiftChanged") {
    return { title: "Shift updated", body: `You're working ${when} at ${home.name}.` };
  }
  return { title: "Shift removed", body: `You're no longer working ${when} at ${home.name}.` };
}

// How a shift request ended. Never the request's reason.
function requestDecidedText(
  notice: RequestDecidedFields,
  when: string,
  homeName: string,
): { title: string; body: string } {
  const claim = notice.requestKind === "claim";
  switch (notice.outcome) {
    case "approved":
      return {
        title: "Request approved",
        body: claim
          ? `You're scheduled to work ${when} at ${homeName}.`
          : `You're no longer working ${when} at ${homeName}.`,
      };
    case "denied":
      return {
        title: "Request not approved",
        body: claim
          ? `You didn't get the open shift ${when} at ${homeName}.`
          : `You're still working ${when} at ${homeName}.`,
      };
    case "expired":
      return {
        title: "No answer to your request",
        body: claim
          ? `Nobody answered your request for ${when} at ${homeName} before it started.`
          : `Nobody answered your request to drop ${when} at ${homeName}; you're still on this shift.`,
      };
    case "shiftChanged":
      return {
        title: "Request closed",
        body: `Your request about ${when} at ${homeName} was closed because the shift changed. Ask again if you still need to.`,
      };
    case "shiftRemoved":
      return {
        title: "Request closed",
        body: `The shift ${when} at ${homeName} you asked about was removed.`,
      };
  }
}

// A home-local date in the week the notice is about, for the Shifts page's
// ?week= (any day of a week opens that week).
export function noticeWeekDate(notice: NoticeFields, timezone: string): string {
  return notice.kind === "shiftsPublished"
    ? notice.weekStartDate
    : localDateString(notice.startsAt, timezone);
}

// Time-off notices (Step 7b). They belong to no home; `when` is the
// request's own words in its own zone (lib/timeOffRules.ts formatTimeOff).
// Never the request's note.
export type TimeOffNoticeFields =
  | {
      // To admins: asked for, or cancelled approved time off.
      kind: "timeOffRequested" | "timeOffCancelled";
      requesterName: string | null;
      when: string;
    }
  | {
      // To the requester: how their request ended, and what approval did.
      kind: "timeOffDecided";
      outcome: "approved" | "denied" | "cancelled" | "expired";
      openedShiftCount?: number;
      keptShiftCount?: number;
      cancelledClaimCount?: number;
      when: string;
    };

function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// A time-off notice's title and one-line body.
export function timeOffNoticeText(notice: TimeOffNoticeFields): { title: string; body: string } {
  if (notice.kind !== "timeOffDecided") {
    const who = notice.requesterName ?? "Someone";
    return notice.kind === "timeOffRequested"
      ? { title: "Time-off request", body: `${who} asked for ${notice.when} off.` }
      : { title: "Time off cancelled", body: `${who} cancelled their time off for ${notice.when}.` };
  }
  switch (notice.outcome) {
    case "approved": {
      const parts = [`Your time off ${notice.when} is approved.`];
      const opened = notice.openedShiftCount ?? 0;
      const kept = notice.keptShiftCount ?? 0;
      const claims = notice.cancelledClaimCount ?? 0;
      if (opened > 0) {
        parts.push(`${countOf(opened, "shift was", "shifts were")} taken off your schedule.`);
      }
      if (kept > 0) {
        parts.push(`You're still scheduled for ${countOf(kept, "shift", "shifts")} then; talk to your admin.`);
      }
      if (claims > 0) {
        parts.push(`Your request for ${countOf(claims, "open shift", "open shifts")} then was withdrawn.`);
      }
      return { title: "Time off approved", body: parts.join(" ") };
    }
    case "denied":
      return {
        title: "Time off not approved",
        body: `Your time off request for ${notice.when} wasn't approved.`,
      };
    case "cancelled":
      return {
        title: "Time off cancelled",
        body: `An admin cancelled your time off for ${notice.when}.`,
      };
    case "expired":
      return {
        title: "No answer to your time off request",
        body: `Your time off request for ${notice.when} expired without an answer.`,
      };
  }
}

// Where a notice opens, as a path under the site (S4), used by
// notifications.list and the emails alike:
// - the member's own shift kinds -> My shifts on that week;
// - timeOffDecided -> the member's time off list;
// - admin kinds (dropRequested, timeOffRequested, timeOffCancelled) -> the
//   Requests inbox.
export function noticeLink(
  notice:
    | {
        kind: "shiftsPublished" | ShiftNoticeKind | "requestDecided";
        weekDate: string;
      }
    | { kind: "dropRequested" | "timeOffRequested" | "timeOffCancelled" | "timeOffDecided" },
  slug: string,
): string {
  switch (notice.kind) {
    case "dropRequested":
    case "timeOffRequested":
    case "timeOffCancelled":
      return `/${slug}/dash/requests`;
    case "timeOffDecided":
      return `/${slug}/my-shifts/time-off`;
    default:
      return `/${slug}/my-shifts?week=${notice.weekDate}`;
  }
}
