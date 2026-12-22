import type { Metadata } from "next";

import { TimeOffScreen } from "@/features/time-off/components/time-off-screen";

export const metadata: Metadata = { title: "Time off" };

// The member's own time-off requests, one level below My shifts. Time-off
// notifications link here.
export default function TimeOffPage() {
  return <TimeOffScreen />;
}
