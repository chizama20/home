"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useMyMemberships } from "../api/use-my-memberships";
import { orgPath } from "../sections";
import { CreateOrgForm } from "./create-org-form";
import { OnboardingFormSkeleton, OnboardingFrame } from "./onboarding-frame";

export const OnboardingScreen = () => {
  const router = useRouter();
  const { data: memberships, isLoading } = useMyMemberships();
  const existingSlug = memberships?.[0]?.slug;

  // One org per person: anyone who already has one goes straight to it.
  useEffect(() => {
    if (existingSlug) router.replace(orgPath(existingSlug));
  }, [existingSlug, router]);

  const showForm = !isLoading && !existingSlug;

  return (
    <OnboardingFrame
      title="Create your organization"
      description="Your company and all of its homes. You'll be the admin."
    >
      {showForm ? <CreateOrgForm /> : <OnboardingFormSkeleton fields={["plain", "hint"]} />}
    </OnboardingFrame>
  );
};
