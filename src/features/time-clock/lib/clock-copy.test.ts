import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ClockCandidate, ClockOutToCheck, MyClock, WhoIsOnRow } from "../types";
import {
  checkRowText,
  clockCardState,
  clockedInDoneText,
  clockedOutDoneText,
  clockedInText,
  clockInLabel,
  formatElapsed,
  formatPunchClock,
  leftAtDefault,
  missedText,
  nextShiftText,
  onNowEmptyText,
  onNowRowText,
  opensAtText,
  punchTags,
  punchTimeAt,
  reviewDoneText,
  scheduledVsActual,
  shortName,
  sortOnNow,
  startedText,
} from "./clock-copy";

const TZ = "America/Detroit";
const MIN = 60_000;
const H = 60 * MIN;
// Tue Dec 22, 2026, 7:00 AM and 3:00 PM EST.
const SEVEN = Date.UTC(2026, 11, 22, 12);
const THREE = Date.UTC(2026, 11, 22, 20);

const candidate = (startsAt: number, endsAt: number, id = "s1"): ClockCandidate => ({
  shiftId: id as Id<"shifts">,
  homeId: "maple" as Id<"homes">,
  homeName: "Maple House",
  timezone: TZ,
  startsAt,
  endsAt,
});

const clock = (overrides: Partial<MyClock> = {}): MyClock => ({
  me: { name: "Jane Doe" },
  open: null,
  candidates: [],
  next: null,
  ...overrides,
});

const openPunch = (overrides: Partial<NonNullable<MyClock["open"]>> = {}) => ({
  punchId: "p1" as Id<"punches">,
  homeName: "Maple House",
  timezone: TZ,
  clockInAt: SEVEN - 2 * MIN,
  shift: { startsAt: SEVEN, endsAt: THREE },
  due: THREE + 30 * MIN,
  ...overrides,
});

describe("clockCardState", () => {
  it("offers the shift to clock in to, with how long ago it started", () => {
    expect(clockCardState(clock({ candidates: [candidate(SEVEN, THREE)] }), SEVEN - 10 * MIN)).toMatchObject({
      kind: "ready",
      startedMs: null,
    });
    expect(clockCardState(clock({ candidates: [candidate(SEVEN, THREE)] }), SEVEN + 6 * MIN)).toMatchObject({
      kind: "ready",
      startedMs: 6 * MIN,
    });
  });

  it("shows the next shift and when clock-in opens before the window", () => {
    const next = { shiftId: "s2" as Id<"shifts">, homeName: "Maple House", timezone: TZ, startsAt: THREE, endsAt: THREE + 8 * H };
    expect(clockCardState(clock({ next }), SEVEN)).toEqual({ kind: "upcoming", next, opensAt: THREE - 15 * MIN });
    expect(clockCardState(clock(), SEVEN)).toEqual({ kind: "none" });
  });

  it("runs the timer while clocked in, and turns missed at the due time", () => {
    const punch = openPunch();
    expect(clockCardState(clock({ open: punch }), SEVEN + 4 * H)).toMatchObject({
      kind: "clockedIn",
      elapsedMs: 4 * H + 2 * MIN,
    });
    expect(clockCardState(clock({ open: punch }), punch.due).kind).toBe("missed");
  });
});

describe("card wording", () => {
  it("names the shift on the big button", () => {
    expect(clockInLabel(candidate(SEVEN, THREE))).toBe("Clock in · Maple House 7:00 AM – 3:00 PM");
  });

  it("formats running time and how long ago a shift started", () => {
    expect(formatElapsed(0)).toBe("0 m");
    expect(formatElapsed(45 * MIN + 59_000)).toBe("45 m");
    expect(formatElapsed(4 * H + 12 * MIN)).toBe("4 h 12 m");
    expect(startedText(30_000)).toBe("Starting now");
    expect(startedText(6 * MIN)).toBe("Started 6 min ago");
    expect(startedText(65 * MIN)).toBe("Started 1 h 5 m ago");
  });

  it("says what's next and when clock-in opens", () => {
    const next = { shiftId: "s2" as Id<"shifts">, homeName: "Maple House", timezone: TZ, startsAt: THREE, endsAt: THREE + 8 * H };
    expect(nextShiftText(next)).toBe("Next shift · Maple House · Tue 3:00 PM – 11:00 PM");
    expect(opensAtText(THREE - 15 * MIN, TZ)).toBe("Clock in opens at 2:45 PM");
    expect(clockedInText(openPunch())).toBe("Clocked in · 6:58 AM · Maple House");
  });

  it("names who is clocking in", () => {
    expect(shortName("Jane Doe")).toBe("Jane D.");
    expect(shortName("Mary Ann van Dyke")).toBe("Mary D.");
    expect(shortName("Jane")).toBe("Jane");
    expect(shortName(null)).toBe("you");
  });

  it("explains a missed clock-out, with or without a shift", () => {
    expect(missedText(openPunch())).toBe("You didn't clock out of Tue 7:00 AM – 3:00 PM at Maple House.");
    expect(missedText(openPunch({ shift: null, clockInAt: SEVEN }))).toBe(
      "You've been clocked in at Maple House since Tue 7:00 AM.",
    );
  });

  it("starts When did you leave? at the shift's end or now, whichever is sooner", () => {
    expect(leftAtDefault(openPunch(), THREE + 2 * H)).toEqual({ date: "2026-12-22", time: "15:00", occurrence: null });
    expect(leftAtDefault(openPunch(), SEVEN + 2 * H)).toEqual({ date: "2026-12-22", time: "09:00", occurrence: null });
    // Never before the clock-in.
    expect(leftAtDefault(openPunch(), SEVEN - 10 * MIN).time).toBe("06:58");
    // No shift: nothing to suggest, so the time is left for them.
    expect(leftAtDefault({ ...openPunch(), shift: null }, THREE + 2 * H)).toEqual({
      date: "2026-12-22",
      time: "",
      occurrence: null,
    });
  });

  it("confirms each action and each review", () => {
    expect(clockedInDoneText(SEVEN - 2 * MIN, TZ)).toBe("Clocked in at 6:58 AM");
    expect(clockedOutDoneText(THREE + 4 * MIN, TZ)).toBe("Clocked out at 3:04 PM");
    expect(reviewDoneText("set", "Jane Doe")).toBe("Clock-out set for Jane Doe");
    expect(reviewDoneText("confirm", "Jane Doe")).toBe("Checked Jane Doe's clock-out");
    expect(reviewDoneText("change", null)).toBe("Clock-out changed for Unnamed member");
  });
});

describe("punchTimeAt", () => {
  it("turns a typed time into an instant, or says what's wrong", () => {
    expect(punchTimeAt({ date: "2026-12-22", time: "15:00", occurrence: null }, TZ)).toEqual({ ms: THREE });
    expect(punchTimeAt({ date: "2026-12-22", time: "", occurrence: null }, TZ)).toEqual({ problem: "Enter a time" });
    // Nov 1, 2026: 1:30 AM happens twice.
    expect(punchTimeAt({ date: "2026-11-01", time: "01:30", occurrence: null }, TZ)).toHaveProperty("problem");
    expect(punchTimeAt({ date: "2026-11-01", time: "01:30", occurrence: "second" }, TZ)).toEqual({
      ms: 1793514600000,
    });
  });
});

describe("formatPunchClock", () => {
  it("adds the zone only in the repeated fall-back hour", () => {
    // Nov 1, 2026: 1:30 AM EDT, then 1:30 AM EST an hour later.
    expect(formatPunchClock(1793511000000, TZ)).toBe("1:30 AM EDT");
    expect(formatPunchClock(1793514600000, TZ)).toBe("1:30 AM EST");
    expect(formatPunchClock(SEVEN, TZ)).toBe("7:00 AM");
  });
});

describe("On now", () => {
  type RowExtra = { active?: boolean; clockInAt?: number; shift?: { startsAt: number; endsAt: number }; elsewhereHomeName?: string };
  const row = (state: WhoIsOnRow["state"], extra: RowExtra = {}): WhoIsOnRow =>
    ({
      memberId: state as Id<"members">,
      name: "Jane Doe",
      active: true,
      state,
      clockInAt: null,
      shift: null,
      elsewhereHomeName: null,
      ...extra,
    }) as WhoIsOnRow;

  it("puts every state into words", () => {
    expect(onNowRowText(row("clockedIn", { clockInAt: SEVEN - 2 * MIN }), TZ)).toEqual({
      status: "Clocked in 6:58 AM",
      tone: "success",
    });
    expect(onNowRowText(row("unscheduled"), TZ)).toEqual({ status: "Clocked in · not scheduled", tone: "muted" });
    expect(onNowRowText(row("notClockedIn", { shift: { startsAt: SEVEN, endsAt: THREE } }), TZ)).toEqual({
      status: "Not clocked in · shift started 7:00 AM",
      tone: "warning",
    });
    expect(onNowRowText(row("notClockedIn", { elsewhereHomeName: "Dixie" }), TZ).status).toBe(
      "Not clocked in · clocked in at Dixie",
    );
    expect(onNowRowText(row("missedClockOut", { clockInAt: SEVEN }), TZ).status).toBe(
      "Missed clock-out · since 7:00 AM",
    );
    expect(onNowRowText(row("missedClockOut", { clockInAt: SEVEN, active: false }), TZ).status).toBe(
      "Missed clock-out · since 7:00 AM · No access",
    );
  });

  it("lists what needs a look first", () => {
    const rows = [row("unscheduled"), row("clockedIn"), row("notClockedIn"), row("missedClockOut")];
    expect(sortOnNow(rows).map((r) => r.state)).toEqual(["missedClockOut", "notClockedIn", "clockedIn", "unscheduled"]);
  });

  it("says when nobody is on, and when that's a problem", () => {
    expect(onNowEmptyText("Maple House", false)).toBe("Nobody is clocked in at Maple House");
    expect(onNowEmptyText("Maple House", true)).toBe("Maple House has a shift now but nobody is clocked in");
  });
});

describe("Clock-outs to check", () => {
  const item = (overrides: Partial<ClockOutToCheck>): ClockOutToCheck => ({
    punchId: "p1" as Id<"punches">,
    memberId: "m1" as Id<"members">,
    name: "Jane Doe",
    active: true,
    homeId: "maple" as Id<"homes">,
    homeName: "Maple House",
    timezone: TZ,
    clockInAt: SEVEN,
    clockOutAt: null,
    clockOutSource: null,
    shift: { startsAt: SEVEN, endsAt: THREE },
    missed: false,
    pastDue: true,
    state: "open",
    ...overrides,
  });

  it("offers Set clock-out on an open punch and Check on a closed one", () => {
    expect(checkRowText(item({}), THREE + H)).toEqual({
      detail: "since Tue 7:00 AM",
      action: "setClockOut",
      actionLabel: "Set clock-out",
      extended: false,
    });
    // Before shift end + 30 min (say the shift was extended): not past due.
    expect(checkRowText(item({ pastDue: false }), THREE + 29 * MIN)).toMatchObject({
      detail: "Still on shift (extended) · since Tue 7:00 AM",
      extended: true,
    });
    expect(checkRowText(item({ state: "reported", clockOutAt: THREE + 10 * MIN, pastDue: false }), THREE + H)).toMatchObject({
      detail: "says they left at 3:10 PM Tue",
      action: "check",
    });
    expect(checkRowText(item({ state: "clockedOutLate", clockOutAt: SEVEN + 24 * H + 2 * MIN }), SEVEN + 25 * H).detail).toBe(
      "clocked out at 7:02 AM Wed",
    );
  });

  it("shows scheduled against actual", () => {
    expect(scheduledVsActual(item({ state: "reported", clockInAt: SEVEN - 2 * MIN, clockOutAt: THREE + 10 * MIN })))
      .toEqual({ scheduled: "7:00 AM – 3:00 PM", actual: "6:58 AM – 3:10 PM" });
    expect(scheduledVsActual(item({ shift: null }))).toEqual({ scheduled: null, actual: "7:00 AM – now" });
  });
});

describe("punchTags", () => {
  it("lists a punch's labels in reading order", () => {
    const none = { late: false, unscheduled: false, missed: false, edited: false, checked: false, reviewNeeded: false };
    expect(punchTags(none)).toEqual([]);
    expect(
      punchTags({ late: true, unscheduled: true, missed: true, edited: true, checked: true, reviewNeeded: true }),
    ).toEqual([
      "Late",
      "Unscheduled",
      "Missed clock-out",
      "Edited by admin",
      "Waiting for admin",
    ]);
  });
});
