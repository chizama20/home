// The words of every schedule notice, in-app and email alike, built from a
// notification's kind, ids and instants at read/send time. Free of server
// imports. Prints only the home name, dates and times: never a shift note,
// never anything about residents (PLAN.md §11, Dec 20 and Dec 21).
import { formatShortDate, formatWeekday, localDateString } from "./localTime";
import { formatPunchClock, formatPunchRange } from "./punchRules";
import { formatClock, formatMonthDay, formatShiftWhen } from "./shiftFormat";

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

// Punch notices (Steps 8a and 8b). They keep the punch's instants and
// read in the home's zone. Never a note or a fix reason.
export type PunchNoticeFields =
  | { kind: "missedClockOut"; clockInAt: number }
  | {
      kind: "missedClockOutAlert";
      subjectName: string | null;
      clockInAt: number;
      shiftEndsAt?: number;
    }
  | {
      kind: "punchEdited";
      action: "edited" | "added" | "voided" | "checked";
      clockInAt: number;
      clockOutAt?: number;
    }
  | { kind: "correctionRequested"; subjectName: string | null; clockInAt: number }
  | {
      kind: "correctionDecided";
      outcome: "approved" | "changed" | "denied" | "closed";
      clockInAt: number;
      clockOutAt?: number;
    };


// "Tue 7:00 AM" (or "Sun 1:30 AM EST" inside a fall-back hour).
function punchSince(ms: number, timeZone: string): string {
  return `${formatWeekday(localDateString(ms, timeZone))} ${formatPunchClock(ms, timeZone)}`;
}

// A missed clock-out notice's title and one-line body.
export function punchNoticeText(
  notice: PunchNoticeFields,
  home: NoticeHome,
): { title: string; body: string } {
  const since = punchSince(notice.clockInAt, home.timezone);
  if (notice.kind === "missedClockOut") {
    return {
      title: "Still clocked in",
      body: `You're still clocked in at ${home.name} since ${since}. Clock out, or tell us when you left.`,
    };
  }
  // "Tue, Dec 1 at Merritt".
  const dayAt = `${formatShortDate(localDateString(notice.clockInAt, home.timezone))} at ${home.name}`;
  if (notice.kind === "punchEdited") {
    const range = formatPunchRange(notice.clockInAt, notice.clockOutAt, home.timezone);
    switch (notice.action) {
      case "edited":
        return { title: "Hours changed", body: `An admin changed your hours for ${dayAt}: ${range}.` };
      case "checked":
        return { title: "Hours checked", body: `An admin checked your hours for ${dayAt}: ${range}.` };
      case "added":
        return { title: "Hours added", body: `An admin added hours for you for ${dayAt}: ${range}.` };
      case "voided":
        return { title: "Clock-in removed", body: `An admin removed your clock-in for ${dayAt}.` };
    }
  }
  if (notice.kind === "correctionRequested") {
    return {
      title: "Hours fix requested",
      body: `${notice.subjectName ?? "Someone"} asked to fix their hours for ${dayAt}.`,
    };
  }
  if (notice.kind === "correctionDecided") {
    const range = formatPunchRange(notice.clockInAt, notice.clockOutAt, home.timezone);
    switch (notice.outcome) {
      case "approved":
        return { title: "Fix approved", body: `Your hours for ${dayAt} were approved: ${range}.` };
      case "changed":
        return { title: "Fix approved", body: `Your hours for ${dayAt} were set to ${range} by an admin.` };
      case "denied":
        return { title: "Fix not approved", body: `Your fix for ${dayAt} wasn't approved.` };
      case "closed":
        return {
          title: "Fix closed",
          body: `Your fix for ${dayAt} was closed because an admin changed that punch.`,
        };
    }
  }
  let ended = "";
  if (notice.shiftEndsAt !== undefined) {
    const endDate = localDateString(notice.shiftEndsAt, home.timezone);
    const day = endDate === localDateString(notice.clockInAt, home.timezone) ? "" : `${formatWeekday(endDate)} `;
    ended = ` (shift ended ${day}${formatClock(notice.shiftEndsAt, home.timezone)})`;
  }
  return {
    title: "Missed clock-out",
    body: `${notice.subjectName ?? "Someone"} is still clocked in at ${home.name} since ${since}${ended}.`,
  };
}

// Where a notice opens, as a path under the site (S4), used by
// notifications.list and the emails alike:
// - the member's own shift kinds -> My shifts on that week;
// - timeOffDecided -> the member's time off list;
// - admin kinds (dropRequested, timeOffRequested, timeOffCancelled) -> the
//   Requests inbox;
// - missedClockOut -> Dash (the clock card asks "When did you leave?");
// - missedClockOutAlert, correctionRequested -> the Requests inbox;
// - punchEdited, correctionDecided -> My hours on the punch's week.
export function noticeLink(
  notice:
    | {
        kind: "shiftsPublished" | ShiftNoticeKind | "requestDecided" | "punchEdited" | "correctionDecided";
        weekDate: string;
      }
    | {
        kind:
          | "dropRequested"
          | "timeOffRequested"
          | "timeOffCancelled"
          | "timeOffDecided"
          | "missedClockOut"
          | "missedClockOutAlert"
          | "correctionRequested";
      },
  slug: string,
): string {
  switch (notice.kind) {
    case "dropRequested":
    case "timeOffRequested":
    case "timeOffCancelled":
    case "missedClockOutAlert":
    case "correctionRequested":
      return `/${slug}/dash/requests`;
    case "punchEdited":
    case "correctionDecided":
      return `/${slug}/time?week=${notice.weekDate}`;
    case "missedClockOut":
      return `/${slug}/dash`;
    case "timeOffDecided":
      return `/${slug}/my-shifts/time-off`;
    default:
      return `/${slug}/my-shifts?week=${notice.weekDate}`;
  }
}
