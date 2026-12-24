// What the person view offers for each blocker (Step 9a review M3, M4):
// act in place (the Step 8 review dialog: Set clock-out on their open
// punch once it's past due, Check on the flagged one), Requests for a
// waiting hours fix, else the Time page's week. An open punch not yet due
// offers nothing: they're on shift.

import { localDateString, weekStartDate } from "../../../../convex/lib/localTime";
import { missedClockOutDue } from "../../../../convex/lib/punchRules";
import type { ClockOutToCheck } from "../../time-clock/types";
import type { BlockerCode, PersonPeriod, PersonSegment } from "../types";
import { BLOCKER_TEXT } from "./timesheet-view";

export type PersonBlockerAction =
  | { kind: "review"; punchId: string; label: "Set clock-out" | "Check" }
  | { kind: "requests"; label: "Review" }
  | { kind: "time"; week: string; label: "Open in Time" };

export type PersonBlocker = { code: BlockerCode; text: string; action: PersonBlockerAction | null };

type PersonView = Pick<
  PersonPeriod,
  "name" | "timezone" | "openSince" | "openPunch" | "blockers" | "days" | "earlierInWorkweek" | "period"
>;

// When an open punch becomes past due (the Step 8 rule every screen uses).
const isPunchPastDue = (punch: { clockInAt: number; shift?: { startsAt: number; endsAt: number } | null }, now: number) =>
  now >= missedClockOutDue(punch, punch.shift ?? null);

const segmentsOf = (data: PersonView): Pick<PersonSegment, "punchId" | "clockOutAt" | "flags">[] => [
  ...data.earlierInWorkweek,
  ...data.days.flatMap((d) => d.segments),
];

// Every blocker except the period still running (said elsewhere) and
// shifts with no clock-in (their own list), in the server's order.
export function personBlockers(data: PersonView, now: number, weekStartDay: number): PersonBlocker[] {
  const segments = segmentsOf(data);
  const weekOf = (ms: number) => weekStartDate(localDateString(ms, data.timezone), weekStartDay);
  const out: PersonBlocker[] = [];
  for (const code of data.blockers) {
    if (code === "inProgress" || code === "noClockIn") continue;
    if (code === "stillClockedIn") {
      const open = data.openPunch;
      if (open === null) {
        const since = data.openSince ?? data.period.startAt;
        out.push({ code, text: BLOCKER_TEXT.stillClockedIn, action: { kind: "time", week: weekOf(since), label: "Open in Time" } });
      } else {
        // The server's pastDue is as of now15; the client clock may be
        // past `due` sooner.
        const pastDue = open.pastDue || (open.due !== null && now >= open.due);
        out.push(
          pastDue
            ? { code, text: BLOCKER_TEXT.stillClockedIn, action: { kind: "review", punchId: open.punchId, label: "Set clock-out" } }
            : { code, text: `${data.name} is still on shift`, action: null },
        );
      }
      continue;
    }
    if (code === "toCheck") {
      const flagged = segments.find((s) => s.flags.reviewNeeded && s.clockOutAt !== null);
      out.push({
        code,
        text: BLOCKER_TEXT.toCheck,
        action:
          flagged === undefined
            ? { kind: "time", week: weekOf(data.period.startAt), label: "Open in Time" }
            : { kind: "review", punchId: flagged.punchId, label: "Check" },
      });
      continue;
    }
    if (code === "fixes") {
      out.push({ code, text: BLOCKER_TEXT.fixes, action: { kind: "requests", label: "Review" } });
      continue;
    }
    out.push({ code, text: BLOCKER_TEXT[code], action: null });
  }
  return out;
}

// punches.get as the Step 8 review dialog takes it (the same derivation as
// the Time page's toCheckItem).
export type ReviewablePunch = Pick<
  ClockOutToCheck,
  "punchId" | "memberId" | "name" | "active" | "homeId" | "homeName" | "timezone" | "clockInAt" | "clockOutAt" | "clockOutSource" | "shift" | "missed"
> & { status: "open" | "closed" | "voided" };

export function checkItemOf(punch: ReviewablePunch, now: number): ClockOutToCheck {
  const open = punch.status === "open" || punch.clockOutAt === null;
  return {
    punchId: punch.punchId,
    memberId: punch.memberId,
    name: punch.name,
    active: punch.active,
    homeId: punch.homeId,
    homeName: punch.homeName,
    timezone: punch.timezone,
    clockInAt: punch.clockInAt,
    clockOutAt: punch.clockOutAt,
    clockOutSource: punch.clockOutSource,
    shift: punch.shift,
    state: open ? "open" : punch.clockOutSource === "reported" ? "reported" : "clockedOutLate",
    missed: punch.missed,
    pastDue: punch.status === "open" && isPunchPastDue(punch, now),
  };
}
