import type { Id } from "../../../../convex/_generated/dataModel";

// Lays open shifts (shifts.openShifts) out as an upcoming list grouped by
// day, and decides what each shift's request control shows, plus the
// "Can't make it" control on My shifts.

export type OpenShift = {
  _id: Id<"shifts">;
  homeId: Id<"homes">;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
  note?: string;
  // The caller's pending claim on it, if any.
  myRequestId: Id<"shiftRequests"> | null;
  // Its home-local start date, "YYYY-MM-DD".
  date: string;
  // The caller already works a shift overlapping it.
  clash: boolean;
};

export type OpenDay = { date: string; shifts: OpenShift[] };

// Days in date order, each with its shifts soonest first. Grouped by each
// shift's home-local date, so across time zones a later instant can sit
// on an earlier day; the days are sorted again rather than trusting the
// server's instant order.
export function groupOpenShifts(shifts: readonly OpenShift[]): OpenDay[] {
  const byDate = new Map<string, OpenShift[]>();
  for (const shift of shifts) {
    const day = byDate.get(shift.date);
    if (day === undefined) byDate.set(shift.date, [shift]);
    else day.push(shift);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, dayShifts]) => ({
      date,
      shifts: [...dayShifts].sort((a, b) => a.startsAt - b.startsAt),
    }));
}

// What an open shift offers the caller:
// - "pending": they've asked ("Requested · Cancel"), even if it now
//   clashes (they can still withdraw).
// - "clash": they work then ("You're working then", Request disabled).
// - "request": one-tap Request.
export type OpenShiftAction = "pending" | "clash" | "request";

export function openShiftAction(shift: Pick<OpenShift, "myRequestId" | "clash">): OpenShiftAction {
  if (shift.myRequestId !== null) return "pending";
  return shift.clash ? "clash" : "request";
}

// What one of the caller's own shifts on My shifts offers:
// - "none": it has started (nobody can drop a started shift; a request
//   still pending then expires on its own).
// - "pending": they've asked to drop it ("Asked to drop · Cancel").
// - "drop": "Can't make it".
export type MyShiftAction = "none" | "pending" | "drop";

export function myShiftAction(
  shift: { startsAt: number; myRequestId: Id<"shiftRequests"> | null },
  now: number,
): MyShiftAction {
  if (shift.startsAt <= now) return "none";
  return shift.myRequestId !== null ? "pending" : "drop";
}
