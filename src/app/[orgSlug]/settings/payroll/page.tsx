import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { SUB_PAGES } from "@/features/orgs/sections";
import { PayrollSettingsScreen } from "@/features/timesheets/components/payroll-settings-screen";

export const metadata: Metadata = { title: SUB_PAGES.payroll.label };

export default function PayrollSettingsPage() {
  return (
    <AdminOnly>
      <PayrollSettingsScreen />
    </AdminOnly>
  );
}
