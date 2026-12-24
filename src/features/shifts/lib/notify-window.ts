import { publishedChangeNotices } from "../../../../convex/lib/notificationRules";

// What staff hear when an admin edits or deletes a published shift, so the
// dialog can offer "Email Jo Park about this change" only when an email
// would actually go out, and name who hears about it. The decision itself
// is publishedChangeNotices, the same function convex/shifts.ts runs, so
// the dialog and the server can't drift: the old and new person on a
// reassignment, the same person on a home or time change, nobody for a
// note-only edit or an ended shift, never the acting admin or a
// deactivated member; an email only within 7 days. The server still has
// the last word (it re-checks who can be told).

export type NotifySide = {
  homeId: string;
  // null for an open shift.
  memberId: string | null;
  startsAt: number;
  endsAt: number;
};

export type ChangeNotice = {
  // "email": the checkbox. "app": in-app notices only (the quiet line).
  // "none": nobody is told, so the dialog says nothing.
  kind: "email" | "app" | "none";
  // Members who also get an email while the box stays checked.
  emailed: string[];
  // Members told in the app only (their version is more than 7 days out).
  appOnly: string[];
};

// For a published shift (callers pass NO_NOTICE for drafts).
export function changeNotice(
  before: NotifySide,
  // null when the shift is being deleted.
  after: NotifySide | null,
  now: number,
  // Whether this member can be told: active, and not the acting admin.
  canNotify: (memberId: string) => boolean,
): ChangeNotice {
  // notify: true asks who would be emailed if the box stays checked.
  const notices = publishedChangeNotices(before, after, {
    published: true,
    now,
    notify: true,
    canNotify,
  });
  const emailed = notices.filter((n) => n.email).map((n) => n.memberId);
  const appOnly = notices.filter((n) => !n.email).map((n) => n.memberId);
  const kind = emailed.length > 0 ? "email" : appOnly.length > 0 ? "app" : "none";
  return { kind, emailed, appOnly };
}

export const NO_NOTICE: ChangeNotice = { kind: "none", emailed: [], appOnly: [] };

// "Jo Park" for one person; "Jo and Sam" for two (a reassignment), so the
// line stays short on a phone.
export function namesText(names: readonly string[]): string {
  if (names.length === 1) return names[0];
  return names.map((name) => name.split(/\s+/)[0]).join(" and ");
}

export type NotifyCopy = {
  // The checkbox label, when an email would go out.
  checkbox: string | null;
  // The quiet line for people told in the app only.
  appLine: string | null;
};

// What the dialog says above Save / Delete, naming who hears about it.
export function notifyCopy(notice: ChangeNotice, nameOf: (memberId: string) => string): NotifyCopy {
  const emailed = notice.emailed.map(nameOf);
  const appOnly = notice.appOnly.map(nameOf);
  return {
    checkbox: emailed.length > 0 ? `Email ${namesText(emailed)} about this change` : null,
    appLine:
      appOnly.length === 0
        ? null
        : emailed.length > 0
          ? `${namesText(appOnly)} will see it in the app.`
          : `${namesText(appOnly)} will see this change in the app.`,
  };
}

// The confirmation after saving: " Jo Park notified." (leading space, to
// follow "Shift saved."), or "" when nobody was told.
export function notifiedText(notice: ChangeNotice, nameOf: (memberId: string) => string): string {
  const names = [...notice.emailed, ...notice.appOnly].map(nameOf);
  return names.length === 0 ? "" : ` ${namesText(names)} notified.`;
}
