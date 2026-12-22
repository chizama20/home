import { describe, expect, test } from "vitest";
import {
  CHANGE_EMAIL_WINDOW_MS,
  isEmailWorthy,
  publishedChangeNotices,
  type ChangeSide,
} from "./notificationRules";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 14, 12, 0);

// An 8-hour version of a shift starting `startIn` from NOW.
function side(memberId: string | null, startIn: number, homeId = "maple"): ChangeSide {
  return { homeId, memberId, startsAt: NOW + startIn, endsAt: NOW + startIn + 8 * HOUR };
}

const everyone = () => true;

type Row = {
  name: string;
  before: ChangeSide;
  after: ChangeSide | null;
  published?: boolean;
  notify?: boolean;
  canNotify?: (memberId: string) => boolean;
  // [kind, memberId, email, which version the notice describes]
  expected: [string, string, boolean, "before" | "after"][];
};

const rows: Row[] = [
  {
    name: "time change inside 7 days: shiftChanged, emailed",
    before: side("jo", DAY),
    after: side("jo", DAY + HOUR),
    expected: [["shiftChanged", "jo", true, "after"]],
  },
  {
    name: "time change far out: in-app only",
    before: side("jo", 10 * DAY),
    after: side("jo", 11 * DAY),
    expected: [["shiftChanged", "jo", false, "after"]],
  },
  {
    name: "moved from far out into the window: emailed",
    before: side("jo", 10 * DAY),
    after: side("jo", 2 * DAY),
    expected: [["shiftChanged", "jo", true, "after"]],
  },
  {
    name: "home change alone is shiftChanged at the new home",
    before: side("jo", DAY, "maple"),
    after: side("jo", DAY, "oak"),
    expected: [["shiftChanged", "jo", true, "after"]],
  },
  {
    name: "note-only edit (nothing the notice shows changed): nobody",
    before: side("jo", DAY),
    after: side("jo", DAY),
    expected: [],
  },
  {
    name: "drafts notify nobody",
    before: side("jo", DAY),
    after: side("sam", DAY),
    published: false,
    expected: [],
  },
  {
    name: "open shift edited: nobody",
    before: side(null, DAY),
    after: side(null, DAY + HOUR),
    expected: [],
  },
  {
    name: "reassigned: old member removed, new member assigned",
    before: side("jo", DAY),
    after: side("sam", DAY),
    expected: [
      ["shiftRemoved", "jo", true, "before"],
      ["shiftAssigned", "sam", true, "after"],
    ],
  },
  {
    name: "reassigned where the old version ended but the new one is live: only the new person",
    before: side("jo", -10 * HOUR),
    after: side("sam", DAY),
    expected: [["shiftAssigned", "sam", true, "after"]],
  },
  {
    name: "reassigned, only the new person notifiable (old one is the acting admin)",
    before: side("me", DAY),
    after: side("sam", DAY),
    canNotify: (id) => id !== "me",
    expected: [["shiftAssigned", "sam", true, "after"]],
  },
  {
    name: "opened far out: the old member hears in-app",
    before: side("jo", 9 * DAY),
    after: side(null, 9 * DAY),
    expected: [["shiftRemoved", "jo", false, "before"]],
  },
  {
    name: "removed at exactly 7 days: emailed",
    before: side("jo", 7 * DAY),
    after: null,
    expected: [["shiftRemoved", "jo", true, "before"]],
  },
  {
    name: "removed just past 7 days: in-app only",
    before: side("jo", 7 * DAY + 1),
    after: null,
    expected: [["shiftRemoved", "jo", false, "before"]],
  },
  {
    name: "removed after it ended: nobody",
    before: side("jo", -10 * HOUR),
    after: null,
    expected: [],
  },
  {
    name: "removed while running: emailed",
    before: side("jo", -HOUR),
    after: null,
    expected: [["shiftRemoved", "jo", true, "before"]],
  },
  {
    name: "notify off: still told, never emailed",
    before: side("jo", DAY),
    after: side("sam", DAY),
    notify: false,
    expected: [
      ["shiftRemoved", "jo", false, "before"],
      ["shiftAssigned", "sam", false, "after"],
    ],
  },
  {
    name: "own edit of own shift: nobody",
    before: side("me", DAY),
    after: side("me", DAY + HOUR),
    canNotify: (id) => id !== "me",
    expected: [],
  },
];

describe("publishedChangeNotices", () => {
  test.each(rows)("$name", (row) => {
    const notices = publishedChangeNotices(row.before, row.after, {
      published: row.published ?? true,
      now: NOW,
      notify: row.notify ?? true,
      canNotify: row.canNotify ?? everyone,
    });
    expect(
      notices.map((n) => [n.kind, n.memberId, n.email, n.shift === row.before ? "before" : "after"]),
    ).toEqual(row.expected);
  });
});

describe("isEmailWorthy", () => {
  test("live and starting within the window", () => {
    expect(isEmailWorthy(side("jo", CHANGE_EMAIL_WINDOW_MS), NOW)).toBe(true);
    expect(isEmailWorthy(side("jo", CHANGE_EMAIL_WINDOW_MS + 1), NOW)).toBe(false);
    expect(isEmailWorthy(side("jo", -HOUR), NOW)).toBe(true);
    expect(isEmailWorthy(side("jo", -8 * HOUR), NOW)).toBe(false);
  });
});
