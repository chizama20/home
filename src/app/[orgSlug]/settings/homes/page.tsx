import type { Metadata } from "next";

import { HomesSettings } from "@/features/homes/components/homes-settings";
import { AdminOnly } from "@/features/orgs/components/admin-only";
import { SUB_PAGES } from "@/features/orgs/sections";

export const metadata: Metadata = { title: SUB_PAGES.homes.label };

export default function HomesSettingsPage() {
  return (
    <AdminOnly>
      <HomesSettings />
    </AdminOnly>
  );
}
