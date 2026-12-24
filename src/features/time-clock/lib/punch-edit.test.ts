import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";

import { MAX_PUNCH_EDITS, PUNCH_NOTE_MAX } from "../../../../convex/lib/punchRules";
import { zonedWallToUtc } from "../../../../convex/lib/localTime";
import {
  buildAddArgs,
  buildEditArgs,
  buildFixArgs,
  buildVoidNote,
  EDIT_CAP_TEXT,
  editFormOf,
  fixFormOf,
  historyRows,
  NO_SHIFT,
  noteProblem,
  originalTimesText,
  resolvePunchTime,
  shiftChoicesFor,
  timeValueOf,
  CHANGED_WHILE_EDITING,
  orderAddPeople,
  expectedOf,
  approveFixFormOf,
  buildApproveFixArgs,
  toPunchFormError,
  withScheduledTimes,
  type AddPunchForm,
  type EditablePunch,
  type PunchEditEntry,
} from "./punch-edit";

const TZ = "America/Detroit";
const at = (date: string, time: string) => zonedWallToUtc(date, time, TZ);
// The fall-back fold, Nov 1, 2026 (spec §10.2).
const FOLD_EDT = 1793511000000;
const FOLD_EST = 1793514600000;

const punch = (extra: Partial<EditablePunch> = {}): EditablePunch => ({
  punchId: "p1",
  status: "closed",
  clockInAt: at("2026-12-01", "06:58"),
  clockOutAt: at("2026-12-01", "15:04"),
  homeId: "maple",
  shiftId: "s1",
  timezone: TZ,
  editCount: 0,
  editsLength: 2,
  locked: false,
  ...extra,
});
const NOW = at("2026-12-22", "12:00");

describe("resolvePunchTime", () => {
  it("reads an ordinary time as one instant", () => {
    expect(resolvePunchTime({ date: "2026-12-01", time: "06:58", occurrence: null }, TZ)).toEqual({
      kind: "ok",
      ms: at("2026-12-01", "06:58"),
    });
  });

  it("asks which one in the repeated fall-back hour", () => {
    const r = resolvePunchTime({ date: "2026-11-01", time: "01:30", occurrence: null }, TZ);
    expect(r).toEqual({
      kind: "choose",
      first: { ms: FOLD_EDT, label: "1:30 AM EDT (first)" },
      second: { ms: FOLD_EST, label: "1:30 AM EST (second)" },
    });
    expect(resolvePunchTime({ date: "2026-11-01", time: "01:30", occurrence: "second" }, TZ)).toEqual({
      kind: "ok",
      ms: FOLD_EST,
    });
  });

  it("refuses a time skipped by spring forward, naming the first that exists", () => {
    expect(resolvePunchTime({ date: "2026-03-08", time: "02:30", occurrence: null }, TZ)).toEqual({
      kind: "error",
      message: "2:30 AM doesn't exist on Sun, Mar 8. Pick 3:00 AM or later.",
    });
  });

  it("asks for a missing date or time", () => {
    expect(resolvePunchTime({ date: "", time: "06:00", occurrence: null }, TZ)).toEqual({
      kind: "error",
      message: "Enter a date",
    });
    expect(resolvePunchTime({ date: "2026-12-01", time: "", occurrence: null }, TZ)).toEqual({
      kind: "error",
      message: "Enter a time",
    });
  });

  it("starts a field on the right occurrence of a fold instant", () => {
    expect(timeValueOf(FOLD_EST, TZ)).toEqual({ date: "2026-11-01", time: "01:30", occurrence: "second" });
    expect(timeValueOf(FOLD_EDT, TZ).occurrence).toBe("first");
    expect(timeValueOf(at("2026-12-01", "06:58"), TZ).occurrence).toBeNull();
  });

  it("reads every instant of the repeated hour after the change as the second", () => {
    // 1:00 AM EST and 1:59 AM EST, the second pass through 1–2 AM.
    expect(timeValueOf(FOLD_EST - 30 * 60_000, TZ)).toEqual({ date: "2026-11-01", time: "01:00", occurrence: "second" });
    expect(timeValueOf(FOLD_EST + 29 * 60_000, TZ)).toEqual({ date: "2026-11-01", time: "01:59", occurrence: "second" });
  });
});

describe("noteProblem", () => {
  it("requires a short note", () => {
    expect(noteProblem("   ")).toBe("Add a note saying why");
    expect(noteProblem("x".repeat(PUNCH_NOTE_MAX + 1))).toBe(`Keep the note to ${PUNCH_NOTE_MAX} characters or fewer`);
    expect(noteProblem(" Relief arrived late ")).toBeNull();
  });
});

describe("buildEditArgs", () => {
  it("starts from the punch with an empty note", () => {
    const form = editFormOf(punch());
    expect(form.note).toBe("");
    expect(form.shiftId).toBe("s1");
    expect(editFormOf(punch({ shiftId: undefined })).shiftId).toBe(NO_SHIFT);
  });

  it("sends instants, the expected times and the trimmed note", () => {
    const form = { ...editFormOf(punch()), note: " Relief arrived late " };
    form.clockOut = { date: "2026-12-01", time: "15:40", occurrence: null };
    expect(buildEditArgs(punch(), form, NOW)).toEqual({
      ok: true,
      args: {
        punchId: "p1",
        expected: { clockInAt: at("2026-12-01", "06:58"), clockOutAt: at("2026-12-01", "15:04"), editsLength: 2 },
        clockInAt: at("2026-12-01", "06:58"),
        clockOutAt: at("2026-12-01", "15:40"),
        homeId: "maple",
        shiftId: "s1",
        note: "Relief arrived late",
      },
    });
  });

  it("unlinks with null", () => {
    const form = { ...editFormOf(punch()), shiftId: NO_SHIFT, note: "Wrong shift" };
    const result = buildEditArgs(punch(), form, NOW);
    expect(result.ok && result.args.shiftId).toBeNull();
  });

  it("keeps an open punch open, sending no clock-out", () => {
    const open = punch({ status: "open", clockOutAt: undefined });
    const form = { ...editFormOf(open), note: "Clocked in early" };
    form.clockIn = { date: "2026-12-01", time: "06:45", occurrence: null };
    const result = buildEditArgs(open, form, NOW);
    expect(result.ok && result.args).toMatchObject({ expected: { clockOutAt: null } });
    expect(result.ok && "clockOutAt" in result.args).toBe(false);
  });

  it("says nothing changed, and requires the note", () => {
    expect(buildEditArgs(punch(), { ...editFormOf(punch()), note: "x" }, NOW)).toEqual({
      ok: false,
      errors: { form: "Nothing changed." },
    });
    const form = editFormOf(punch());
    form.clockOut = { date: "2026-12-01", time: "15:40", occurrence: null };
    expect(buildEditArgs(punch(), form, NOW)).toEqual({ ok: false, errors: { note: "Add a note saying why" } });
  });

  it("checks the times like the server", () => {
    const form = { ...editFormOf(punch()), note: "x" };
    form.clockOut = { date: "2026-12-01", time: "06:00", occurrence: null };
    expect(buildEditArgs(punch(), form, NOW)).toEqual({
      ok: false,
      errors: { clockOutAt: "Pick a time after the clock-in" },
    });
    form.clockOut = { date: "2026-12-23", time: "06:00", occurrence: null };
    expect(buildEditArgs(punch(), form, NOW)).toEqual({
      ok: false,
      errors: { clockOutAt: "That time hasn't happened yet" },
    });
  });

  it("needs the EDT/EST choice before saving", () => {
    const form = { ...editFormOf(punch()), note: "x" };
    form.clockIn = { date: "2026-11-01", time: "01:30", occurrence: null };
    form.clockOut = { date: "2026-11-01", time: "07:00", occurrence: null };
    expect(buildEditArgs(punch(), form, NOW)).toEqual({
      ok: false,
      errors: { clockInAt: "This time happened twice that night. Pick which one." },
    });
  });

  it("refuses past the edit cap", () => {
    expect(buildEditArgs(punch({ editCount: MAX_PUNCH_EDITS }), editFormOf(punch()), NOW)).toEqual({
      ok: false,
      errors: { form: EDIT_CAP_TEXT },
    });
  });
});

describe("adding a punch", () => {
  const shifts = [
    { shiftId: "s2", memberId: "jo", homeId: "maple", startsAt: at("2026-12-02", "07:00"), endsAt: at("2026-12-02", "15:00") },
    { shiftId: "s1", memberId: "jo", homeId: "maple", startsAt: at("2026-12-01", "07:00"), endsAt: at("2026-12-01", "15:00") },
    { shiftId: "s3", memberId: "jo", homeId: "dixie", startsAt: at("2026-12-03", "07:00"), endsAt: at("2026-12-03", "15:00") },
    { shiftId: "s4", memberId: "ann", homeId: "maple", startsAt: at("2026-12-01", "07:00"), endsAt: at("2026-12-01", "15:00") },
  ];
  const empty: AddPunchForm = {
    memberId: "jo",
    homeId: "maple",
    shiftId: NO_SHIFT,
    clockIn: { date: "", time: "", occurrence: null },
    clockOut: { date: "", time: "", occurrence: null },
    note: "",
  };

  it("offers that person's shifts at that home, earliest first", () => {
    expect(shiftChoicesFor(shifts, "jo", "maple").map((s) => s.shiftId)).toEqual(["s1", "s2"]);
  });

  it("fills the scheduled times and sends a closed punch", () => {
    const form = { ...withScheduledTimes(empty, shifts[1], TZ), note: "Forgot to clock in" };
    expect(form.clockIn).toEqual({ date: "2026-12-01", time: "07:00", occurrence: null });
    expect(buildAddArgs(form, TZ, NOW)).toEqual({
      ok: true,
      args: {
        memberId: "jo",
        homeId: "maple",
        shiftId: "s1",
        clockInAt: at("2026-12-01", "07:00"),
        clockOutAt: at("2026-12-01", "15:00"),
        note: "Forgot to clock in",
      },
    });
  });

  it("needs both times, a home and a note", () => {
    expect(buildAddArgs({ ...empty, homeId: "" }, TZ, NOW)).toEqual({
      ok: false,
      errors: {
        clockInAt: "Enter a date",
        clockOutAt: "Enter a date",
        homeId: "Pick a home",
        note: "Add a note saying why",
      },
    });
  });
});

describe("voiding", () => {
  it("needs a note", () => {
    expect(buildVoidNote("")).toEqual({ ok: false, error: "Add a note saying why" });
    expect(buildVoidNote(" Clocked in by mistake ")).toEqual({ ok: true, note: "Clocked in by mistake" });
  });
});

describe("Ask for a fix", () => {
  const fixPunch = { punchId: "p1", clockInAt: at("2026-12-01", "07:12"), clockOutAt: at("2026-12-01", "15:04"), timezone: TZ };

  it("sends the new times and an optional reason", () => {
    const form = { ...fixFormOf(fixPunch), reason: " Forgot to clock in on time " };
    form.clockIn = { date: "2026-12-01", time: "06:58", occurrence: null };
    expect(buildFixArgs(fixPunch, form, NOW)).toEqual({
      ok: true,
      args: {
        punchId: "p1",
        clockInAt: at("2026-12-01", "06:58"),
        clockOutAt: at("2026-12-01", "15:04"),
        reason: "Forgot to clock in on time",
      },
    });
    const noReason = buildFixArgs(fixPunch, { ...form, reason: "  " }, NOW);
    expect(noReason.ok && "reason" in noReason.args).toBe(false);
  });

  it("needs a changed time", () => {
    expect(buildFixArgs(fixPunch, fixFormOf(fixPunch), NOW)).toEqual({
      ok: false,
      errors: { form: "Change a time first." },
    });
  });

  it("caps the reason", () => {
    const form = { ...fixFormOf(fixPunch), reason: "x".repeat(PUNCH_NOTE_MAX + 1) };
    form.clockIn = { date: "2026-12-01", time: "06:58", occurrence: null };
    expect(buildFixArgs(fixPunch, form, NOW)).toEqual({
      ok: false,
      errors: { reason: `Keep the reason to ${PUNCH_NOTE_MAX} characters or fewer` },
    });
  });
});

describe("toPunchFormError", () => {
  it("puts a shown field's message under it, else above Save", () => {
    const overlap = new ConvexError({ code: "CONFLICT", message: "Jane was clocked in at Dixie then." });
    expect(toPunchFormError(overlap, ["clockInAt", "clockOutAt"], "x")).toEqual({
      field: "form",
      message: "Jane was clocked in at Dixie then.",
    });
    const bad = new ConvexError({ code: "VALIDATION", message: "Too early", field: "clockInAt" });
    expect(toPunchFormError(bad, ["clockInAt", "clockOutAt"], "x")).toEqual({ field: "clockInAt", message: "Too early" });
    const note = new ConvexError({ code: "VALIDATION", message: "Add a note", field: "note" });
    expect(toPunchFormError(note, ["clockInAt"], "x")).toEqual({ field: "form", message: "Add a note" });
  });
});

describe("history", () => {
  const home = (id: string) => ({ maple: "Maple House", dixie: "Dixie" })[id] ?? id;
  const original = { homeId: "maple", shiftId: "s1", clockInAt: at("2026-12-01", "06:58"), clockOutAt: at("2026-12-01", "15:00") };
  const afterFirst = { ...original, clockOutAt: at("2026-12-01", "15:40") };
  const current = { ...afterFirst, homeId: "dixie", shiftId: undefined };
  // Newest first.
  const entries: PunchEditEntry[] = [
    { at: at("2026-12-04", "10:00"), byName: null, action: "edit", before: afterFirst, note: "Worked at Dixie" },
    { at: at("2026-12-03", "09:14"), byName: "Ann K.", action: "setClockOut", before: original, note: "Relief arrived late" },
  ];

  it("words each change from one version to the next", () => {
    expect(historyRows(entries, current, TZ, home)).toEqual([
      {
        who: "An admin",
        when: "Dec 4, 10:00 AM",
        action: "Edited",
        changes: ["home Maple House → Dixie", "no longer tied to a shift"],
        note: "Worked at Dixie",
      },
      {
        who: "Ann K.",
        when: "Dec 3, 9:14 AM",
        action: "Set clock-out",
        changes: ["clock-out 3:00 PM → 3:40 PM"],
        note: "Relief arrived late",
      },
    ]);
  });

  it("says which day when a time moves across midnight", () => {
    const tue = (time: string) => at("2026-12-01", time);
    const current = { homeId: "maple", shiftId: "s1", clockInAt: at("2026-11-30", "23:00"), clockOutAt: at("2026-12-02", "15:00") };
    const entries: PunchEditEntry[] = [
      // Clock-out moved by a day: Tue 3:00 PM → Wed 3:00 PM.
      { at: NOW, byName: "Ann Kim", action: "edit", before: { ...current, clockOutAt: at("2026-12-01", "15:00") }, note: "x" },
      // Clock-in moved to the day before: Tue 7:00 AM → Mon 11:00 PM.
      {
        at: NOW - 1,
        byName: "Ann Kim",
        action: "edit",
        before: { ...current, clockInAt: tue("07:00"), clockOutAt: at("2026-12-01", "15:00") },
        note: "x",
      },
    ];
    expect(historyRows(entries, current, TZ, () => "Maple House").map((r) => r.changes)).toEqual([
      ["clock-out Tue 3:00 PM → Wed 3:00 PM"],
      ["clock-in Tue, Dec 1, 7:00 AM → Mon, Nov 30, 11:00 PM"],
    ]);
  });

  it("lists an add and a void without changes", () => {
    const rows = historyRows(
      [
        { at: at("2026-12-05", "08:00"), byName: "Ann K.", action: "void", before: original, note: "Duplicate" },
        { at: at("2026-12-02", "08:00"), byName: "Ann K.", action: "add", before: null, note: "Forgot to clock in" },
      ],
      original,
      TZ,
      home,
    );
    expect(rows.map((r) => [r.action, r.changes])).toEqual([
      ["Voided", []],
      ["Added", []],
    ]);
  });

  it("keeps the original times", () => {
    expect(originalTimesText(entries, TZ)).toBe("Original: Tue, Dec 1, 6:58 AM – 3:00 PM");
    expect(originalTimesText([], TZ)).toBeNull();
    expect(
      originalTimesText([{ at: 0, byName: null, action: "add", before: null, note: "x" }], TZ),
    ).toBeNull();
  });
});

describe("buildApproveFixArgs", () => {
  const fix = { requested: { clockInAt: at("2026-12-01", "06:58"), clockOutAt: at("2026-12-01", "15:30") }, timezone: TZ };

  it("needs a note and sends the requested times by default", () => {
    expect(buildApproveFixArgs(fix, approveFixFormOf(fix), NOW)).toEqual({
      ok: false,
      errors: { note: "Add a note saying why" },
    });
    expect(buildApproveFixArgs(fix, { ...approveFixFormOf(fix), note: " Confirmed with staff " }, NOW)).toEqual({
      ok: true,
      args: { note: "Confirmed with staff" },
    });
  });

  it("sends changed times only when they differ from the request", () => {
    const form = { ...approveFixFormOf(fix), changing: true, note: "Relief arrived late" };
    expect(buildApproveFixArgs(fix, form, NOW)).toEqual({ ok: true, args: { note: "Relief arrived late" } });
    form.clockOut = { date: "2026-12-01", time: "15:15", occurrence: null };
    expect(buildApproveFixArgs(fix, form, NOW)).toEqual({
      ok: true,
      args: { note: "Relief arrived late", times: { clockInAt: fix.requested.clockInAt, clockOutAt: at("2026-12-01", "15:15") } },
    });
  });

  it("checks changed times like any punch time", () => {
    const form = { ...approveFixFormOf(fix), changing: true, note: "x" };
    form.clockOut = { date: "2026-12-01", time: "06:00", occurrence: null };
    const result = buildApproveFixArgs(fix, form, NOW);
    expect(result.ok).toBe(false);
    expect(result.ok ? null : result.errors.clockOutAt).toBeDefined();
  });
});

describe("expected (the stale check)", () => {
  it("sends the punch as it was when the form opened, not the live one", () => {
    const captured = punch();
    // Another admin edits it while the form is open: the live data moves on.
    const live = punch({ clockOutAt: at("2026-12-01", "15:30"), editsLength: 3 });
    const form = { ...editFormOf(captured), note: "Relief arrived late" };
    form.clockOut = { date: "2026-12-01", time: "15:40", occurrence: null };
    const result = buildEditArgs(captured, form, NOW);
    expect(result.ok && result.args.expected).toEqual({
      clockInAt: captured.clockInAt,
      clockOutAt: at("2026-12-01", "15:04"),
      editsLength: 2,
    });
    expect(result.ok && result.args.expected).not.toEqual(expectedOf(live));
    expect(CHANGED_WHILE_EDITING).toBe("This punch changed while you were editing. Close and open it again.");
  });

  it("keeps an open punch's clock-out as null", () => {
    expect(expectedOf(punch({ status: "open", clockOutAt: undefined }))).toEqual({
      clockInAt: at("2026-12-01", "06:58"),
      clockOutAt: null,
      editsLength: 2,
    });
  });
});

describe("orderAddPeople", () => {
  it("puts people with a shift nobody clocked in to first, deactivated after active", () => {
    const people = [
      { memberId: "a", name: "Ann Kim", active: true },
      { memberId: "b", name: "Bo Lee", active: false },
      { memberId: "c", name: "Cy Moe", active: true },
      { memberId: "d", name: "Di Noor", active: true },
    ];
    const shifts = [
      { memberId: "c", punched: false },
      { memberId: "a", punched: true },
    ];
    expect(orderAddPeople(people, shifts).map((p) => p.memberId)).toEqual(["c", "a", "d", "b"]);
  });
});
