import type { Id } from "../../../../convex/_generated/dataModel";
import type { ClockOutToCheck, PunchListRow } from "../types";

// An open punch past its due time (missed clock-out now, derived from the
// client clock).
const isPastDue = (row: PunchListRow, now: number) =>
  row.status === "open" && row.due !== null && now >= row.due;

// Which review action a punch-list row offers (Step 8a §5.4): "Set
// clock-out" on an open punch past its due time (derived from `now`, never
// waiting for the flag job); "Check" on a closed punch waiting for an
// admin. Nothing otherwise (voided, fine, or open and not yet due).
// What a Team row offers: History for a removed punch, the approved-hours
// sentence for a locked one, else Edit with its review action, if any.
export type RowControl =
  | { kind: "history" }
  | { kind: "locked" }
  | { kind: "edit"; review: "setClockOut" | "check" | null };

export function rowControl(row: PunchListRow, now: number): RowControl {
  if (row.status === "voided") return { kind: "history" };
  if (row.locked) return { kind: "locked" };
  return { kind: "edit", review: reviewAction(row, now) };
}

export function reviewAction(row: PunchListRow, now: number): "setClockOut" | "check" | null {
  if (row.status === "open") return isPastDue(row, now) ? "setClockOut" : null;
  if (row.status === "closed" && row.reviewNeeded) return "check";
  return null;
}

// A punch-list row as the review dialog (clock-outs-to-check.tsx) takes
// it: the home comes from the list (one home), and the state from how it
// was closed.
export function toCheckItem(
  row: PunchListRow,
  home: { _id: Id<"homes">; name: string },
  timezone: string,
  now: number,
): ClockOutToCheck {
  return {
    punchId: row._id,
    memberId: row.memberId,
    name: row.name,
    active: row.active,
    homeId: home._id,
    homeName: home.name,
    timezone,
    clockInAt: row.clockInAt,
    clockOutAt: row.clockOutAt,
    clockOutSource: row.clockOutSource,
    shift: row.shift,
    state:
      row.status === "open" || row.clockOutAt === null
        ? "open"
        : row.clockOutSource === "reported"
          ? "reported"
          : "clockedOutLate",
    missed: row.missed,
    pastDue: isPastDue(row, now),
  };
}
