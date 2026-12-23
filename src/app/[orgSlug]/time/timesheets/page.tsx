import { Suspense } from "react";
import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { SUB_PAGES } from "@/features/orgs/sections";
import { TimesheetsPeriodSkeleton } from "@/features/timesheets/components/timesheets-period";
import { TimesheetsScreen } from "@/features/timesheets/components/timesheets-screen";

export const metadata: Metadata = { title: SUB_PAGES.timesheets.label };

// Time → Timesheets (admins). The period and person are read from
// ?period= and ?person= with useSearchParams, hence the Suspense boundary.
export default function TimesheetsPage() {
  return (
    <AdminOnly>
      <Suspense fallback={<TimesheetsPeriodSkeleton />}>
        <TimesheetsScreen />
      </Suspense>
    </AdminOnly>
  );
}
