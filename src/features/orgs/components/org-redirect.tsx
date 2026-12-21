"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useMyEndedMemberships } from "../api/use-my-ended-memberships";
import { useMyMemberships } from "../api/use-my-memberships";
import { pickRootRoute } from "../lib/pick-root-route";
import { orgPath } from "../sections";
import { AccessEndedScreen } from "./access-ended-screen";

// "/": sends the signed-in user to their org, or to onboarding if they have
// none. Someone whose every membership was deactivated stays here on the
// access-ended screen. Both queries are live, so being reactivated sends
// them on to the org. The org picker for several orgs arrives in Step 5.3.
export const OrgRedirect = () => {
  const router = useRouter();
  const { data: memberships } = useMyMemberships();
  const { data: ended } = useMyEndedMemberships();
  const route = pickRootRoute(memberships, ended);
  const destination =
    route.kind === "org" ? orgPath(route.slug) : route.kind === "onboarding" ? "/onboarding" : null;

  useEffect(() => {
    if (destination !== null) router.replace(destination);
  }, [destination, router]);

  if (route.kind === "accessEnded") return <AccessEndedScreen orgNames={route.orgNames} />;

  // The destination is unknown until the queries return, so render nothing
  // visible rather than a skeleton of the wrong page.
  return (
    <span role="status" className="sr-only">
      Loading
    </span>
  );
};
