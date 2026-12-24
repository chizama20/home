// Who hears about a schedule change, and who also gets an email: the pure
// decision, shared by the server (convex/shifts.ts notifyPublishedChange,
// lib/shiftRequests.ts) and the shift dialogs (whether to offer "Email staff
// about this change"). Free of server imports so the Next.js app can bundle
// it. Rules: PLAN.md §11, Dec 21 and Dec 22.
import type { ShiftNoticeKind } from "./notificationText";

// Changes are emailed only when the shift starts within this long from now;
// later ones are in-app only. A rolling window from now, not a calendar-day
// boundary, so plain milliseconds are right here.
export const CHANGE_EMAIL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

type Instants = { startsAt: number; endsAt: number };

// The shift hasn't ended: correcting an ended shift is a record fix, not news.
export function isLive(shift: Instants, now: number): boolean {
  return shift.endsAt > now;
}

// Live, and starts within the email window.
export function isEmailWorthy(shift: Instants, now: number): boolean {
  return isLive(shift, now) && shift.startsAt <= now + CHANGE_EMAIL_WINDOW_MS;
}

// One version of a shift: before or after the change. `memberId` unset or
// null = open. Generic over the id types so the server passes Ids and the
// UI plain strings.
export type ChangeSide<M extends string = string, H extends string = string> = {
  homeId: H;
  memberId?: M | null;
  startsAt: number;
  endsAt: number;
};

export type PlannedNotice<M extends string, H extends string> = {
  kind: ShiftNoticeKind;
  memberId: M;
  // The version the notice describes: the old one for shiftRemoved, the new
  // one for shiftAssigned and shiftChanged.
  shift: ChangeSide<M, H>;
  email: boolean;
};

// The notices for one edit or removal (`after` null) of a shift.
// - Drafts notify nobody (staff can't see them): `published` false -> [].
// - Member changed (reassigned, opened, or an open shift assigned): the old
//   member gets shiftRemoved (old version), the new one shiftAssigned (new
//   version), each only if that version hasn't ended.
// - Same member: shiftChanged when the home or times changed and either
//   version hasn't ended; a note-only edit notifies nobody.
// - Only people `canNotify` accepts (the server: active members other than
//   the acting admin, so an admin's own edit notifies nobody).
// - email: `notify` and the version described is email-worthy; for
//   shiftChanged, either version is.
export function publishedChangeNotices<M extends string, H extends string>(
  before: ChangeSide<M, H>,
  after: ChangeSide<M, H> | null,
  options: {
    published: boolean;
    now: number;
    notify: boolean;
    canNotify: (memberId: M) => boolean;
  },
): PlannedNotice<M, H>[] {
  const { published, now, notify, canNotify } = options;
  if (!published) return [];
  const beforeMember = before.memberId ?? null;
  const afterMember = after === null ? null : (after.memberId ?? null);
  const notices: PlannedNotice<M, H>[] = [];
  const add = (kind: ShiftNoticeKind, memberId: M, shift: ChangeSide<M, H>, emailWorthy: boolean) => {
    if (canNotify(memberId)) notices.push({ kind, memberId, shift, email: notify && emailWorthy });
  };

  if (after === null || afterMember !== beforeMember) {
    if (beforeMember !== null && isLive(before, now)) {
      add("shiftRemoved", beforeMember, before, isEmailWorthy(before, now));
    }
    if (after !== null && afterMember !== null && isLive(after, now)) {
      add("shiftAssigned", afterMember, after, isEmailWorthy(after, now));
    }
  } else if (
    afterMember !== null &&
    (isLive(before, now) || isLive(after, now)) &&
    (after.homeId !== before.homeId ||
      after.startsAt !== before.startsAt ||
      after.endsAt !== before.endsAt)
  ) {
    add("shiftChanged", afterMember, after, isEmailWorthy(before, now) || isEmailWorthy(after, now));
  }
  return notices;
}

// Whether a shift request's outcome may be emailed (Step 6c review, D3):
// only when it changes the person's schedule or they must still show up.
// Claim approved, drop approved, drop denied: yes. Claim denied, expired,
// closed by an edit or removal: in-app only. The 7-day window and the
// admin's `notify` still apply on top.
export function requestOutcomeEmails(
  requestKind: "claim" | "drop",
  outcome: "approved" | "denied" | "expired" | "shiftChanged" | "shiftRemoved",
): boolean {
  return outcome === "approved" || (outcome === "denied" && requestKind === "drop");
}
