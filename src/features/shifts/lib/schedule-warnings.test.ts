import { describe, expect, it } from "vitest";

import { weekBounds } from "../../../../convex/lib/localTime";
import {
  cellMarker,
  isNewAssignment,
  nextShown,
  pickerTagText,
  saveButtonLabel,
  shiftWarnings,
  sortByAvailability,
  timeOffBadge,
  weekCellMarkers,
  type Interval,
  type PickerTag,
} from "./schedule-warnings";

const TZ = "America/Detroit";
const H = 3_600_000;
const utc = (y: number, m: number, d: number, h: number, min = 0) => Date.UTC(y, m - 1, d, h, min);

// The local day starting on `date` in Detroit, as [start, end).
const day = (date: string): [number, number] => {
  const b = weekBounds(date, TZ);
  return [b[0], b[1]];
};
const marker = (free: Interval[] | null, date: string) => cellMarker(free, ...day(date), TZ);

describe("cellMarker", () => {
  it("shows nothing for someone who never saved availability", () => {
    expect(marker(null, "2026-12-22")).toBeNull();
  });

  it("says Not free when no free time touches the day", () => {
    expect(marker([], "2026-12-22")).toMatchObject({ kind: "notFree", text: "Not free" });
    // Free the day before only.
    expect(marker([{ startsAt: utc(2026, 12, 21, 12), endsAt: utc(2026, 12, 21, 20) }], "2026-12-22"))
      .toMatchObject({ kind: "notFree" });
  });

  it("shows nothing when free the whole day", () => {
    const [start, end] = day("2026-12-22");
    expect(marker([{ startsAt: start - H, endsAt: end + H }], "2026-12-22")).toBeNull();
    expect(marker([{ startsAt: start, endsAt: end }], "2026-12-22")).toBeNull();
  });

  it("names the free hours in the home's zone", () => {
    // 7 AM – 3 PM EST.
    expect(marker([{ startsAt: utc(2026, 12, 22, 12), endsAt: utc(2026, 12, 22, 20) }], "2026-12-22"))
      .toEqual({ kind: "free", text: "Free 7a–3p", spoken: "Free 7:00 AM to 3:00 PM" });
  });

  it("lists several ranges", () => {
    expect(
      marker(
        [
          { startsAt: utc(2026, 12, 22, 12), endsAt: utc(2026, 12, 22, 16, 30) },
          { startsAt: utc(2026, 12, 22, 20), endsAt: utc(2026, 12, 23, 0) },
        ],
        "2026-12-22",
      )?.text,
    ).toBe("Free 7a–11:30a, 3p–7p");
  });

  it("reads until, ranges and from together", () => {
    const [start, end] = day("2026-12-22");
    expect(
      marker(
        [
          { startsAt: start, endsAt: utc(2026, 12, 22, 11) },
          { startsAt: utc(2026, 12, 22, 20), endsAt: utc(2026, 12, 23, 0) },
          { startsAt: utc(2026, 12, 23, 3), endsAt: end },
        ],
        "2026-12-22",
      )?.text,
    ).toBe("Free until 6a, 3p–7p, from 10p");
  });

  it("reads another zone's availability in the home's zone", () => {
    // 7 AM – 3 PM in Chicago (CST, UTC-6) is 8 AM – 4 PM on a Detroit grid.
    expect(marker([{ startsAt: utc(2026, 12, 22, 13), endsAt: utc(2026, 12, 22, 21) }], "2026-12-22")?.text)
      .toBe("Free 8a–4p");
  });

  it("splits an overnight free range across its two days", () => {
    // Sat Dec 26 10 PM – Sun Dec 27 6 AM EST.
    const overnight = [{ startsAt: utc(2026, 12, 27, 3), endsAt: utc(2026, 12, 27, 11) }];
    expect(marker(overnight, "2026-12-26")).toMatchObject({ text: "Free from 10p", spoken: "Free from 10:00 PM" });
    expect(marker(overnight, "2026-12-27")).toMatchObject({ text: "Free until 6a", spoken: "Free until 6:00 AM" });
  });

  it("handles the 23-hour spring-forward day (Mar 8, 2026)", () => {
    const [start, end] = day("2026-03-08");
    expect(end - start).toBe(23 * H);
    expect(marker([{ startsAt: start, endsAt: end }], "2026-03-08")).toBeNull();
    // 7 AM – 3 PM EDT (UTC-4) after the switch.
    expect(marker([{ startsAt: utc(2026, 3, 8, 11), endsAt: utc(2026, 3, 8, 19) }], "2026-03-08")?.text)
      .toBe("Free 7a–3p");
    // Sat 10 PM EST – Sun 6 AM EDT: 7 hours, read on Sunday as until 6a.
    const overnight = [{ startsAt: utc(2026, 3, 8, 3), endsAt: utc(2026, 3, 8, 10) }];
    expect(marker(overnight, "2026-03-08")?.text).toBe("Free until 6a");
    expect(marker(overnight, "2026-03-07")?.text).toBe("Free from 10p");
  });

  it("handles the 25-hour fall-back day (Nov 1, 2026)", () => {
    const [start, end] = day("2026-11-01");
    expect(end - start).toBe(25 * H);
    expect(marker([{ startsAt: start, endsAt: end }], "2026-11-01")).toBeNull();
    // An hour short of the long day is not "all day".
    expect(marker([{ startsAt: start, endsAt: end - H }], "2026-11-01")?.text).toBe("Free until 11p");
    // 7 AM – 3 PM EST (UTC-5) after the switch.
    expect(marker([{ startsAt: utc(2026, 11, 1, 12), endsAt: utc(2026, 11, 1, 20) }], "2026-11-01")?.text)
      .toBe("Free 7a–3p");
  });
});

describe("timeOffBadge", () => {
  const badge = (rows: (Interval & { status: "approved" | "pending" })[], date: string) =>
    timeOffBadge(rows, ...day(date), TZ);

  it("shows nothing without time off that day", () => {
    expect(badge([], "2026-12-22")).toBeNull();
  });

  it("reads Off for a whole day, and the part of a day otherwise", () => {
    const [start, end] = day("2026-12-24");
    expect(badge([{ status: "approved", startsAt: start, endsAt: end + 24 * H }], "2026-12-24")).toMatchObject({
      kind: "approved",
      text: "Off",
    });
    expect(badge([{ status: "approved", startsAt: start - H, endsAt: utc(2026, 12, 24, 19) }], "2026-12-24")?.text)
      .toBe("Off until 2p");
    expect(badge([{ status: "approved", startsAt: utc(2026, 12, 24, 23), endsAt: end + H }], "2026-12-24")?.text)
      .toBe("Off from 6p");
  });

  it("shows a pending request only when nothing is approved that day", () => {
    const [start, end] = day("2026-12-24");
    const pending = { status: "pending" as const, startsAt: start, endsAt: end };
    expect(badge([pending], "2026-12-24")).toEqual({
      kind: "pending",
      text: "Off? (asked)",
      spoken: "Asked for time off",
    });
    expect(badge([pending, { status: "approved", startsAt: start, endsAt: end }], "2026-12-24")?.kind).toBe(
      "approved",
    );
  });
});

describe("weekCellMarkers", () => {
  const [xmasStart, xmasEnd] = day("2026-12-25");
  const markers = {
    weekStartDate: "2026-12-20",
    timezone: TZ,
    members: [
      { memberId: "jo", free: [{ startsAt: utc(2026, 12, 22, 12), endsAt: utc(2026, 12, 22, 20) }], timeOff: [] },
      { memberId: "sam", free: null, timeOff: [] },
      {
        memberId: "ana",
        free: null,
        timeOff: [{ status: "approved" as const, startsAt: xmasStart, endsAt: xmasEnd }],
      },
    ],
  };

  it("gives each member with something to show their marks per day", () => {
    const byMember = weekCellMarkers(markers, "2026-12-20");
    expect(byMember?.has("sam")).toBe(false);
    const jo = byMember?.get("jo");
    expect(jo).toHaveLength(7);
    expect(jo?.[2].free?.text).toBe("Free 7a–3p");
    expect(jo?.[0].free?.text).toBe("Not free");
    const ana = byMember?.get("ana");
    expect(ana?.[5]).toEqual({ free: null, timeOff: expect.objectContaining({ text: "Off" }) });
    expect(ana?.[4]).toEqual({ free: null, timeOff: null });
  });

  it("ignores markers for another week while the new one loads", () => {
    expect(weekCellMarkers(markers, "2026-12-27")).toBeNull();
  });
});

describe("shiftWarnings", () => {
  const markers = {
    weekStartDate: "2026-12-20",
    outsideHoursShiftIds: ["a", "b"],
    approvedTimeOffShiftIds: ["b", "c"],
  };

  it("gives each warned chip its reason, approved time off first", () => {
    expect(Object.fromEntries(shiftWarnings(markers, "2026-12-20"))).toEqual({
      a: "outsideHours",
      b: "approvedTimeOff",
      c: "approvedTimeOff",
    });
  });

  it("warns nothing for another week's markers", () => {
    expect(shiftWarnings(markers, "2026-12-27").size).toBe(0);
  });
});

describe("saveButtonLabel", () => {
  const label = (warnings: { kind: string }[], opts: { editing?: boolean; isPending?: boolean; newAssignment?: boolean } = {}) =>
    saveButtonLabel({ editing: false, isPending: false, newAssignment: true, warnings, ...opts });

  it("reads Add shift / Save with no warnings", () => {
    expect(label([])).toBe("Add shift");
    expect(label([], { editing: true })).toBe("Save");
  });

  it("reads Assign anyway for blocking warnings, unknown kinds included", () => {
    expect(label([{ kind: "outsideHours" }])).toBe("Assign anyway");
    expect(label([{ kind: "approvedTimeOff" }])).toBe("Assign anyway");
    expect(label([{ kind: "somethingNew" }])).toBe("Assign anyway");
    expect(label([{ kind: "pendingTimeOff" }, { kind: "outsideHours" }])).toBe("Assign anyway");
  });

  it("leaves the label alone for pending time off (info only)", () => {
    expect(label([{ kind: "pendingTimeOff" }])).toBe("Add shift");
  });

  it("keeps Save on an edit that doesn't change who or when", () => {
    expect(label([{ kind: "outsideHours" }], { editing: true, newAssignment: false })).toBe("Save");
  });

  it("says Saving while saving", () => {
    expect(label([{ kind: "outsideHours" }], { isPending: true })).toBe("Saving…");
  });
});

describe("isNewAssignment", () => {
  const saved = { memberId: "jo", startsAt: 100, endsAt: 200 };

  it("counts every new shift", () => {
    expect(isNewAssignment(null, null)).toBe(true);
    expect(isNewAssignment(null, saved)).toBe(true);
  });

  it("counts an edit only when the person or times change", () => {
    expect(isNewAssignment(saved, { ...saved })).toBe(false);
    expect(isNewAssignment(saved, { ...saved, memberId: "sam" })).toBe(true);
    expect(isNewAssignment(saved, { ...saved, startsAt: 90 })).toBe(true);
    expect(isNewAssignment(saved, { ...saved, endsAt: 210 })).toBe(true);
    expect(isNewAssignment({ startsAt: 100, endsAt: 200 }, { ...saved, memberId: "jo" })).toBe(true);
    expect(isNewAssignment(saved, null)).toBe(false);
  });
});

describe("picker tags", () => {
  const tags = new Map<string, PickerTag>([
    ["off", { outsideHours: true, timeOff: "approved" }],
    ["busy", { outsideHours: true, timeOff: null }],
    ["asked", { outsideHours: false, timeOff: "pending" }],
  ]);

  it("names each tag", () => {
    expect(pickerTagText(undefined)).toBe("");
    expect(pickerTagText(tags.get("off"))).toBe(" · Off (approved)");
    expect(pickerTagText(tags.get("busy"))).toBe(" · Not free then");
    expect(pickerTagText(tags.get("asked"))).toBe(" · Asked for time off");
    expect(pickerTagText({ outsideHours: true, timeOff: "pending" })).toBe(" · Not free then · Asked for time off");
  });

  it("sorts free, then not free, then off, keeping order in each tier", () => {
    const people = ["off", "a", "busy", "asked", "b"].map((_id) => ({ _id }));
    expect(sortByAvailability(people, tags).map((p) => p._id)).toEqual(["a", "asked", "b", "busy", "off"]);
  });
});

describe("nextShown", () => {
  const one = ["w1"];
  const two = ["w2"];

  it("shows nothing with no key", () => {
    expect(nextShown(null, null, one)).toEqual({ shown: undefined, keep: null });
  });

  it("shows and keeps a new result", () => {
    expect(nextShown(null, "jo", one)).toEqual({ shown: one, keep: { key: "jo", value: one } });
  });

  it("keeps the same person's last answer while the next loads", () => {
    const last = { key: "jo", value: one };
    expect(nextShown(last, "jo", undefined)).toEqual({ shown: one, keep: last });
  });

  it("drops the last answer for another person", () => {
    const last = { key: "jo", value: one };
    expect(nextShown(last, "sam", undefined).shown).toBeUndefined();
    expect(nextShown(last, "sam", two)).toEqual({ shown: two, keep: { key: "sam", value: two } });
  });

  it("returns the same kept object when nothing changed (no extra render)", () => {
    const last = { key: "jo", value: one };
    expect(nextShown(last, "jo", one).keep).toBe(last);
  });
});
