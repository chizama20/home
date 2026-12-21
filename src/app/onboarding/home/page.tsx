import type { Metadata } from "next";

import { OnboardingHomeScreen } from "@/features/homes/components/onboarding-home-screen";
import { ONBOARDING_HOME_PARAM } from "@/features/homes/lib/onboarding-home";

export const metadata: Metadata = { title: "Add your first home" };

export default async function OnboardingHomePage({
  searchParams,
}: PageProps<"/onboarding/home">) {
  const { [ONBOARDING_HOME_PARAM]: org } = await searchParams;
  return <OnboardingHomeScreen slug={typeof org === "string" ? org : undefined} />;
}
