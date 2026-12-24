import { Suspense } from "react";
import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { ShiftsLoading, ShiftsScreen } from "@/features/shifts/components/shifts-screen";

export const metadata: Metadata = { title: navItem("shifts").label };

// The week lives in ?week= (read with useSearchParams), hence the Suspense
// boundary.
export default function ShiftsPage() {
  return (
    <Suspense fallback={<ShiftsLoading />}>
      <ShiftsScreen />
    </Suspense>
  );
}
