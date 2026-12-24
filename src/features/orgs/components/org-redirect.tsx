"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useLastOrg } from "../api/use-last-org";
import { useMyEndedMemberships } from "../api/use-my-ended-memberships";
import { useMyMemberships } from "../api/use-my-memberships";
import { pickRootRoute } from "../lib/pick-root-route";
import { orgPath } from "../sections";
import { AccessEndedScreen } from "./access-ended-screen";
import { OrgPicker, OrgPickerSkeleton } from "./org-picker";

// "/": sends the signed-in user to their org, to the last org they used on
// this device, or to the picker when they belong to several (`pick` comes
// from the account menu's "Switch organization", ORG_PICKER_PATH). With no
// org: onboarding, or the access-ended screen if an admin ended their
// access. Every input is live, so a new or ended membership reroutes.
export const OrgRedirect = ({ pick }: { pick: boolean }) => {
  const router = useRouter();
  const { data: memberships } = useMyMemberships();
  const { data: ended } = useMyEndedMemberships();
  const { lastOrgId } = useLastOrg();
  const route = pickRootRoute({ memberships, ended, lastOrgId, pick });
  const destination =
    route.kind === "org" ? orgPath(route.slug) : route.kind === "onboarding" ? "/onboarding" : null;

  useEffect(() => {
    if (destination !== null) router.replace(destination);
  }, [destination, router]);

  if (route.kind === "picker" && memberships) return <OrgPicker memberships={memberships} currentOrgId={lastOrgId ?? null} />;
  if (route.kind === "accessEnded") return <AccessEndedScreen orgNames={route.orgNames} />;
  // Asked for the picker: it's the likely page, so show its shape.
  if (pick && route.kind === "loading") return <OrgPickerSkeleton />;

  // Otherwise the destination is unknown until the queries return, so render
  // nothing visible rather than a skeleton of the wrong page.
  return (
    <span role="status" className="sr-only">
      Loading
    </span>
  );
};
