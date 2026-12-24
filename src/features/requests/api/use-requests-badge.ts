import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";

import type { NavBadges } from "@/components/shell/nav-items";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import { requestsBadge, type PendingCount } from "../lib/request-copy";

// The admin's pending-request count (shift requests and time off) on the
// Dash rail item and tab, where the Requests inbox lives. Reads the
// count-only query, not the inbox. Nothing for staff, while loading or on
// an error (the badge is a convenience; the inbox explains failures).
export const useRequestsBadge = (): NavBadges => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && role === "admin") {
      request.count = { query: api.requests.pendingCount, args: { orgId } };
    }
    return request;
  }, [isAuthenticated, role, orgId]);
  const result = useQueries(queries).count as PendingCount | Error | undefined;
  const badge = result === undefined || result instanceof Error ? null : requestsBadge(result);
  return badge === null ? {} : { dash: badge };
};
