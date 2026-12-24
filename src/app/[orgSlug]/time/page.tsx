import { Suspense } from "react";
import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { TimeLoading, TimeScreen } from "@/features/time-clock/components/time-screen";

export const metadata: Metadata = { title: navItem("time").label };

// Staff: My hours. Admins: the home's punches (and their own hours). The
// week is read from ?week= with useSearchParams, hence the Suspense
// boundary.
export default function TimePage() {
  return (
    <Suspense fallback={<TimeLoading />}>
      <TimeScreen />
    </Suspense>
  );
}
