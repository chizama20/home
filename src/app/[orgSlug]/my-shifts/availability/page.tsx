import type { Metadata } from "next";

import { MyAvailabilityScreen } from "@/features/availability/components/my-availability-screen";
import { SUB_PAGES } from "@/features/orgs/sections";

export const metadata: Metadata = { title: SUB_PAGES.availability.label };

// Every member's own weekly hours, one level below My shifts.
export default function MyAvailabilityPage() {
  return <MyAvailabilityScreen />;
}
