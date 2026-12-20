import type { Metadata } from "next";

import { OnboardingHomeScreen } from "@/features/homes/components/onboarding-home-screen";

export const metadata: Metadata = { title: "Add your first home" };

export default function OnboardingHomePage() {
  return <OnboardingHomeScreen />;
}
