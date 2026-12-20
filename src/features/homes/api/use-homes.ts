import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type Home = FunctionReturnType<typeof api.homes.list>[number];

// Active homes in the current org, sorted by name. Skipped while signed out
// (the query throws UNAUTHENTICATED), so `isLoading` stays true through
// sign-out.
export const useHomes = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.homes.list, isAuthenticated ? { orgId } : "skip");
  const isLoading = data === undefined;

  return { data, isLoading };
};
