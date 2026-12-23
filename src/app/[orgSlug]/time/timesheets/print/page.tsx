import { Suspense } from "react";
import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { PrintScreen } from "@/features/timesheets/components/print-screen";

export const metadata: Metadata = { title: "Print summary" };

// A pay period's summary for paper (?period=, admins). useSearchParams
// needs the Suspense boundary.
export default function TimesheetsPrintPage() {
  return (
    <AdminOnly>
      <Suspense>
        <PrintScreen />
      </Suspense>
    </AdminOnly>
  );
}
