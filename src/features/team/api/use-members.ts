import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type Member = FunctionReturnType<typeof api.members.list>["members"][number];
export type MemberStatus = Member["status"];

// The current org's members in one status (the Team page's Active or
// Deactivated tab), sorted by name, capped at 500 by the server; `truncated`
// is true when there are more. Admins only (the server checks). Skipped
// while signed out, like useHomes, and while `enabled` is false (e.g. the
// shift dialog's person picker loads it only while open).
export const useMembers = (status: MemberStatus, enabled = true) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(
    api.members.list,
    isAuthenticated && enabled ? { orgId, status } : "skip",
  );
  const isLoading = data === undefined;

  return { data, isLoading };
};
