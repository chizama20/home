import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { AdminOnly } from "@/features/orgs/components/admin-only";
import { TeamScreen } from "@/features/team/components/team-screen";

export const metadata: Metadata = { title: navItem("team").label };

export default function TeamPage() {
  return (
    <AdminOnly>
      <TeamScreen />
    </AdminOnly>
  );
}
