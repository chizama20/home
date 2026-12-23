import { Suspense } from "react";
import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { ResidentsLoading, ResidentsScreen } from "@/features/residents/components/residents-screen";

// A fixed title: never a resident's name (browsers keep titles in history
// and print headers).
export const metadata: Metadata = { title: navItem("residents").label };

// The only URL state is ?view=resident (read with useSearchParams, hence
// the Suspense boundary). Which resident is open is never in the URL.
export default function ResidentsPage() {
  return (
    <Suspense fallback={<ResidentsLoading />}>
      <ResidentsScreen />
    </Suspense>
  );
}
