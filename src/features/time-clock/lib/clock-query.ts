import { EARLY_WINDOW_MS } from "../../../../convex/lib/punchRules";
import type { MyClock } from "../types";

// The `now` sent to the time clock's queries (myClock, whoIsOn,
// needsReview). Queries can't read the clock, and a new `now` replaces the
// subscription, so it stays put while the client clock ticks and only
// moves when (a) a time the answer depends on has passed (`events`, e.g.
// a clock-in window opening), or (b) it's REFRESH_MS old, which catches
// what the client can't see coming (a shift running unclocked, a punch
// turning past due). It always moves to a whole minute. The running timer
// reads the client clock, never this.

const MINUTE = 60_000;
export const REFRESH_MS = 5 * MINUTE;

// A time rounded down to its minute.
export const toMinute = (ms: number) => Math.floor(ms / MINUTE) * MINUTE;

export function nextClockQueryNow(queryNow: number, clientNow: number, events: readonly number[] = []): number {
  if (clientNow - queryNow >= REFRESH_MS) return toMinute(clientNow);
  const passed = events.some((at) => queryNow < at && at <= clientNow);
  return passed ? Math.max(queryNow, toMinute(clientNow)) : queryNow;
}

// When myClock's answer changes on its own: the next shift's clock-in
// window opens, a candidate's window opens, or a candidate ends.
export function myClockEvents(clock: MyClock | undefined): number[] {
  if (clock === undefined) return [];
  const events = clock.candidates.flatMap((c) => [c.startsAt - EARLY_WINDOW_MS, c.endsAt]);
  if (clock.next !== null) events.push(clock.next.startsAt - EARLY_WINDOW_MS);
  return events;
}
