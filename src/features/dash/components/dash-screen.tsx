"use client";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useInbox } from "@/features/requests/api/use-inbox";
import { FormsDueCard } from "@/features/residents/components/forms-due-card";
import { RequestsInboxView } from "@/features/requests/components/requests-inbox";
import {
  DashClockCard,
  DashClockOutsToCheck,
  DashOnNow,
} from "@/features/time-clock/components/dash-time-clock";
import { useNow } from "@/lib/use-now";

// Shifts with requests the Dash card shows before "See all".
const DASH_REQUESTS = 5;

// Re-read the clock each minute ("Asked 5 min ago", past-due clock-outs).
const CLOCK_TICK_MS = 60_000;

// Dash. Everyone: the clock card first. Admins then see who's on at the
// home in the switcher, resident forms due there (dates only, only when
// any), clock-outs waiting for them (only when there are any), and the
// Requests inbox: one column up to xl, then two (the time
// clock on the left, what needs an answer on the right) so wide screens
// use the space.
export const DashScreen = () => {
  const { role } = useCurrentOrg();
  if (role !== "admin") {
    return (
      <div className="max-w-xl">
        <DashClockCard />
      </div>
    );
  }
  return <AdminDash />;
};

// One requests.inbox subscription feeds both "Clock-outs to check" and
// the Requests card.
const AdminDash = () => {
  const now = useNow(CLOCK_TICK_MS);
  const inbox = useInbox(now);
  return (
    <div className="grid max-w-3xl items-start gap-6 xl:max-w-6xl xl:grid-cols-5">
      <div className="min-w-0 space-y-6 xl:col-span-2">
        <DashClockCard />
        <FormsDueCard now={now} />
        <DashOnNow />
      </div>
      <div className="min-w-0 xl:col-span-3">
        <DashClockOutsToCheck clockOutsToCheck={inbox.data?.clockOutsToCheck} now={now} />
        <RequestsInboxView limit={DASH_REQUESTS} now={now} inbox={inbox} />
      </div>
    </div>
  );
};
