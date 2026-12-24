import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";

import {
  MAX_RANGES_PER_DAY,
  normalizeRanges,
  type AvailabilityRange,
  type AvailabilityVersion,
} from "../../../../convex/lib/availabilityRules";
import {
  copyDay,
  dayError,
  dayOfMessage,
  daySummary,
  DEFAULT_HOURS,
  endHint,
  endOptionLabel,
  endsNextDay,
  formChanged,
  formFromVersion,
  invalidDays,
  neverSetText,
  nextHours,
  rangesFromForm,
  savedText,
  splitVersions,
  timeOptions,
  toSaveError,
  weekOrder,
  WEEKDAYS,
  zoneChangeNote,
  type DayForm,
  type WeekForm,
} from "./availability-form";

const range = (weekday: number, startMin: number, endMin: number): AvailabilityRange => ({
  weekday,
  startMin,
  endMin,
  kind: "free",
});

const version = (ranges: AvailabilityRange[], effectiveFrom = "2026-12-01"): AvailabilityVersion => ({
  effectiveFrom,
  ranges,
});

const hours = (...rows: [number, number][]): DayForm => ({
  mode: "hours",
  hours: rows.map(([start, end]) => ({ start, end })),
});

const H = 60;

// A week of "Not free" with `days` replaced.
const week = (days: Record<number, DayForm>): WeekForm =>
  Array.from({ length: 7 }, (_, w) => days[w] ?? { mode: "notFree", hours: [DEFAULT_HOURS] });

describe("formFromVersion", () => {
  it("starts every day at All day when nothing is saved", () => {
    const form = formFromVersion(null);
    expect(form).toHaveLength(7);
    expect(form.every((day) => day.mode === "allDay")).toBe(true);
  });

  it("reads All day, Not free and hours per weekday", () => {
    const form = formFromVersion(
      version([range(1, 0, 1440), range(2, 7 * H, 15 * H), range(2, 17 * H, 21 * H)]),
    );
    expect(form[0].mode).toBe("notFree");
    expect(form[1].mode).toBe("allDay");
    expect(form[2]).toEqual(hours([7 * H, 15 * H], [17 * H, 21 * H]));
  });

  it("turns an overnight end into a clock time at or before the start", () => {
    const form = formFromVersion(version([range(6, 23 * H, 31 * H), range(0, 7 * H, 31 * H)]));
    expect(form[6].hours).toEqual([{ start: 23 * H, end: 7 * H }]);
    // 24 hours: the end reads the same as the start.
    expect(form[0].hours).toEqual([{ start: 7 * H, end: 7 * H }]);
  });
});

describe("rangesFromForm", () => {
  it("writes All day as 0–1440 and Not free as nothing", () => {
    expect(rangesFromForm(week({ 3: { mode: "allDay", hours: [DEFAULT_HOURS] } }))).toEqual([
      range(3, 0, 1440),
    ]);
  });

  it("ignores kept hours while All day or Not free is picked", () => {
    const form = week({ 1: { mode: "notFree", hours: [{ start: 9 * H, end: 17 * H }] } });
    expect(rangesFromForm(form)).toEqual([]);
  });

  it("ends an end at or before the start on the next day", () => {
    const form = week({
      5: hours([23 * H, 7 * H]),
      6: hours([15 * H, 0]),
      0: hours([7 * H, 7 * H]),
    });
    expect(rangesFromForm(form)).toEqual([
      range(0, 7 * H, 31 * H),
      range(5, 23 * H, 31 * H),
      range(6, 15 * H, 24 * H),
    ]);
  });

  it("round-trips every saved shape and passes the server's rules", () => {
    const saved = [
      range(0, 0, 1440),
      range(1, 7 * H, 15 * H),
      range(1, 17 * H, 21 * H),
      range(2, 15 * H, 24 * H),
      range(3, 7 * H + 15, 15 * H + 45),
      range(5, 22 * H, 30 * H),
      range(6, 9 * H, 33 * H),
    ];
    const ranges = rangesFromForm(formFromVersion(version(saved)));
    expect(ranges).toEqual(saved);
    expect(normalizeRanges(ranges)).toEqual({ ranges: saved });
  });
});

describe("overnight hints", () => {
  it("names the next day and its end time", () => {
    expect(endsNextDay({ start: 23 * H, end: 7 * H })).toBe(true);
    expect(endHint(6, { start: 23 * H, end: 7 * H })).toBe("Ends next day, Sun 7:00 AM");
    expect(endHint(1, { start: 15 * H, end: 0 })).toBe("Ends next day, Tue 12:00 AM");
  });

  it("says nothing for hours within the day", () => {
    expect(endHint(1, { start: 7 * H, end: 15 * H })).toBeNull();
  });

  it("marks To options at or before the start as the next day", () => {
    expect(endOptionLabel({ value: 7 * H, label: "7:00 AM" }, 23 * H)).toBe("7:00 AM (next day)");
    expect(endOptionLabel({ value: 23 * H, label: "11:00 PM" }, 23 * H)).toBe("11:00 PM (next day)");
    expect(endOptionLabel({ value: 23 * H + 30, label: "11:30 PM" }, 23 * H)).toBe("11:30 PM");
  });
});

describe("timeOptions", () => {
  it("offers whole and half hours", () => {
    const options = timeOptions();
    expect(options).toHaveLength(48);
    expect(options[0]).toEqual({ value: 0, label: "12:00 AM" });
    expect(options[15]).toEqual({ value: 450, label: "7:30 AM" });
    expect(options[47]).toEqual({ value: 1410, label: "11:30 PM" });
  });

  it("keeps a saved quarter hour in order", () => {
    const options = timeOptions([7 * H + 15, 7 * H]);
    expect(options).toHaveLength(49);
    expect(options[15]).toEqual({ value: 435, label: "7:15 AM" });
  });
});

describe("nextHours", () => {
  it("starts 2 hours after the last set ends, for 4 hours", () => {
    expect(nextHours([{ start: 7 * H, end: 11 * H }])).toEqual({ start: 13 * H, end: 17 * H });
    expect(nextHours([{ start: 17 * H, end: 21 * H }])).toEqual({ start: 23 * H, end: 3 * H });
    expect(nextHours([{ start: 18 * H, end: 23 * H }])).toEqual({ start: 1 * H, end: 5 * H });
  });

  it("falls back to the default with nothing to follow", () => {
    expect(nextHours([])).toEqual(DEFAULT_HOURS);
  });
});

describe("validation messages", () => {
  it("names the day when its hours overlap", () => {
    expect(dayError(1, hours([7 * H, 15 * H], [14 * H, 18 * H]))).toBe(
      "Monday: free hours can't overlap",
    );
  });

  it("accepts touching hours and an overnight set", () => {
    expect(dayError(1, hours([7 * H, 15 * H], [15 * H, 18 * H]))).toBeNull();
    expect(dayError(5, hours([9 * H, 13 * H], [22 * H, 6 * H]))).toBeNull();
  });

  it("checks an overnight set against later hours that day only", () => {
    expect(dayError(2, hours([7 * H, 15 * H], [22 * H, 8 * H]))).toBeNull();
    expect(dayError(2, hours([20 * H, 23 * H], [22 * H, 6 * H]))).toBe(
      "Tuesday: free hours can't overlap",
    );
  });

  it("caps the sets of hours a day", () => {
    const four = hours(...Array.from({ length: MAX_RANGES_PER_DAY + 1 }, (_, i): [number, number] => [i * 2 * H, (i * 2 + 1) * H]));
    expect(dayError(3, four)).toBe(`Wednesday: up to ${MAX_RANGES_PER_DAY} sets of hours a day`);
  });

  it("never flags All day or Not free", () => {
    const overlapping = [{ start: 7 * H, end: 15 * H }, { start: 8 * H, end: 9 * H }];
    expect(dayError(1, { mode: "allDay", hours: overlapping })).toBeNull();
    expect(dayError(1, { mode: "notFree", hours: overlapping })).toBeNull();
  });

  it("lists the days with a problem", () => {
    const form = week({ 2: hours([7 * H, 15 * H], [8 * H, 9 * H]), 4: hours([7 * H, 15 * H]) });
    expect(invalidDays(form)).toEqual([2]);
  });

  it("finds the day a server message is about", () => {
    expect(dayOfMessage("Thursday: free hours can't overlap")).toBe(4);
    expect(dayOfMessage("Sunday: enter a valid start time")).toBe(0);
    expect(dayOfMessage("Up to 3 sets of hours a day")).toBeNull();
  });
});

describe("copyDay", () => {
  it("copies the choice and hours onto other days, not shared", () => {
    const form = week({ 1: hours([7 * H, 15 * H]) });
    const copied = copyDay(form, 1, WEEKDAYS);
    for (const w of WEEKDAYS) expect(copied[w]).toEqual(hours([7 * H, 15 * H]));
    expect(copied[0].mode).toBe("notFree");
    expect(copied[6].mode).toBe("notFree");
    expect(copied[2].hours[0]).not.toBe(copied[1].hours[0]);
  });
});

describe("summaries", () => {
  it("reads each mode in words", () => {
    expect(daySummary(1, { mode: "allDay", hours: [DEFAULT_HOURS] })).toBe("All day");
    expect(daySummary(1, { mode: "notFree", hours: [DEFAULT_HOURS] })).toBe("Not free");
    expect(daySummary(1, hours([7 * H, 15 * H]))).toBe("7:00 AM – 3:00 PM");
  });

  it("lists hours earliest first and names the next day for overnight", () => {
    expect(daySummary(6, hours([23 * H, 7 * H], [9 * H, 13 * H]))).toBe(
      "9:00 AM – 1:00 PM, 11:00 PM – Sun 7:00 AM",
    );
  });

  it("orders the week from the week start day", () => {
    expect(weekOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
});

describe("formChanged", () => {
  it("is false for the untouched form, including never saved", () => {
    const saved = version([range(1, 7 * H, 15 * H)]);
    expect(formChanged(formFromVersion(saved), saved)).toBe(false);
    expect(formChanged(formFromVersion(null), null)).toBe(false);
  });

  it("ignores the order hours were entered in", () => {
    const saved = version([range(1, 7 * H, 11 * H), range(1, 15 * H, 19 * H)]);
    const form = week({ 1: hours([15 * H, 19 * H], [7 * H, 11 * H]) });
    expect(formChanged(form, saved)).toBe(false);
  });

  it("is true after a change", () => {
    const saved = version([range(1, 7 * H, 15 * H)]);
    expect(formChanged(week({ 1: hours([7 * H, 16 * H]) }), saved)).toBe(true);
  });
});

describe("splitVersions", () => {
  const current = version([range(1, 0, 1440)], "2026-12-01");
  const upcoming = version([range(1, 7 * H, 15 * H)], "2027-01-05");

  it("labels against today", () => {
    expect(splitVersions([current, upcoming], "2026-12-22")).toEqual({ current, upcoming });
  });

  it("treats an upcoming date that has arrived as current", () => {
    expect(splitVersions([current, upcoming], "2027-01-05")).toEqual({ current: upcoming, upcoming: null });
  });

  it("has no current when only a later change is saved", () => {
    expect(splitVersions([upcoming], "2026-12-22")).toEqual({ current: null, upcoming });
  });
});

describe("copy", () => {
  it("confirms a save, naming a later start", () => {
    expect(savedText("2026-12-22", "2026-12-22", null)).toBe("Saved. Applies from today");
    expect(savedText("2026-12-01", "2026-12-22", null)).toBe("Saved. Applies from today");
    expect(savedText("2027-01-05", "2026-12-22", null)).toBe("Saved. Applies from Tue, Jan 5");
    expect(savedText("2026-12-22", "2026-12-22", "Jo Park")).toBe(
      "Jo Park's hours saved. Applies from today",
    );
  });

  it("explains never saved", () => {
    expect(neverSetText(null)).toBe("You haven't set your hours yet, so you show as free any time.");
    expect(neverSetText("Jo Park")).toBe(
      "Jo Park hasn't set their hours yet, so they show as free any time.",
    );
  });

  it("notes a zone change only when the zones differ", () => {
    expect(zoneChangeNote("America/Chicago", "America/Detroit", null)).toBe(
      "Your hours are in Central (Chicago) time. Saving will use Eastern (Detroit) time.",
    );
    expect(zoneChangeNote("America/Chicago", "America/Detroit", "Jo Park")).toBe(
      "Jo Park's hours are in Central (Chicago) time. Saving will use Eastern (Detroit) time.",
    );
    expect(zoneChangeNote("America/Detroit", "America/Detroit", null)).toBeNull();
    expect(zoneChangeNote(null, "America/Detroit", null)).toBeNull();
    expect(zoneChangeNote("America/Detroit", null, null)).toBeNull();
  });
});

describe("toSaveError", () => {
  const appError = (code: string, message: string, field?: string) =>
    new ConvexError({ code, message, ...(field === undefined ? {} : { field }) });

  it("puts a day's ranges message under that day", () => {
    expect(toSaveError(appError("VALIDATION", "Thursday: free hours can't overlap", "ranges"))).toEqual({
      kind: "day",
      weekday: 4,
      message: "Thursday: free hours can't overlap",
    });
  });

  it("puts a startsOn message under the date", () => {
    expect(toSaveError(appError("VALIDATION", "Pick today or a later date", "startsOn"))).toEqual({
      kind: "startsOn",
      message: "Pick today or a later date",
    });
  });

  it("puts a CONFLICT with no field above Save", () => {
    expect(toSaveError(appError("CONFLICT", "Add a home first"))).toEqual({
      kind: "form",
      message: "Add a home first",
    });
  });
});

describe("client and server rules agree", () => {
  const forms: Record<string, WeekForm> = {
    overnight: week({ 5: hours([22 * H, 6 * H]), 6: hours([23 * H, 7 * H]) }),
    touching: week({ 1: hours([7 * H, 11 * H], [11 * H, 15 * H]) }),
    overlapping: week({ 2: hours([7 * H, 15 * H], [14 * H, 18 * H]) }),
    "overnight into a later set": week({ 3: hours([20 * H, 2 * H], [22 * H, 23 * H]) }),
    "three sets": week({ 4: hours([6 * H, 9 * H], [11 * H, 14 * H], [17 * H, 21 * H]) }),
    "three sets, two overlapping": week({ 4: hours([6 * H, 9 * H], [8 * H, 14 * H], [17 * H, 21 * H]) }),
    "24 hours": week({ 0: hours([7 * H, 7 * H]) }),
    "24 hours plus another set": week({ 0: hours([7 * H, 7 * H], [9 * H, 10 * H]) }),
    mixed: week({
      0: { mode: "allDay", hours: [DEFAULT_HOURS] },
      1: hours([7 * H, 15 * H], [15 * H, 0]),
      2: hours([0, 0]),
      5: hours([9 * H, 13 * H], [22 * H, 6 * H]),
    }),
  };

  it.each(Object.entries(forms))("%s", (_, form) => {
    const server = normalizeRanges(rangesFromForm(form));
    expect(invalidDays(form).length === 0).toBe(!("error" in server));
  });
});
