import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { FundingAgenciesScreen } from "@/features/orgs/components/funding-agencies-screen";
import { SUB_PAGES } from "@/features/orgs/sections";

export const metadata: Metadata = { title: SUB_PAGES.agencies.label };

export default function FundingAgenciesPage() {
  return (
    <AdminOnly>
      <FundingAgenciesScreen />
    </AdminOnly>
  );
}
