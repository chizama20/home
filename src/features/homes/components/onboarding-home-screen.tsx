"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useMyMemberships } from "@/features/orgs/api/use-my-memberships";
import {
  CurrentOrgProvider,
  useCurrentOrg,
} from "@/features/orgs/components/current-org-provider";
import {
  OnboardingFormSkeleton,
  OnboardingFrame,
} from "@/features/orgs/components/onboarding-frame";
import { orgPath } from "@/features/orgs/sections";
import { useCreateHome } from "../api/use-create-home";
import { useHomes } from "../api/use-homes";
import { HomeForm } from "./home-form";

const TITLE = "Add your first home";
const DESCRIPTION =
  "Where your team works. You can add more homes later in Settings.";
const FORM_SHAPE = ["plain", "hint", "plain"] as const;

const Loading = () => (
  <OnboardingFrame title={TITLE} description={DESCRIPTION}>
    <OnboardingFormSkeleton fields={FORM_SHAPE} />
  </OnboardingFrame>
);

// /onboarding/home: the step after a platform admin approves a new org. It
// lives outside /[orgSlug], so the org comes from the caller's memberships:
// the first one they administer that is approved. Anyone else goes back to "/", which sends
// them to their org (or its pending screen) or to org onboarding.
export const OnboardingHomeScreen = () => {
  const router = useRouter();
  const { data: memberships } = useMyMemberships();
  const org = memberships?.find(
    (membership) => membership.role === "admin" && membership.status === "approved",
  );
  const noApprovedAdminOrg = memberships !== undefined && org === undefined;

  useEffect(() => {
    if (noApprovedAdminOrg) router.replace("/");
  }, [noApprovedAdminOrg, router]);

  if (org === undefined) return <Loading />;

  return (
    <CurrentOrgProvider slug={org.slug} fallback={<Loading />}>
      <FirstHomeStep />
    </CurrentOrgProvider>
  );
};

// The org has to have no homes; otherwise this step is done and Dash is next.
const FirstHomeStep = () => {
  const router = useRouter();
  const { slug } = useCurrentOrg();
  const { data: homes } = useHomes();
  const { createHome } = useCreateHome();
  const hasHomes = homes !== undefined && homes.length > 0;

  useEffect(() => {
    if (hasHomes) router.replace(orgPath(slug));
  }, [hasHomes, router, slug]);

  if (homes === undefined || hasHomes) return <Loading />;

  return (
    <OnboardingFrame title={TITLE} description={DESCRIPTION}>
      <HomeForm
        layout="page"
        submitLabel="Continue"
        pendingLabel="Saving…"
        onSubmit={createHome}
      />
    </OnboardingFrame>
  );
};
