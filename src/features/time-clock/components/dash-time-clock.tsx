"use client";

import { FormAlert } from "@/components/form-alert";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { useClockActions, useMyClock, useWhoIsOn } from "../api/use-clock";
import type { ClockOutToCheck } from "../types";
import { ClockCard, ClockCardSkeleton } from "./clock-card";
import { ClockOutsToCheck } from "./clock-outs-to-check";
import { OnNowCard } from "./on-now-card";

// The client clock for the timer and the clock-in window: whole minutes.
const CLOCK_TICK_MS = 60_000;

// Dash's time clock pieces, each wired to its query. Everyone gets the
// clock card (admins work shifts too); admins also see who's on at the
// home in the switcher and the clock-outs waiting for them.

export const DashClockCard = () => {
  const now = useNow(CLOCK_TICK_MS);
  const { data, error } = useMyClock(now);
  const actions = useClockActions();
  const { homes, currentHome } = useCurrentHome();
  const { slug, role } = useCurrentOrg();
  const { signOut } = useAuthFlows();

  if (error !== null) {
    return <FormAlert>{getErrorMessage(error, "Could not load your time clock. Try again.")}</FormAlert>;
  }
  if (data === undefined) return <ClockCardSkeleton />;

  const open = data.open;
  return (
    <ClockCard
      clock={data}
      now={now}
      isAdmin={role === "admin"}
      myShiftsHref={orgPath(slug, "my-shifts")}
      homes={homes ?? []}
      defaultHomeId={currentHome?._id ?? null}
      onClockIn={actions.clockIn}
      onClockOut={async () => {
        if (open === null) throw new Error("Not clocked in");
        return actions.clockOut(open.punchId);
      }}
      onReportLeftAt={async (leftAt) => {
        if (open !== null) await actions.reportLeftAt(open.punchId, leftAt);
      }}
      onClockInAnyway={actions.clockInAnyway}
      onSignOut={() => signOut()}
    />
  );
};

export const DashOnNow = () => {
  const now = useNow(CLOCK_TICK_MS);
  const { homes, currentHome } = useCurrentHome();
  const { data, error } = useWhoIsOn(currentHome?._id ?? null, now);
  // Homes loaded and there are none: nothing to show.
  if (homes !== undefined && currentHome === null) return null;
  return (
    <OnNowCard
      homeName={currentHome?.name ?? null}
      whoIsOn={data}
      error={error === null ? null : getErrorMessage(error, "Could not load who's on now. Try again.")}
    />
  );
};

interface DashClockOutsToCheckProps {
  // From the Dash's one requests.inbox subscription; undefined while it
  // loads. Its errors show in the Requests card.
  clockOutsToCheck: { items: ClockOutToCheck[]; truncated: boolean } | undefined;
  now: number;
}

export const DashClockOutsToCheck = ({ clockOutsToCheck, now }: DashClockOutsToCheckProps) => (
  <ClockOutsToCheck
    items={clockOutsToCheck?.items}
    truncated={clockOutsToCheck?.truncated ?? false}
    error={null}
    now={now}
    // The Requests card's heading, below.
    fallbackFocus={() => document.getElementById("requests-heading")}
    // Space before the Requests card only when this shows something.
    className="has-[section,p]:mb-6"
  />
);
