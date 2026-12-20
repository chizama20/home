import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { SettingsOverview } from "@/features/orgs/components/settings-overview";

export const metadata: Metadata = { title: navItem("settings").label };

export default function SettingsPage() {
  return <SettingsOverview />;
}
