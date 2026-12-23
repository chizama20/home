// The idle clock (Step 10 §9): one "last input" instant per user and
// device, kept in localStorage so every tab shares it. Two thresholds
// read the same clock: a section behind an IdleGate locks after 15
// minutes, and the app signs out after 12 hours. Pure: the hooks feed it
// the stored value and the client clock.

const MINUTE = 60_000;

// The Residents section (and Step 11's logs) lock after this long idle.
export const LOCK_AFTER_MS = 15 * MINUTE;
// The app signs out after this long idle (the server's own limit is the
// same; this covers a tab left open that keeps refreshing its token).
export const SIGN_OUT_AFTER_MS = 12 * 60 * MINUTE;
// Input is written at most this often (pointer moves are constant).
export const INPUT_WRITE_EVERY_MS = 30_000;
// How often an open tab re-checks the clock (never a single long
// setTimeout: it sleeps with the device and can't see other tabs).
export const CHECK_EVERY_MS = 30_000;

// The localStorage key, per user (a shared tablet, two people).
export const lastInputKey = (userId: string) => `home.lastInputAt.${userId}`;

// A stored value as an instant, or null when missing or unreadable.
export function parseLastInput(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const ms = Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

// How long since the last input. A stored instant ahead of this device's
// clock (another tab's clock, or this one moved back) counts as just now,
// never as negative idle time. No input yet counts as just now: the page
// has only just been opened.
export function idleFor(lastInputAt: number | null, now: number): number {
  if (lastInputAt === null) return 0;
  return Math.max(0, now - lastInputAt);
}

// Whether this input should be written: the first, or 30 s after the last.
export const shouldWriteInput = (lastInputAt: number | null, now: number) =>
  lastInputAt === null || now - lastInputAt >= INPUT_WRITE_EVERY_MS || now < lastInputAt;

// The app-wide check: sign out once 12 hours have passed with no input on
// this device, in any tab. Comparing stored instants (not counting ticks)
// keeps it right after the device sleeps.
export const shouldSignOut = (lastInputAt: number | null, now: number) =>
  idleFor(lastInputAt, now) >= SIGN_OUT_AFTER_MS;

// The lock, kept per user on this device as the instant it locked, so it
// holds across pages, tabs and reloads until answered.
export const lockedAtKey = (userId: string) => `home.idleLockedAt.${userId}`;

// What the session clock decides on this pass (Step 10 §9).
// - sessionStartedAt: when the current sign-in began (users.sessionStartedAt),
//   null when unknown, undefined while loading. Signing in counts as input,
//   so idle time runs from the later of the last input and the sign-in:
//   a value left 12 h stale by the last session never signs the next one
//   out (B1).
// - Without the session start (loading or unknown), the first ready pass
//   resets a value already 12 h stale to now instead of signing out: the
//   server has expired any session that old, so the one here is new.
// - lockedAt: a lock still waiting for "Yes, continue" (null when none).
//   A lock from before this sign-in doesn't carry over.
// Returns whether to sign out, to reset the stored input to now, whether
// the gate is locked, and whether this pass starts a lock (to store it).
export type IdleInput = {
  lastInputAt: number | null;
  sessionStartedAt: number | null | undefined;
  lockedAt: number | null;
  now: number;
  firstPass: boolean;
};

export type IdleDecision = {
  signOut: boolean;
  reset: boolean;
  locked: boolean;
  startLock: boolean;
};

export function idleDecision({ lastInputAt, sessionStartedAt, lockedAt, now, firstPass }: IdleInput): IdleDecision {
  const started = typeof sessionStartedAt === "number" ? sessionStartedAt : null;
  const reset = started === null && firstPass && shouldSignOut(lastInputAt, now);
  const last = reset ? now : started === null ? lastInputAt : Math.max(lastInputAt ?? started, started);
  const signOut = !reset && shouldSignOut(last, now);
  const heldLock = !reset && lockedAt !== null && (started === null || lockedAt >= started);
  const idleLock = idleFor(last, now) >= LOCK_AFTER_MS;
  return { signOut, reset, locked: heldLock || idleLock, startLock: idleLock && !heldLock };
}

// Input counts toward the clock unless the lock question is on screen:
// input on the gate itself mustn't keep the clock fresh for the content
// behind it. (On other pages it still counts, so a person working there
// for hours isn't signed out, but the lock holds until answered.)
export const countsAsInput = (locked: boolean, gateShown: boolean) => !(locked && gateShown);
