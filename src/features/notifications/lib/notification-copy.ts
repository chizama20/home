import { orgPath, subPagePath } from "@/features/orgs/sections";
import { localDateString } from "../../../../convex/lib/localTime";
import { formatMonthDay } from "../../../../convex/lib/shiftFormat";

// Words and links for the notification bell. The notices' own titles and
// bodies come rendered from the server (convex/lib/notificationText.ts).

// The badge on the bell: nothing at 0, "99+" past the server's cap.
export function badgeText(unread: { count: number; more: boolean }): string | null {
  if (unread.more) return "99+";
  return unread.count > 0 ? String(unread.count) : null;
}

// The bell's accessible name, with the count: "Notifications, 3 unread".
export function bellLabel(unread: { count: number; more: boolean } | undefined): string {
  const badge = unread === undefined ? null : badgeText(unread);
  return badge === null ? "Notifications" : `Notifications, ${badge} unread`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Whole calendar days from one local date ("2026-12-21") to another.
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

// How long ago a notice arrived: "Just now", "5 min ago", "3 hr ago" (under
// a day), then by calendar day in `timeZone` (the device's: it's the
// reader's clock, not a home's): "Yesterday", "4 days ago", then the date
// ("Dec 3").
export function relativeTime(createdAt: number, now: number, timeZone: string): string {
  const elapsed = Math.max(0, now - createdAt);
  if (elapsed < MINUTE) return "Just now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)} hr ago`;
  const created = localDateString(createdAt, timeZone);
  // At least a day: a 25-hour fall-back day can leave both on one date.
  const days = Math.max(1, daysBetween(created, localDateString(now, timeZone)));
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatMonthDay(created);
}

// My shifts on the week a notice is about (the same link the emails
// carry), which covers every home.
const myShiftsHref = (slug: string, weekDate: string) =>
  `${orgPath(slug, "my-shifts")}?week=${encodeURIComponent(weekDate)}`;

// The server's link, if it's a path inside this org: parsed as a path on
// this site, under "/<slug>/", with no ".." or backslash anywhere. Null
// otherwise (another site, another org, or anything odd).
function safeOrgPath(slug: string, href: string): string | null {
  if (href.includes("..") || href.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(href, "http://x");
  } catch {
    return null;
  }
  if (url.origin !== "http://x" || !url.pathname.startsWith(`/${slug}/`)) return null;
  return `${url.pathname}${url.search}`;
}

// Where a notice opens: the server's `href` (My shifts on its week, your
// time off, or the admin Requests inbox) when it's a path inside this org;
// otherwise the older form: the Requests inbox for "requests", else My
// shifts on its week.
export function noticeHref(
  slug: string,
  // `opens` is the older form; newer kinds (punches) carry only `href`.
  notice: { href?: string; opens?: "myShifts" | "requests"; weekDate: string },
): string {
  const href = notice.href === undefined ? null : safeOrgPath(slug, notice.href);
  if (href !== null) return href;
  return notice.opens === "requests" ? subPagePath(slug, "requests") : myShiftsHref(slug, notice.weekDate);
}
