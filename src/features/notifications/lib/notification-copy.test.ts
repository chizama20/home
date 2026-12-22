import { describe, expect, it } from "vitest";

import { badgeText, bellLabel, noticeHref, relativeTime } from "./notification-copy";

describe("badgeText", () => {
  it("hides at zero, counts to 99, then says 99+", () => {
    expect(badgeText({ count: 0, more: false })).toBeNull();
    expect(badgeText({ count: 1, more: false })).toBe("1");
    expect(badgeText({ count: 99, more: false })).toBe("99");
    expect(badgeText({ count: 99, more: true })).toBe("99+");
  });
});

describe("bellLabel", () => {
  it("names the unread count only when there is one", () => {
    expect(bellLabel(undefined)).toBe("Notifications");
    expect(bellLabel({ count: 0, more: false })).toBe("Notifications");
    expect(bellLabel({ count: 3, more: false })).toBe("Notifications, 3 unread");
    expect(bellLabel({ count: 99, more: true })).toBe("Notifications, 99+ unread");
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-22T15:00:00Z");
  const ago = (ms: number) => relativeTime(now - ms, now, "America/Detroit");
  const MIN = 60_000;
  const HR = 60 * MIN;

  it("reads minutes and hours", () => {
    expect(ago(0)).toBe("Just now");
    expect(ago(59_000)).toBe("Just now");
    expect(ago(MIN)).toBe("1 min ago");
    expect(ago(59 * MIN)).toBe("59 min ago");
    expect(ago(HR)).toBe("1 hr ago");
    expect(ago(23 * HR)).toBe("23 hr ago");
  });

  it("reads days, then the date", () => {
    expect(ago(25 * HR)).toBe("Yesterday");
    expect(ago(3 * 24 * HR)).toBe("3 days ago");
    expect(ago(8 * 24 * HR)).toBe("Dec 14");
  });

  it("counts days by the calendar in the given zone", () => {
    // Now is 10:00 AM Dec 22 in Detroit. 34 hr ago is midnight Dec 21;
    // 35 hr ago is 11:00 PM Dec 20, two calendar days back.
    expect(ago(34 * HR)).toBe("Yesterday");
    expect(ago(35 * HR)).toBe("2 days ago");
  });

  it("treats a clock that's slightly behind as just now", () => {
    expect(relativeTime(now + 5_000, now, "America/Detroit")).toBe("Just now");
  });

  it("takes the date in the given zone", () => {
    const late = Date.parse("2026-12-10T03:00:00Z");
    expect(relativeTime(late, now, "America/Detroit")).toBe("Dec 9");
    expect(relativeTime(late, now, "UTC")).toBe("Dec 10");
  });
});

describe("noticeHref", () => {
  it("opens My shifts on the notice's week", () => {
    expect(noticeHref("maple", { opens: "myShifts", weekDate: "2026-12-21" })).toBe(
      "/maple/my-shifts?week=2026-12-21",
    );
  });

  it("follows the server's link when it stays inside the org", () => {
    const notice = { opens: "myShifts" as const, weekDate: "2026-12-21" };
    expect(noticeHref("maple", { ...notice, href: "/maple/my-shifts/time-off" })).toBe(
      "/maple/my-shifts/time-off",
    );
    expect(noticeHref("maple", { ...notice, href: "https://example.com/x" })).toBe(
      "/maple/my-shifts?week=2026-12-21",
    );
    expect(noticeHref("maple", { ...notice, href: "//example.com/maple/x" })).toBe(
      "/maple/my-shifts?week=2026-12-21",
    );
    expect(noticeHref("maple", { ...notice, href: "/oak/dash/requests" })).toBe(
      "/maple/my-shifts?week=2026-12-21",
    );
    const fallback = "/maple/my-shifts?week=2026-12-21";
    expect(noticeHref("maple", { ...notice, href: "/maplewood/x" })).toBe(fallback);
    expect(noticeHref("maple", { ...notice, href: "/maple" })).toBe(fallback);
    expect(noticeHref("maple", { ...notice, href: "/maple/../oak/dash" })).toBe(fallback);
    expect(noticeHref("maple", { ...notice, href: "/maple/%2e%2e/oak" })).toBe(fallback);
    expect(noticeHref("maple", { ...notice, href: "/maple\\..\\oak" })).toBe(fallback);
    expect(noticeHref("maple", { ...notice, href: "/maple/my-shifts?week=2026-12-28" })).toBe(
      "/maple/my-shifts?week=2026-12-28",
    );
  });

  it("opens the admin Requests inbox for a drop request", () => {
    expect(noticeHref("maple", { opens: "requests", weekDate: "2026-12-21" })).toBe(
      "/maple/dash/requests",
    );
  });
});
