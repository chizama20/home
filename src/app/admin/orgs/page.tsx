import type { Metadata } from "next";

import { AdminOrgsScreen } from "@/features/platform/components/admin-orgs-screen";

export const metadata: Metadata = { title: "Organizations" };

export default function AdminOrgsPage() {
  return <AdminOrgsScreen />;
}
