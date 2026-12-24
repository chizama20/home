import { Suspense } from "react";
import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { OpenShiftsLoading, OpenShiftsScreen } from "@/features/shifts/components/open-shifts-screen";

export const metadata: Metadata = { title: navItem("open-shifts").label };

// The view switch reads ?week= with useSearchParams, hence the Suspense
// boundary.
export default function OpenShiftsPage() {
  return (
    <Suspense fallback={<OpenShiftsLoading />}>
      <OpenShiftsScreen />
    </Suspense>
  );
}
