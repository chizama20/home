import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";

import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  checkPerson,
  checkShiftForm,
  emptyShiftForm,
  OPEN_SHIFT,
  shiftFormFrom,
  toFieldError,
  toShiftArgs,
} from "./shift-form";
import type { WeekShift } from "./week-layout";

const TZ = "America/Detroit";
const jo = "m_jo" as Id<"members">;
const at = (date: string, time: string) => zonedWallToUtc(date, time, TZ);

const shift = (start: [string, string], end: [string, string], note?: string): WeekShift => ({
  _id: "s_1" as Id<"shifts">,
  memberId: jo,
  startsAt: at(...start),
  endsAt: at(...end),
  status: "draft",
  needsNewTime: false,
  ...(note === undefined ? {} : { note }),
});

describe("toShiftArgs", () => {
  it("leaves blanks out", () => {
    expect(toShiftArgs(emptyShiftForm(null, "2026-12-21"))).toEqual({
      date: "2026-12-21",
      startTime: "07:00",
      endTime: "15:00",
    });
  });

  it("sends the person, end date and trimmed note when set", () => {
    const values = { ...emptyShiftForm(jo, "2026-12-21"), endDate: "2026-12-23", note: "  Keys  " };
    expect(toShiftArgs(values)).toEqual({
      date: "2026-12-21",
      startTime: "07:00",
      endTime: "15:00",
      memberId: jo,
      endDate: "2026-12-23",
      note: "Keys",
    });
  });
});

describe("shiftFormFrom", () => {
  it("prefills a stored shift in the home's zone", () => {
    expect(shiftFormFrom(shift(["2026-12-21", "23:00"], ["2026-12-22", "07:00"], "Bring keys"), TZ)).toEqual({
      memberId: jo,
      date: "2026-12-21",
      startTime: "23:00",
      endTime: "07:00",
      endDate: "",
      note: "Bring keys",
    });
  });

  it("keeps the end date of a multi-day shift", () => {
    expect(shiftFormFrom(shift(["2026-12-21", "07:00"], ["2026-12-24", "07:00"]), TZ).endDate).toBe(
      "2026-12-24",
    );
  });
});

describe("checkShiftForm", () => {
  it("gives the length of a same-day shift", () => {
    expect(checkShiftForm(emptyShiftForm(jo, "2026-12-21"), TZ)).toMatchObject({ ok: true, hint: "8h" });
  });

  it("says when an overnight ends", () => {
    const values = { ...emptyShiftForm(jo, "2026-12-21"), startTime: "23:00", endTime: "07:00" };
    expect(checkShiftForm(values, TZ)).toMatchObject({
      ok: true,
      hint: "Ends Tue, Dec 22 at 7:00 AM · 8h",
    });
  });

  it("routes rule errors to their field", () => {
    const tooLong = { ...emptyShiftForm(jo, "2026-12-21"), endDate: "2026-12-26" };
    expect(checkShiftForm(tooLong, TZ)).toMatchObject({
      ok: false,
      error: { field: "endDate", message: "A shift can be at most 4 days long" },
    });
    const gap = { ...emptyShiftForm(jo, "2027-03-14"), startTime: "02:30" };
    expect(checkShiftForm(gap, TZ)).toMatchObject({ ok: false, error: { field: "startTime" } });
    const longNote = { ...emptyShiftForm(jo, "2026-12-21"), note: "x".repeat(501) };
    expect(checkShiftForm(longNote, TZ)).toMatchObject({ ok: false, error: { field: "note" } });
  });
});

describe("toFieldError", () => {
  it("keeps form fields and sends everything else to the form", () => {
    const conflict = new ConvexError({ code: "CONFLICT", message: "Taken", field: "memberId" });
    expect(toFieldError(conflict, "x")).toEqual({ field: "memberId", message: "Taken" });
    const archived = new ConvexError({ code: "VALIDATION", message: "Archived", field: "homeId" });
    expect(toFieldError(archived, "x")).toEqual({ field: "form", message: "Archived" });
    expect(toFieldError(new Error("boom"), "Try again")).toEqual({ field: "form", message: "Try again" });
  });
});

describe("person choice", () => {
  it("starts on a person, an open shift, or nobody chosen", () => {
    expect(emptyShiftForm(jo, "2026-12-21").memberId).toBe(jo);
    expect(emptyShiftForm(null, "2026-12-21").memberId).toBe(OPEN_SHIFT);
    expect(emptyShiftForm(undefined, "2026-12-21").memberId).toBe("");
  });

  it("asks for a choice only while none is made", () => {
    expect(checkPerson(emptyShiftForm(undefined, "2026-12-21"))).toEqual({
      field: "memberId",
      message: "Choose a person, or leave it open.",
    });
    expect(checkPerson(emptyShiftForm(null, "2026-12-21"))).toBeNull();
    expect(checkPerson(emptyShiftForm(jo, "2026-12-21"))).toBeNull();
  });

  it("prefills an open shift as open", () => {
    const open = { ...shift(["2026-12-21", "07:00"], ["2026-12-21", "15:00"]), memberId: null };
    expect(shiftFormFrom(open, TZ).memberId).toBe(OPEN_SHIFT);
  });
});
