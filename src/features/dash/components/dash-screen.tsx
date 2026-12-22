"use client";

import { SectionEmpty } from "@/components/shell/section-empty";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { RequestsInbox } from "@/features/requests/components/requests-inbox";

// Shifts with requests the Dash card shows before "See all".
const DASH_REQUESTS = 5;

// Dash. Admins: the Requests inbox first (who's working now joins in a
// later step). Staff: a pointer to My shifts until their next shift and
// clock-in land here.
export const DashScreen = () => {
  const { role } = useCurrentOrg();
  if (role === "admin") {
    return (
      <div className="max-w-3xl">
        <RequestsInbox limit={DASH_REQUESTS} />
      </div>
    );
  }
  return (
    <SectionEmpty
      section="dash"
      title="Your schedule is on My shifts"
      description="Your next shift and clock-in will show here soon."
      action={{ staff: { label: "See my shifts", section: "my-shifts" } }}
    />
  );
};
