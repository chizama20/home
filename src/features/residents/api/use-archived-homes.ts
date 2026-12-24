import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type ArchivedHome = FunctionReturnType<typeof api.homes.listArchived>[number];

// Admins: the org's archived homes, newest first, for their registers
// (kept as long as the home was licensed). An error or staff → none: the
// menu entry simply doesn't show.
export function useArchivedHomes(): ArchivedHome[] {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && role === "admin") request.homes = { query: api.homes.listArchived, args: { orgId } };
    return request;
  }, [isAuthenticated, role, orgId]);
  const result = useQueries(queries).homes as ArchivedHome[] | Error | undefined;
  return result === undefined || result instanceof Error ? [] : result;
}
