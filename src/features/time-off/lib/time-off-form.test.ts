import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";

import { TIME_OFF_NOTE_MAX } from "../../../../convex/lib/requestRules";
import { MAX_TIME_OFF_DAYS } from "../../../../convex/lib/timeOffRules";
import {
  cancelAction,
  emptyTimeOffForm,
  endsNextDay,
  previewText,
  sentText,
  splitTimeOff,
  statusView,
  toFormError,
  toRequestArgs,
  validateTimeOff,
  withStartDate,
  type TimeOffForm,
  type TimeOffItem,
} from "./time-off-form";

const TODAY = "2026-12-22";
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 22, 15);

const form = (extra: Partial<TimeOffForm> = {}): TimeOffForm => ({
  ...emptyTimeOffForm(TODAY),
  ...extra,
});

const hours = (extra: Partial<TimeOffForm> = {}) => form({ specificHours: true, ...extra });

describe("emptyTimeOffForm", () => {
  it("starts as one whole day today", () => {
    const f = emptyTimeOffForm(TODAY);
    expect(f).toMatchObject({ startDate: TODAY, endDate: TODAY, specificHours: false, note: "" });
    expect(toRequestArgs(f)).toEqual({ allDay: true, startDate: TODAY, endDate: TODAY });
  });
});

describe("withStartDate", () => {
  it("keeps one day one day", () => {
    expect(withStartDate(form(), "2026-12-24")).toMatchObject({
      startDate: "2026-12-24",
      endDate: "2026-12-24",
    });
  });

  it("keeps a later last day, and pulls one that would be before", () => {
    const range = form({ endDate: "2026-12-28" });
    expect(withStartDate(range, "2026-12-24").endDate).toBe("2026-12-28");
    expect(withStartDate(range, "2026-12-30").endDate).toBe("2026-12-30");
  });
});

describe("toRequestArgs", () => {
  it("sends whole days without times", () => {
    expect(toRequestArgs(form({ endDate: "2026-12-26", startTime: "10:00" }))).toEqual({
      allDay: true,
      startDate: TODAY,
      endDate: "2026-12-26",
    });
  });

  it("sends specific hours with both times", () => {
    expect(toRequestArgs(hours({ startTime: "13:00", endTime: "17:30" }))).toEqual({
      allDay: false,
      startDate: TODAY,
      endDate: TODAY,
      startTime: "13:00",
      endTime: "17:30",
    });
  });

  it("ends overnight hours on the next day", () => {
    const f = hours({ startDate: "2026-12-31", endDate: "2026-12-31", startTime: "22:00", endTime: "07:00" });
    expect(endsNextDay(f)).toBe(true);
    expect(toRequestArgs(f)).toMatchObject({ endDate: "2027-01-01", endTime: "07:00" });
  });

  it("leaves a later end date as picked", () => {
    const f = hours({ endDate: "2026-12-24", startTime: "18:00", endTime: "08:00" });
    expect(endsNextDay(f)).toBe(false);
    expect(toRequestArgs(f).endDate).toBe("2026-12-24");
  });

  it("trims the note and drops a blank one", () => {
    expect(toRequestArgs(form({ note: "  Family visit  " })).note).toBe("Family visit");
    expect(toRequestArgs(form({ note: "   " }))).not.toHaveProperty("note");
  });
});

describe("validateTimeOff", () => {
  it("accepts a day off today", () => {
    expect(validateTimeOff(form(), TODAY)).toEqual({});
  });

  it("refuses a past or missing start", () => {
    expect(validateTimeOff(form({ startDate: "2026-12-21", endDate: TODAY }), TODAY)).toEqual({
      startDate: "Pick today or a later date",
    });
    expect(validateTimeOff(form({ startDate: "" }), TODAY).startDate).toBe("Enter a valid start date");
  });

  it("refuses an end before the start", () => {
    expect(validateTimeOff(form({ startDate: "2026-12-24", endDate: "2026-12-23" }), TODAY)).toEqual({
      endDate: "The end date can't be before the start date",
    });
  });

  it("caps whole days at the limit, counting both ends", () => {
    const last = (days: number) => {
      const d = new Date(Date.UTC(2026, 11, 22 + days - 1));
      return d.toISOString().slice(0, 10);
    };
    expect(validateTimeOff(form({ endDate: last(MAX_TIME_OFF_DAYS) }), TODAY)).toEqual({});
    expect(validateTimeOff(form({ endDate: last(MAX_TIME_OFF_DAYS + 1) }), TODAY)).toEqual({
      endDate: `Time off can be at most ${MAX_TIME_OFF_DAYS} days`,
    });
  });

  it("needs both times for specific hours", () => {
    expect(validateTimeOff(hours({ startTime: "", endTime: "" }), TODAY)).toEqual({
      startTime: "Enter a start time",
      endTime: "Enter an end time",
    });
    expect(validateTimeOff(form({ startTime: "" }), TODAY)).toEqual({});
  });

  it("caps specific hours at the start's time 60 days later, like the server", () => {
    // 2026-12-22 + 60 days = 2027-02-20.
    const at = (endDate: string, endTime: string) =>
      validateTimeOff(hours({ startTime: "09:00", endDate, endTime }), TODAY);
    expect(at("2027-02-20", "09:00")).toEqual({});
    expect(at("2027-02-20", "09:30")).toEqual({ endDate: `Time off can be at most ${MAX_TIME_OFF_DAYS} days` });
    expect(at("2027-02-19", "23:30")).toEqual({});
    expect(at("2027-02-21", "08:00")).toEqual({ endDate: `Time off can be at most ${MAX_TIME_OFF_DAYS} days` });
  });

  it("refuses the same start and end time on one date", () => {
    const same = hours({ startTime: "09:00", endTime: "09:00" });
    expect(endsNextDay(same)).toBe(false);
    expect(validateTimeOff(same, TODAY)).toEqual({ endTime: "Time off must end after it starts" });
    expect(validateTimeOff(hours({ endDate: "2026-12-23", startTime: "09:00", endTime: "09:00" }), TODAY)).toEqual({});
  });

  it("refuses a long note", () => {
    expect(validateTimeOff(form({ note: "x".repeat(TIME_OFF_NOTE_MAX + 1) }), TODAY).note).toBe(
      `Keep the note under ${TIME_OFF_NOTE_MAX} characters`,
    );
  });
});

describe("previewText", () => {
  it("counts whole days", () => {
    expect(previewText(form({ startDate: "2026-12-24", endDate: "2026-12-24" }))).toBe("Thu, Dec 24 (1 day)");
    expect(previewText(form({ startDate: "2026-12-24", endDate: "2026-12-26" }))).toBe("Dec 24–26 (3 days)");
  });

  it("names where overnight hours end", () => {
    expect(previewText(hours({ startTime: "22:00", endTime: "07:00" }))).toBe("Ends Wed, Dec 23 at 7:00 AM");
    expect(previewText(hours({ startTime: "13:00", endTime: "17:00" }))).toBeNull();
  });

  it("says nothing for dates out of order", () => {
    expect(previewText(form({ startDate: "2026-12-24", endDate: "2026-12-23" }))).toBeNull();
  });
});

describe("toFormError", () => {
  const appError = (code: string, message: string, field?: string) =>
    new ConvexError({ code, message, ...(field === undefined ? {} : { field }) });

  it("puts a field message under its field", () => {
    expect(toFormError(appError("VALIDATION", "Pick today or a later date", "startDate"), false)).toEqual({
      field: "startDate",
      message: "Pick today or a later date",
    });
    expect(toFormError(appError("VALIDATION", "That time has already passed", "endTime"), true)).toEqual({
      field: "endTime",
      message: "That time has already passed",
    });
  });

  it("puts a time message under the dates when no hours are shown", () => {
    expect(toFormError(appError("VALIDATION", "That time has already passed", "endTime"), false)).toEqual({
      field: "endDate",
      message: "That time has already passed",
    });
  });

  it("puts an overlap above Send", () => {
    expect(
      toFormError(appError("CONFLICT", "You've already asked for time off then (Dec 24–26)."), false),
    ).toEqual({ field: "form", message: "You've already asked for time off then (Dec 24–26)." });
  });
});

const item = (status: TimeOffItem["status"], startsAt: number, extra: Partial<TimeOffItem> = {}): TimeOffItem & { id: string } => ({
  id: `${status}-${startsAt}`,
  status,
  allDay: true,
  startsAt,
  endsAt: startsAt + 24 * HOUR,
  closedBecause: null,
  ...extra,
});

describe("statusView", () => {
  it("words each status plainly", () => {
    expect(statusView(item("pending", NOW + HOUR), NOW)).toEqual({
      label: "Asked",
      detail: "Waiting for your admin",
      tone: "muted",
    });
    expect(statusView(item("approved", NOW + HOUR), NOW)).toEqual({ label: "Approved", detail: null, tone: "success" });
    expect(statusView(item("denied", NOW + HOUR), NOW).label).toBe("Denied");
    expect(statusView(item("cancelled", NOW + HOUR), NOW)).toEqual({ label: "Cancelled", detail: null, tone: "muted" });
    expect(statusView(item("expired", NOW - 48 * HOUR), NOW)).toEqual({
      label: "No answer",
      detail: "It ended before your admin answered",
      tone: "muted",
    });
  });

  it("names who answers for an admin's own request", () => {
    expect(statusView(item("pending", NOW + HOUR), NOW, true).detail).toBe(
      "Waiting for an answer in Requests",
    );
    expect(statusView(item("denied", NOW + HOUR), NOW, true).detail).toBe("An admin said no");
    expect(statusView(item("expired", NOW - 48 * HOUR), NOW, true).detail).toBe(
      "It ended before an admin answered",
    );
  });

  it("confirms a sent request by role", () => {
    expect(sentText(false)).toBe("Request sent. Your admin will answer soon.");
    expect(sentText(true)).toBe("Saved. It's in Requests for an admin to answer.");
  });

  it("says when approved time off has started", () => {
    expect(statusView(item("approved", NOW - HOUR), NOW).detail).toBe("Started. Ask an admin to change it.");
  });

  it("explains a close on deactivation", () => {
    expect(statusView(item("cancelled", NOW, { closedBecause: "memberDeactivated" }), NOW).detail).toBe(
      "Closed when your account was deactivated",
    );
  });
});

describe("cancelAction", () => {
  it("cancels pending at once until it ends", () => {
    expect(cancelAction(item("pending", NOW - HOUR), NOW)).toBe("now");
    expect(cancelAction(item("pending", NOW - 48 * HOUR), NOW)).toBe("none");
  });

  it("confirms approved until it starts", () => {
    expect(cancelAction(item("approved", NOW + HOUR), NOW)).toBe("confirm");
    expect(cancelAction(item("approved", NOW - HOUR), NOW)).toBe("none");
  });

  it("lets an admin cancel their own approved time off until it ends", () => {
    expect(cancelAction(item("approved", NOW - HOUR), NOW, true)).toBe("confirm");
    expect(cancelAction(item("approved", NOW - 48 * HOUR), NOW, true)).toBe("none");
    expect(statusView(item("approved", NOW - HOUR), NOW, true).detail).toBeNull();
  });

  it("offers nothing on closed requests", () => {
    for (const status of ["denied", "cancelled", "expired"] as const) {
      expect(cancelAction(item(status, NOW + HOUR), NOW)).toBe("none");
    }
  });
});

describe("splitTimeOff", () => {
  it("keeps live requests upcoming, soonest first, and moves ended approved to recent", () => {
    const later = item("pending", NOW + 72 * HOUR);
    const soon = item("approved", NOW + 2 * HOUR);
    const endedApproved = item("approved", NOW - 72 * HOUR);
    const stalePending = item("pending", NOW - 48 * HOUR);
    const denied = item("denied", NOW - 24 * HOUR - HOUR);
    const { upcoming, recent } = splitTimeOff(
      { upcoming: [endedApproved, later, stalePending, soon], recent: [denied] },
      NOW,
    );
    expect(upcoming.map((i) => i.id)).toEqual([soon.id, later.id]);
    expect(recent.map((i) => i.id)).toEqual([denied.id, endedApproved.id]);
  });
});
