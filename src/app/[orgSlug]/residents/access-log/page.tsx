import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { SUB_PAGES } from "@/features/orgs/sections";
import { AccessLogScreen } from "@/features/residents/components/access-log-screen";

export const metadata: Metadata = { title: SUB_PAGES["access-log"].label };

export default function AccessLogPage() {
  return (
    <AdminOnly>
      <AccessLogScreen />
    </AdminOnly>
  );
}
