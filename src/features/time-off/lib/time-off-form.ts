import { getErrorField, getErrorMessage } from "@/lib/errors";
import { TIME_OFF_NOTE_MAX } from "../../../../convex/lib/requestRules";
import { formatTimeOff, MAX_TIME_OFF_DAYS } from "../../../../convex/lib/timeOffRules";
import {
  addLocalDays,
  formatShortDate,
  formatWallTime,
  isLocalDate,
  isLocalTime,
} from "../../../../convex/lib/localTime";

// The time-off request form and the "My time off" lists (Step 7b,
// docs/step-7-phase0-domain-model.md §9a). Whole days by default: a first
// and last day (the same date for one day). "Specific hours" (More
// options) adds a start and end time; an end time at or before the start
// on the same date ends the next day (overnight). Dates and times are in
// the member's zone.

export type TimeOffForm = {
  startDate: string;
  endDate: string;
  specificHours: boolean;
  startTime: string;
  endTime: string;
  note: string;
};

export type TimeOffField = "startDate" | "endDate" | "startTime" | "endTime" | "note";

export type FieldErrors = Partial<Record<TimeOffField, string>>;

// What `timeOff.request` takes (orgId added by the hook).
export type TimeOffArgs = {
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  note?: string;
};

// A fresh form: today, all day.
export const emptyTimeOffForm = (today: string): TimeOffForm => ({
  startDate: today,
  endDate: today,
  specificHours: false,
  startTime: "09:00",
  endTime: "17:00",
  note: "",
});

// Picking a first day moves the last day along when it was the same day
// (one day off stays one day) or would now be before it.
export function withStartDate(form: TimeOffForm, startDate: string): TimeOffForm {
  const keepEnd = form.endDate !== form.startDate && form.endDate >= startDate;
  return { ...form, startDate, endDate: keepEnd ? form.endDate : startDate };
}

// True when specific hours run past midnight on what reads as one date
// (an end time before the start; the same time is an error, not 24 hours).
export const endsNextDay = (form: TimeOffForm) =>
  form.specificHours &&
  form.endDate === form.startDate &&
  isLocalTime(form.startTime) &&
  isLocalTime(form.endTime) &&
  form.endTime < form.startTime;

// The end date sent: the next day for an overnight end.
const sentEndDate = (form: TimeOffForm) =>
  endsNextDay(form) && isLocalDate(form.endDate) ? addLocalDays(form.endDate, 1) : form.endDate;

export function toRequestArgs(form: TimeOffForm): TimeOffArgs {
  const note = form.note.trim();
  return {
    allDay: !form.specificHours,
    startDate: form.startDate,
    endDate: sentEndDate(form),
    ...(form.specificHours ? { startTime: form.startTime, endTime: form.endTime } : {}),
    ...(note === "" ? {} : { note }),
  };
}

// Days from `from` to `to`, counting both.
function daysInclusive(from: string, to: string): number {
  const ms = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8)) -
    Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8));
  return Math.round(ms / 86_400_000) + 1;
}

// What's wrong before sending, per field, worded like the server. The
// server still decides the exact cases (a time skipped by a clock change,
// a time already passed today).
export function validateTimeOff(form: TimeOffForm, today: string): FieldErrors {
  const errors: FieldErrors = {};
  const tooLong = `Time off can be at most ${MAX_TIME_OFF_DAYS} days`;
  if (!isLocalDate(form.startDate)) errors.startDate = "Enter a valid start date";
  else if (form.startDate < today) errors.startDate = "Pick today or a later date";
  if (!isLocalDate(form.endDate)) errors.endDate = "Enter a valid end date";
  else if (isLocalDate(form.startDate)) {
    if (form.endDate < form.startDate) {
      errors.endDate = "The end date can't be before the start date";
    } else if (!form.specificHours && daysInclusive(form.startDate, form.endDate) > MAX_TIME_OFF_DAYS) {
      errors.endDate = tooLong;
    }
  }
  if (form.specificHours) {
    if (!isLocalTime(form.startTime)) errors.startTime = "Enter a start time";
    if (!isLocalTime(form.endTime)) errors.endTime = "Enter an end time";
    const comparable =
      errors.startDate === undefined &&
      errors.endDate === undefined &&
      errors.startTime === undefined &&
      errors.endTime === undefined;
    if (comparable) {
      if (form.endDate === form.startDate && form.endTime === form.startTime) {
        errors.endTime = "Time off must end after it starts";
      } else {
        // Like the server: the end may be at most the start's wall time 60
        // local days later.
        const latest = addLocalDays(form.startDate, MAX_TIME_OFF_DAYS);
        const end = sentEndDate(form);
        if (end > latest || (end === latest && form.endTime > form.startTime)) {
          errors.endDate = tooLong;
        }
      }
    }
  }
  if (form.note.trim().length > TIME_OFF_NOTE_MAX) {
    errors.note = `Keep the note under ${TIME_OFF_NOTE_MAX} characters`;
  }
  return errors;
}

// The line under the dates while filling in: "Thu, Dec 24 (1 day)",
// "Dec 24–26 (3 days)", or for overnight hours "Ends Fri, Dec 25 at
// 7:00 AM". Null when there's nothing useful to say.
export function previewText(form: TimeOffForm): string | null {
  if (!isLocalDate(form.startDate) || !isLocalDate(form.endDate) || form.endDate < form.startDate) {
    return null;
  }
  if (form.specificHours) {
    if (!endsNextDay(form)) return null;
    return `Ends ${formatShortDate(sentEndDate(form))} at ${formatWallTime(form.endTime)}`;
  }
  const days = daysInclusive(form.startDate, form.endDate);
  const when = formatTimeOff({
    allDay: true,
    startDate: form.startDate,
    endDate: form.endDate,
    timezone: "UTC",
    startsAt: 0,
    endsAt: 0,
  });
  return `${when} (${days} ${days === 1 ? "day" : "days"})`;
}

export type FormError = { field: TimeOffField | "form"; message: string };

const FORM_FIELDS: ReadonlySet<string> = new Set<TimeOffField>([
  "startDate",
  "endDate",
  "startTime",
  "endTime",
  "note",
]);

// A failed request's message, under its field when the server names one
// (an end time when the form has no hours goes under the last day);
// everything else (overlapping time off, too many requests, no home)
// above Send.
export function toFormError(err: unknown, specificHours: boolean): FormError {
  const field = getErrorField(err);
  const message = getErrorMessage(err, "Could not send your request. Try again.");
  if (field === null || !FORM_FIELDS.has(field)) return { field: "form", message };
  if (!specificHours && (field === "startTime" || field === "endTime")) {
    return { field: field === "startTime" ? "startDate" : "endDate", message };
  }
  return { field: field as TimeOffField, message };
}

// The fields of a `timeOff.mine` item the lists read.
export type TimeOffItem = {
  status: "pending" | "approved" | "denied" | "cancelled" | "expired";
  allDay: boolean;
  startsAt: number;
  endsAt: number;
  closedBecause: "memberDeactivated" | null;
};

export type StatusTone = "success" | "muted";

export type StatusView = { label: string; detail: string | null; tone: StatusTone };

// Who answers, as the requester reads it: staff have "your admin"; an
// admin's own request is answered by any admin (themselves included, from
// Requests, when they're the only one).
const answerer = (isAdmin: boolean) => (isAdmin ? "an admin" : "your admin");

// A request's state in plain words: "Asked · Waiting for your admin",
// "Approved", "Denied", "Cancelled", "No answer · It ended before your
// admin answered".
export function statusView(item: TimeOffItem, now: number, isAdmin = false): StatusView {
  switch (item.status) {
    case "pending":
      return {
        label: "Asked",
        detail: isAdmin ? "Waiting for an answer in Requests" : "Waiting for your admin",
        tone: "muted",
      };
    case "approved":
      // Admins can cancel their own until it ends, so they need no pointer.
      return {
        label: "Approved",
        detail:
          !isAdmin && item.startsAt <= now && item.endsAt > now
            ? "Started. Ask an admin to change it."
            : null,
        tone: "success",
      };
    case "denied":
      return { label: "Denied", detail: isAdmin ? "An admin said no" : "Your admin said no", tone: "muted" };
    case "cancelled":
      return {
        label: "Cancelled",
        detail: item.closedBecause === "memberDeactivated" ? "Closed when your account was deactivated" : null,
        tone: "muted",
      };
    case "expired":
      return {
        label: "No answer",
        detail: `It ended before ${answerer(isAdmin)} answered`,
        tone: "muted",
      };
    default: {
      const unhandled: never = item.status;
      return unhandled;
    }
  }
}

// What Cancel does for an item: nothing, at once (pending, before it
// ends), or after a confirm (approved: staff before it starts, admins
// until it ends, as the server allows).
export function cancelAction(
  item: TimeOffItem,
  now: number,
  isAdmin = false,
): "none" | "now" | "confirm" {
  if (item.status === "pending" && item.endsAt > now) return "now";
  if (item.status === "approved" && (isAdmin ? item.endsAt : item.startsAt) > now) return "confirm";
  return "none";
}

// Splits `timeOff.mine` by the clock: upcoming is pending and approved
// that haven't ended, soonest first; recent is everything else, latest
// first (approved time off that has ended, then denied, cancelled and
// expired). A pending request past its end waits for its expiry job, so it
// shows as nothing until then.
export function splitTimeOff<T extends TimeOffItem>(
  data: { upcoming: readonly T[]; recent: readonly T[] },
  now: number,
): { upcoming: T[]; recent: T[] } {
  const live = data.upcoming.filter((item) => item.endsAt > now);
  const ended = data.upcoming.filter((item) => item.status === "approved" && item.endsAt <= now);
  return {
    upcoming: [...live].sort((a, b) => a.startsAt - b.startsAt),
    recent: [...ended, ...data.recent].sort((a, b) => b.startsAt - a.startsAt),
  };
}

// The line after sending. An admin's own request may notify nobody (they
// may be the only admin), so it points them at Requests instead.
export const sentText = (isAdmin: boolean) =>
  isAdmin ? "Saved. It's in Requests for an admin to answer." : "Request sent. Your admin will answer soon.";
