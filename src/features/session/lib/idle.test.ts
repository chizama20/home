import { describe, expect, it } from "vitest";

import {
  countsAsInput,
  idleDecision,
  idleFor,
  lastInputKey,
  LOCK_AFTER_MS,
  lockedAtKey,
  parseLastInput,
  shouldSignOut,
  shouldWriteInput,
  SIGN_OUT_AFTER_MS,
} from "./idle";

const T0 = Date.UTC(2026, 11, 22, 15, 0);
const MIN = 60_000;

describe("the stored clock", () => {
  it("keys it per user", () => {
    expect(lastInputKey("u1")).toBe("home.lastInputAt.u1");
  });

  it("reads only real instants", () => {
    expect(parseLastInput(String(T0))).toBe(T0);
    expect(parseLastInput(null)).toBeNull();
    expect(parseLastInput(undefined)).toBeNull();
    expect(parseLastInput("soon")).toBeNull();
    expect(parseLastInput("-5")).toBeNull();
  });

  it("never reads negative idle time, and treats no input yet as now", () => {
    expect(idleFor(T0, T0 + 5 * MIN)).toBe(5 * MIN);
    expect(idleFor(T0 + MIN, T0)).toBe(0);
    expect(idleFor(null, T0)).toBe(0);
  });

  it("writes input at most every 30 seconds", () => {
    expect(shouldWriteInput(null, T0)).toBe(true);
    expect(shouldWriteInput(T0, T0 + 29_999)).toBe(false);
    expect(shouldWriteInput(T0, T0 + 30_000)).toBe(true);
    // The clock went back: write, or idle time would be stuck.
    expect(shouldWriteInput(T0, T0 - MIN)).toBe(true);
  });
});

describe("signing out after 12 hours", () => {
  it("signs out at 12 hours idle, not before", () => {
    expect(shouldSignOut(T0, T0 + SIGN_OUT_AFTER_MS - 1)).toBe(false);
    expect(shouldSignOut(T0, T0 + SIGN_OUT_AFTER_MS)).toBe(true);
  });

  it("counts time the device slept, by comparing instants", () => {
    // Last input at 3 PM; the tablet wakes the next morning.
    expect(shouldSignOut(T0, T0 + 16 * 60 * MIN)).toBe(true);
  });

  it("keeps going while another tab has fresh input", () => {
    // This tab was idle all night, but another tab wrote a new instant.
    const otherTab = T0 + 13 * 60 * MIN;
    expect(shouldSignOut(otherTab, otherTab + MIN)).toBe(false);
  });
});

describe("idleDecision", () => {
  const H = 60 * MIN;
  const base = { lastInputAt: T0, sessionStartedAt: undefined, lockedAt: null, now: T0, firstPass: false };

  it("keys the lock per user", () => {
    expect(lockedAtKey("u1")).toBe("home.idleLockedAt.u1");
  });

  it("regression B1: mounted with a value 13h old after signing in → no sign-out", () => {
    const now = T0 + 13 * H;
    // Session start known: idle time runs from the sign-in.
    expect(idleDecision({ ...base, now, sessionStartedAt: now - MIN, firstPass: true })).toEqual({
      signOut: false,
      reset: false,
      locked: false,
      startLock: false,
    });
    // Session start not known yet: the first pass resets the stale value.
    expect(idleDecision({ ...base, now, firstPass: true })).toEqual({
      signOut: false,
      reset: true,
      locked: false,
      startLock: false,
    });
    expect(idleDecision({ ...base, now, sessionStartedAt: null, firstPass: true }).signOut).toBe(false);
  });

  it("signs out 12 hours after the later of the last input and the sign-in", () => {
    expect(idleDecision({ ...base, sessionStartedAt: T0 - H, now: T0 + 12 * H }).signOut).toBe(true);
    expect(idleDecision({ ...base, sessionStartedAt: T0 + H, now: T0 + 12 * H }).signOut).toBe(false);
    // Fallback after the first pass: the stored value alone.
    expect(idleDecision({ ...base, now: T0 + 12 * H }).signOut).toBe(true);
  });

  it("locks at 15 minutes idle and stores when", () => {
    expect(idleDecision({ ...base, now: T0 + LOCK_AFTER_MS - 1 }).locked).toBe(false);
    expect(idleDecision({ ...base, now: T0 + LOCK_AFTER_MS })).toMatchObject({ locked: true, startLock: true });
  });

  it("stays locked until answered, across pages and reloads, even after fresh input", () => {
    const lockedAt = T0 + LOCK_AFTER_MS;
    expect(idleDecision({ ...base, lastInputAt: lockedAt + H, lockedAt, now: lockedAt + H })).toMatchObject({
      locked: true,
      startLock: false,
    });
  });

  it("drops a lock from before this sign-in", () => {
    const lockedAt = T0;
    expect(idleDecision({ ...base, lockedAt, sessionStartedAt: T0 + H, lastInputAt: T0 + H, now: T0 + H }).locked).toBe(
      false,
    );
  });

  it("stays open while another tab keeps the shared clock fresh", () => {
    expect(idleDecision({ ...base, lastInputAt: T0 + 14 * MIN, now: T0 + 20 * MIN }).locked).toBe(false);
  });

  it("ignores input on the lock question, not elsewhere", () => {
    expect(countsAsInput(true, true)).toBe(false);
    expect(countsAsInput(true, false)).toBe(true);
    expect(countsAsInput(false, true)).toBe(true);
  });
});
