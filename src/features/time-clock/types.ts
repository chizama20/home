import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../convex/_generated/api";

// The time clock's data as the Convex API returns it (Step 8a,
// docs/step-8-phase0-domain-model.md §5.3).

export type ShiftTimes = { startsAt: number; endsAt: number };

// punches.myClock
export type MyClock = FunctionReturnType<typeof api.punches.myClock>;
// One shift clock-in could tie to.
export type ClockCandidate = MyClock["candidates"][number];
export type OpenPunch = NonNullable<MyClock["open"]>;
export type NextShift = NonNullable<MyClock["next"]>;

// punches.whoIsOn
export type WhoIsOn = FunctionReturnType<typeof api.punches.whoIsOn>;
export type WhoIsOnRow = WhoIsOn["rows"][number];
export type WhoIsOnState = WhoIsOnRow["state"];

// punches.needsReview (and requests.inbox clockOutsToCheck)
export type NeedsReview = FunctionReturnType<typeof api.punches.needsReview>;
export type ClockOutToCheck = NeedsReview["items"][number];

// The derived labels on a punch row (punches.mine / punches.list).
export type PunchFlags = {
  late: boolean;
  unscheduled: boolean;
  missed: boolean;
  edited: boolean;
  // An admin confirmed its times (Check) without changing them.
  checked: boolean;
  reviewNeeded: boolean;
};

// punches.mine: the caller's punches in the org week containing a date.
export type MyHours = FunctionReturnType<typeof api.punches.mine>;
export type MyPunch = MyHours["rows"][number];

// punches.list: one home's punches in the org week containing a date.
export type PunchList = FunctionReturnType<typeof api.punches.list>;
export type PunchListRow = PunchList["rows"][number];
