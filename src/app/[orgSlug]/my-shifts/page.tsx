import { Suspense } from "react";
import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { MyShiftsLoading, MyShiftsScreen } from "@/features/shifts/components/my-shifts-screen";

export const metadata: Metadata = { title: navItem("my-shifts").label };

// Schedule emails and notifications link here with ?week=. The week is read
// with useSearchParams, hence the Suspense boundary.
export default function MyShiftsPage() {
  return (
    <Suspense fallback={<MyShiftsLoading />}>
      <MyShiftsScreen />
    </Suspense>
  );
}
