import type { Metadata } from "next";

import { AdminOnly } from "@/features/orgs/components/admin-only";
import { SUB_PAGES } from "@/features/orgs/sections";
import { RequestsInbox } from "@/features/requests/components/requests-inbox";

export const metadata: Metadata = { title: SUB_PAGES.requests.label };

// The admin Requests inbox in full (Dash shows the first few): shift
// requests and time off. Admin notices about requests open here.
export default function RequestsPage() {
  return (
    <AdminOnly>
      <div className="max-w-3xl">
        <RequestsInbox />
      </div>
    </AdminOnly>
  );
}
