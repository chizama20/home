import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type Inputs = FunctionReturnType<typeof api.residents.complianceInputs>;

// Every current resident's compliance dates at a home, for the admin
// list's "2 forms due" badges. Waits for the list grant. Errors are values:
// the badges are a convenience and the list itself explains failures.
// Nothing for staff.
export function useComplianceInputs(homeId: Id<"homes">, granted: boolean) {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && granted && role === "admin") {
      request.inputs = { query: api.residents.complianceInputs, args: { orgId, homeId } };
    }
    return request;
  }, [isAuthenticated, granted, role, orgId, homeId]);
  const result = useQueries(queries).inputs as Inputs | Error | undefined;
  return result instanceof Error ? undefined : result;
}
