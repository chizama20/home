import type { Metadata } from "next";

import { navItem } from "@/components/shell/nav-items";
import { DashScreen } from "@/features/dash/components/dash-screen";

export const metadata: Metadata = { title: navItem("dash").label };

export default function DashPage() {
  return <DashScreen />;
}
