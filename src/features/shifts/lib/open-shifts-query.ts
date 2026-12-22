// The Open shifts subscription's clock and the list it shows while a new
// subscription loads. Pure, so the hook (use-open-shifts.ts) stays thin.

// The `now` sent to shifts.openShifts. It only moves once the client clock
// passes the soonest shift's start, so the subscription isn't replaced
// every minute; until then the client hides started shifts itself
// (upcomingOpenShifts). With no shifts there's nothing to drop, so it stays.
export function nextQueryNow(
  queryNow: number,
  clientNow: number,
  shifts: readonly { startsAt: number }[] | undefined,
): number {
  if (shifts === undefined || shifts.length === 0) return queryNow;
  const soonest = Math.min(...shifts.map((s) => s.startsAt));
  return clientNow >= soonest && clientNow > queryNow ? clientNow : queryNow;
}

// The shifts that haven't started by the client clock.
export function upcomingOpenShifts<S extends { startsAt: number }>(
  shifts: readonly S[],
  clientNow: number,
): S[] {
  return shifts.filter((s) => s.startsAt > clientNow);
}

export type KeptList<T> = { orgId: string; list: T } | null;

// What the screen shows from one subscription result. A fresh list is
// shown and kept; while a new subscription loads (`undefined`), the last
// list for the same org stays up so the screen doesn't flash a skeleton;
// an error shows in place. `kept` is the same object when nothing changed,
// so the caller only stores a new one when it differs.
export function keepPreviousList<T>(
  result: T | Error | undefined,
  kept: KeptList<T>,
  orgId: string,
): { data: T | undefined; error: Error | null; kept: KeptList<T> } {
  if (result instanceof Error) return { data: undefined, error: result, kept };
  if (result !== undefined) {
    const next = kept !== null && kept.orgId === orgId && kept.list === result ? kept : { orgId, list: result };
    return { data: result, error: null, kept: next };
  }
  const previous = kept !== null && kept.orgId === orgId ? kept.list : undefined;
  return { data: previous, error: null, kept };
}
