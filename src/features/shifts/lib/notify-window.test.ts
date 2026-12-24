import { describe, expect, it } from "vitest";

import {
  changeNotice,
  namesText,
  notifiedText,
  notifyCopy,
  type NotifySide,
} from "./notify-window";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = Date.parse("2026-12-22T15:00:00Z");

const side = (
  memberId: string | null,
  startsIn: number,
  length = 8 * HOUR,
  homeId = "maple",
): NotifySide => ({
  homeId,
  memberId,
  startsAt: now + startsIn,
  endsAt: now + startsIn + length,
});

const anyone = () => true;

const kind = (
  before: NotifySide,
  after: NotifySide | null,
  canNotify: (memberId: string) => boolean = anyone,
) =>
  changeNotice(before, after, now, canNotify).kind;

const NAMES: Record<string, string> = { jo: "Jo Park", sam: "Sam Lee" };
const nameOf = (id: string) => NAMES[id] ?? id;

describe("changeNotice", () => {
  it("offers email for a time change within 7 days", () => {
    expect(kind(side("jo", DAY), side("jo", DAY + HOUR))).toBe("email");
  });

  it("is in-app only past 7 days, either side counting", () => {
    expect(kind(side("jo", 10 * DAY), side("jo", 11 * DAY))).toBe("app");
    // Moved from far away into this week, or out of it: email.
    expect(kind(side("jo", 10 * DAY), side("jo", 2 * DAY))).toBe("email");
    expect(kind(side("jo", 2 * DAY), side("jo", 10 * DAY))).toBe("email");
  });

  it("counts exactly 7 days out as within the window", () => {
    expect(kind(side("jo", 7 * DAY), null)).toBe("email");
    expect(kind(side("jo", 7 * DAY + 1), null)).toBe("app");
  });

  it("tells nobody about a note-only edit", () => {
    expect(kind(side("jo", DAY), side("jo", DAY))).toBe("none");
  });

  it("tells the person when only the home changes", () => {
    expect(kind(side("jo", DAY), side("jo", DAY, 8 * HOUR, "oak"))).toBe("email");
    expect(kind(side("jo", 10 * DAY), side("jo", 10 * DAY, 8 * HOUR, "oak"))).toBe("app");
    // Ended on both sides: a record fix, not news.
    expect(kind(side("jo", -10 * HOUR), side("jo", -10 * HOUR, 8 * HOUR, "oak"))).toBe("none");
  });

  it("tells nobody about an open shift that stays open", () => {
    expect(kind(side(null, DAY), side(null, DAY + HOUR))).toBe("none");
    expect(kind(side(null, DAY), null)).toBe("none");
  });

  it("tells the old and new person on a reassignment", () => {
    expect(changeNotice(side("jo", DAY), side("sam", DAY), now, anyone)).toEqual({
      kind: "email",
      emailed: ["jo", "sam"],
      appOnly: [],
    });
    // Assigning an open shift, or opening an assigned one.
    expect(kind(side(null, DAY), side("sam", DAY))).toBe("email");
    expect(kind(side("jo", 9 * DAY), side(null, 9 * DAY))).toBe("app");
  });

  it("tells only the new person when the old version has ended", () => {
    // Reassigned and moved from an ended slot to a live one.
    expect(changeNotice(side("jo", -10 * HOUR), side("sam", DAY), now, anyone)).toEqual({
      kind: "email",
      emailed: ["sam"],
      appOnly: [],
    });
  });

  it("tells only the new person when the old one can't be told", () => {
    const notJo = (id: string) => id !== "jo";
    expect(changeNotice(side("jo", DAY), side("sam", DAY), now, notJo)).toEqual({
      kind: "email",
      emailed: ["sam"],
      appOnly: [],
    });
  });

  it("splits email and in-app when only one version is soon", () => {
    expect(changeNotice(side("jo", DAY), side("sam", 10 * DAY), now, anyone)).toEqual({
      kind: "email",
      emailed: ["jo"],
      appOnly: ["sam"],
    });
  });

  it("tells nobody about shifts that have ended", () => {
    const ended = side("jo", -10 * HOUR);
    expect(kind(ended, null)).toBe("none");
    expect(kind(ended, side("jo", -11 * HOUR))).toBe("none");
    // A shift running now still counts.
    expect(kind(side("jo", -HOUR), null)).toBe("email");
  });

  it("skips the acting admin and deactivated members", () => {
    const notMe = (id: string) => id !== "me";
    expect(kind(side("me", DAY), side("me", DAY + HOUR), notMe)).toBe("none");
    expect(kind(side("me", DAY), side("jo", DAY), notMe)).toBe("email");
    expect(kind(side("jo", DAY), null, () => false)).toBe("none");
  });
});

describe("namesText", () => {
  it("uses the full name for one person and first names for two", () => {
    expect(namesText(["Jo Park"])).toBe("Jo Park");
    expect(namesText(["Jo Park", "Sam Lee"])).toBe("Jo and Sam");
  });
});

describe("notifyCopy", () => {
  it("names who gets the email", () => {
    expect(notifyCopy(changeNotice(side("jo", DAY), null, now, anyone), nameOf)).toEqual({
      checkbox: "Email Jo Park about this change",
      appLine: null,
    });
    expect(
      notifyCopy(changeNotice(side("jo", DAY), side("sam", DAY), now, anyone), nameOf).checkbox,
    ).toBe("Email Jo and Sam about this change");
  });

  it("names who sees it in the app only", () => {
    expect(notifyCopy(changeNotice(side("jo", 10 * DAY), null, now, anyone), nameOf)).toEqual({
      checkbox: null,
      appLine: "Jo Park will see this change in the app.",
    });
    expect(
      notifyCopy(changeNotice(side("jo", DAY), side("sam", 10 * DAY), now, anyone), nameOf),
    ).toEqual({
      checkbox: "Email Jo Park about this change",
      appLine: "Sam Lee will see it in the app.",
    });
  });
});

describe("notifiedText", () => {
  it("names everyone told, or says nothing", () => {
    expect(notifiedText(changeNotice(side("jo", DAY), null, now, anyone), nameOf)).toBe(
      " Jo Park notified.",
    );
    expect(
      notifiedText(changeNotice(side("jo", DAY), side("sam", 10 * DAY), now, anyone), nameOf),
    ).toBe(" Jo and Sam notified.");
    expect(notifiedText(changeNotice(side("jo", DAY), side("jo", DAY), now, anyone), nameOf)).toBe(
      "",
    );
  });
});
